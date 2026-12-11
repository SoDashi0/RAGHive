<h1 align="center">
  <img src="image/RAGHive-logo.png" alt="Логотип RAGHive" width="80" align="absmiddle" />
  RAGHive
</h1>

<p align="center">
  <b>English</b> · <a href="#русский">Русский</a>
</p>

A local web console for your personal RAG base: **pick folders and individual files → chunk → embed → Qdrant → search → opencode via MCP**. Black-and-gold interface. Runs entirely on your machine; you can plug in a cloud embedder if you want.

---

## What it is and why

**RAG** (Retrieval-Augmented Generation) is a way to give a language model your documents without retraining it. Every answer is built like this:

1. documents are split into chunks;
2. each chunk becomes a vector of numbers (an embedding) — its meaning fingerprint;
3. vectors are stored in a vector database (Qdrant here);
4. the question is embedded too, and the database finds the most similar chunks;
5. the found chunks are inserted into the model's context, and it answers "from your files".

RAGHive does everything except the last step: indexing, storage, search and retrieval. Your agent (opencode, for example) runs the model itself, and the console supplies it with the right chunks over MCP.

**Why a console and not scripts:**

- everything is visible: Qdrant, embedder, collection and last indexing state on one screen;
- indexing is incremental: one file changed — only it is recomputed;
- settings are changed with the mouse, no code edits: embedder, limits, thresholds;
- the same settings apply to the web UI and to the MCP tool opencode uses — what you see when searching is exactly what the model gets.

---

## Who it is for

- Anyone with a big folder of notes, documentation, lore, a knowledge base or code who wants a local AI agent to actually use it.
- Anyone who values privacy: everything is local, keys stay on disk, nothing leaves the machine (unless you choose a cloud embedder yourself).
- Anyone who wants to see and tune every step instead of trusting a black box.

**Not for you** if you need a multi-user cloud service, huge data volumes, or OCR of scans out of the box — this is a local tool for one person on one machine.

---

## How it works

```
┌──────────────────────────────────────────────────────────────────┐
│  Web UI (Next.js, black + gold)                                   │
│  Start · Overview · Sources · Embedder · Indexing · Search · Settings │
└──────────────┬───────────────────────────────────────────────────┘
               │ fetch /api/*
┌──────────────▼───────────────────────────────────────────────────┐
│  Next.js API routes (one process, port 3000)                      │
│  /api/config  /api/fs  /api/health  /api/index*  /api/search ...  │
└───────┬──────────────┬────────────────────┬──────────────────────┘
        │              │                    │
┌───────▼──────┐ ┌─────▼─────┐   ┌──────────▼──────────┐
│ Embedder     │ │ Manifest  │   │ Qdrant (docker)     │
│ local server │ │ data/     │   │ collection of points│
│ or API key   │ │ manifest  │   │ :6333               │
└──────────────┘ └───────────┘   └──────────▲──────────┘
                                            │ HTTP
                              ┌─────────────┴──────────────┐
                              │ mcp/search.mjs (stdio MCP) │
                              │ rag_search · rag_status    │
                              └─────────────┬──────────────┘
                                            │
                                     opencode (agent)
```

Key decisions and why:

- **One process owns Qdrant** — the web app. That is why there is no writer-lock war and no "database is busy" errors.
- **Incremental indexing via a manifest** (`data/manifest.json`): sha256 of each file; unchanged — skip; changed — the file's old points are deleted and new ones uploaded; gone from disk — removed from the base. "Full rebuild" is a deliberate red button, not the only mode.
- **Stable ids**: `sha256("path|index|preview")` turned into a UUID for Qdrant. Moving a source folder elsewhere does not break the base (the key uses a relative path).
- **One embedder interface**: the indexer does not care who computes vectors. Providers: `ollama` (local server), `openai` (any OpenAI-compatible service), `mock` (pipeline checks without network).
- **Model "fingerprint"** (`data/collection-meta.json`): provider/model/dim. Changing the model is not a mysterious "fingerprint mismatch" but an honest warning with a recreate button.
- **MCP is a thin bridge**: opencode talks to the web app over HTTP; the MCP script knows nothing about Qdrant.

---

## Requirements

| What | Version | Why |
|---|---|---|
| Node.js | **20+** (22 LTS preferred) | the project itself and the MCP script |
| Docker Desktop | any | the `qdrant` container |
| Ollama | 0.2.6+ (has `/api/embed`) | if the embedder is local |
| or an API key | — | if the embedder is cloud |

---

## Install and first run

```bash
cd raghive
npm install        # once
npm run dev        # start the web UI (http://localhost:3000)
```

On Windows you can just run **`start.bat`**: it checks Node, starts the `qdrant` container and Ollama (when possible), launches the server and opens the browser.

Open **http://localhost:3000** — you will see "Overview" with badges. Then step by step:

1. **Qdrant.** Badge red? Start the container: `docker start qdrant` (no container yet — see below). URL in "Settings": `http://localhost:6333`.
2. **Sources.** "Sources" tab → "+ Add folder" (or "+ Add file") → pick your documents folder (e.g. `D:\knowledge-base`). Default extensions: `.txt .md .json .jsonl .docx .pdf`.
3. **Embedder.** "Embedder" tab:
   - "Local server" — Ollama or any vLLM/LM Studio (for Ollama the base URL is `http://localhost:11434`, model `qwen3-embedding:4b` — check with `ollama list`);
   - or "Cloud API" — Base URL (`https://api.openai.com/v1`, Voyage, Jina…), model, key → "Test" → "Save";
   - or "Test" — to check the whole pipeline offline (meaningless vectors!).
4. **Indexing.** "Indexing" tab → "Index". Watch live progress and the log. A repeat run updates only what changed.
5. **Search.** "Search" tab → ask a question about your files. What you find is exactly what opencode will get.
6. **Connect opencode.** See "MCP" below.

Production mode (no hot-reload, faster): `npm run build && npm start`.

### Starting Qdrant (if there is no container yet)

