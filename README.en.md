<h1 align="center">
  <img src="image/RAGHive-logo.png" alt="RAGHive logo" width="80" align="absmiddle" />
  RAGHive
</h1>

<p align="center">
  <a href="README.md">Русский</a> · <b>English</b>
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
- **Auto-indexing** at the bottom: two **mutually exclusive** modes (enabling one disables the other) — **on file changes** (server-side watcher, debounce) and **on a schedule** ("every N minutes/hours/days"). The status shows the mode, watched folders, pending changes, next and last run. It runs on the server while the app is running, even with the tab closed.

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
