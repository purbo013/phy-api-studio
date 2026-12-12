import type {
  AuthConfig,
  BodyConfig,
  FormDataItem,
  HttpMethod,
  KeyValueItem,
  RawLanguage,
} from "@/types/api";
import { HTTP_METHODS } from "@/types/api";
import { createEmptyKv, createId, parseQueryParamsFromUrl } from "@/utils/http";

export interface ParsedCurlRequest {
  name: string;
  method: HttpMethod;
  url: string;
  params: KeyValueItem[];
  headers: KeyValueItem[];
  auth: AuthConfig;
  body: BodyConfig;
}

export type CurlImportResult =
  | { ok: true; request: ParsedCurlRequest; warnings: string[] }
  | { ok: false; errors: string[] };

/**
 * Tokenizes a POSIX/PowerShell-like cURL command string handling single/double quotes and line continuations.
 */
function tokenizeShell(input: string): string[] {
  const normalized = input
    .replace(/\\\r?\n/g, " ")
    .replace(/\^\r?\n/g, " ")
    .trim();

  const tokens: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let hasToken = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (inDouble) {
      if (ch === "\\" && i + 1 < normalized.length) {
        const next = normalized[i + 1];
        if (next === '"' || next === "\\" || next === "$") {
          current += next;
          i++;
          continue;
        }
      }
      if (ch === '"') {
        inDouble = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      hasToken = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      hasToken = true;
      continue;
    }
    if (ch === "\\" && i + 1 < normalized.length) {
      current += normalized[i + 1];
      hasToken = true;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

export function parseCurlCommand(rawInput: string): CurlImportResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, errors: ["cURL input is empty."] };
  }

  const tokens = tokenizeShell(trimmed);
  if (tokens.length === 0) {
    return { ok: false, errors: ["Could not parse cURL tokens."] };
  }

  let idx = 0;
  if (tokens[0].toLowerCase() === "curl" || tokens[0].toLowerCase() === "curl.exe") {
    idx = 1;
  }

  let explicitMethod: HttpMethod | null = null;
  let url = "";
  const headers: KeyValueItem[] = [];
  let auth: AuthConfig = { type: "none" };
  const rawDataParts: string[] = [];
  const urlencodedParts: KeyValueItem[] = [];
  const formDataParts: FormDataItem[] = [];
  let forceGet = false;
  const warnings: string[] = [];

  for (; idx < tokens.length; idx++) {
    const tok = tokens[idx];

    if (tok === "-X" || tok === "--request") {
      const m = (tokens[++idx] ?? "").toUpperCase() as HttpMethod;
      if (HTTP_METHODS.includes(m)) {
        explicitMethod = m;
      } else {
        warnings.push(`Unknown HTTP method "${m}", defaulting to GET.`);
      }
    } else if (tok === "-H" || tok === "--header") {
      const headerStr = tokens[++idx] ?? "";
      const colonIdx = headerStr.indexOf(":");
      if (colonIdx > 0) {
        const key = headerStr.slice(0, colonIdx).trim();
        const value = headerStr.slice(colonIdx + 1).trim();
        if (key.toLowerCase() === "authorization" && /^bearer\s+/i.test(value)) {
          auth = {
            type: "bearer",
            prefix: "Bearer",
            token: value.replace(/^bearer\s+/i, "").trim(),
          };
        } else {
          headers.push(createEmptyKv(key, value, true));
        }
      }
    } else if (tok === "-u" || tok === "--user") {
      const creds = tokens[++idx] ?? "";
      const colonIdx = creds.indexOf(":");
      if (colonIdx >= 0) {
        auth = {
          type: "basic",
          username: creds.slice(0, colonIdx),
          password: creds.slice(colonIdx + 1),
        };
      } else {
        auth = { type: "basic", username: creds, password: "" };
      }
    } else if (
      tok === "-d" ||
      tok === "--data" ||
      tok === "--data-raw" ||
      tok === "--data-binary" ||
      tok === "--data-ascii"
    ) {
      const val = tokens[++idx] ?? "";
      rawDataParts.push(val);
    } else if (tok === "--data-urlencode") {
      const val = tokens[++idx] ?? "";
      const eqIdx = val.indexOf("=");
      if (eqIdx >= 0) {
        urlencodedParts.push(createEmptyKv(val.slice(0, eqIdx), val.slice(eqIdx + 1), true));
      } else {
        urlencodedParts.push(createEmptyKv(val, "", true));
      }
    } else if (tok === "-F" || tok === "--form") {
      const val = tokens[++idx] ?? "";
      const eqIdx = val.indexOf("=");
      if (eqIdx > 0) {
        const key = val.slice(0, eqIdx);
        const rawVal = val.slice(eqIdx + 1);
        const isFile = rawVal.startsWith("@");
        formDataParts.push({
          id: createId(),
          key,
          value: isFile ? rawVal.slice(1) : rawVal,
          fieldType: isFile ? "file" : "text",
          enabled: true,
          contentType: "",
        });
      }
    } else if (tok === "-G" || tok === "--get") {
      forceGet = true;
    } else if (tok === "-A" || tok === "--user-agent") {
      const ua = tokens[++idx] ?? "";
      headers.push(createEmptyKv("User-Agent", ua, true));
    } else if (tok === "-b" || tok === "--cookie") {
      const cookieVal = tokens[++idx] ?? "";
      headers.push(createEmptyKv("Cookie", cookieVal, true));
    } else if (tok === "--url") {
      url = tokens[++idx] ?? "";
    } else if (
      tok === "-L" ||
      tok === "--location" ||
      tok === "-s" ||
      tok === "--silent" ||
      tok === "-S" ||
      tok === "--show-error" ||
      tok === "-k" ||
      tok === "--insecure" ||
      tok === "-i" ||
      tok === "--include" ||
      tok === "-v" ||
      tok === "--verbose" ||
      tok === "--compressed"
    ) {
      continue;
    } else if (tok.startsWith("-")) {
      // Unknown flag: skip its argument if next token doesn't look like a flag or URL
      warnings.push(`Ignored unsupported cURL option: ${tok}`);
    } else if (!url) {
      url = tok;
    }
  }

  if (!url) {
    return { ok: false, errors: ["No URL found in the cURL command."] };
  }

  let body: BodyConfig = { mode: "none" };
  let params = parseQueryParamsFromUrl(url);

  if (forceGet) {
    for (const part of rawDataParts) {
      for (const pair of part.split("&")) {
        const eqIdx = pair.indexOf("=");
        if (eqIdx >= 0) {
          params.push(createEmptyKv(pair.slice(0, eqIdx), pair.slice(eqIdx + 1), true));
        }
      }
    }
    params = [...params, ...urlencodedParts];
  } else if (formDataParts.length > 0) {
    body = { mode: "formdata", items: formDataParts };
  } else if (urlencodedParts.length > 0) {
    body = { mode: "urlencoded", items: urlencodedParts };
  } else if (rawDataParts.length > 0) {
    const combined = rawDataParts.join("&");
    const ctHeader = headers.find((h) => h.key.toLowerCase() === "content-type")?.value.toLowerCase() ?? "";
    if (ctHeader.includes("application/x-www-form-urlencoded")) {
      const items = combined
        .split("&")
        .filter(Boolean)
        .map((pair) => {
          const eq = pair.indexOf("=");
          return eq >= 0
            ? createEmptyKv(decodeURIComponent(pair.slice(0, eq)), decodeURIComponent(pair.slice(eq + 1)), true)
            : createEmptyKv(pair, "", true);
        });
      body = { mode: "urlencoded", items };
    } else {
      let lang: RawLanguage = "text";
      if (ctHeader.includes("json") || isValidJson(combined)) lang = "json";
      else if (ctHeader.includes("xml")) lang = "xml";
      else if (ctHeader.includes("html")) lang = "html";
      else if (ctHeader.includes("javascript")) lang = "javascript";
      body = { mode: "raw", content: combined, language: lang };
    }
  }

  const hasBody = body.mode !== "none";
  const method: HttpMethod = forceGet
    ? "GET"
    : explicitMethod ?? (hasBody ? "POST" : "GET");

  const name = deriveRequestName(method, url);

  return {
    ok: true,
    request: {
      name,
      method,
      url,
      params,
      headers,
      auth,
      body,
    },
    warnings,
  };
}

function isValidJson(str: string): boolean {
  const t = str.trim();
  if (!(t.startsWith("{") || t.startsWith("["))) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
}

function deriveRequestName(method: HttpMethod, url: string): string {
  try {
    const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
    const cleanPath = parsed.pathname === "/" ? parsed.hostname : parsed.pathname;
    return `${method} ${cleanPath}`;
  } catch {
    return `${method} ${url.slice(0, 40)}`;
  }
}
