// =============================================================================
// lib/setup.ts — проверка окружения и «сделай за меня» для вкладки «Начало».
//
// Проверяем всё, что нужно связке «RAGHive + opencode»:
//   node (на нём работает сама консоль) -> docker -> qdrant -> ollama
//   -> эмбеддер -> источники -> индекс -> MCP-запись в opencode.json -> opencode.
//
// Уровни:
//   critical (красный)  — без этого RAG в opencode не заработает;
//   optional (жёлтый)   — можно без этого (например, свой облачный ключ вместо Ollama).
//
// Автоматизируем то, что реально автоматизируется:
//   * установка Docker Desktop / Ollama: скачиваем офиц. установщик и отдаём
//     его окна пользователю (куда ставить он решает сам);
//   * запуск Docker Desktop и поднятие контейнера qdrant;
//   * скачивание модели Ollama;
//   * запись MCP-сервера в opencode.json (+ перезапуск opencode).
// =============================================================================

import { execFile, spawn } from "child_process";
import fs from "fs";
import fsp from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { AppConfig } from "./types";
import { loadConfig } from "./config";
import { QdrantClient } from "./qdrant";
import { t } from "./i18n";
import { closeOpenCode, findOpenCodeProcesses, launchOpenCode } from "./opencode-process";
import { stripJsonc, upsertMcpServerJsonc } from "./jsonc";

const run = promisify(execFile);

/** Куда пишем лог установок/скачиваний (в git не попадает). */
const SETUP_LOG = () => path.join(process.cwd(), "data", "setup.log");
/** Официальные установщики. */
const DOCKER_URL = "https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe";
const OLLAMA_URL = "https://ollama.com/download/OllamaSetup.exe";
/** Модели, которые предлагаем скачать (от лёгкой к тяжёлой). */
export const OLLAMA_MODEL_CHOICES = ["nomic-embed-text", "mxbai-embed-large", "qwen3-embedding:4b"];

/** Один пункт проверки для UI. */
export interface SetupCheck {
  id: string;
  title: string;
  /** critical = красный, optional = жёлтый. */
  level: "critical" | "optional";
  ok: boolean;
  /** Что нашли (коротко). */
  detail: string;
  /** Что означает и что делать. */
  hint?: string;
  /** id действия для кнопки «сделай за меня» (или "goto:<вкладка>"). */
  action?: string;
}

/** Полный ответ GET /api/setup/status. */
export interface SetupStatus {
  checks: SetupCheck[];
  /** Все красные пункты закрыты. */
  allCriticalOk: boolean;
  nodeVersion: string;
  mcp: { path: string | null; configured: boolean };
  /** Хвост лога установок (если что-то скачивалось). */
  logTail?: string;
}

/** Команда MCP-сервера: node + абсолютный путь к mcp/search.mjs. */
export function mcpCommand(): string[] {
  return ["node", path.join(process.cwd(), "mcp", "search.mjs")];
}

/** Где искать конфиг opencode: глобальный (.jsonc/.json), затем проектный. */
export async function findOpencodeConfigPath(): Promise<string | null> {
  const home = os.homedir();
  const candidates = [
    path.join(home, ".config", "opencode", "opencode.jsonc"),
    path.join(home, ".config", "opencode", "opencode.json"),
    path.join(process.cwd(), ".opencode", "opencode.json"),
  ];
  for (const candidate of candidates) {
    try {
      await fsp.access(candidate);
      return candidate;
    } catch {
      // нет файла - смотрим следующий
    }
  }
  // Папка глобального конфига есть, а файла нет - предложим создать его там.
  const globalDir = path.join(home, ".config", "opencode");
  try {
    if ((await fsp.stat(globalDir)).isDirectory()) {
      return path.join(globalDir, "opencode.json");
    }
  } catch {
    // папки нет
  }
  return null;
}

/** Вписать MCP-сервер raghive в объект конфига opencode (чистая функция). */
export function withMcpServer(
  config: Record<string, unknown>,
  command: string[],
): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- глубокая правка произвольного JSON
  const next = JSON.parse(JSON.stringify(config ?? {})) as Record<string, any>;
  next.mcp = next.mcp ?? {};
  next.mcp.servers = next.mcp.servers ?? {};
  next.mcp.servers["raghive"] = { type: "local", command, enabled: true };
  return next;
}

