import type { AuthConfig, BodyConfig, HttpRequestPayload, VariableItem } from "@/types/api";
import { createId } from "@/utils/http";

export type VariableScope = "global" | "collection" | "environment" | "data" | "local";

export interface ResolvedVariable {
  key: string;
  value: string;
  scope: VariableScope;
  isSecret: boolean;
}

export interface VariableScopeInputs {
  global?: VariableItem[];
  collection?: VariableItem[];
  environment?: VariableItem[];
  data?: Record<string, string>;
  local?: Record<string, string>;
}

/**
 * Builds a merged variable map respecting priority (lowest -> highest):
 * 1. Global  2. Collection  3. Environment  4. Data  5. Local
 */
export function buildVariableMap(inputs: VariableScopeInputs): Map<string, ResolvedVariable> {
  const map = new Map<string, ResolvedVariable>();

  const applyList = (items: VariableItem[] | undefined, scope: VariableScope) => {
    if (!items) return;
    for (const item of items) {
      if (!item.enabled || !item.key.trim()) continue;
      const effectiveValue = item.currentValue !== "" ? item.currentValue : item.initialValue;
      map.set(item.key.trim(), {
        key: item.key.trim(),
        value: effectiveValue,
        scope,
        isSecret: item.isSecret,
      });
    }
  };

  const applyRecord = (rec: Record<string, string> | undefined, scope: VariableScope) => {
    if (!rec) return;
    for (const [k, v] of Object.entries(rec)) {
      if (!k.trim()) continue;
      map.set(k.trim(), {
        key: k.trim(),
        value: String(v),
        scope,
        isSecret: false,
      });
    }
  };

  applyList(inputs.global, "global");
  applyList(inputs.collection, "collection");
  applyList(inputs.environment, "environment");
  applyRecord(inputs.data, "data");
  applyRecord(inputs.local, "local");

  return map;
}

function resolveDynamicVar(name: string): string | null {
  switch (name) {
    case "$timestamp":
      return String(Math.floor(Date.now() / 1000));
    case "$isoTimestamp":
      return new Date().toISOString();
    case "$randomInt":
      return String(Math.floor(Math.random() * 1000));
    case "$guid":
      return createId();
    default:
      return null;
  }
}

const TEMPLATE_REGEX = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/**
 * Resolves `{{variable_name}}` placeholders in a string, supporting up to 5 nested passes.
 */
export function resolveTemplate(
  input: string,
  varMap: Map<string, ResolvedVariable>,
  maxDepth = 5
): string {
  if (!input || !input.includes("{{")) return input;
  let current = input;
  for (let depth = 0; depth < maxDepth; depth++) {
    let changed = false;
    const next = current.replace(TEMPLATE_REGEX, (match, key: string) => {
      const dynamic = resolveDynamicVar(key);
      if (dynamic !== null) {
        changed = true;
        return dynamic;
      }
      const found = varMap.get(key);
      if (found !== undefined) {
        changed = true;
        return found.value;
      }
      return match;
    });
    current = next;
    if (!changed) break;
  }
  return current;
}

/**
 * Extracts all unique variable keys referenced via `{{key}}` in a string.
 */
export function extractTemplateVariables(input: string): string[] {
  if (!input || !input.includes("{{")) return [];
  const seen = new Set<string>();
  const keys: string[] = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(TEMPLATE_REGEX.source, "g");
  while ((match = regex.exec(input)) !== null) {
    const key = match[1];
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

/**
 * Resolves all `{{variables}}` across an entire HttpRequestPayload before sending.
 */
export function resolveRequestPayload(
  payload: HttpRequestPayload,
  varMap: Map<string, ResolvedVariable>
): HttpRequestPayload {
  const r = (s: string) => resolveTemplate(s, varMap);

  const auth: AuthConfig = (() => {
    switch (payload.auth.type) {
      case "none":
        return { type: "none" };
      case "basic":
        return {
          type: "basic",
          username: r(payload.auth.username),
          password: r(payload.auth.password),
        };
      case "bearer":
        return {
          type: "bearer",
          token: r(payload.auth.token),
          prefix: r(payload.auth.prefix),
        };
      case "jwt":
        return {
          type: "jwt",
          token: r(payload.auth.token),
          prefix: r(payload.auth.prefix),
        };
      case "apiKey":
        return {
          type: "apiKey",
          key: r(payload.auth.key),
          value: r(payload.auth.value),
          addTo: payload.auth.addTo,
        };
      case "oauth2":
        return {
          ...payload.auth,
          accessToken: r(payload.auth.accessToken),
          tokenType: r(payload.auth.tokenType),
        };
    }
  })();

  const body: BodyConfig = (() => {
    switch (payload.body.mode) {
      case "none":
        return { mode: "none" };
      case "raw":
        return {
          mode: "raw",
          language: payload.body.language,
          content: r(payload.body.content),
        };
      case "urlencoded":
        return {
          mode: "urlencoded",
          items: payload.body.items.map((i) => ({
            ...i,
            key: r(i.key),
            value: r(i.value),
          })),
        };
      case "formdata":
        return {
          mode: "formdata",
          items: payload.body.items.map((i) => ({
            ...i,
            key: r(i.key),
            value: i.fieldType === "text" ? r(i.value) : i.value,
          })),
        };
      case "binary":
        return { mode: "binary", filePath: payload.body.filePath };
    }
  })();

  return {
    ...payload,
    url: r(payload.url),
    params: payload.params.map((p) => ({ ...p, key: r(p.key), value: r(p.value) })),
    pathParams: payload.pathParams.map((p) => ({ ...p, key: r(p.key), value: r(p.value) })),
    headers: payload.headers.map((h) => ({ ...h, key: r(h.key), value: r(h.value) })),
    auth,
    body,
  };
}
