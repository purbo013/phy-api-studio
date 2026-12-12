import type {
  AuthConfig,
  BodyConfig,
  Collection,
  Environment,
  FormDataItem,
  HttpMethod,
  KeyValueItem,
  RawLanguage,
  SavedRequest,
  VariableItem,
} from "@/types/api";
import { HTTP_METHODS } from "@/types/api";
import { createEmptyKv, createId } from "@/utils/http";

export interface ImportedRequestNode {
  name: string;
  description: string;
  method: HttpMethod;
  url: string;
  params: KeyValueItem[];
  headers: KeyValueItem[];
  auth: AuthConfig;
  body: BodyConfig;
  scripts: { preRequest: string; postResponse: string };
}

export interface ImportedFolderNode {
  name: string;
  description: string;
  folders: ImportedFolderNode[];
  requests: ImportedRequestNode[];
}

export interface PostmanCollectionPreview {
  ok: true;
  collectionName: string;
  description: string;
  schemaVersion: "v2.0" | "v2.1" | "unknown";
  folderCount: number;
  requestCount: number;
  variableCount: number;
  rootFolder: ImportedFolderNode;
  variables: Omit<VariableItem, "scopeId">[];
  warnings: string[];
}

export type PostmanCollectionImportResult =
  | PostmanCollectionPreview
  | { ok: false; errors: string[] };

export interface PostmanEnvironmentPreview {
  ok: true;
  name: string;
  variables: Omit<VariableItem, "scopeId">[];
  warnings: string[];
}

export type PostmanEnvironmentImportResult =
  | PostmanEnvironmentPreview
  | { ok: false; errors: string[] };

/**
 * Parses and validates a Postman Collection v2.0 or v2.1 JSON string.
 */