/** Читаем конфиг opencode и смотрим, есть ли там наша MCP-запись. */
async function checkMcp(): Promise<{ path: string | null; configured: boolean; detail: string }> {
  const configPath = await findOpencodeConfigPath();
  if (!configPath) {
    return { path: null, configured: false, detail: t("opencode.json не найден") };
  }
  try {
    await fsp.access(configPath);
  } catch {
    return { path: configPath, configured: false, detail: t("файла ещё нет — будет создан: {path}", { path: configPath }) };
  }
  try {
    // stripJsonc работает и для обычного JSON, поэтому читаем оба формата.
    const parsed = JSON.parse(stripJsonc(await fsp.readFile(configPath, "utf-8")));
    const servers =
      parsed?.mcp?.servers && typeof parsed.mcp.servers === "object"
        ? Object.keys(parsed.mcp.servers)
        : [];
    const entry = parsed?.mcp?.servers?.["raghive"];
    const command = Array.isArray(entry?.command) ? entry.command.map(String) : [];
    const expected = mcpCommand();
    const same =
      command.length === expected.length &&
      command.every((part: string, i: number) => part.toLowerCase() === expected[i].toLowerCase());
    return {
      path: configPath,
      configured: same,
      detail: same
        ? t("запись есть: {path}", { path: configPath })
        : entry
          ? t("запись есть, но путь другой: {command}", { command: command.join(" ") })
          : `${t("записи raghive нет")}${servers.length ? ` ${t("(другие MCP: {list})", { list: servers.join(", ") })}` : ""}: ${configPath}`,
    };
  } catch (err) {
    return {
      path: configPath,
      configured: false,
      detail: t("не удалось прочитать {path}: {error}", { path: configPath, error: (err as Error).message }),
    };
  }
}

/** Docker установлен? Демон запущен? */
async function checkDocker(): Promise<{ installed: boolean; running: boolean; version?: string }> {
  try {
    const { stdout } = await run("docker.exe", ["--version"], { timeout: 10_000, windowsHide: true });
    const version = stdout.trim();
    try {
      await run("docker.exe", ["info"], { timeout: 20_000, windowsHide: true });
      return { installed: true, running: true, version };
    } catch {
      return { installed: true, running: false, version };
    }
  } catch {
    return { installed: false, running: false };
  }
}

/** Ollama отвечает? Какие модели есть? */
async function checkOllama(cfg: AppConfig): Promise<{ running: boolean; models: string[] }> {
  try {
    const base = cfg.embedding.ollama.baseUrl.replace(/\/+$/, "");
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { running: false, models: [] };
    const data = await res.json();
    return { running: true, models: (data?.models ?? []).map((m: { name: string }) => m.name) };
  } catch {
    return { running: false, models: [] };
  }
}

/** Хвост лога установок для UI. */
async function readLogTail(lines = 20): Promise<string | undefined> {
  try {
    const raw = await fsp.readFile(SETUP_LOG(), "utf-8");
    return raw.trim().split(/\r?\n/).slice(-lines).join("\n") || undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Прогресс установки: что сейчас качается (полоса в «Начале»).
// ---------------------------------------------------------------------------

/** Что сейчас скачивается/устанавливается (для полосы прогресса в «Начале»). */
export interface SetupActivity {
  /** К какому блоку относится (id проверки): docker или ollama. */
  id: "docker" | "ollama";
  kind: "model" | "installer";
  /** Процент 0..100 (null = ещё неизвестно). */
  percent: number | null;
  /** Деталь: «1.2 GB / 2.5 GB». */
  detail: string;
  /** Завершено (модель скачалась / установщик запущен). */
  done: boolean;
}

/** Разбор лога `ollama pull`: процент и объёмы текущего слоя. */
export function parseModelPull(log: string): { percent: number | null; detail: string; done: boolean } {
  if (/(success|verifying sha256|writing manifest)/i.test(log)) {
    return { percent: 100, detail: "", done: true };
  }
  const matches = [...log.matchAll(/(\d{1,3})%[^\n]*?([\d.]+\s*[KMG]B)\s*\/\s*([\d.]+\s*[KMG]B)/g)];
  const last = matches[matches.length - 1];
  return last
    ? { percent: Number(last[1]), detail: `${last[2]} / ${last[3]}`, done: false }
    : { percent: null, detail: "", done: false };
}

/** Разбор лога curl: последняя строка прогресса вида « 45 600M 45 270M …». */
export function parseCurlProgress(log: string): {
  percent: number | null;
  detail: string;
  done: boolean;
} {
  const lines = log.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^\s*(\d{1,3})\s+(\S+)\s+(\d{1,3})\s+(\S+)\s+(\d+)\s+(\S+)/);
    if (m) return { percent: Number(m[3]), detail: `${m[4]} / ${m[2]}`, done: Number(m[3]) >= 100 };
  }
  if (/Готово, запускаю установщик|Done, launching the installer/.test(log)) {
    return { percent: 100, detail: "", done: true };
  }
  return { percent: null, detail: "", done: false };
}

