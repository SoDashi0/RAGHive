<h1 align="center">
  <img src="image/RAGHive-logo.png" alt="RAGHive logo" width="80" align="absmiddle" />
  RAGHive
</h1>

<p align="center">
  <b>English</b> · <a href="#русский">Русский</a>
</p>

A local web console for your personal RAG base: **pick folders and individual files → chunk → embed → Qdrant → search → opencode via MCP**. Runs entirely on your machine; you can plug in a cloud embedder if you want.

**IMPORTANT: RAGHive works ONLY with opencode** (connected via MCP). Other agents, clients and programs are not supported yet.

![RAGHive start screen](image/eng_start.png)

---

## Compatibility

- **The only supported agent is opencode** (through the MCP bridge `mcp/search.mjs`).
- Other clients and agents are **not supported**: they would need a separate integration.
- **Two things are required to work:** the RAGHive web app running (the project runs on Node.js 20+) and opencode installed and connected to it via MCP.
- The full list of dependencies for a clean machine (Node.js, Docker/Qdrant, Ollama or an API key) is in "Requirements and launch".
- Collection access restrictions for AI also apply to opencode only.

---

## What it is and why

**RAG** (Retrieval-Augmented Generation) is a way to give a language model your documents without retraining it or overloading its context window. Every answer is built like this:

1. documents are split into chunks;
2. each chunk becomes a vector of numbers (an embedding) — its meaning fingerprint;
3. vectors are stored in a vector database (Qdrant here);
4. the question is embedded too, and the database finds the most similar chunks;
5. the found chunks are inserted into the model's context, and it answers "from your files".

RAGHive does everything except the last step: indexing, storage, search and retrieval. Your agent (opencode) runs the model, and the console supplies it with the right chunks over MCP.

**Why a console and not scripts:**

- everything is visible: Qdrant, embedder, collection and last indexing on one screen;
- indexing is incremental: one file changed — only it is recomputed;
- settings are changed with the mouse, no code edits;
- the same settings apply to the web UI and to the opencode MCP tool: what you see when searching is what the model gets.

---

## Who it is for

- Anyone with a big folder of notes, documentation, text, a knowledge base or code who wants an AI agent to actually use it.
- Anyone who values privacy: everything is local, keys stay on disk, nothing leaves the machine (unless you chose a cloud embedder or a cloud LLM for the opencode agent yourself).
- Anyone who wants to see and tune every step.

**Not for you** if you need a multi-user cloud service, huge data volumes, or OCR of scans out of the box — this is a local tool for one person on one machine.

---

## How it works

```
┌──────────────────────────────────────────────────────────────────┐
│                    Web UI (Next.js)                              │
└──────────────┬───────────────────────────────────────────────────┘
               │ fetch /api/*
┌──────────────▼───────────────────────────────────────────────────┐
│  Next.js API routes (one process, port 3000)                      │
│  /api/config  /api/fs  /api/health  /api/index*  /api/search ... │
└───────┬──────────────┬────────────────────┬──────────────────────┘
        │              │                    │
┌───────▼──────┐ ┌─────▼─────┐   ┌──────────▼──────────┐
│ Embedder     │ │ Manifest  │   │ Qdrant (docker)     │
│ local server │ │ data/     │   │ collection of points│
│ or API       │ │ manifest  │   │ :6333               │
└──────────────┘ └───────────┘   └──────────▲──────────┘
                                            │ HTTP
                              ┌─────────────┴──────────────┐
                              │ mcp/search.mjs (stdio MCP) │
                              │ rag_search · rag_status    │
                              └─────────────┬──────────────┘
                                            │
                                     opencode (agent)
```

Key decisions:

- **One process owns Qdrant** — the web app. Hence no writer-lock war and no "database is busy" errors.
- **Incremental indexing via a manifest** (`data/manifest.json`): sha256 of each file; unchanged — skip; changed — the file's old points are deleted and new ones uploaded; gone from disk — removed from the base. "Full rebuild" is a deliberate red button.
- **Stable ids**: `sha256("path|index|preview")` turned into a UUID. Moving a source folder does not break the base.
- **One embedder interface**: local server (Ollama / vLLM / LM Studio), cloud API (any OpenAI-compatible) or test.
- **MCP is a thin bridge**: opencode talks to the web app over HTTP.

---

## Requirements and launch

**Programs:**