```bash
docker run -d --name qdrant -p 6333:6333 -v qdrant_data:/qdrant/storage qdrant/qdrant
```

`-v` matters: the base survives container restarts.

---

## Tabs

Left is the menu: collapse it by clicking the logo (icons only remain); the bottom of the menu switches the dark/light theme and shows the app update button. On every tab the **indexing log** is visible on the right with filters (line type, text, auto-scroll). The log width and the gaps between menu, content and window edge are draggable handles — the layout is remembered.

### Start
Environment check and setup from scratch. On launch the console checks everything and opens this tab if something critical is missing. Each item is a block:
- **green with a check** — ready;
- **red** — critical: without it RAG in opencode will not work;
- **yellow** — optional (e.g. Ollama when you have a cloud API key).

Where possible there is a "do it for me" button: the console starts the Qdrant container, downloads Docker Desktop/Ollama installers (their own windows are shown by the installer), downloads the chosen Ollama embedding model, writes the MCP server into the opencode config (with a backup) and restarts opencode if you want.

### Overview
The base state at a glance:
- clickable badges **Qdrant / embedder / collection / opencode**: the first three jump to the right tab, opencode is launched (or its window brought to the front);
- key numbers: points in the collection, vector dimension (dim) and the model "fingerprint" the collection was created for;
- a warning when the current embedder differs from the fingerprint (search will lie — recreate the collection);
- the last indexing summary;
- the "Database" card: source count, active collection, files in the last run and a button to the Qdrant web panel;
- **keyboard shortcuts**: assign your own combinations or reset them.
- the “Collections” card: AI access toggles (opencode only) for every Qdrant collection and deletion of “our” collections only (for older ones “ours” is estimated from the data structure).

### Sources
The list of **sources** — folders or individual files whose contents go into the base:
- **"+ Add folder"** and **"+ Add file"** open the normal Windows Explorer dialog (the server shows it — it runs on the same machine).
- For a folder source you configure file extensions (e.g. `.txt, .md, .pdf`) and excluded name prefixes (e.g. `node_modules, .git, tmp`) — such folders and files are skipped even deep inside.
- A file source is indexed entirely: extensions and exclusions do not apply.
- The **"Count files"** button shows in advance what will actually land in the base: file count, size and a breakdown by extension.

Several sources can be added. Removing a source excludes it from future indexing (already uploaded chunks stay until the files disappear or you do a full rebuild).

### Embedder
How vectors are computed (dropdown):
- **Local server** — Ollama (`/api/embed`) or any OpenAI-compatible server: vLLM, LM Studio, llama.cpp (`/v1/embeddings`). The console understands both protocols itself. Private and free;
- **Cloud API** — any service with `POST {baseUrl}/embeddings`: OpenAI, Voyage, Jina, etc. The key is stored in `data/config.json`, always hidden in the UI;
- **Test (mock)** — deterministic vectors without network; only for pipeline checks, no semantic search in it.

The **"Models"** button fetches the list of available models from the server (Ollama `/api/tags` or `/v1/models` for the cloud) and lets you pick one instead of typing. **"Saved connections"** keep "server + model" presets under their own labels (no API key stored there) and switch with one click.

The **"Test"** button sends one sample text and shows the dimension and latency without saving. "Save" writes the settings to the config.

> Changing the embedding model changes the vector dimension. Vectors from different models are not comparable, so recreate the collection ("Settings" → danger zone) and reindex.

### Indexing
- **"Index"** — an incremental run: unchanged files are skipped, changed ones re-uploaded, vanished ones deleted.
- **"Full rebuild"** — the red button: deletes all vectors and the manifest, then indexes everything again. In the warning you can additionally delete the OpenCodeRAG cache (if that plugin is used) — its wiki index lives separately from Qdrant and can feed the model stale "phantom" knowledge. Three choices: delete cache and rebuild / rebuild without deleting / cancel.
- Before a manual run the console checks whether opencode is running. If so, it offers to close it (then opencode reopens after indexing) or to continue without closing. Auto-indexing never closes opencode.
- Live progress, a stop button and a log terminal. A report after the run: updated, skipped, deleted, chunks uploaded, per-file errors.
- **Export (icon button ⤓, label in the hover tooltip)**: dump chunks to JSON. The dialog lets you pick collections (several), whether to include vectors, and where to save: Downloads (detected automatically), a permanent folder or a one-off path. Files are named `<collection>_exp_<N>.json`, N grows per export into the same folder, so earlier exports are never overwritten. The last destination is remembered.
- **Import (icon button ⤒)**: upload chunks from JSON back into Qdrant. Several files can be picked in the browser and/or added by path on disk. Before uploading, files are validated (chunks, vectors, model, dim); if the vector model differs from the connected one you choose: recompute / upload as-is (search may lie) / cancel. Destination: a new collection with a name or several existing ones (existing ones are available when models match). Write mode: add/update or replace everything; the manifest is updated if you want. The import runs in the background: the dialog can be closed, while progress, pause and cancel live in a small window in the bottom-right corner. Embedder failures are not fatal: a batch is split and retried automatically, and an empty collection is not created on failure.
- **Indexing history** at the bottom: a journal of past runs in `data/history.json` (plain JSON, you can just take the file). A "when / what / time / files / chunks / errors" table in a scrolling block with date, status and text filters; clicking a row expands the actual errors. You decide how many recent runs to keep and after how many hours/days old ones are deleted (0 = no limit).
- **Chunking** (on this tab): chunking mode - an even window or by paragraphs (one paragraph = one chunk; small ones merge into the next, huge ones are split by the limit and nothing is lost), chunk size and overlap in tokens; applies from the next indexing.
- **Auto-indexing** (now in "Sources"): two **mutually exclusive** modes (enabling one disables the other) — **on file changes** (server-side watcher, debounce) and **on a schedule** ("every N minutes/hours/days"). The status shows the mode, watched folders, pending changes, next and last run. It runs on the server while the app is running, even with the tab closed.

### Search
A semantic search sandbox — the same `/api/search` as MCP, so results are guaranteed to match what opencode gets.