/** Прочитать хвост файла (логи могут быть большими). */
async function readTail(file: string, lines = 80): Promise<string> {
  try {
    const raw = await fsp.readFile(file, "utf-8");
    return raw.split(/\r?\n/).slice(-lines).join("\n");
  } catch {
    return "";
  }
}

/** Что сейчас происходит при установке (для полос прогресса по блокам). */
export async function getSetupActivities(): Promise<SetupActivity[]> {
  const out: SetupActivity[] = [];
  // Свежесть: прогресс из давних запусков не показываем.
  const fresh = (file: string): boolean => {
    try {
      return Date.now() - fs.statSync(file).mtimeMs < 30 * 60_000;
    } catch {
      return false;
    }
  };

  // --- Скачивание модели Ollama ---
  const pullLog = path.join(process.cwd(), "data", "ollama-pull.log");
  if (fresh(pullLog)) {
    const parsed = parseModelPull(await readTail(pullLog));
    if (parsed.percent !== null || parsed.done) {
      out.push({ id: "ollama", kind: "model", ...parsed });
    }
  }

  // --- Скачивание установщика: чей прогресс, решает последний «Скачиваю <url>» ---
  if (fresh(SETUP_LOG())) {
    const log = await readTail(SETUP_LOG(), 200);
    const starts = [...log.matchAll(/(?:Скачиваю|Downloading)\s+(\S+)/g)];
    const last = starts[starts.length - 1];
    if (last) {
      const url = last[1].toLowerCase();
      const id: "docker" | "ollama" | null = url.includes("docker")
        ? "docker"
        : url.includes("ollama")
          ? "ollama"
          : null;
      if (id) {
        // Прогресс curl ищем только после начала ЭТОГО скачивания.
        const parsed = parseCurlProgress(log.slice(last.index ?? 0));
        if (parsed.percent !== null || parsed.done) {
          out.push({ id, kind: "installer", ...parsed });
        }
      }
    }
  }

  return out;
}

