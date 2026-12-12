import type { HttpRequestPayload, KeyValueItem } from "@/types/api";

export function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyKv(key = "", value = "", enabled = true): KeyValueItem {
  return {
    id: createId(),
    key,
    value,
    enabled,
    description: "",
  };
}

/**
 * Extracts query parameters from a URL string without losing partial typing.
 */
export function parseQueryParamsFromUrl(rawUrl: string): KeyValueItem[] {
  const qIndex = rawUrl.indexOf("?");
  if (qIndex === -1) return [];
  const queryPart = rawUrl.slice(qIndex + 1).split("#")[0];
  if (!queryPart) return [];

  const params: KeyValueItem[] = [];
  for (const pair of queryPart.split("&")) {
    if (!pair) continue;
    const eqIndex = pair.indexOf("=");
    if (eqIndex === -1) {
      params.push(createEmptyKv(safeDecode(pair), "", true));
    } else {
      const k = safeDecode(pair.slice(0, eqIndex));
      const v = safeDecode(pair.slice(eqIndex + 1));
      params.push(createEmptyKv(k, v, true));
    }
  }
  return params;
}

/**
 * Rebuilds URL string by updating its query string from KeyValueItem[] while preserving base URL & hash.
 */
export function buildUrlWithParams(rawUrl: string, params: KeyValueItem[]): string {
  const hashIndex = rawUrl.indexOf("#");
  const hash = hashIndex >= 0 ? rawUrl.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
  const qIndex = withoutHash.indexOf("?");
  const base = qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash;

  const enabled = params.filter((p) => p.enabled && p.key.trim().length > 0);
  if (enabled.length === 0) {
    return `${base}${hash}`;
  }

  const qs = enabled
    .map((p) => `${encodeURIComponent(p.key.trim())}=${encodeURIComponent(p.value)}`)
    .join("&");
  return `${base}?${qs}${hash}`;
}

/**
 * Extracts :param path parameter names from a URL path (e.g. /users/:id/posts/:postId).
 */
export function extractPathParamKeys(rawUrl: string): string[] {
  const withoutQuery = rawUrl.split("?")[0].split("#")[0];
  // Strip protocol + host so port numbers like :8080 aren't mistaken for path params
  const pathPart = withoutQuery.replace(/^https?:\/\/[^/]*/i, "");
  const matches = pathPart.match(/:([A-Za-z_][A-Za-z0-9_]*)/g) ?? [];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const m of matches) {
    const key = m.slice(1);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

/**
 * Parses bulk key:value lines (one per line, `//` or `#` disables a line).
 */
export function parseBulkKeyValue(text: string): KeyValueItem[] {
  const items: KeyValueItem[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let enabled = true;
    let content = line;
    if (content.startsWith("//")) {
      enabled = false;
      content = content.slice(2).trim();
    }
    const colonIdx = content.indexOf(":");
    if (colonIdx === -1) {
      items.push(createEmptyKv(content, "", enabled));
    } else {
      items.push(
        createEmptyKv(
          content.slice(0, colonIdx).trim(),
          content.slice(colonIdx + 1).trim(),
          enabled
        )
      );
    }
  }
  return items;
}

export function serializeBulkKeyValue(items: KeyValueItem[]): string {
  return items
    .filter((i) => i.key.trim() !== "" || i.value.trim() !== "")
    .map((i) => `${i.enabled ? "" : "// "}${i.key}: ${i.value}`)
    .join("\n");
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

/**
 * Formats a JSON string with 2-space indentation; returns error info on invalid JSON.
 */
export function formatJson(raw: string): { ok: true; formatted: string } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw);
    return { ok: true, formatted: JSON.stringify(parsed, null, 2) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid JSON" };
  }
}

/**
 * Formats byte count into human-readable string (B, KB, MB).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Formats duration in milliseconds.
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Generates an equivalent cURL command for a request.
 */
export function generateCurl(req: Pick<HttpRequestPayload, "method" | "url" | "params" | "headers" | "auth" | "body">): string {
  let finalUrl = buildUrlWithParams(req.url.trim() || "https://example.com", req.params);
  if (req.auth.type === "apiKey" && req.auth.addTo === "query" && req.auth.key.trim()) {
    const sep = finalUrl.includes("?") ? "&" : "?";
    finalUrl += `${sep}${encodeURIComponent(req.auth.key.trim())}=${encodeURIComponent(req.auth.value)}`;
  }

  const parts: string[] = [`curl -X ${req.method} '${escapeShell(finalUrl)}'`];

  for (const h of req.headers) {
    if (h.enabled && h.key.trim()) {
      parts.push(`  -H '${escapeShell(`${h.key.trim()}: ${h.value}`)}'`);
    }
  }

  if (req.auth.type === "bearer" || req.auth.type === "jwt") {
    if (req.auth.token.trim()) {
      const prefix = req.auth.prefix?.trim() || "Bearer";
      parts.push(`  -H 'Authorization: ${escapeShell(`${prefix} ${req.auth.token.trim()}`)}'`);
    }
  } else if (req.auth.type === "basic") {
    parts.push(`  -u '${escapeShell(`${req.auth.username}:${req.auth.password}`)}'`);
  } else if (req.auth.type === "apiKey" && req.auth.addTo === "header" && req.auth.key.trim()) {
    parts.push(`  -H '${escapeShell(`${req.auth.key.trim()}: ${req.auth.value}`)}'`);
  } else if (req.auth.type === "oauth2" && req.auth.accessToken.trim()) {
    const tt = req.auth.tokenType?.trim() || "Bearer";
    parts.push(`  -H 'Authorization: ${escapeShell(`${tt} ${req.auth.accessToken.trim()}`)}'`);
  }

  if (req.body.mode === "raw" && req.body.content) {
    parts.push(`  --data-raw '${escapeShell(req.body.content)}'`);
  } else if (req.body.mode === "urlencoded") {
    for (const item of req.body.items.filter((i) => i.enabled && i.key.trim())) {
      parts.push(`  --data-urlencode '${escapeShell(`${item.key}=${item.value}`)}'`);
    }
  } else if (req.body.mode === "formdata") {
    for (const item of req.body.items.filter((i) => i.enabled && i.key.trim())) {
      if (item.fieldType === "file") {
        parts.push(`  -F '${escapeShell(`${item.key}=@${item.value}`)}'`);
      } else {
        parts.push(`  -F '${escapeShell(`${item.key}=${item.value}`)}'`);
      }
    }
  } else if (req.body.mode === "binary" && req.body.filePath) {
    parts.push(`  --data-binary '@${escapeShell(req.body.filePath)}'`);
  }

  return parts.join(" \\\n");
}

function escapeShell(s: string): string {
  return s.replace(/'/g, `'\\''`);
}

export function detectResponseLanguage(contentType: string, body: string): "json" | "xml" | "html" | "javascript" | "plaintext" {
  const ct = contentType.toLowerCase();
  if (ct.includes("json")) return "json";
  if (ct.includes("html")) return "html";
  if (ct.includes("xml")) return "xml";
  if (ct.includes("javascript")) return "javascript";
  const trimmed = body.trim();
  if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      return "plaintext";
    }
  }
  if (trimmed.startsWith("<!DOCTYPE html") || trimmed.startsWith("<html")) return "html";
  if (trimmed.startsWith("<?xml")) return "xml";
  return "plaintext";
}