export function parsePostmanCollection(jsonText: string): PostmanCollectionImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : "Parse error"}`],
    };
  }

  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["Root JSON value must be an object."] };
  }

  const obj = raw as Record<string, unknown>;
  const info = obj.info as Record<string, unknown> | undefined;
  const items = obj.item;

  if (!info || typeof info !== "object" || typeof info.name !== "string") {
    return {
      ok: false,
      errors: ["Missing required Postman 'info.name' field. Make sure this is a Postman Collection v2.0/v2.1 export."],
    };
  }

  if (!Array.isArray(items)) {
    return { ok: false, errors: ["Missing required Postman 'item' array."] };
  }

  const schemaStr = typeof info.schema === "string" ? info.schema : "";
  const schemaVersion: "v2.0" | "v2.1" | "unknown" = schemaStr.includes("v2.1")
    ? "v2.1"
    : schemaStr.includes("v2.0")
      ? "v2.0"
      : "unknown";

  const warnings: string[] = [];
  if (schemaVersion === "unknown") {
    warnings.push("Collection schema URL is not recognized as v2.0 or v2.1; attempting best-effort import.");
  }

  let folderCount = 0;
  let requestCount = 0;

  function parseItems(list: unknown[]): {
    folders: ImportedFolderNode[];
    requests: ImportedRequestNode[];
  } {
    const folders: ImportedFolderNode[] = [];
    const requests: ImportedRequestNode[] = [];

    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : "Untitled";
      const description = extractDescription(item.description);

      if (Array.isArray(item.item)) {
        folderCount++;
        const nested = parseItems(item.item);
        folders.push({
          name,
          description,
          folders: nested.folders,
          requests: nested.requests,
        });
      } else if (item.request) {
        requestCount++;
        requests.push(parsePostmanRequest(name, description, item.request, item.event, warnings));
      }
    }

    return { folders, requests };
  }

  const parsedRoot = parseItems(items);

  const variables: Omit<VariableItem, "scopeId">[] = [];
  if (Array.isArray(obj.variable)) {
    for (const v of obj.variable) {
      if (!v || typeof v !== "object") continue;
      const vo = v as Record<string, unknown>;
      const key = typeof vo.key === "string" ? vo.key.trim() : "";
      if (!key) continue;
      const value = vo.value !== undefined && vo.value !== null ? String(vo.value) : "";
      variables.push({
        id: createId(),
        scopeType: "collection",
        key,
        initialValue: value,
        currentValue: value,
        isSecret: vo.type === "secret",
        enabled: vo.disabled !== true,
      });
    }
  }

  return {
    ok: true,
    collectionName: info.name.trim(),
    description: extractDescription(info.description),
    schemaVersion,
    folderCount,
    requestCount,
    variableCount: variables.length,
    rootFolder: {
      name: info.name.trim(),
      description: extractDescription(info.description),
      folders: parsedRoot.folders,
      requests: parsedRoot.requests,
    },
    variables,
    warnings,
  };
}

function parsePostmanRequest(
  name: string,
  itemDescription: string,
  reqRaw: unknown,
  eventsRaw: unknown,
  warnings: string[]
): ImportedRequestNode {
  if (typeof reqRaw === "string") {
    return {
      name,
      description: itemDescription,
      method: "GET",
      url: reqRaw,
      params: [],
      headers: [],
      auth: { type: "none" },
      body: { mode: "none" },
      scripts: { preRequest: "", postResponse: "" },
    };
  }

  const req = (reqRaw ?? {}) as Record<string, unknown>;
  const rawMethod = typeof req.method === "string" ? req.method.toUpperCase() : "GET";
  const method: HttpMethod = HTTP_METHODS.includes(rawMethod as HttpMethod)
    ? (rawMethod as HttpMethod)
    : "GET";

  // URL & query params
  let url = "";
  const params: KeyValueItem[] = [];
  if (typeof req.url === "string") {
    url = req.url;
  } else if (req.url && typeof req.url === "object") {
    const uo = req.url as Record<string, unknown>;
    if (typeof uo.raw === "string") {
      url = uo.raw;
    } else {
      const protocol = typeof uo.protocol === "string" ? `${uo.protocol}://` : "";
      const host = Array.isArray(uo.host) ? uo.host.join(".") : typeof uo.host === "string" ? uo.host : "";
      const path = Array.isArray(uo.path) ? `/${uo.path.join("/")}` : typeof uo.path === "string" ? uo.path : "";
      url = `${protocol}${host}${path}`;
    }
    if (Array.isArray(uo.query)) {
      for (const q of uo.query) {
        if (!q || typeof q !== "object") continue;
        const qo = q as Record<string, unknown>;
        params.push({
          id: createId(),
          key: String(qo.key ?? ""),
          value: String(qo.value ?? ""),
          enabled: qo.disabled !== true,
          description: extractDescription(qo.description),
        });
      }
    }
  }

  // Headers
  const headers: KeyValueItem[] = [];
  if (Array.isArray(req.header)) {
    for (const h of req.header) {
      if (!h || typeof h !== "object") continue;
      const ho = h as Record<string, unknown>;
      headers.push({
        id: createId(),
        key: String(ho.key ?? ""),
        value: String(ho.value ?? ""),
        enabled: ho.disabled !== true,
        description: extractDescription(ho.description),
      });
    }
  }

  // Auth (supports both v2.0 object and v2.1 array formats)
  const auth = parsePostmanAuth(req.auth, warnings);

  // Body
  const body = parsePostmanBody(req.body);

  // Scripts
  const scripts = { preRequest: "", postResponse: "" };
  if (Array.isArray(eventsRaw)) {
    for (const ev of eventsRaw) {
      if (!ev || typeof ev !== "object") continue;
      const evo = ev as Record<string, unknown>;
      const script = evo.script as Record<string, unknown> | undefined;
      const exec = Array.isArray(script?.exec) ? script.exec.join("\n") : "";
      if (evo.listen === "prerequest") scripts.preRequest = exec;
      if (evo.listen === "test") scripts.postResponse = exec;
    }
  }

  return {
    name,
    description: itemDescription || extractDescription(req.description),
    method,
    url,
    params,
    headers,
    auth,
    body,
    scripts,
  };
}

function getPostmanKvField(container: unknown, key: string): string {
  if (!container) return "";
  if (Array.isArray(container)) {
    const found = container.find(
      (item) => item && typeof item === "object" && (item as Record<string, unknown>).key === key
    ) as Record<string, unknown> | undefined;
    return found?.value !== undefined && found?.value !== null ? String(found.value) : "";
  }
  if (typeof container === "object") {
    const val = (container as Record<string, unknown>)[key];
    return val !== undefined && val !== null ? String(val) : "";
  }
  return "";
}