- On top: the query, collection picker (with a grey summary: points, dim, and for the current collection also source folders) and the "Find" button.
- After searching it shows: **top weight for the query** (best score among candidates), **cutoff** (the value actually applied) and **how many chunks were dropped**.
- Results are shown as **tiles in a separate scrolling block** of fixed height: even 25 chunks do not stretch the page. A tile shows the weight, the file and a preview; clicking opens it in full, and the folder icon opens the file in Explorer.
- Below are **retrieval settings** (described in the next section), which also apply to opencode.

#### Hybrid search (meaning + words)

Plain search uses vectors only: it understands paraphrases but can miss an exact name or a rare term. Hybrid also computes word similarity (BM25) and blends both weights:

- **A · Fast** — re-ranks already found chunks by exact words; changes nothing in the base;
- **B · Better quality** — plus full-text search across the whole collection (a Qdrant text index is created once); slower, but finds exact words even when semantic search did not surface them;
- **"meaning ↔ words" balance** sets the proportion (100% = vectors only, 0% = words only).

Each tile in hybrid mode shows both weights: meaning and words. Chunks found via B outside the semantic results also appear (meaning weight = 0).

#### Threshold and smart cutoff

Every found chunk has a **score** — cosine similarity between the query vector and the chunk vector (usually 0 to 1 for text embeddings). The higher, the closer in meaning. With no limits, the whole top-k goes to the model, including obvious junk.

Two limiting tools:

1. **Minimum chunk weight** (`minScore`, 0–1, default 0.3) — an absolute threshold: a chunk below it is never included.
2. **Smart cutoff** (toggle) — limits relative to the *best* result of this query:
   - **at least this share of the best** (`relativeRatio`, default 70%) — drops chunks weaker than 70% of the best;
   - **no further than this gap from the best** (`absoluteGap`) — drops chunks that lag behind the best by more than the given amount.

Effective cutoff = the strictest of all limits:

```
cutoff = max( minScore, top * relativeRatio, top - absoluteGap )
```

Example: best weight 0.80, threshold 0.3, share 0.7, gap 0.1 → `max(0.3, 0.56, 0.70) = 0.70`: only chunks ≥ 0.70 pass.

Why: the absolute threshold depends on the embedding model (for one model junk scores 0.5, for another a perfect answer scores 0.25), while the relative cutoff adapts to each query automatically. A good start: threshold 0.3, smart cutoff with a 0.6–0.8 share and a 0.05–0.15 gap. Watch the "top weight for the query" and the tiles to tune it for your model.

All these settings are saved to the config and applied to `/api/search`, and therefore to the `rag_search` MCP tool: what does not pass the cutoff never reaches opencode. If nothing passes, the agent gets "nothing found" with the best weight and cutoff, so it is clear what to tune.

### Settings
- **Qdrant**: URL, collection name, API key (if the container uses one).
- **Chunking**: chunk size in characters (default 1000) and overlap (100) — applies from the next indexing.
- **OpenCodeRAG cache cleanup**: on/off, list of cache folders (type manually or pick via the folder browser). Used only on a full rebuild with the corresponding option.
- **Settings backup**: a copy of `data/config.json` to a JSON file on demand, plus a scheduled auto-backup (every N hours/days into a chosen folder).
- **Interface language**: dropdown (currently Russian and English). On first run the system language is used, then your choice is saved.
- **Danger zone**: "Recreate collection" — deletes old vectors, creates a collection for the current embedder and resets the manifest. Needed when the embedding model changes.

In blocks whose settings affect opencode, a button appears after a change: "Restart opencode" (settings applied) or "Go to indexing" (for chunking and the embedding model — they apply only after reindexing). The button disappears if you revert the settings or after a restart.

---

## Incremental indexing

The manifest (`data/manifest.json`) stores per file: content sha256, ids of uploaded points, chunk count and indexing time.

- content unchanged → the file is skipped in milliseconds;
- changed → the file's old points are deleted, the file is re-chunked and uploaded;
- file gone from disk → its points are removed from the base;
- failure during a run → the manifest is written atomically (tmp + rename), nothing is lost, just run again.

That is why a normal indexing takes seconds, and "Full rebuild" is only needed when the model changes or the base has grown messy.

---

## Connecting opencode (MCP)

The web app must be running (`npm start`). In `opencode.json` (global: `~/.config/opencode/opencode.json` or project: `.opencode/opencode.json`):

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

Use your own path. Restart opencode — the agent gets the tools:

- **`rag_search`** — semantic search over the base (query, limit, source);
- **`rag_status`** — base state (is Qdrant alive, how many points, under which model).

If the web app runs on another port: `"environment": { "RAGHIVE_URL": "http://127.0.0.1:3001" }` in the server block.

The bridge shares a **chunk budget** between repeated calls: how many chunks the agent may get for one of your questions is set in "Search" (Max chunks) and cannot be exceeded, even if the agent asks for more or searches several times in a row.

---

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | web UI in development mode (hot-reload) |
| `npm run build` | production build |
| `npm start` | run the built app (after build) |
| `npm run mcp` | run the MCP server manually (for debugging; opencode starts it itself) |
| `npm run typecheck` | TypeScript type check |
| `npm test` | tests (vitest): chunking, encodings, cutoff, BM25, JSONC, import/export, history |

Default port 3000. Another: `PORT=3001 npm start` (and `RAGHIVE_URL` in the MCP config).

---

## Updating

The bottom of the menu shows the version and the **"Update"** button: it checks new commits on GitHub and, if the working tree is clean (no uncommitted edits or local unpushed commits), updates via `git pull --ff-only`, installing dependencies (`npm install`) when needed. After updating, restart the console (`start.bat`) so everything is picked up.

---

## Project structure

