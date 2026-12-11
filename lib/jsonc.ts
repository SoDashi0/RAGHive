// =============================================================================
// lib/jsonc.ts - careful work with JSONC (JSON with comments).
//
// The opencode config is often opencode.jsonc with comments, and those must
// not be lost. Therefore:
//   * for READING - stripJsonc() -> plain JSON.parse;
//   * for WRITING - a targeted insert/replace of the needed text fragment,
//     while everything else (comments, order, formatting) stays as it was.
//
// All functions are pure (strings only), so they are easy to cover with tests.
// =============================================================================

/** Index of the closing quote of a string starting at start (honouring \\"). */
function scanString(raw: string, start: number): number {
  let i = start + 1;
  while (i < raw.length) {
    if (raw[i] === "\\") {
      i += 2;
      continue;
    }
    if (raw[i] === '"') return i;
    i++;
  }
  return raw.length - 1;
}

/** Skip whitespace and comments. */
function skipWs(raw: string, i: number, to = raw.length): number {
  while (i < to) {
    if (/\s/.test(raw[i])) {
      i++;
      continue;
    }
    if (raw[i] === "/" && raw[i + 1] === "/") {
      const nl = raw.indexOf("\n", i);
      i = nl < 0 ? to : nl + 1;
      continue;
    }
    if (raw[i] === "/" && raw[i + 1] === "*") {
      const end = raw.indexOf("*/", i + 2);
      i = end < 0 ? to : end + 2;
      continue;
    }
    break;
  }
  return i;
}

/** Strip comments and trailing commas so JSON.parse accepts JSONC. */
export function stripJsonc(raw: string): string {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '"') {
      const end = scanString(raw, i);
      out += raw.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "/") {
      const nl = raw.indexOf("\n", i);
      i = nl < 0 ? raw.length : nl;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "*") {
      const end = raw.indexOf("*/", i + 2);
      i = end < 0 ? raw.length : end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  // Trailing commas: ", }" and ", ]". (Enough for config validation.)
  return out.replace(/,\s*([}\]])/g, "$1");
}

/** Find the value of key within [from, to) and return its position. */
export function findKey(raw: string, key: string, from = 0, to = raw.length): number {
  let i = from;
  while (i < to) {
    if (raw[i] === '"') {
      const end = scanString(raw, i);
      const name = raw.slice(i + 1, end);
      const after = skipWs(raw, end + 1, to);
      if (name === key && raw[after] === ":") return skipWs(raw, after + 1, to);
      i = end + 1;
      continue;
    }
    if (raw[i] === "/" && raw[i + 1] === "/") {
      const nl = raw.indexOf("\n", i);
      i = nl < 0 ? to : nl;
      continue;
    }
    if (raw[i] === "/" && raw[i + 1] === "*") {
      const end = raw.indexOf("*/", i + 2);
      i = end < 0 ? to : end + 2;
      continue;
    }
    i++;
  }
  return -1;
}

/** Index of the matching closing bracket for the object/array opened at start. */
export function findMatchingBrace(raw: string, start: number): number {
  const open = raw[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let i = start;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '"') {
      i = scanString(raw, i) + 1;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "/") {
      const nl = raw.indexOf("\n", i);
      i = nl < 0 ? raw.length : nl;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "*") {
      const end = raw.indexOf("*/", i + 2);
      i = end < 0 ? raw.length : end + 2;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/** Indented JSON where every line after the first is shifted by indent. */
function entryText(entry: Record<string, unknown>, indent: string): string {
  return JSON.stringify(entry, null, 2)
    .split("\n")
    .join("\n" + indent);
}

/**
 * Insert or update mcp.servers["raghive"] in JSONC text without touching
 * comments or the rest of the file.
 * Throws a clear error if the file structure is unexpected.
 */
export function upsertMcpServerJsonc(
  raw: string,
  entry: Record<string, unknown>,
): string {
  const mcpPos = findKey(raw, "mcp");

  // --- no mcp: insert before the closing brace of the root object ---
  if (mcpPos < 0) {
    const last = raw.lastIndexOf("}");
    if (last < 0) throw new Error("конфиг не похож на JSON-объект");
    const head = raw.slice(0, last).trimEnd();
    const comma = head.endsWith("{") || head.endsWith(",") ? "" : ",";
    const body = `\n  "mcp": {\n    "servers": {\n      "raghive": ${entryText(entry, "      ")}\n    }\n  }`;
    return head + comma + body + "\n" + raw.slice(last);
  }

  if (raw[mcpPos] !== "{") throw new Error("mcp в конфиге — не объект");
  const mcpEnd = findMatchingBrace(raw, mcpPos);
  if (mcpEnd < 0) throw new Error("не удалось найти конец объекта mcp");

  const serversPos = findKey(raw, "servers", mcpPos, mcpEnd);

  // --- mcp exists, servers does not ---
  if (serversPos < 0) {
    const insertAt = mcpPos + 1;
    const empty = raw.slice(insertAt).trimStart().startsWith("}");
    const snippet = `\n    "servers": {\n      "raghive": ${entryText(entry, "      ")}\n    }${empty ? "\n  " : ","}`;
    return raw.slice(0, insertAt) + snippet + raw.slice(insertAt);
  }

  if (raw[serversPos] !== "{") throw new Error("mcp.servers в конфиге — не объект");
  const serversEnd = findMatchingBrace(raw, serversPos);
  if (serversEnd < 0) throw new Error("не удалось найти конец mcp.servers");

  const existingPos = findKey(raw, "raghive", serversPos, serversEnd);

  // --- entry already exists: replace the whole value ---
  if (existingPos >= 0) {
    const valueEnd = raw[existingPos] === "{" ? findMatchingBrace(raw, existingPos) : -1;
    if (valueEnd < 0) throw new Error("существующая запись raghive не в формате объекта");
    return raw.slice(0, existingPos) + entryText(entry, "      ") + raw.slice(valueEnd + 1);
  }

  // --- no entry: insert at the beginning of servers ---
  const insertAt = serversPos + 1;
  const empty = raw.slice(insertAt).trimStart().startsWith("}");
  const snippet = `\n      "raghive": ${entryText(entry, "      ")}${empty ? "\n    " : ","}`;
  return raw.slice(0, insertAt) + snippet + raw.slice(insertAt);
}
