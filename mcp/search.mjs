#!/usr/bin/env node
// =============================================================================
// mcp/search.mjs — MCP-сервер: подключает твою базу RAG к opencode.
//
// КАК ЭТО РАБОТАЕТ:
//   opencode запускает этот скрипт как дочерний процесс (stdio-транспорт)
//   и общается с ним по протоколу MCP. Скрипт при каждом вызове инструмента
//   обращается к HTTP-API RAGHive (той самой веб-морде) и возвращает
//   результат агенту. Поэтому ВАЖНО: веб-приложение должно быть запущено
//   (`npm start`), иначе инструменты будут возвращать ошибку связи.
//
// КАК ПОДКЛЮЧИТЬ К OPENCODE (в opencode.json):
//   {
//     "$schema": "https://opencode.ai/config.json",
//     "mcp": {
//       "servers": {
//         "raghive": {
//           "type": "local",
//           "command": ["node", "C:\\raghive\\mcp\\search.mjs"],
//           "enabled": true
//         }
//       }
//     }
//   }
//   (путь подставь свой; если opencode старый и просит ключ "mcp" без
//    "servers" — попробуй вариант из README, раздел «Подключение opencode»)
//
// ПЕРЕМЕННЫЕ ОКРУЖЕНИЯ:
//   RAGHIVE_URL — адрес веб-приложения (по умолчанию http://127.0.0.1:3000).
//   Старые имена OPENRAG_URL и RAG_CONSOLE_URL тоже поддерживаются.
// =============================================================================

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE_URL = (process.env.RAGHIVE_URL ?? process.env.OPENRAG_URL ?? process.env.RAG_CONSOLE_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");

/** HTTP-запрос к RAGHive с понятной ошибкой вместо молчаливого зависания. */
async function callApi(path) {
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new Error(
      `RAGHive не отвечает на ${BASE_URL}. Запусти веб-приложение: npm start (${err.message})`,
    );
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const server = new McpServer({
  name: "raghive",
  version: "1.0.0",
});

// ---------------------------------------------------------------------------
// Бюджет кусков на один вопрос пользователя.
// Агент может вызвать поиск несколько раз подряд в рамках одного ответа.
// Чтобы за ответ не набиралось больше, чем настроено в RAGHive, серия
// вызовов делит ОДИН бюджет: он сбрасывается после 90 секунд тишины
// (следующий вопрос). Лимит каждого вызова тоже не выше настроенного.
// ---------------------------------------------------------------------------
const BUDGET_WINDOW_MS = 90_000;
let budget = { left: Number.POSITIVE_INFINITY, resetAt: 0 };

/** Сколько кусков можно запросить сейчас. */
async function takeBudget(requestedLimit) {
  const now = Date.now();
  if (now >= budget.resetAt) {
    let configured = 10;
    try {
      const config = await callApi("/api/config");
      configured = Number(config?.retrieval?.limit) || 10;
    } catch {
      // Если конфиг недоступен, сервер сам ограничит лимит запроса.
    }
    budget = { left: configured, resetAt: now + BUDGET_WINDOW_MS };
  }
  budget.resetAt = now + BUDGET_WINDOW_MS; // скользящее окно
  const allowed = Math.max(0, Math.floor(Math.min(requestedLimit ?? budget.left, budget.left)));
  return { allowed, left: Math.floor(budget.left) };
}

// ---------------------------------------------------------------------------
// Инструмент 1: rag_search — семантический поиск по базе.
// Агент вызывает его, когда ему нужен контекст из твоих файлов.
// ---------------------------------------------------------------------------
server.tool(
  "rag_search",
  "Семантический поиск по личной базе знаний (Qdrant RAG). Ищи здесь, когда вопрос касается содержимого проиндексированных папок: лора, персонажи, факты, документы. Один вызов на вопрос: повторные вызовы подряд делят общий бюджет кусков, настроенный в RAGHive.",
  {
    query: z.string().describe("Поисковый запрос на естественном языке"),
    limit: z.number().int().min(1).max(25).optional().describe("Сколько кусков вернуть (не больше настроенного в RAGHive; по умолчанию - настройка)"),
    source: z.string().optional().describe("Фильтр: искать только в файлах источника, чей путь содержит эту подстроку"),
  },
  async ({ query, limit, source }) => {
    // Бюджет серии: несколько вызовов подряд не наберут больше настроенного.
    const b = await takeBudget(limit);
    if (b.allowed <= 0) {
      return {
        content: [
          {
            type: "text",
            text: "Бюджет RAG на этот вопрос исчерпан (было несколько поисков подряд). Сформулируй один точный запрос или дождись следующего вопроса пользователя.",
          },
        ],
      };
    }

    const params = new URLSearchParams({ q: query, limit: String(b.allowed) });
    if (source) params.set("source", source);
    const data = await callApi(`/api/search?${params.toString()}`);
    // Потраченное списываем с бюджета серии.
    budget.left = Math.max(0, budget.left - data.results.length);
    const note = `\n\n[бюджет RAG: вернулось ${data.results.length}, осталось ${Math.floor(budget.left)} до следующего вопроса]`;

    if (!data.results.length) {
      // Показываем веса: агенту полезно понимать, что база ответила, но не прошла порог.
      const details =
        typeof data.maxScore === "number"
          ? ` Лучший вес ${data.maxScore.toFixed(3)}, отсечка ${Number(data.cutoff ?? 0).toFixed(3)}.`
          : "";
      return {
        content: [
          {
            type: "text",
            text: `По запросу «${query}» ничего не найдено.${details} Попробуй переформулировать или проверь настройки выдачи в RAGHive.${note}`,
          },
        ],
      };
    }

    // Формат ответа: агенту удобнее markdown с путями и score.
    const text = data.results
      .map((r, i) => {
        const head = `### ${i + 1}. ${r.relPath} (кусок ${r.chunkIndex}, score ${r.score.toFixed(3)})`;
        return `${head}\n\`\`\`\n${r.text}\n\`\`\``;
      })
      .join("\n\n");
    return { content: [{ type: "text", text: text + note }] };
  },
);

// ---------------------------------------------------------------------------
// Инструмент 2: rag_status — здоровье базы, чтобы агент мог сам диагностировать.
// ---------------------------------------------------------------------------
server.tool(
  "rag_status",
  "Статус базы RAG: жив ли Qdrant, сколько точек, под какую модель.",
  {},
  async () => {
    const health = await callApi("/api/health");
    const lines = [
      `Qdrant: ${health.qdrant.ok ? `ok (${health.qdrant.version})` : "НЕДОСТУПЕН"}`,
      `Эмбеддер: ${health.embedding.provider}${health.embedding.ok ? "" : ` — ${health.embedding.error ?? "ошибка"}`}`,
      health.collection.exists
        ? `Коллекция: ${health.collection.pointsCount ?? 0} точек, dim=${health.collection.dim}`
        : "Коллекция не создана — запусти индексацию в RAGHive.",
    ];
    return { content: [{ type: "text", text: lines.join("\n") }] };
  },
);

// Запуск stdio-транспорта: дальше с нами общается opencode.
const transport = new StdioServerTransport();
await server.connect(transport);