| What | Needed | Why |
|---|---|---|
| Node.js | **20+** (22 LTS recommended) | the web app and the MCP script |
| Qdrant | Docker container (or any Qdrant server) | vector storage |
| Docker Desktop | if Qdrant runs in a container | starting Qdrant |
| Embedder | local **or** a cloud API key | turning texts into vectors |
| opencode | installed | the only agent that queries the base via MCP |
| git | only for the "Update" button | not needed to run |
| Internet | for `npm install` and the first model downloads | |

**Hardware (for embeddings):**

| Hardware | Minimum | Recommended |
|---|---|---|
| RAM | 8 GB | 16 GB or more |
| VRAM (GPU) | not required — works on CPU too | 4–6 GB |
| Disk | ~2 GB | 5–10 GB (models + base) |

Notes: light models (`nomic-embed-text`, ~275 MB) fit in 8 GB RAM; heavier ones like `qwen3-embedding:4b` are more comfortable at 16 GB RAM and on a GPU. Everything also works on CPU, indexing is just slower. If the embedder is in the cloud, local hardware barely matters.

```bash
npm install
npm run dev      # http://localhost:3000
```

On Windows the easiest way is **`start.bat`**: it checks the environment, starts Qdrant/Ollama (where it can), launches the server and opens the browser.

The first run is best done from the **Start** tab — it checks the environment and offers "do it for me" buttons.

---

## Interface: menu and common elements

On the left is the icon menu. It collapses when you click the hive logo (only icons remain); at the bottom of the menu are the dark/light theme switch and the version badge with the update button.