```
raghive/
├── app/
│   ├── page.tsx              # UI shell: layout, tabs, status polling
│   ├── layout.tsx, globals.css   # theme: palette in CSS variables (dark/light)
│   └── api/                  # HTTP routes (thin — logic lives in lib/):
│                             # config, fs, health, index, search, collection,
│                             # embeddings, opencode-cleanup, auto-index, history,
│                             # collections, export, import, setup, open-path,
│                             # sources/scan, config/backup, update, version
├── lib/                      # CORE — all logic here
│   ├── types.ts              # all types in one file
│   ├── config.ts             # defaults, merge, key masking
│   ├── qdrant.ts             # thin Qdrant REST client
│   ├── embeddings.ts         # providers: local server / cloud API / mock
│   ├── chunker.ts            # file reading (encodings) + chunking
│   ├── manifest.ts           # incrementality: file hashes
│   ├── collection-meta.ts    # collection model "fingerprint"
│   ├── indexer.ts            # the indexing pipeline
│   ├── job.ts                # background indexing job + log
│   ├── watcher.ts            # auto-indexing: watcher or schedule
│   ├── retrieval.ts          # threshold and smart cutoff
│   ├── hybrid.ts             # hybrid search: BM25 + weight fusion
│   ├── history.ts            # run journal (data/history.json)
│   ├── exporter.ts / importer.ts / import-job.ts   # chunk export/import
│   ├── opencode-process.ts   # find/close/launch opencode
│   ├── opencode-cleanup.ts   # OpenCodeRAG cache removal
│   ├── settings-backup.ts    # automatic settings copies
│   ├── jsonc.ts              # careful editing of opencode.jsonc
│   ├── i18n.ts               # UI dictionary (Russian source -> English)
│   └── hotkeys.ts            # keyboard shortcuts (localStorage)
├── components/               # UI
│   ├── Sidebar.tsx           # side menu (collapsible)
│   ├── LogDock.tsx           # log on every tab
│   ├── HotkeysCard.tsx / VersionBadge.tsx
│   ├── FolderBrowser.tsx / ImportModal.tsx / ImportProgress.tsx
│   └── tabs/*.tsx            # one file per tab
├── mcp/search.mjs            # MCP server for opencode (plain JS)
├── instrumentation.ts        # starts background services (watcher, auto-backup)
├── start.bat                 # Windows launcher
└── data/                     # created automatically (config, manifest, history)
```

One rule: **logic in `lib/`, HTTP in `app/api/`, screens in `components/`**. The code is commented in detail.

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Qdrant badge red | `docker start qdrant`; check the URL in "Settings" |
| "Model not found" | `ollama pull qwen3-embedding:4b`; is Ollama running? |
| "Collection created for dim=X but the embedder gives dim=Y" | the model changed. "Settings" → "Recreate collection" → "Full rebuild" |
| Search returns nonsense | either the mock embedder is on, or the collection belongs to another model (see above) |
| Search finds nothing but the top weight is high | raise the threshold/share in "Retrieval settings" — the cutoff is too strict |
| `.docx` almost empty | the file may be an old `.doc` (not `.docx`) — resave as `.docx` |
| `.pdf` almost empty | a scan without a text layer — no OCR in the project; recognize the PDF beforehand |
| Russian text in a file looks like junk | the file is in an exotic encoding. UTF-8/UTF-16 (with and without BOM) and cp1251 are supported; resave as UTF-8 if that didn't help |
| opencode does not see the tools | is the web app running? is the path in `command` correct? `node -v` ≥ 20? |
| "API key" 401 error | wrong key; it lives in `data/config.json` and is hidden in the UI |
| Crash during indexing | nothing serious: the manifest is atomic, just run indexing again |

---

## Limitations

- Runs on localhost only, without auth — a personal tool on one machine.
- One Qdrant collection at a time (the name is changed in "Settings").
- Hybrid search exists (modes A and B); no reranker yet.
- PDF is read only when it has a text layer; scans are not recognized.
- Auto-indexing runs while the app is running.

---

## License

**PolyForm Noncommercial 1.0.0** ([text](LICENSE)): you may read, modify and use the code for noncommercial purposes. Commercial use (including selling products built on it) needs a separate license from the author — see [COMMERCIAL.md](COMMERCIAL.md).

---

## Русский

<p align="center">
  <a href="#what-it-is-and-why">English</a> · <b>Русский</b>
</p>



Локальная веб-консоль для личной RAG-базы: **выбор папок и отдельных файлов → нарезка → эмбеддинги → Qdrant → поиск → opencode через MCP**. Чёрный интерфейс с золотом. Работает целиком на вашей машине; при желании можно подключить облачный эмбеддер.

---

### Что это и зачем

**RAG** (Retrieval-Augmented Generation) — способ дать языковой модели ваши документы, не переучивая её. Каждый ответ строится так:

1. документы режутся на куски (chunks);
2. каждый кусок превращается в вектор чисел (embedding) — его смысловой отпечаток;
3. векторы складываются в векторную базу (здесь — Qdrant);
4. на вопрос считается вектор запроса, и база находит самые похожие куски;
5. найденные куски вставляются в контекст модели, и она отвечает уже «по вашим файлам».

RAGHive берёт на себя всё, кроме последнего шага: индексацию, хранение, поиск и выдачу. Саму модель запускает ваш агент (например, opencode), а консоль поставляет ему нужные куски через MCP.

**Зачем консоль, а не скрипты:**

- всё видно: состояние Qdrant, эмбеддера, коллекции и последней индексации — на одном экране;
- индексация инкрементальная: изменился один файл — пересчитывается только он;
- настройки меняются мышкой, без правки кода: эмбеддер, лимиты, пороги;
- одни и те же настройки действуют и в веб-интерфейсе, и в MCP-инструменте, которым пользуется opencode, — то, что вы видите при поиске, и есть то, что получит модель.

---

### Кому подойдёт

- Тем, у кого есть большая папка заметок, документации, лоры, базы знаний или кода, и кто хочет, чтобы локальный ИИ-агент реально ими пользовался.
- Тем, кто ценит приватность: всё локально, ключи лежат на диске, наружу ничего не уходит (кроме случаев, когда вы сами выбрали облачный эмбеддер).
- Тем, кто хочет видеть и настраивать каждый шаг, а не верить в чёрный ящик.