/** Собрать полный статус окружения. */
export async function getSetupStatus(config?: AppConfig): Promise<SetupStatus> {
  const cfg = config ?? (await loadConfig());
  const checks: SetupCheck[] = [];

  // --- Node.js: на нём работает сама консоль, значит он уже есть ---
  const nodeMajor = Number(process.version.replace(/^v/, "").split(".")[0]);
  checks.push({
    id: "node",
    title: "Node.js 20+",
    level: "critical",
    ok: nodeMajor >= 20,
    detail: t("версия {v}", { v: process.version }),
    hint:
      nodeMajor >= 20
        ? t("Уже есть: на Node.js работает сама консоль и MCP-сервер для opencode.")
        : t("Слишком старый Node.js. Обнови с https://nodejs.org (20 или новее)."),
  });

  // --- Docker ---
  const docker = await checkDocker();
  checks.push({
    id: "docker",
    title: "Docker Desktop",
    level: "critical",
    ok: docker.installed && docker.running,
    detail: docker.installed
      ? docker.running
        ? docker.version ?? t("установлен и запущен")
        : t("установлен, но не запущен")
      : t("не установлен"),
    hint: t("Нужен, чтобы держать Qdrant в контейнере. Установщик откроет свои окна — куда ставить, решаешь ты."),
    action: !docker.installed ? "docker-install" : !docker.running ? "docker-start" : undefined,
  });

  // --- Qdrant ---
  let qdrantOk = false;
  let qdrantDetail = t("нет связи");
  try {
    const qdrant = new QdrantClient(cfg.qdrant.url, cfg.qdrant.apiKey);
    const ping = await qdrant.ping();
    qdrantOk = Boolean(ping);
    qdrantDetail = qdrantOk ? t("отвечает {url} (v{version})", { url: cfg.qdrant.url, version: ping?.version ?? "?" }) : t("не отвечает {url}", { url: cfg.qdrant.url });
  } catch (err) {
    qdrantDetail = t("не отвечает {url}: {error}", { url: cfg.qdrant.url, error: (err as Error).message });
  }
  checks.push({
    id: "qdrant",
    title: t("Qdrant (векторная база)"),
    level: "critical",
    ok: qdrantOk,
    detail: qdrantDetail,
    hint: t("Векторы хранятся тут. Консоль может поднять контейнер qdrant сама."),
    action: qdrantOk ? undefined : "qdrant-start",
  });

  // --- Ollama (необязательно, если пользуешься облачным API) ---
  const ollama = await checkOllama(cfg);
  checks.push({
    id: "ollama",
    title: t("Ollama (локальный эмбеддер)"),
    level: "optional",
    ok: ollama.running,
    detail: ollama.running
      ? t("отвечает, моделей: {n}", { n: ollama.models.length })
      : t("не запущена (необязательно, если есть облачный API-ключ)"),
    hint: t("Нужна только для локальных эмбеддингов. Модель можно выбрать и скачать ниже."),
    action: ollama.running ? undefined : "ollama-install",
  });

  // --- Эмбеддер: настроен ли выбранный провайдер ---
  let embedderOk = false;
  let embedderDetail = "";
  if (cfg.embedding.provider === "ollama") {
    const wanted = cfg.embedding.ollama.model;
    const found = ollama.models.some((m) => m === wanted || m.split(":")[0] === wanted.split(":")[0]);
    embedderOk = ollama.running && found;
    embedderDetail = `Ollama · ${wanted}${found ? t(" (модель есть)") : ollama.running ? t(" (модели нет)") : t(" (Ollama не отвечает)")}`;
  } else if (cfg.embedding.provider === "openai") {
    embedderOk = Boolean(cfg.embedding.openai.apiKey);
    embedderDetail = `API · ${cfg.embedding.openai.model}${embedderOk ? t(" (ключ есть)") : t(" (нет ключа)")}`;
  } else {
    embedderOk = true;
    embedderDetail = t("тестовый провайдер (без смысла в векторах)");
  }
  checks.push({
    id: "embedder",
    title: t("Эмбеддер выбран и готов"),
    level: "critical",
    ok: embedderOk,
    detail: embedderDetail,
    hint: t("Провайдер, модель и ключ настраиваются на вкладке «Эмбеддер»."),
    action: "goto:embeddings",
  });

  // --- Источники ---
  checks.push({
    id: "sources",
    title: t("Добавлены источники"),
    level: "critical",
    ok: cfg.sources.length > 0,
    detail: cfg.sources.length ? t("источников: {n}", { n: cfg.sources.length }) : t("ни одной папки/файла"),
    hint: t("Папки или файлы, которые попадут в базу, добавляются на вкладке «Источники»."),
    action: "goto:sources",
  });

  // --- Индекс ---
  let indexOk = false;
  let indexDetail = t("коллекция не создана");
  if (qdrantOk) {
    try {
      const qdrant = new QdrantClient(cfg.qdrant.url, cfg.qdrant.apiKey);
      const info = await qdrant.collectionInfo(cfg.qdrant.collection);
      indexOk = info.exists && (info.pointsCount ?? 0) > 0;
      indexDetail = info.exists
        ? `«${cfg.qdrant.collection}»: ${info.pointsCount ?? 0} ${t("точек")}`
        : t("коллекции «{name}» нет", { name: cfg.qdrant.collection });
    } catch (err) {
      indexDetail = `${t("ошибка")}: ${(err as Error).message}`;
    }
  }
  checks.push({
    id: "index",
    title: t("База проиндексирована"),
    level: "critical",
    ok: indexOk,
    detail: indexDetail,
    hint: t("Запусти индексацию на вкладке «Индексация» (можно с автообновлением)."),
    action: "goto:indexing",
  });

  // --- MCP-запись в opencode ---
  const mcp = await checkMcp();
  checks.push({
    id: "mcp",
    title: t("MCP-подключение в opencode"),
    level: "critical",
    ok: mcp.configured,
    detail: mcp.detail,
    hint:
      t("Консоль сама впишет сервер raghive в opencode.json (сделает бэкап файла). ") +
      t("После записи opencode можно перезапустить автоматически."),
    action: mcp.configured ? undefined : "mcp-write",
  });

  // --- opencode запущен ---
  const opencodeProcs = await findOpenCodeProcesses();
  checks.push({
    id: "opencode",
    title: t("opencode запущен"),
    level: "critical",
    ok: opencodeProcs.length > 0,
    detail: opencodeProcs.length ? t("процессов: {n}", { n: opencodeProcs.length }) : t("не запущен"),
    hint: t("Это приложение, которое будет спрашивать базу через MCP."),
    action: opencodeProcs.length ? undefined : "opencode-open",
  });

  return {
    checks,
    allCriticalOk: checks.every((c) => c.ok || c.level === "optional"),
    nodeVersion: process.version,
    mcp: { path: mcp.path, configured: mcp.configured },
    logTail: await readLogTail(),
  };
}

