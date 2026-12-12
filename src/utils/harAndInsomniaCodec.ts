import type {
  AuthConfig,
  BodyConfig,
  HttpMethod,
  HttpRequestPayload,
  HttpResponsePayload,
  KeyValueItem,
} from "@/types/api";
import { HTTP_METHODS } from "@/types/api";
import { createEmptyKv, createId } from "@/utils/http";
import type {
  ImportedFolderNode,
  ImportedRequestNode,
  PostmanCollectionImportResult,
} from "@/utils/postmanCodec";

/**
 * Parses a HAR (HTTP Archive 1.2) JSON string into an API Studio collection preview.
 */
export function parseHarArchive(jsonText: string): PostmanCollectionImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : "Parse error"}`],
    };
  }

  if (!raw || typeof raw !== "object" || !(raw as Record<string, unknown>).log) {
    return { ok: false, errors: ["Missing 'log' root property. Ensure this is a valid HAR 1.2 file."] };
  }

  const log = (raw as Record<string, unknown>).log as Record<string, unknown>;
  if (!Array.isArray(log.entries)) {
    return { ok: false, errors: ["Missing 'log.entries' array in HAR archive."] };
  }

  const requests: ImportedRequestNode[] = [];
  for (let i = 0; i < log.entries.length; i++) {
    const entry = log.entries[i] as Record<string, unknown>;
    const req = entry?.request as Record<string, unknown> | undefined;
    if (!req || typeof req.url !== "string") continue;

    const rawMethod = String(req.method ?? "GET").toUpperCase() as HttpMethod;
    const method: HttpMethod = HTTP_METHODS.includes(rawMethod) ? rawMethod : "GET";

    const headers: KeyValueItem[] = Array.isArray(req.headers)
      ? req.headers.map((h: Record<string, unknown>) =>
          createEmptyKv(String(h.name ?? ""), String(h.value ?? ""), true)
        )
      : [];

    const params: KeyValueItem[] = Array.isArray(req.queryString)
      ? req.queryString.map((q: Record<string, unknown>) =>
          createEmptyKv(String(q.name ?? ""), String(q.value ?? ""), true)
        )
      : [];

    let body: BodyConfig = { mode: "none" };
    const postData = req.postData as Record<string, unknown> | undefined;
    if (postData && typeof postData === "object") {
      const mime = String(postData.mimeType ?? "").toLowerCase();
      if (mime.includes("x-www-form-urlencoded") && Array.isArray(postData.params)) {
        body = {
          mode: "urlencoded",
          items: postData.params.map((p: Record<string, unknown>) =>
            createEmptyKv(String(p.name ?? ""), String(p.value ?? ""), true)
          ),
        };
      } else if (typeof postData.text === "string" && postData.text.length > 0) {
        body = {
          mode: "raw",
          language: mime.includes("json")
            ? "json"
            : mime.includes("xml")
              ? "xml"
              : mime.includes("html")
                ? "html"
                : "text",
          content: postData.text,
        };
      }
    }

    let name = `${method} ${req.url}`;
    try {
      const u = new URL(req.url);
      name = `${method} ${u.pathname || "/"}`;
    } catch {
      /* keep raw */
    }

    requests.push({
      name,
      description: "",
      method,
      url: req.url,
      params,
      headers,
      auth: { type: "none" },
      body,
      scripts: { preRequest: "", postResponse: "" },
    });
  }

  if (requests.length === 0) {
    return { ok: false, errors: ["HAR archive contains no valid HTTP request entries."] };
  }

  return {
    ok: true,
    collectionName: `HAR Import (${new Date().toLocaleDateString()})`,
    description: `Imported ${requests.length} requests from HAR 1.2`,
    schemaVersion: "unknown",
    folderCount: 0,
    requestCount: requests.length,
    variableCount: 0,
    rootFolder: {
      name: `HAR Import`,
      description: "",
      folders: [],
      requests,
    },
    variables: [],
    warnings: [],
  };
}

/**
 * Exports a request (and optional response) to HAR 1.2 JSON format.
 */
export function exportRequestToHar(
  req: Pick<HttpRequestPayload, "method" | "url" | "params" | "headers" | "body">,
  resp?: HttpResponsePayload | null
): string {
  const har = {
    log: {
      version: "1.2",
      creator: { name: "API Studio", version: "1.0.0" },
      entries: [
        {
          startedDateTime: resp?.timestamp ?? new Date().toISOString(),
          time: resp?.timeline.totalMs ?? 0,
          request: {
            method: req.method,
            url: req.url,
            httpVersion: resp?.protocol ?? "HTTP/1.1",
            headers: req.headers
              .filter((h) => h.enabled && h.key.trim())
              .map((h) => ({ name: h.key, value: h.value })),
            queryString: req.params
              .filter((p) => p.enabled && p.key.trim())
              .map((p) => ({ name: p.key, value: p.value })),
            cookies: [],
            headersSize: -1,
            bodySize: req.body.mode === "raw" ? req.body.content.length : -1,
            postData:
              req.body.mode === "raw"
                ? {
                    mimeType: req.body.language === "json" ? "application/json" : "text/plain",
                    text: req.body.content,
                  }
                : undefined,
          },
          response: resp
            ? {
                status: resp.status,
                statusText: resp.statusText,
                httpVersion: resp.protocol,
                headers: resp.headers.map((h) => ({ name: h.key, value: h.value })),
                cookies: [],
                content: {
                  size: resp.sizeBytes,
                  mimeType: resp.contentType || "text/plain",
                  text: resp.body,
                },
                redirectURL: "",
                headersSize: -1,
                bodySize: resp.sizeBytes,
              }
            : {
                status: 0,
                statusText: "",
                httpVersion: "HTTP/1.1",
                headers: [],
                cookies: [],
                content: { size: 0, mimeType: "text/plain", text: "" },
                redirectURL: "",
                headersSize: -1,
                bodySize: 0,
              },
          cache: {},
          timings: {
            send: 0,
            wait: resp?.timeline.waitingMs ?? 0,
            receive: resp?.timeline.contentDownloadMs ?? 0,
          },
        },
      ],
    },
  };
  return JSON.stringify(har, null, 2);
}

/**
 * Parses an Insomnia v4 JSON export into an API Studio collection preview.
 */
export function parseInsomniaExport(jsonText: string): PostmanCollectionImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : "Parse error"}`],
    };
  }

  if (!raw || typeof raw !== "object" || !Array.isArray((raw as Record<string, unknown>).resources)) {
    return { ok: false, errors: ["Missing 'resources' array. Ensure this is an Insomnia v4 JSON export."] };
  }

  const resources = (raw as Record<string, unknown>).resources as Array<Record<string, unknown>>;
  const workspaceRes = resources.find((r) => r._type === "workspace");
  const rootName =
    typeof workspaceRes?.name === "string" && workspaceRes.name.trim()
      ? workspaceRes.name.trim()
      : "Insomnia Import";

  const groups = resources.filter((r) => r._type === "request_group");
  const reqResources = resources.filter((r) => r._type === "request");

  const folderMap = new Map<string, ImportedFolderNode>();
  for (const g of groups) {
    folderMap.set(String(g._id), {
      name: String(g.name ?? "Folder"),
      description: String(g.description ?? ""),
      folders: [],
      requests: [],
    });
  }

  const rootRequests: ImportedRequestNode[] = [];
  for (const r of reqResources) {
    const rawMethod = String(r.method ?? "GET").toUpperCase() as HttpMethod;
    const method: HttpMethod = HTTP_METHODS.includes(rawMethod) ? rawMethod : "GET";

    const headers: KeyValueItem[] = Array.isArray(r.headers)
      ? r.headers.map((h: Record<string, unknown>) => ({
          id: createId(),
          key: String(h.name ?? ""),
          value: String(h.value ?? ""),
          enabled: h.disabled !== true,
          description: "",
        }))
      : [];

    const params: KeyValueItem[] = Array.isArray(r.parameters)
      ? r.parameters.map((p: Record<string, unknown>) => ({
          id: createId(),
          key: String(p.name ?? ""),
          value: String(p.value ?? ""),
          enabled: p.disabled !== true,
          description: "",
        }))
      : [];

    let auth: AuthConfig = { type: "none" };
    const insAuth = r.authentication as Record<string, unknown> | undefined;
    if (insAuth && typeof insAuth === "object") {
      if (insAuth.type === "bearer") {
        auth = {
          type: "bearer",
          token: String(insAuth.token ?? ""),
          prefix: String(insAuth.prefix ?? "Bearer"),
        };
      } else if (insAuth.type === "basic") {
        auth = {
          type: "basic",
          username: String(insAuth.username ?? ""),
          password: String(insAuth.password ?? ""),
        };
      } else if (insAuth.type === "apikey") {
        auth = {
          type: "apiKey",
          key: String(insAuth.key ?? ""),
          value: String(insAuth.value ?? ""),
          addTo: insAuth.addTo === "queryParams" ? "query" : "header",
        };
      }
    }

    let body: BodyConfig = { mode: "none" };
    const insBody = r.body as Record<string, unknown> | undefined;
    if (insBody && typeof insBody === "object") {
      const mime = String(insBody.mimeType ?? "").toLowerCase();
      if (mime.includes("x-www-form-urlencoded") && Array.isArray(insBody.params)) {
        body = {
          mode: "urlencoded",
          items: insBody.params.map((p: Record<string, unknown>) =>
            createEmptyKv(String(p.name ?? ""), String(p.value ?? ""), p.disabled !== true)
          ),
        };
      } else if (typeof insBody.text === "string" && insBody.text.length > 0) {
        body = {
          mode: "raw",
          language: mime.includes("json")
            ? "json"
            : mime.includes("xml")
              ? "xml"
              : mime.includes("html")
                ? "html"
                : "text",
          content: insBody.text,
        };
      }
    }

    const node: ImportedRequestNode = {
      name: String(r.name ?? "Untitled"),
      description: String(r.description ?? ""),
      method,
      url: String(r.url ?? ""),
      params,
      headers,
      auth,
      body,
      scripts: { preRequest: "", postResponse: "" },
    };

    const parentId = String(r.parentId ?? "");
    const parentFolder = folderMap.get(parentId);
    if (parentFolder) parentFolder.requests.push(node);
    else rootRequests.push(node);
  }

  const rootFolders: ImportedFolderNode[] = [];
  for (const g of groups) {
    const id = String(g._id);
    const parentId = String(g.parentId ?? "");
    const folder = folderMap.get(id)!;
    const parent = folderMap.get(parentId);
    if (parent) parent.folders.push(folder);
    else rootFolders.push(folder);
  }

  return {
    ok: true,
    collectionName: rootName,
    description: String(workspaceRes?.description ?? ""),
    schemaVersion: "unknown",
    folderCount: groups.length,
    requestCount: reqResources.length,
    variableCount: 0,
    rootFolder: {
      name: rootName,
      description: "",
      folders: rootFolders,
      requests: rootRequests,
    },
    variables: [],
    warnings: [],
  };
}