**Не подойдёт**, если нужен многопользовательский облачный сервис, работа с гигантскими объёмами данных или OCR сканов «из коробки» — это локальный инструмент для одного человека на одной машине.

---

### Как устроено

```
┌──────────────────────────────────────────────────────────────────┐
│  Веб-интерфейс (Next.js UI)                                      │
│  Начало · Обзор · Источники · Эмбеддер · Индексация · Поиск ·    │
│  Настройки                                                       │
└──────────────┬───────────────────────────────────────────────────┘
               │ fetch /api/*
┌──────────────▼───────────────────────────────────────────────────┐
│  Next.js API-роуты (один процесс, порт 3000)                     │
│  /api/config  /api/fs  /api/health  /api/index*  /api/search ... │
└───────┬──────────────┬────────────────────┬──────────────────────┘
        │              │                    │
┌───────▼──────┐ ┌─────▼─────┐   ┌──────────▼──────────┐
│ Эмбеддер     │ │ Манифест  │   │ Qdrant (docker)     │
│ Ollama ЛОКАЛЬ│ │ data/     │   │ коллекция точек     │
│ или API-ключ │ │ manifest  │   │ :6333               │
└──────────────┘ └───────────┘   └──────────▲──────────┘
                                            │ HTTP
                              ┌─────────────┴──────────────┐
                              │ mcp/search.mjs (stdio MCP) │
                              │ rag_search · rag_status    │
                              └─────────────┬──────────────┘
                                            │
                                     opencode (агент)
```

Ключевые решения и их причины:

- **Один процесс владеет Qdrant** — веб-приложение. Отсюда нет войны за writer-лок и ошибок «база занята».
- **Инкрементальная индексация по манифесту** (`data/manifest.json`): sha256 каждого файла; не изменился — пропускаем; изменился — старые точки файла удаляются и заливаются новые; исчез с диска — удаляется из базы. «Полная пересборка» — осознанная красная кнопка, а не единственный режим.
- **Стабильные id**: `sha256("путь|индекс|превью")` превращается в UUID для Qdrant. Перенос папки-источника в другое место не ломает базу (в ключе — относительный путь).
- **Один интерфейс эмбеддера**: индексатору всё равно, кто считает векторы. Провайдеры: `ollama` (локально), `openai` (любой OpenAI-совместимый сервис), `mock` (проверка пайплайна без сети).
- **«Отпечаток» модели** (`data/collection-meta.json`): провайдер/модель/dim. Смена модели не загадочный «fingerprint mismatch», а честное предупреждение с кнопкой пересоздания коллекции.
- **MCP — тонкий мост**: opencode общается с веб-приложением по HTTP, сам MCP-скрипт про Qdrant ничего не знает.

---

### Требования

| Что | Версия | Зачем |
|---|---|---|
| Node.js | **20+** (лучше 22 LTS) | сам проект и MCP-скрипт |
| Docker Desktop | любой | контейнер `qdrant` |
| Ollama | 0.2.6+ (есть `/api/embed`) | если эмбеддер локальный |
| или API-ключ | — | если эмбеддер облачный |

---

### Установка и первый запуск

```bash
cd raghive
npm install        # один раз
npm run dev        # запуск веб-интерфейса (http://localhost:3000)
```

На Windows можно просто запустить **`start.bat`**: он проверит Node, поднимет контейнер `qdrant` и Ollama (если получится), запустит сервер и сам откроет браузер.

Откройте **http://localhost:3000** — увидите «Обзор» с бейджами. Дальше по шагам:

1. **Qdrant.** Бейдж «Qdrant» красный? Поднимите контейнер: `docker start qdrant` (если контейнера ещё нет — см. ниже). URL в «Настройках»: `http://localhost:6333`.
2. **Источники.** Вкладка «Источники» → «+ Добавить папку» (или «+ Добавить файл») → выберите папку с документами (например `D:\knowledge-base`). Расширения по умолчанию: `.txt .md .json .jsonl .docx .pdf`.
3. **Эмбеддер.** Вкладка «Эмбеддер»:
   - «Локальный сервер» — Ollama или любой vLLM/LM Studio (для Ollama базовый адрес `http://localhost:11434`, модель `qwen3-embedding:4b` — проверьте: `ollama list`);
   - или «Облачный API» — Base URL (`https://api.openai.com/v1`, Voyage, Jina…), модель, ключ → «Проверить» → «Сохранить»;
   - или «Тестовый» — чтобы проверить весь пайплайн без сети (векторы без смысла!).
4. **Индексация.** Вкладка «Индексация» → «Индексировать». Смотрите живой прогресс и лог. Повторный запуск обновит только изменённое.
5. **Поиск.** Вкладка «Поиск» → задайте вопрос по содержимому файлов. Найденное — ровно то, что получит opencode.
6. **Подключение opencode.** См. раздел «MCP» ниже.

Для рабочего режима (без hot-reload, быстрее): `npm run build && npm start`.

#### Запуск Qdrant (если контейнера ещё нет)

```bash
docker run -d --name qdrant -p 6333:6333 -v qdrant_data:/qdrant/storage qdrant/qdrant
```

`-v` важен: база переживёт перезапуск контейнера.

---

### Вкладки

Слева — меню: его можно свернуть кликом по логотипу (останутся иконки), внизу меню переключается тёмная/светлая тема и видна кнопка обновления приложения. Справа на всех вкладках виден **лог индексации** с фильтрами (тип строки, поиск, автоскролл). Ширину лога и отступы между меню, контентом и краем окна можно менять перетаскиванием за ручки — раскладка запоминается.

#### Начало
Проверка окружения и настройка с нуля. При запуске консоль сама проверяет всё нужное и, если что-то критичное не готово, открывает эту вкладку. Каждый пункт — блок:
- **зелёный с галочкой** — готово;
- **красный** — критично: без этого RAG в opencode не заработает;
- **жёлтый** — необязательно (например, Ollama, если есть облачный API-ключ).