// ---------------------------------------------------------------------------
// Действия («сделай за меня»)
// ---------------------------------------------------------------------------

/** Запустить отвязанный powershell, который пишет в лог установки. */
async function startDetached(script: string): Promise<void> {
  const logPath = SETUP_LOG();
  await fsp.mkdir(path.dirname(logPath), { recursive: true });
  const fd = fs.openSync(logPath, "a");
  const child = spawn("powershell.exe", ["-NoProfile", "-Command", script], {
    detached: true,
    stdio: ["ignore", fd, fd],
    windowsHide: true,
  });
  child.unref();
}

/** Скачать установщик и открыть его окна пользователю. */
async function downloadAndOpen(url: string, fileName: string): Promise<string> {
  const dir = path.join(os.tmpdir(), "raghive-setup");
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, fileName);
  const quotedFile = file.replace(/'/g, "''");
  const quotedUrl = url.replace(/'/g, "''");
  // curl.exe (есть в Windows 10+) пишет прогресс в лог — его читает полоса
  // прогресса во вкладке «Начало» (getSetupActivity).
  await startDetached(
    `Write-Output "${t("Скачиваю")} ${url} ..."; ` +
      `& curl.exe -L --fail -o '${quotedFile}' '${quotedUrl}'; ` +
      `if ($LASTEXITCODE -eq 0) { Write-Output "${t("Готово, запускаю установщик:")} ${quotedFile}"; Start-Process '${quotedFile}' } ` +
      `else { Write-Output "curl exit code: $LASTEXITCODE" }`,
  );
  return t("Скачиваю установщик в фоне и открою его окна. Прогресс и ошибки: {log}", { log: SETUP_LOG() });
}

/** Запустить Docker Desktop (если установлен). */
async function startDockerDesktop(): Promise<string> {
  const candidates = [
    "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe",
    path.join(process.env.LOCALAPPDATA ?? "", "Docker", "Docker Desktop.exe"),
  ];
  const exe = candidates.find((c) => fs.existsSync(c));
  if (!exe) throw new Error(t("Docker Desktop не найден — сначала установи его"));
  spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
  return "Docker Desktop запускается… подожди минуту и нажми «Обновить проверки».";
}

/** Поднять контейнер qdrant (start, а если его нет — создать). */
async function ensureQdrantContainer(): Promise<string> {
  try {
    await run("docker.exe", ["info"], { timeout: 20_000, windowsHide: true });
  } catch {
    throw new Error(t("Docker не запущен — сначала запусти Docker Desktop"));
  }
  const { stdout } = await run(
    "docker.exe",
    ["ps", "-a", "--filter", "name=qdrant", "--format", "{{.Names}}"],
    { windowsHide: true },
  );
  if (stdout.split(/\r?\n/).includes("qdrant")) {
    await run("docker.exe", ["start", "qdrant"], { windowsHide: true });
    return t("Контейнер qdrant запущен.");
  }
  await run(
    "docker.exe",
    ["run", "-d", "--name", "qdrant", "-p", "6333:6333", "-v", "qdrant_data:/qdrant/storage", "qdrant/qdrant"],
    { windowsHide: true, timeout: 180_000 },
  );
  return t("Контейнер qdrant создан и запущен (порт 6333, том qdrant_data).");
}

/** Найти ollama.exe: стандартная папка установки, иначе надеемся на PATH. */
function findOllamaExe(): string {
  const candidate = path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Ollama", "ollama.exe");
  return fs.existsSync(candidate) ? candidate : "ollama";
}

/** Скачать модель Ollama в фоне (логи в data/ollama-pull.log). */
async function pullOllamaModel(model: string): Promise<string> {
  // Разрешаем и свои модели: имя должно быть безопасным (без кавычек и пробелов).
  if (!/^[A-Za-z0-9._:\/-]{1,128}$/.test(model)) {
    throw new Error(t("Недопустимое имя модели"));
  }
  const exe = findOllamaExe();
  const logPath = path.join(process.cwd(), "data", "ollama-pull.log");
  await fsp.mkdir(path.dirname(logPath), { recursive: true });
  const fd = fs.openSync(logPath, "w");
  const child = spawn(exe, ["pull", model], {
    detached: true,
    stdio: ["ignore", fd, fd],
    windowsHide: true,
  });
  child.unref();
  return t("Скачивание {model} пошло в фоне. Прогресс: {log}. Когда закончится, модель появится в проверке выше.", { model, log: logPath });
}

/** Записать MCP-сервер в opencode.json (с бэкапом) и при желании перезапустить opencode. */
export async function writeMcpConfig(options: {
  configPath?: string;
  restart?: boolean;
}): Promise<{ path: string; restarted: boolean; message: string }> {
  const configPath = options.configPath?.trim() || (await findOpencodeConfigPath());
  if (!configPath) throw new Error(t("opencode.json не найден — укажи путь к нему вручную"));

  let raw = "";
  try {
    raw = await fsp.readFile(configPath, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }

  const entry = { type: "local", command: mcpCommand(), enabled: true };
  const isJsonc = configPath.toLowerCase().endsWith(".jsonc");
  let updated: string;

  if (isJsonc) {
    // JSONC правим точечно: комментарии и остальной файл не трогаем.
    updated = upsertMcpServerJsonc(raw || "{}", entry);
    JSON.parse(stripJsonc(updated)); // валидация ДО записи
  } else {
    let parsed: Record<string, unknown> = {};
    if (raw.trim()) {
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new Error(`Не удалось прочитать ${configPath}: ${(err as Error).message}`);
      }
    }
    updated = JSON.stringify(withMcpServer(parsed, mcpCommand()), null, 2);
  }

  await fsp.mkdir(path.dirname(configPath), { recursive: true });
  // Бэкап перед изменением: конфиг opencode важный.
  try {
    await fsp.copyFile(configPath, `${configPath}.bak`);
  } catch {
    // файла ещё не было — бэкапить нечего
  }
  await fsp.writeFile(configPath, updated, "utf-8");

  let restarted = false;
  if (options.restart !== false) {
    const procs = await findOpenCodeProcesses();
    if (procs.length) {
      const closed = await closeOpenCode(procs);
      if (!closed.failed.length) {
        const exePaths = [...new Set(procs.map((p) => p.path).filter((p): p is string => Boolean(p)))];
        await launchOpenCode(exePaths);
        restarted = true;
      }
    }
  }

  return {
    path: configPath,
    restarted,
    message: `${t("MCP-сервер записан в {path}", { path: configPath })}${restarted ? t(", opencode перезапущен") : ""}.`,
  };
}

/** Открыть opencode, если он установлен, но не запущен. */
async function openOpencode(): Promise<string> {
  if ((await findOpenCodeProcesses()).length) return t("opencode уже запущен");
  const exe = path.join(
    process.env.LOCALAPPDATA ?? "",
    "Programs",
    "ai.opencode.desktop",
    "OpenCode.exe",
  );
  const { opened } = await launchOpenCode([exe]);
  if (!opened.length) throw new Error(t("OpenCode.exe не найден — установи opencode"));
  return t("opencode запущен.");
}

/** Выполнить действие из UI. Возвращает { message }. */
export async function runSetupAction(body: {
  action?: string;
  model?: string;
  configPath?: string;
  restart?: boolean;
}): Promise<{ message: string }> {
  switch (body.action) {
    case "docker-install":
      return { message: await downloadAndOpen(DOCKER_URL, "DockerDesktopInstaller.exe") };
    case "docker-start":
      return { message: await startDockerDesktop() };
    case "qdrant-start":
      return { message: await ensureQdrantContainer() };
    case "ollama-install":
      return { message: await downloadAndOpen(OLLAMA_URL, "OllamaSetup.exe") };
    case "ollama-pull":
      return { message: await pullOllamaModel(String(body.model ?? "")) };
    case "mcp-write": {
      const result = await writeMcpConfig({ configPath: body.configPath, restart: body.restart });
      return { message: result.message };
    }
    case "opencode-open":
      return { message: await openOpencode() };
    default:
      throw new Error(t("Неизвестное действие: {action}", { action: body.action ?? "" }));
  }
}
