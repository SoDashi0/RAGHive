#!/usr/bin/env node
// =============================================================================
// mcp/search.mjs - MCP server: connects your RAG base to opencode.
//
// HOW IT WORKS:
//   opencode launches this script as a child process (stdio transport)
//   and talks to it over the MCP protocol. On every tool call the script
//   calls the RAGHive HTTP API (the web app) and returns the result to the
//   agent. So IMPORTANT: the web app must be running (`npm start`),
//   otherwise the tools return a connection error.
//
// HOW TO CONNECT TO OPENCODE (in opencode.json):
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
//   (use your own path; if your opencode is older and expects "mcp"
//    without "servers" - try the variant from the README, "Connecting opencode")
//
// ENVIRONMENT VARIABLES:
//   RAGHIVE_URL - web app address (default http://127.0.0.1:3000).
//   The older names OPENRAG_URL and RAG_CONSOLE_URL are still supported.
// =============================================================================

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE_URL = (process.env.RAGHIVE_URL ?? process.env.OPENRAG_URL ?? process.env.RAG_CONSOLE_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");

/** HTTP request to RAGHive with a clear error instead of a silent hang. */
async function callApi(path) {
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new Error(
      `RAGHive is not responding at ${BASE_URL}. Start the web app: npm start (${err.message})`,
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
// Chunk budget for one user question.
// The agent may call search several times within one answer.
// To prevent collecting more than configured in RAGHive, a series of
// calls shares ONE budget: it resets after 90 seconds of silence
// (the next question). Each call's limit is also capped by the setting.
// ---------------------------------------------------------------------------
const BUDGET_WINDOW_MS = 90_000;
let budget = { left: Number.POSITIVE_INFINITY, resetAt: 0 };

/** How many chunks may be requested now. */
async function takeBudget(requestedLimit) {
  const now = Date.now();
  if (now >= budget.resetAt) {
    let configured = 10;
    try {
      const config = await callApi("/api/config");
      configured = Number(config?.retrieval?.limit) || 10;
    } catch {
      // If the config is unreachable, the server caps the request itself.
    }
    budget = { left: configured, resetAt: now + BUDGET_WINDOW_MS };
  }
  budget.resetAt = now + BUDGET_WINDOW_MS; // скользящее окно
  const allowed = Math.max(0, Math.floor(Math.min(requestedLimit ?? budget.left, budget.left)));
  return { allowed, left: Math.floor(budget.left) };
}

// ---------------------------------------------------------------------------
// Tool 1: rag_search - semantic search over the base.
// The agent calls it when it needs context from your files.
// ---------------------------------------------------------------------------
server.tool(
  "rag_search",
  "Semantic search over the personal knowledge base (Qdrant RAG). Use it when the question concerns the contents of indexed folders: lore, characters, facts, documents. One call per question: repeated calls share the chunk budget configured in RAGHive.",
  {
    query: z.string().describe("The search query in natural language"),
    limit: z.number().int().min(1).max(25).optional().describe("How many chunks to return (capped by the RAGHive setting; defaults to it)"),
    source: z.string().optional().describe("Filter: search only in files of the source whose path contains this substring"),
  },
  async ({ query, limit, source }) => {
    // Series budget: several calls in a row cannot exceed the setting.
    const b = await takeBudget(limit);
    if (b.allowed <= 0) {
      return {
        content: [
          {
            type: "text",
            text: "The RAG budget for this question is exhausted (several searches in a row). Formulate one precise query or wait for the next user question.",
          },
        ],
      };
    }

    const params = new URLSearchParams({ q: query, limit: String(b.allowed), agent: "1" });
    if (source) params.set("source", source);
    const data = await callApi(`/api/search?${params.toString()}`);
    // Subtract what was spent from the series budget.
    budget.left = Math.max(0, budget.left - data.results.length);
    const note = `

[RAG budget: returned ${data.results.length}, ${Math.floor(budget.left)} left until the next question]`;

    if (!data.results.length) {
      // Show the weights: it helps the agent see the base answered but failed the threshold.
      const details =
        typeof data.maxScore === "number"
          ? ` Best weight ${data.maxScore.toFixed(3)}, cutoff ${Number(data.cutoff ?? 0).toFixed(3)}.`
          : "";
      return {
        content: [
          {
            type: "text",
            text: `Nothing found for “${query}”.${details} Try rephrasing or check the retrieval settings in RAGHive.${note}`,
          },
        ],
      };
    }

    // Response format: markdown with paths and scores is easiest for the agent.
    const text = data.results
      .map((r, i) => {
        const head = `### ${i + 1}. ${r.relPath} (chunk ${r.chunkIndex}, score ${r.score.toFixed(3)})`;
        return `${head}\n\`\`\`\n${r.text}\n\`\`\``;
      })
      .join("\n\n");
    return { content: [{ type: "text", text: text + note }] };
  },
);

// ---------------------------------------------------------------------------
// Tool 2: rag_status - base health, so the agent can diagnose itself.
// ---------------------------------------------------------------------------
server.tool(
  "rag_status",
  "RAG base status: is Qdrant alive, how many points, under which model.",
  {},
  async () => {
    const health = await callApi("/api/health");
    const lines = [
      `Qdrant: ${health.qdrant.ok ? `ok (${health.qdrant.version})` : "UNAVAILABLE"}`,
      `Embedder: ${health.embedding.provider}${health.embedding.ok ? "" : ` — ${health.embedding.error ?? "error"}`}`,
      health.collection.exists
        ? `Collection: ${health.collection.pointsCount ?? 0} points, dim=${health.collection.dim}`
        : "Collection not created — run indexing in RAGHive.",
    ];
    return { content: [{ type: "text", text: lines.join("\n") }] };
  },
);

// Start the stdio transport: opencode talks to us from here.
const transport = new StdioServerTransport();
await server.connect(transport);