Где возможно, есть кнопка «сделай за меня»: консоль поднимает контейнер Qdrant, скачивает установщики Docker Desktop/Ollama (их окна покажет сам установщик), скачивает выбранную эмбед-модель Ollama, вписывает MCP-сервер в конфиг opencode (с бэкапом файла) и при желании перезапускает opencode.

##### Гибридный поиск (смысл + слова)

Обычный поиск идёт только по векторам: он понимает перефраз, но может промахнуться мимо точного имени или редкого термина. Гибрид дополнительно считает словесную близость (BM25) и смешивает оба веса:

- **A · Быстро** — переранжирует уже найденные куски по точным словам; ничего не меняет в базе;
- **B · Качественнее** — плюс полнотекстовый поиск по всей коллекции (один раз создаётся текстовый индекс Qdrant); медленнее, зато находит точные слова, даже если смысловой поиск их не поднял;
- **Баланс «смысл ↔ слова»** задаёт пропорцию (100% = только векторы, 0% = только слова).

У каждой плитки в гибридном режиме видно два веса: смысловой и словесный. Найденные через B куски вне смысловой выдачи тоже попадают в результат (смысловой вес = 0).

#### Обзор
Состояние базы одним взглядом:
- кликабельные бейджи **Qdrant / эмбеддер / коллекция / opencode**: первые три ведут в нужную вкладку, opencode открывается (или его окно выводится поверх остальных);
- ключевые цифры: сколько точек в коллекции, размерность векторов (dim) и «отпечаток» модели, под которую коллекция создавалась;
- предупреждение, если текущий эмбеддер не совпадает с отпечатком (поиск будет врать — нужно пересоздать коллекцию);
- итог последней индексации;
- карточка «База»: число источников, активная коллекция, файлов в последнем прогоне и кнопка в веб-панель Qdrant;
- настройка **горячих клавиш**: назначить свои комбинации или сбросить.
- карточка «Коллекции»: тумблеры доступа ИИ (действует только на opencode) к каждой коллекции Qdrant и удаление только «своих» коллекций (для старых «наша» определяется приблизительно по структуре данных).

#### Источники
Список **источников** — папок или отдельных файлов, содержимое которых попадает в базу:
- **«+ Добавить папку»** и **«+ Добавить файл»** открывают обычный виндовый проводник (диалог показывает сервер — он на той же машине).
- У источника-папки настраиваются расширения файлов (например `.txt, .md, .pdf`) и исключаемые префиксы имён (например `node_modules, .git, tmp`) — такие папки и файлы пропускаются даже глубоко внутри.
- Источник-файл индексируется целиком: расширения и исключения к нему не применяются.
- Кнопка **«Посчитать файлы»** у источника заранее показывает, что реально попадёт в базу: число файлов, размер и разбивку по расширениям.

Можно добавить несколько источников. Удаление источника убирает его из будущих индексаций (уже залитые куски останутся, пока файлы не исчезнут или не будет полная пересборка).

#### Эмбеддер
Чем считать векторы (выпадающий список):
- **Локальный сервер** — Ollama (`/api/embed`) или любой OpenAI-совместимый сервер: vLLM, LM Studio, llama.cpp (`/v1/embeddings`). Консоль сама понимает оба протокола. Приватно и бесплатно;
- **Облачный API** — любой сервис с `POST {baseUrl}/embeddings`: OpenAI, Voyage, Jina и т.д. Ключ хранится в `data/config.json`, в UI всегда скрыт;
- **Тестовый (mock)** — детерминированные векторы без сети; нужен только для проверки пайплайна, смыслового поиска в нём нет.

Кнопка **«Модели»** подтягивает список доступных моделей с сервера (Ollama `/api/tags` или `/v1/models` для облака) и позволяет выбрать из него вместо ручного ввода. **«Сохранённые подключения»** держат наборы «сервер + модель» под своими подписями (ключ API там не хранится) и переключаются одной кнопкой.

Кнопка **«Проверить»** делает один пробный запрос и показывает размерность и задержку, не сохраняя настройки. «Сохранить» пишет их в конфиг.

> Смена модели эмбеддингов меняет размерность векторов. Векторы разных моделей несравнимы, поэтому коллекцию нужно пересоздать (вкладка «Настройки» → danger zone) и переиндексировать.

#### Индексация
- **«Индексировать»** — инкрементальный прогон: неизменённые файлы пропускаются, изменённые перезаливаются, исчезнувшие удаляются.
- **«Полная пересборка»** — красная кнопка: удаляет все векторы и манифест, затем индексирует всё заново. В предупреждении можно дополнительно удалить кэш OpenCodeRAG (если плагин используется) — его wiki-индекс живёт отдельно от Qdrant и может подсовывать модели устаревшие «фантомные» знания. Есть три выбора: удалить кэш и пересобрать / пересобрать без удаления / отмена.
- Перед ручным запуском консоль проверяет, запущен ли opencode. Если да — предложит закрыть его (тогда после индексации он откроется автоматически) или продолжить без закрытия. Автоиндексация opencode никогда не закрывает.
- Живой прогресс, кнопка остановки и лог-терминал. Отчёт после прогона: обновлено, пропущено, удалено, кусков залито, ошибки по файлам.
- **Экспорт (кнопка-иконка ⤓, подпись — в подсказке при наведении)**: выгрузка чанков в JSON. В окне выбираются коллекции (можно несколько), включать ли векторы, и куда сохранять: загрузки (определяются сами), постоянная своя папка или разовый путь. Файлы называются `<коллекция>_exp_<N>.json`, где N растёт с каждой выгрузкой в ту же папку, поэтому прошлые экспорты не перезаписываются. Последний выбор места запоминается.
- **Импорт (кнопка-иконка ⤒)**: загрузка чанков из JSON обратно в Qdrant. Можно выбрать несколько файлов через браузер и/или добавить пути на диске. Перед заливкой файлы проверяются (кусков, векторы, модель, dim); если модель векторов не совпадает с подключённой — выбор: перевекторизовать / загрузить как есть (поиск может врать) / отмена. Куда: новая коллекция с именем или несколько существующих (существующие доступны при совпадении моделей). Режим записи: добавить/обновить или заменить всё; манифест обновляется по желанию. Импорт идёт в фоне: окно можно закрыть, а прогресс, пауза и отмена живут в маленьком окне в правом нижнем углу. Сбой эмбеддера не фатален: пачка автоматически дробится и повторяется, а пустая коллекция при неудаче не создаётся.
- **История индексаций** внизу вкладки: журнал прошлых прогонов в `data/history.json` (обычный JSON-файл, можно просто забрать). Таблица «когда / что / время / файлы / куски / ошибки» в скроллящемся блоке, клик по строке раскрывает сами ошибки. Пользователь сам задаёт, сколько последних прогонов хранить и через сколько часов/дней удалять старое (0 = без ограничения).
- **Чанкование** (на этой же вкладке): режим нарезки — равномерное окно или по абзацам (один абзац = один кусок; мелкие абзацы склеиваются со следующим, огромные режутся по лимиту, остаток не теряется), размер куска и перекрытие в токенах; применяется со следующей индексации.
- **Автоиндексация** (теперь в «Источниках»): два **взаимоисключающих** режима (включение одного гасит второй) — **по изменениям файлов** (серверный вотчер, пауза debounce) и **по расписанию** («каждые N минут/часов/дней»). Статус показывает режим, отслеживаемые папки, очередь изменений, следующий и последний запуск. Работает на сервере, пока запущено приложение, даже если вкладка закрыта.