function parsePostmanAuth(authRaw: unknown, warnings: string[]): AuthConfig {
  if (!authRaw || typeof authRaw !== "object") return { type: "none" };
  const ao = authRaw as Record<string, unknown>;
  const type = typeof ao.type === "string" ? ao.type.toLowerCase() : "noauth";

  if (type === "noauth" || type === "none") return { type: "none" };
  if (type === "basic") {
    return {
      type: "basic",
      username: getPostmanKvField(ao.basic, "username"),
      password: getPostmanKvField(ao.basic, "password"),
    };
  }
  if (type === "bearer") {
    return {
      type: "bearer",
      token: getPostmanKvField(ao.bearer, "token"),
      prefix: "Bearer",
    };
  }
  if (type === "apikey") {
    const inWhere = getPostmanKvField(ao.apikey, "in");
    return {
      type: "apiKey",
      key: getPostmanKvField(ao.apikey, "key"),
      value: getPostmanKvField(ao.apikey, "value"),
      addTo: inWhere === "query" ? "query" : "header",
    };
  }

  warnings.push(`Auth type "${type}" is not yet supported in Phase 2; imported as No Auth.`);
  return { type: "none" };
}

function parsePostmanBody(bodyRaw: unknown): BodyConfig {
  if (!bodyRaw || typeof bodyRaw !== "object") return { mode: "none" };
  const bo = bodyRaw as Record<string, unknown>;
  const mode = typeof bo.mode === "string" ? bo.mode.toLowerCase() : "none";

  if (mode === "raw") {
    const content = typeof bo.raw === "string" ? bo.raw : "";
    const options = bo.options as Record<string, Record<string, string>> | undefined;
    const rawLang = options?.raw?.language?.toLowerCase();
    const language: RawLanguage =
      rawLang === "json" || rawLang === "xml" || rawLang === "html" || rawLang === "javascript"
        ? rawLang
        : "text";
    return { mode: "raw", content, language };
  }

  if (mode === "urlencoded" && Array.isArray(bo.urlencoded)) {
    const items: KeyValueItem[] = bo.urlencoded.map((entry: Record<string, unknown>) => ({
      id: createId(),
      key: String(entry.key ?? ""),
      value: String(entry.value ?? ""),
      enabled: entry.disabled !== true,
      description: extractDescription(entry.description),
    }));
    return { mode: "urlencoded", items };
  }

  if (mode === "formdata" && Array.isArray(bo.formdata)) {
    const items: FormDataItem[] = bo.formdata.map((entry: Record<string, unknown>) => ({
      id: createId(),
      key: String(entry.key ?? ""),
      value: String(entry.type === "file" ? entry.src ?? "" : entry.value ?? ""),
      fieldType: entry.type === "file" ? "file" : "text",
      enabled: entry.disabled !== true,
      contentType: typeof entry.contentType === "string" ? entry.contentType : "",
    }));
    return { mode: "formdata", items };
  }

  if (mode === "file") {
    const fileObj = bo.file as Record<string, unknown> | undefined;
    return { mode: "binary", filePath: typeof fileObj?.src === "string" ? fileObj.src : "" };
  }

  return { mode: "none" };
}

function extractDescription(desc: unknown): string {
  if (typeof desc === "string") return desc;
  if (desc && typeof desc === "object" && typeof (desc as Record<string, unknown>).content === "string") {
    return String((desc as Record<string, unknown>).content);
  }
  return "";
}

/**
 * Parses a Postman Environment JSON export.
 */