On every tab the **log** (the server's work journal) is visible on the right with filters. The log width and the gaps between menu, content and window edge are dragged by handles — the layout is remembered.

![RAGHive menu](image/eng_menu.png)

---

## Tabs

### Start

**What:** environment check and setup from scratch. On launch the console checks everything and opens this tab if something critical is missing.

**What it shows:** check blocks for Node.js, Docker Desktop, Qdrant, Ollama, embedder, sources, index, MCP connection, opencode. Colors: green with a check — ready, red — critical, yellow — optional.

**How it works:** where possible there is a "do it for me" button: the console starts the Qdrant container, downloads Docker Desktop/Ollama installers (their windows are shown by the installer itself), downloads Ollama models (including any model by name), writes the MCP server into the opencode config with a backup and restarts opencode if you want. Downloads have a progress bar.

**Why:** instead of hunting for what is missing, go through every step in one place.

![Start tab](image/eng_start.png)

### Overview

**What:** the base state on one screen.

**What it shows:**
- clickable badges **Qdrant / embedder / collection / opencode** (the first three jump to the right tab, opencode is launched or brought to the front);
- key numbers: points in the collection, vector dimension, model "fingerprint";
- a warning if the current embedder differs from the fingerprint;
- the last indexing summary;
- the **Database** card: sources, active collection, files in the last run, a button to the Qdrant web panel;
- the **Collections** card: AI access (opencode only) via toggles and deletion of "our" collections;
- **keyboard shortcuts** setup.

**Why:** to see whether everything is fine without visiting every tab.

![Overview tab](image/eng_obzor.png)

### Sources

**What:** the list of what is indexed. A source can be a **folder** (walked recursively with filters) or **one specific file** (indexed entirely).

**How it works:**
- the path is picked with the regular Windows Explorer dialog ("+ Add folder" / "+ Add file");
- for a folder you configure extensions (`.txt, .md, .pdf`…) and excluded name prefixes;
- "Count files" shows in advance how many files and megabytes will really reach the base.

#### Auto-indexing

This is exactly why file and folder paths are needed: from them the console knows **what to watch** and **what to reindex**. When files in the sources change, the base updates itself — using the settings that are in the app **right now**.

Two **mutually exclusive** modes (enabling one disables the other):

- **On file changes** — the server watcher (`fs.watch`) follows the sources. Changes queue up; after a pause (debounce, 3 seconds by default, configurable) incremental indexing starts. A bulk edit of a hundred files gives one run, not a hundred. If indexing is already running, the run is deferred, not lost.
- **On a schedule** — a run every N minutes/hours/days regardless of changes. Useful for network drives or when filesystem events may be missed.

Things worth knowing:

- **Only changed files are recomputed.** The indexer compares each file's sha256 with the manifest: changed — the file's old chunks are deleted and new ones uploaded; unchanged — skipped; gone from disk — removed from the base.
- **Current settings apply**: source extensions and exclusions, chunking mode, chunk size and overlap, embedding model. Change a setting and the next reindex uses it.
- The modes run on the server while the app runs, even with the tab closed in the browser. The pause and status (change queue, next/last run) are shown in the block.

**Why:** without sources there is nothing to index; auto-indexing keeps the base up to date as files change.

![Sources tab](image/eng_istochniki.png)

### Embedder

**What:** how vectors are computed.

**Options:**
- **Local server** — any OpenAI-compatible server (Ollama, vLLM, LM Studio, llama.cpp).
- **Cloud API** — any OpenAI-compatible service: OpenAI, Voyage, Jina, etc. (Base URL + model + key; the key is stored in `data/config.json` and hidden in the UI).
- **Test** — pipeline check without network (meaningless vectors).

There is also a **Models** button (fetch the server's model list for easy picking), **saved connections** ("server + model" presets under labels) and a **Test** button (a probe request shows dimension and latency).

**Why:** the embedding model defines the meaning of search; it can be changed for your tasks.

![Embedder tab](image/eng_embedder.png)

### Indexing

**What:** running indexing and everything around it.

**What is there:**
- **Index** — an incremental run (only changed files);
- **Full rebuild** — the red button: delete vectors and manifest, upload again (with an option to delete the OpenCodeRAG cache too). Why everything is deleted before a rebuild: old points may have been computed by another embedding model or with other chunking, and their dimension and meaning are incompatible with the new ones — mixing them makes search return garbage. The manifest is reset as well so no records of non-existent ids remain. It is also the only reliable way to apply new chunking/model settings to files that did not change: normal indexing skips them by hash;
- a check for a running opencode before a manual run (close and continue / keep open);
- live progress and a stop button;
- the final report;
- **Chunking**: chunk size and overlap in tokens, "window" or "by paragraphs" mode (word minimum, huge-paragraph limit, overlap);
- **indexing history** with filters and retention limits;
- **chunk export/import buttons** (⤓ / ⤒).

![Indexing tab](image/eng_ind.png)

### Search

**What:** a search sandbox — the same `/api/search` that MCP uses in opencode.

**What is there:**
- a query, a collection picker (grey summary: points, dim, for the current collection also source folders);
- after searching: **top weight for the query**, **cutoff** and how many chunks were dropped;
- results as **tiles** in a scrolling block: weight, file, preview; a click opens the chunk in full, the folder icon opens the file in Explorer;
- **Retrieval settings**: max chunks, minimum weight, smart cutoff (share and gap from the best);
- **Hybrid search**: off / A (fast) / B (better) and the "meaning ↔ words" balance.

#### Smart cutoff

Every found chunk has a **score** — cosine similarity between the query vector and the chunk vector (usually 0 to 1). The higher, the closer in meaning. Without limits the whole top-k goes to the model, including obvious junk.

Two limiting tools:

1. **Minimum chunk weight** (`minScore`, 0–1, 0.3 by default) — an absolute threshold: a chunk below it is never included.
2. **Smart cutoff** (toggle) — limits relative to the *best* result of this query:
   - **at least a share of the best** (`relativeRatio`, 70% by default) — drops chunks weaker than 70% of the best;
   - **no further than a gap from the best** (`absoluteGap`) — drops chunks lagging behind the best by more than the given amount.

Effective cutoff = the strictest of all limits:

```
cutoff = max( minScore, top * relativeRatio, top - absoluteGap )
```

Example: best weight 0.80, threshold 0.3, share 0.7, gap 0.1 → `max(0.3, 0.56, 0.70) = 0.70`: only chunks ≥ 0.70 pass.

Why: the absolute threshold depends on the embedding model (junk scores 0.5 for one model, a perfect answer 0.25 for another), while the relative cutoff adapts to each query automatically. A good start: threshold 0.3, share 0.6–0.8, gap 0.05–0.15. Watch the "top weight for the query" and the tiles to tune it for your model.

#### Hybrid search (in detail)

Plain search goes by vectors only: it understands paraphrases but may miss an exact name or a rare term. Hybrid also computes word similarity (BM25) and blends both weights:

- **A · Fast** — re-ranks already found chunks by exact words; changes nothing in the base;
- **B · Better** — plus full-text search across the whole collection (a Qdrant text index is created once); slower, but finds exact words even when semantic search did not surface them;
- **"meaning ↔ words" balance** sets the proportion (100% = vectors only, 0% = words only).

Each tile in hybrid mode shows two weights: meaning and words. Chunks found via B outside the semantic results also appear (meaning weight = 0).

**Why:** to verify the base really answers questions and to tune the retrieval quality that opencode will see too.

![Search tab](image/eng_search.png)

### Settings

**What:** interface language, settings backup, Qdrant, cache cleanup and the danger zone.

**What is there:**
- **Interface language** (Russian/English/Chinese);
- **Settings backup**: a copy of `data/config.json` to a file on demand and auto-backup on a schedule (hours/days, your folder);
- **Qdrant**: URL, collection name, API key;
- **OpenCodeRAG cache cleanup**: enable/disable and a folder list;
- **Danger zone**: "Recreate collection" (old vectors are deleted, the manifest is reset).

**Why:** rare but important settings in one place.

![Settings tab](image/eng_settings.png)

---

## Connecting opencode (MCP)

**opencode is the only supported harness.** RAGHive connects to it as an MCP server; other clients are not supported yet.

The web app must be running. In `opencode.json` (or `opencode.jsonc`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "raghive": {
        "type": "local",
        "command": ["node", "C:\\tools\\raghive\\mcp\\search.mjs"],
        "enabled": true
      }
    }
  }
}
```

Use your own path and restart opencode. The agent gets the tools:

- **`rag_search`** — semantic (and hybrid) search over the base;
- **`rag_status`** — base state.

The bridge shares a chunk budget between repeated calls: how many chunks the agent may get for one of your questions is set in Search and cannot be exceeded.

---

## Data and privacy

Everything lives in `data/` next to the project: `config.json` (settings, including keys), `manifest.json` (what is indexed), `collection-meta.json`, `history.json`, `collections.json`. This folder is never committed to git.

---

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | web UI in development mode |
| `npm run build` | production build |
| `npm start` | run the built app |
| `npm run mcp` | run the MCP server manually |
| `npm run typecheck` | type check |
| `npm test` | tests (vitest) |

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Qdrant badge red | `docker start qdrant`; check the URL in Settings |
| "Model not found" | `ollama pull qwen3-embedding:4b`; is Ollama running? |
| "Collection created for dim=X but the embedder gives dim=Y" | the model changed: Settings → "Recreate collection" → "Full rebuild" |
| Search finds nothing but the top weight is high | raise the threshold/share in Retrieval settings |
| `.pdf` almost empty | a scan without a text layer — no OCR in the project |
| opencode does not see the tools | is the web app running? is the path in `command` correct? `node -v` ≥ 20? |

---

## Limitations

- localhost only, no auth — a personal tool on one machine.
- One Qdrant collection at a time.
- Hybrid search exists (A and B), no reranker yet.
- PDF is read only when it has a text layer.

---

## License

**PolyForm Noncommercial 1.0.0** ([text](LICENSE)): you may read, modify and use the code for noncommercial purposes. Commercial use needs a separate license from the author — see [COMMERCIAL.md](COMMERCIAL.md).

---

## Русский

<p align="center">
  <a href="#raghive">English</a> · <b>Русский</b>
</p>

**Локальная веб-консоль для личной RAG-базы:** выбор папок и отдельных файлов → нарезка → эмбеддинги → Qdrant → поиск → opencode через MCP. Работает целиком на вашей машине; при желании можно подключить облачный эмбеддер.

**ВАЖНО: RAGHive работает ТОЛЬКО с opencode** (подключается через MCP). Другие агенты, клиенты и программы пока не поддерживаются.

![Экран запуска RAGHive](image/rus_start.png)

---

### Совместимость

- **Единственный поддерживаемый агент — opencode** (через MCP-мост `mcp/search.mjs`).
- Другие клиенты и агенты **не поддерживаются**: для них нужна отдельная интеграция.
- **Для работы нужны две вещи:** запущенное веб-приложение RAGHive (проект работает на Node.js 20+) и установленный opencode, подключённый к нему через MCP.
- Полный список зависимостей для чистой машины (Node.js, Docker/Qdrant, Ollama или API-ключ) — в разделе «Требования и запуск».
- Ограничение доступа к коллекциям для ИИ тоже действует только на opencode.

---

### Что это и зачем

**RAG** (Retrieval-Augmented Generation) — способ дать языковой модели ваши документы, не переучивая её и не перегружая контекстное окно. Каждый ответ строится так:

1. документы режутся на куски (chunks);
2. каждый кусок превращается в вектор чисел (embedding) — его смысловой отпечаток;
3. векторы складываются в векторную базу (здесь — Qdrant);
4. на вопрос считается вектор запроса, и база находит самые похожие куски;
5. найденные куски вставляются в контекст модели, и она отвечает «по вашим файлам».

RAGHive берёт на себя всё, кроме последнего шага: индексацию, хранение, поиск и выдачу. Модель запускает ваш агент (opencode), а консоль поставляет ему нужные куски через MCP.

**Зачем консоль, а не скрипты:**

- всё видно: Qdrant, эмбеддер, коллекция и последняя индексация — на одном экране;
- индексация инкрементальная: изменился один файл — пересчитывается только он;
- настройки меняются мышкой, без правки кода;
- одни и те же настройки действуют в веб-интерфейсе и в MCP-инструменте opencode: что вы видите при поиске, то и получит модель.

---

### Кому подойдёт

- Тем, у кого есть большая папка заметок, документации, текст, базы знаний или кода, и кто хочет, чтобы ИИ-агент реально ими пользовался.
- Тем, кто ценит приватность: всё локально, ключи лежат на диске, наружу ничего не уходит (кроме случаев, когда вы сами выбрали облачный эмбеддер и LLM для opencode агента).
- Тем, кто хочет видеть и настраивать каждый шаг.

**Не подойдёт**, если нужен многопользовательский облачный сервис, работа с гигантскими объёмами данных или OCR сканов «из коробки» — это локальный инструмент для одного человека на одной машине.

---

### Как устроено

```
┌──────────────────────────────────────────────────────────────────┐
│                    Веб-интерфейс (Next.js UI)                    │
└──────────────┬───────────────────────────────────────────��───────┘
               │ fetch /api/*
┌──────────────▼───────────────────────────────────────────────────┐
│  Next.js API-роуты (один процесс, порт 3000)                      │
│  /api/config  /api/fs  /api/health  /api/index*  /api/search ... │
└───────┬──────────────┬────────────────────┬──────────────────────┘
        │              │                    │
┌───────▼──────┐ ┌─────▼─────┐   ┌──────────▼──────────┐
│ Эмбеддер     │ │ Манифест  │   │ Qdrant (docker)     │
│ локальный    │ │ data/     │   │ коллекция точек     │
│ сервер / API │ │ manifest  │   │ :6333               │
└──────────────┘ └───────────┘   └──────────▲──────────┘
                                            │ HTTP
                              ┌─────────────┴──────────────┐
                              │ mcp/search.mjs (stdio MCP) │
                              │ rag_search · rag_status    │
                              └─────────────┬──────────────┘
                                            │
                                     opencode (агент)
```

Ключевые решения:

- **Один процесс владеет Qdrant** — веб-приложение. Отсюда нет войны за writer-лок и ошибок «база занята».
- **Инкрементальная индексация по манифесту** (`data/manifest.json`): sha256 каждого файла; не изменился — пропускаем; изменился — старые точки файла удаляются и заливаются новые; исчез с диска — удаляется из базы. «Полная пересборка» — осознанная красная кнопка.
- **Стабильные id**: `sha256("путь|индекс|превью")` превращается в UUID. Перенос папки-источника не ломает базу.
- **Один интерфейс эмбеддера**: локальный сервер (Ollama / vLLM / LM Studio), облачный API (любой OpenAI-совместимый) или тестовый.
- **MCP — тонкий мост**: opencode общается с веб-приложением по HTTP.

---

### Требования и запуск

**Программы:**

| Что | Нужно | Зачем |
|---|---|---|
| Node.js | **20+** (рекомендуется 22 LTS) | веб-приложение и MCP-скрипт |
| Qdrant | контейнер Docker (или любой сервер Qdrant) | хранилище векторов |
| Docker Desktop | если Qdrant через контейнер | запуск Qdrant |
| Эмбеддер | локально **или** облачный API-ключ | превращать тексты в векторы |
| opencode | установлен | единственный агент, который спрашивает базу через MCP |
| git | только для кнопки «Обновиться» | для запуска не нужен |
| Интернет | для `npm install` и первой загрузки моделей | |

**Железо (для эмбеддингов):**

| Железо | Минимум | Рекомендуется |
|---|---|---|
| ОЗУ | 8 ГБ | 16 ГБ и больше |
| Видеопамять (GPU) | не требуется — работает и на CPU | 4–6 ГБ |
| Диск | ~2 ГБ | 5–10 ГБ (модели + база) |

Пояснения: лёгкие модели (`nomic-embed-text`, ~275 МБ) помещаются и в 8 ГБ ОЗУ; `qwen3-embedding:4b` и подобные, тяжелее — ей комфортнее при 16 ГБ ОЗУ и GPU. На CPU всё тоже работает, просто индексация медленнее. Если эмбеддер облачный, локальное железо почти не важно.

```bash
npm install
npm run dev      # http://localhost:3000
```

На Windows проще всего запустить **`start.bat`**: он проверит окружение, поднимет Qdrant/Ollama (где сможет), запустит сервер и откроет браузер.

Первый запуск удобно делать через вкладку **«Начало»** — она проверит окружение и предложит кнопки «сделай за меня».

---

### Интерфейс: меню и общие элементы

Слева — меню с иконками. Его можно свернуть кликом по логотипу-соте (останутся иконки), внизу меню — переключатель тёмной/светлой темы и плашка версии с кнопкой обновления приложения.

Справа на всех вкладках виден **лог** (журнал работы сервера) с фильтрами. Ширину лога и отступы между меню, контентом и краем окна можно менять перетаскиванием за ручки — раскладка запоминается.

![Меню RAGHive](image/rus_menu.png)

---

### Вкладки

#### Начало

**Что:** проверка окружения и настройка с нуля. При запуске консоль сама проверяет всё нужное и, если что-то критичное не готово, открывает эту вкладку.

**Что показывает:** блоки-проверки Node.js, Docker Desktop, Qdrant, Ollama, эмбеддер, источники, индекс, MCP-подключение, opencode. Цвета: зелёный с галочкой — готово, красный — критично, жёлтый — необязательно.

**Как работает:** там, где возможно, есть кнопка «сделай за меня»: консоль поднимает контейнер Qdrant, скачивает установщики Docker Desktop/Ollama (их окна покажет сам установщик), скачивает модели Ollama (включая произвольную по имени), вписывает MCP-сервер в конфиг opencode с бэкапом и при желании перезапускает opencode. У скачиваний есть полоса прогресса.

**Зачем:** не искать, чего не хватает, а пройти все шаги в одном месте.

![Вкладка «Начало»](image/rus_start.png)

#### Обзор

**Что:** состояние базы одним экраном.

**Что показывает:**
- кликабельные бейджи **Qdrant / эмбеддер / коллекция / opencode** (первые три ведут в нужную вкладку, opencode открывается или выводится поверх окон);
- ключевые цифры: точек в коллекции, размерность векторов, «отпечаток» модели;
- предупреждение, если текущий эмбеддер не совпадает с отпечатком;
- итог последней индексации;
- карточку **«База»**: источники, активная коллекция, файлов в последнем прогоне, кнопка в веб-панель Qdrant;
- карточку **«Коллекции»**: доступ ИИ (только для opencode) тумблерами и удаление «своих» коллекций;
- настройку **горячих клавиш**.

**Зачем:** понять, всё ли в порядке, не заходя в каждую вкладку.

![Вкладка «Обзор»](image/rus_obzor.png)

#### Источники

**Что:** список того, что индексируется. Источником может быть **папка** (обходится рекурсивно с фильтрами) или **один конкретный файл** (индексируется целиком).

**Как работает:**
- путь выбирается обычным виндовым проводником («+ Добавить папку» / «+ Добавить файл»);
- у папки настраиваются расширения (`.txt, .md, .pdf`…) и исключаемые префиксы имён;
- «Посчитать файлы» заранее показывает, сколько файлов и сколько мегабайт реально попадёт в базу.

##### Автоиндексация

Именно для этого и нужно указывать пути к файлам и папкам: консоль по ним понимает, **что отслеживать** и **что переиндексировать**. Когда файлы в источниках меняются, база обновляется сама — по тем настройкам, которые стоят в приложении **сейчас**.

Два **взаимоисключающих** режима (включение одного гасит второй):

- **По изменениям файлов** — серверный вотчер (`fs.watch`) следит за источниками. Изменения копятся в очередь; после паузы (debounce, по умолчанию 3 секунды, настраивается) запускается инкрементальная индексация. Массовая правка сотни файлов даст один запуск, а не сто. Если индексация уже идёт, запуск отложится, а не потеряется.
- **По расписанию** — прогон каждые N минут/часов/дней независимо от изменений. Полезно для сетевых дисков или если события файловой системы могли потеряться.

Что важно знать:

- **Пересчитывается только изменённое.** Индексатор сравнивает sha256 каждого файла с манифестом: изменился — старые куски файла удаляются, новые заливаются; не изменился — пропускается; исчез с диска — удаляется из базы.
- **Настройки применяются текущие**: расширения и исключения источника, режим нарезки, размер и перекрытие кусков, модель эмбеддингов. Поменяли настройку — следующая переиндексация уже пойдёт по новой.
- Режимы работают на сервере, пока запущено приложение, даже если вкладка закрыта в браузере. Пауза и статус (очередь изменений, следующий/последний запуск) видны в блоке.

**Зачем:** без источников индексировать нечего; автоиндексация держит базу в актуальном состоянии, когда файлы меняются.

![Вкладка «Источники»](image/rus_istochniki.png)

#### Эмбеддер

**Что:** чем считать векторы.

**Варианты:**
- **Локальный сервер** — любой OpenAI-совместимый сервер (Ollama, vLLM, LM Studio, llama.cpp).
- **Облачный API** — любой OpenAI-совместимый сервис: OpenAI, Voyage, Jina и т.д. (Base URL + модель + ключ; ключ хранится в `data/config.json` и в UI скрыт).
- **Тестовый** — проверка пайплайна без сети (векторы без смысла).

Кнопка **«Модели»** (подтянуть список моделей с сервера для удобного выбора), **сохранённые подключения** (наборы «сервер + модель» под подписями) и кнопка **«Проверить»** (пробный запрос показывает размерность и задержку).

**Зачем:** модель эмбеддингов определяет смысл поиска; её можно менять под свои задачи.

![Вкладка «Эмбеддер»](image/rus_embedder.png)

#### Индексация

**Что:** запуск индексации и всё, что с ней связано.

**Что там:**
- **«Индексировать»** — инкрементальный прогон (только изменённые файлы);
- **«Полная пересборка»** — красная кнопка: удалить векторы и манифест, залить заново (с опцией удалить и кэш OpenCodeRAG). Почему всё удаляется перед пересборкой: старые точки могли быть посчитаны другой моделью эмбеддингов или по другой нарезке, и их размерность и смысл несовместимы с новыми — смешав их, поиск начнёт выдавать мусор. Манифест сбрасывается заодно, чтобы не осталось записей о несуществующих id. И это единственный надёжный способ применить новые настройки нарезки/модели к файлам, которые не менялись: обычная индексация пропускает их по хешу;
- проверка запущенного opencode перед ручным запуском (закрыть и продолжить / не закрывать);
- живой прогресс и кнопка остановки;
- итоговый отчёт;
- **«Чанкование»**: размер куска и перекрытие в токенах, режим «окно» или «по абзацам» (минимум слов, лимит огромных абзацев, нахлёст);
- **история индексаций** с фильтрами и лимитами хранения;
- **кнопки экспорта/импорта** чанков (⤓ / ⤒).

![Вкладка «Индексация»](image/rus_ind.png)

#### Поиск

**Что:** песочница поиска — тот же `/api/search`, что использует MCP в opencode.

**Что там:**
- запрос, выбор коллекции (серая справка: точек, dim, для текущей коллекции ещё и папки-источники);
- после поиска: **максимальный вес по запросу**, **отсечка** и сколько кусков отсеяно;
- результаты **плиткой** в скроллящемся блоке: вес, файл, превью; клик открывает кусок целиком, иконка папки открывает файл в проводнике;
- **«Настройки выдачи»**: максимум кусков, минимальный вес, умная отсечка (доля и отрыв от лучшего);
- **«Гибридный поиск»**: выкл / A (быстро) / B (качественнее) и баланс «смысл ↔ слова».

##### Умная отсечка

Каждый найденный кусок имеет **score** — косинусное сходство вектора запроса и вектора куска (обычно от 0 до 1). Чем выше, тем ближе по смыслу. Без ограничений в модель уходит весь top-k, включая откровенный мусор.

Два инструмента ограничения:

1. **Минимальный вес куска** (`minScore`, 0–1, по умолчанию 0.3) — абсолютный порог: кусок ниже него не вставляется никогда.
2. **Умная отсечка** (тумблер) — ограничения относительно *лучшего* результата этого запроса:
   - **не ниже доли от лучшего** (`relativeRatio`, по умолчанию 70%) — отбрасывает куски слабее 70% от best;
   - **не дальше отрыва от лучшего** (`absoluteGap`) — отбрасывает куски, отставшие от best больше чем на заданную величину.

Эффективная отсечка = самое строгое из всех ограничений:

```
cutoff = max( minScore, top * relativeRatio, top - absoluteGap )
```

Пример: лучший вес 0.80, порог 0.3, доля 0.7, отрыв 0.1 → `max(0.3, 0.56, 0.70) = 0.70`: пройдут только куски ≥ 0.70.

Зачем так: абсолютный порог зависит от модели эмбеддингов (у одной мусор даёт 0.5, у другой идеальный ответ 0.25), а относительная отсечка подстраивается под каждый запрос автоматически. Хороший старт: порог 0.3, доля 0.6–0.8, отрыв 0.05–0.15. Смотри на «максимальный вес по запросу» и на плитки, чтобы подобрать под свою модель.

##### Гибридный поиск (подробно)

Обычный поиск идёт только по векторам: он понимает перефраз, но может промахнуться мимо точного имени или редкого термина. Гибрид дополнительно считает словесную близость (BM25) и смешивает оба веса:

- **A · Быстро** — переранжирует уже найденные куски по точным словам; ничего не меняет в базе;
- **B · Качественнее** — плюс полнотекстовый поиск по всей коллекции (один раз создаётся текстовый индекс Qdrant); медленнее, зато находит точные слова, даже если смысловой поиск их не поднял;
- **Баланс «смысл ↔ слова»** задаёт пропорцию (100% = только векторы, 0% = только слова).

У каждой плитки в гибридном режиме видно два веса: смысловой и словесный. Найденные через B куски вне смысловой выдачи тоже попадают в результат (смысловой вес = 0).

**Зачем:** проверить, что база реально отвечает на вопросы, и настроить качество выдачи, которое увидит и opencode.

![Вкладка «Поиск»](image/rus_search.png)

#### Настройки

**Что:** язык интерфейса, сохранение настроек, Qdrant, чистка кэша и «danger zone».

**Что там:**
- **Язык интерфейса** (русский/английский/китайский);
- **Сохранение настроек**: копия `data/config.json` в файл по кнопке и авто-бэкап по расписанию (часы/дни, своя папка);
- **Qdrant**: URL, имя коллекции, API-ключ;
- **Чистка кэша OpenCodeRAG**: включить/выключить и список папок;
- **Danger zone**: «Пересоздать коллекцию» (старые векторы удаляются, манифест сбрасывается).

**Зачем:** редкие, но важные настройки в одном месте.

![Вкладка «Настройки»](image/rus_settings.png)

---

### Подключение opencode (MCP)

**opencode — единственный поддерживаемый harness.** RAGHive подключается к нему как MCP-сервер; другие клиенты пока не поддерживаются.

Веб-приложение должно быть запущено. В `opencode.json` (или `opencode.jsonc`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "raghive": {
        "type": "local",
        "command": ["node", "C:\\tools\\raghive\\mcp\\search.mjs"],
        "enabled": true
      }
    }
  }
}
```

Путь подставьте свой, перезапустите opencode. Агент получит инструменты:

- **`rag_search`** — семантический (и гибридный) поиск по базе;
- **`rag_status`** — состояние базы.

Мост делит бюджет кусков между повторными вызовами: сколько кусков максимум агент получит за один ваш вопрос, задаётся в «Поиске» и не может быть превышено.

---

### Данные и приватность

Всё живёт в `data/` рядом с проектом: `config.json` (настройки, включая ключи), `manifest.json` (что проиндексировано), `collection-meta.json`, `history.json`, `collections.json`. Эта папка не попадает в git.

---

### Команды

| Команда | Что делает |
|---|---|
| `npm run dev` | веб-интерфейс в режиме разработки |
| `npm run build` | production-сборка |
| `npm start` | запуск собранного |
| `npm run mcp` | ручной запуск MCP-сервера |
| `npm run typecheck` | проверка типов |
| `npm test` | тесты (vitest) |

---

### Частые проблемы

| Симптом | Причина и что делать |
|---|---|
| Бейдж Qdrant красный | `docker start qdrant`; проверьте URL в «Настройках» |
| «Модель не найдена» | `ollama pull qwen3-embedding:4b`; Ollama запущена? |
| «Коллекция создана под dim=X, а эмбеддер даёт dim=Y» | сменилась модель: «Настройки» → «Пересоздать коллекцию» → «Полная пересборка» |
| Поиск ничего не находит, но лучший вес высокий | поднимите порог/долю в «Настройках выдачи» |
| `.pdf` почти пустой | скан без текстового слоя — OCR в проекте нет |
| opencode не видит инструменты | веб-приложение запущено? путь в `command` верный? `node -v` ≥ 20? |

---

### Ограничения

- Только localhost, без авторизации — личный инструмент на одной машине.
- Одна коллекция Qdrant за раз.
- Гибридный поиск есть (A и B), реранкера пока нет.
- PDF читается только с текстовым слоем.

---

### Лицензия

**PolyForm Noncommercial 1.0.0** ([текст](LICENSE)): код можно читать, менять и использовать для некоммерческих целей. Для коммерческого использования нужна отдельная лицензия от автора — см. [COMMERCIAL.md](COMMERCIAL.md).