#### Поиск
Песочница семантического поиска — тот же `/api/search`, что у MCP, поэтому результаты гарантированно совпадают с тем, что получит opencode.

- Сверху — запрос, выбор коллекции (с серой справкой: сколько точек, dim, а для текущей коллекции ещё и папки-источники) и кнопка «Найти».
- После поиска показано: **максимальный вес по запросу** (лучший score среди кандидатов), **отсечка** (какое значение реально применилось) и **сколько кусков отсеяно**.
- Результаты выводятся **плиткой в отдельном скроллящемся блоке** фиксированной высоты: даже 25 кусков не растягивают страницу. Плитка показывает вес, файл и превью; по клику открывается целиком, а иконка папки открывает файл в проводнике.
- Ниже — **«Настройки выдачи»** (детально описаны в следующем разделе), которые действуют и на opencode.

##### Порог и умная отсечка

Каждый найденный кусок имеет **score** — косинусное сходство вектора запроса и вектора куска (обычно от 0 до 1 для текстовых эмбеддингов). Чем выше, тем ближе по смыслу. Без ограничений в модель уходит весь top-k, включая откровенный мусор.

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

Зачем так: абсолютный порог зависит от модели эмбеддингов (у одной мусор даёт 0.5, у другой идеальный ответ 0.25), а относительная отсечка подстраивается под каждый запрос автоматически. Хороший старт: порог 0.3, умная отсечка с долей 0.6–0.8 и отрывом 0.05–0.15. Смотрите на «максимальный вес по запросу» и на плитки, чтобы подобрать под свою модель.

Все эти настройки сохраняются в конфиг и применяются к `/api/search`, а значит и к MCP-инструменту `rag_search`: что не прошло отсечку, в opencode не попадёт. Если ничего не прошло — агент получит «ничего не найдено» вместе с лучшим весом и отсечкой, чтобы было понятно, что крутить.

#### Настройки
- **Qdrant**: URL, имя коллекции, API-ключ (если контейнер с ключом).
- **Чистка кэша OpenCodeRAG**: включить/выключить, список папок кэша (ввод вручную или через браузер папок). Используется только при полной пересборке с соответствующей галочкой.
- **Сохранение настроек**: копия `data/config.json` в JSON-файл по кнопке и авто-бэкап по расписанию (каждые N часов/дней в выбранную папку).
- **Язык интерфейса**: выпадающий список (сейчас русский и английский). При первом запуске берётся язык системы, потом сохраняется ваш выбор.
- **Danger zone**: «Пересоздать коллекцию» — удаляет старые векторы, создаёт коллекцию под текущий эмбеддер и сбрасывает манифест. Нужно при смене модели эмбеддингов.

В блоках, чьи настройки влияют на opencode, после изменения появляется кнопка: «Перезапустить opencode» (настройки применились) или «Перейти в индексацию» (для чанкования и модели эмбеддера — они применяются только после переиндексации). Кнопка пропадает, если вернуть настройки как было, или после перезапуска.

---

### Инкрементальная индексация

Манифест (`data/manifest.json`) хранит по каждому файлу: sha256 содержимого, id залитых точек, число кусков и время индексации.

- содержимое не изменилось → файл пропускается за миллисекунды;
- изменилось → старые точки файла удаляются, файл режется и заливается заново;
- файл исчез с диска → его точки удаляются из базы;
- сбой во время прогона → манифест пишется атомарно (tmp + rename), ничего не теряется, просто запустите ещё раз.

Именно поэтому обычная индексация занимает секунды, а «Полная пересборка» нужна только при смене модели или если база совсем «заросла».

---

### Подключение opencode (MCP)

Веб-приложение должно быть запущено (`npm start`). В `opencode.json` (глобальный: `~/.config/opencode/opencode.json` или проектный: `.opencode/opencode.json`):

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

Путь подставьте свой. Перезапустите opencode — агент получит инструменты:

- **`rag_search`** — семантический поиск по базе (query, limit, source);
- **`rag_status`** — состояние базы (жив ли Qdrant, сколько точек, под какую модель).

Если веб-приложение живёт на другом порту: `"environment": { "RAGHIVE_URL": "http://127.0.0.1:3001" }` в блоке сервера.

Мост делит **бюджет кусков** между повторными вызовами: сколько кусков максимум агент может получить за один ваш вопрос, задаётся в «Поиске» (Max chunks) и не может быть превышено, даже если агент попросит больше или сделает несколько поисков подряд.