export function parsePostmanEnvironment(jsonText: string): PostmanEnvironmentImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : "Parse error"}`],
    };
  }

  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["Environment JSON must be an object."] };
  }

  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "";
  if (!name || !Array.isArray(obj.values)) {
    return {
      ok: false,
      errors: ["Missing 'name' or 'values' array. Ensure this is a valid Postman Environment JSON file."],
    };
  }

  const variables: Omit<VariableItem, "scopeId">[] = [];
  for (const v of obj.values) {
    if (!v || typeof v !== "object") continue;
    const vo = v as Record<string, unknown>;
    const key = typeof vo.key === "string" ? vo.key.trim() : "";
    if (!key) continue;
    const val = vo.value !== undefined && vo.value !== null ? String(vo.value) : "";
    variables.push({
      id: createId(),
      scopeType: "environment",
      key,
      initialValue: val,
      currentValue: val,
      isSecret: vo.type === "secret",
      enabled: vo.enabled !== false,
    });
  }

  return { ok: true, name, variables, warnings: [] };
}

/**
 * Exports an API Studio Collection (including nested folders & requests) to Postman Collection v2.1 JSON.
 */
export function exportPostmanCollectionV21(
  rootCollection: Collection,
  allCollections: Collection[],
  allRequests: SavedRequest[],
  collectionVariables: VariableItem[] = []
): string {
  function buildItems(parentId: string): unknown[] {
    const childFolders = allCollections
      .filter((c) => c.parentId === parentId)
      .map((folder) => ({
        name: folder.name,
        description: folder.description || undefined,
        item: buildItems(folder.id),
      }));

    const childRequests = allRequests
      .filter((r) => r.collectionId === parentId)
      .map((r) => serializeSavedRequestToPostman(r));

    return [...childFolders, ...childRequests];
  }

  const payload = {
    info: {
      _postman_id: rootCollection.id,
      name: rootCollection.name,
      description: rootCollection.description || undefined,
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    item: buildItems(rootCollection.id),
    variable: collectionVariables.map((v) => ({
      key: v.key,
      value: v.isSecret ? "" : v.initialValue || v.currentValue,
      type: v.isSecret ? "secret" : "default",
      disabled: !v.enabled,
    })),
  };

  return JSON.stringify(payload, null, 2);
}

function serializeSavedRequestToPostman(req: SavedRequest): Record<string, unknown> {
  const headers = safeParse<KeyValueItem[]>(req.headersJson, []);
  const params = safeParse<KeyValueItem[]>(req.paramsJson, []);
  const auth = safeParse<AuthConfig>(req.authJson, { type: "none" });
  const body = safeParse<BodyConfig>(req.bodyJson, { mode: "none" });
  const scripts = safeParse<{ preRequest?: string; postResponse?: string }>(req.scriptsJson, {});

  const postmanAuth = (() => {
    switch (auth.type) {
      case "basic":
        return {
          type: "basic",
          basic: [
            { key: "username", value: auth.username, type: "string" },
            { key: "password", value: "", type: "string" },
          ],
        };
      case "bearer":
      case "jwt":
      case "oauth2":
        return {
          type: "bearer",
          bearer: [{ key: "token", value: "", type: "string" }],
        };
      case "apiKey":
        return {
          type: "apikey",
          apikey: [
            { key: "key", value: auth.key, type: "string" },
            { key: "value", value: "", type: "string" },
            { key: "in", value: auth.addTo, type: "string" },
          ],
        };
      default:
        return { type: "noauth" };
    }
  })();

  const postmanBody = (() => {
    switch (body.mode) {
      case "raw":
        return {
          mode: "raw",
          raw: body.content,
          options: { raw: { language: body.language } },
        };
      case "urlencoded":
        return {
          mode: "urlencoded",
          urlencoded: body.items.map((i) => ({
            key: i.key,
            value: i.value,
            disabled: !i.enabled,
            description: i.description || undefined,
          })),
        };
      case "formdata":
        return {
          mode: "formdata",
          formdata: body.items.map((i) =>
            i.fieldType === "file"
              ? { key: i.key, type: "file", src: i.value, disabled: !i.enabled }
              : { key: i.key, type: "text", value: i.value, disabled: !i.enabled }
          ),
        };
      case "binary":
        return { mode: "file", file: { src: body.filePath } };
      default:
        return undefined;
    }
  })();

  const event: unknown[] = [];
  if (scripts.preRequest?.trim()) {
    event.push({
      listen: "prerequest",
      script: { type: "text/javascript", exec: scripts.preRequest.split("\n") },
    });
  }
  if (scripts.postResponse?.trim()) {
    event.push({
      listen: "test",
      script: { type: "text/javascript", exec: scripts.postResponse.split("\n") },
    });
  }

  return {
    name: req.name,
    event: event.length > 0 ? event : undefined,
    request: {
      method: req.method,
      header: headers.map((h) => ({
        key: h.key,
        value: h.value,
        disabled: !h.enabled,
        description: h.description || undefined,
      })),
      auth: postmanAuth,
      body: postmanBody,
      url: {
        raw: req.url,
        query: params.map((p) => ({
          key: p.key,
          value: p.value,
          disabled: !p.enabled,
          description: p.description || undefined,
        })),
      },
      description: req.description || undefined,
    },
  };
}

export function exportPostmanEnvironment(
  env: Environment,
  variables: VariableItem[],
  includeSecrets = false
): string {
  const payload = {
    id: env.id,
    name: env.name,
    values: variables.map((v) => ({
      key: v.key,
      value: v.isSecret && !includeSecrets ? "" : v.initialValue || v.currentValue,
      type: v.isSecret ? "secret" : "default",
      enabled: v.enabled,
    })),
    _postman_variable_scope: "environment",
  };
  return JSON.stringify(payload, null, 2);
}

function safeParse<T>(json: string, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

export { createEmptyKv };