---

### Команды

| Команда | Что делает |
|---|---|
| `npm run dev` | веб-интерфейс в режиме разработки (hot-reload) |
| `npm run build` | production-сборка |
| `npm start` | запуск собранного (после build) |
| `npm run mcp` | ручной запуск MCP-сервера (для отладки; opencode запускает его сам) |
| `npm run typecheck` | проверка типов TypeScript |
| `npm test` | тесты (vitest): нарезка, кодировки, отсечка, BM25, JSONC, импорт/экспорт, история |

Порт по умолчанию 3000. Другой: `PORT=3001 npm start` (и `RAGHIVE_URL` в конфиге MCP).

---

### Обновление

В левом нижнем углу интерфейса видна версия и кнопка **«Обновить RAGHive»**: она проверяет новые коммиты на GitHub и, если рабочее дерево чистое (нет незакоммиченных правок и своих неотправленных коммитов), обновляет проект через `git pull --ff-only`, при необходимости ставит зависимости (`npm install`). После обновления перезапустите консоль (`start.bat`), чтобы всё подхватилось.

---

### Структура проекта

```
raghive/
├── app/
│   ├── page.tsx              # оболочка UI: каркас, вкладки, polling статусов
│   ├── layout.tsx, globals.css   # тема: палитра в переменных (тёмная/светлая)
│   └── api/                  # HTTP-роуты (тонкие — логика в lib/):
│                             # config, fs, health, index, search, collection,
│                             # embeddings, opencode-cleanup, auto-index, history,
│                             # collections, export, import, setup, open-path,
│                             # sources/scan, config/backup, update, version
├── lib/                      # ЯДРО — вся логика здесь
│   ├── types.ts              # все типы в одном файле
│   ├── config.ts             # дефолты, merge, маскировка ключа
│   ├── qdrant.ts             # тонкий REST-клиент Qdrant
│   ├── embeddings.ts         # провайдеры: локальный сервер / облачный API / mock
│   ├── chunker.ts            # чтение файлов (кодировки) + нарезка
│   ├── manifest.ts           # инкрементальность: хеши файлов
│   ├── collection-meta.ts    # «отпечаток» модели коллекции
│   ├── indexer.ts            # конвейер индексации
│   ├── job.ts                # фоновая задача индексации + лог
│   ├── watcher.ts            # автоиндексация: вотчер или расписание
│   ├── retrieval.ts          # порог и умная отсечка выдачи
│   ├── hybrid.ts             # гибридный поиск: BM25 + слияние весов
│   ├── history.ts            # журнал прогонов (data/history.json)
│   ├── exporter.ts / importer.ts / import-job.ts   # экспорт/импорт чанков
│   ├── opencode-process.ts   # поиск/закрытие/запуск opencode
│   ├── opencode-cleanup.ts   # удаление кэша OpenCodeRAG
│   ├── settings-backup.ts    # авто-копии настроек
│   ├── jsonc.ts              # аккуратная правка opencode.jsonc
│   └── hotkeys.ts            # горячие клавиши (localStorage)
├── components/               # UI
│   ├── Sidebar.tsx           # боковое меню (сворачивается)
│   ├── LogDock.tsx           # лог на всех вкладках
│   ├── HotkeysCard.tsx / VersionBadge.tsx
│   ├── FolderBrowser.tsx / ImportModal.tsx / ImportProgress.tsx
│   └── tabs/*.tsx            # по файлу на вкладку
├── mcp/search.mjs            # MCP-сервер для opencode (чистый JS)
├── instrumentation.ts        # старт фоновых сервисов (вотчер, авто-бэкап)
├── start.bat                 # Windows-лончер
└── data/                     # создаётся автоматически (конфиг, манифест, история)
```

Правило одно: **логика — в `lib/`, HTTP — в `app/api/`, экраны — в `components/`**. Код снабжён подробными комментариями.

---

### Частые проблемы

| Симптом | Причина и что делать |
|---|---|
| Бейдж Qdrant красный | `docker start qdrant`; проверьте URL в «Настройках» |
| «Модель не найдена» | `ollama pull qwen3-embedding:4b`; Ollama запущена? |
| «Коллекция создана под dim=X, а эмбеддер даёт dim=Y» | сменилась модель. «Настройки» → «Пересоздать коллекцию» → «Полная пересборка» |
| Поиск возвращает бред | либо включён mock-эмбеддер, либо коллекция под другую модель (см. выше) |
| Поиск ничего не находит, но лучший вес высокий | поднимите порог/долю в «Настройках выдачи» — отсечка слишком строгая |
| `.docx` почти пустой | файл может быть «старым» .doc (не .docx) — пересохраните как .docx |
| `.pdf` почти пустой | скан-картинка без текстового слоя — OCR в проекте нет; распознайте PDF заранее |
| Русский текст в файле «мусором» | файл в экзотической кодировке. Поддерживаются UTF-8/UTF-16 (с BOM и без) и cp1251; пересохраните файл в UTF-8, если не помогло |
| opencode не видит инструменты | веб-приложение запущено? путь в `command` правильный? `node -v` ≥ 20? |
| «API-ключ» ошибка 401 | неверный ключ; он хранится в `data/config.json`, в UI скрыт |
| Сбой во время индексации | ничего страшного: манифест атомарный, запустите индексацию снова |

---

### Ограничения

- Работает только на localhost, без авторизации — это личный инструмент на одной машине.
- Одна коллекция Qdrant за раз (имя меняется в «Настройках»).
- Гибридный поиск есть (режимы A и B), реранкера пока нет.
- PDF читается только если в нём есть текстовый слой; сканы не распознаются.
- Автоиндексация работает, пока запущено приложение.

---

### Лицензия

**PolyForm Noncommercial 1.0.0** ([текст](LICENSE)): код можно читать, менять и использовать для некоммерческих целей. Для коммерческого использования (включая продажу продуктов на его основе) нужна отдельная лицензия от автора — см. [COMMERCIAL.md](COMMERCIAL.md).
