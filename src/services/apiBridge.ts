import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import type {
  AppSettings,
  Collection,
  Environment,
  ExecuteRequestResult,
  HistoryEntry,
  HistoryPage,
  HistoryQuery,
  HttpRequestPayload,
  HttpResponsePayload,
  SavedRequest,
  SaveRequestInput,
  VariableItem,
  Workspace,
} from "@/types/api";
import { buildUrlWithParams, createId } from "@/utils/http";

const STORAGE_KEYS = {
  workspaces: "apistudio_workspaces",
  collections: "apistudio_collections",
  requests: "apistudio_requests",
  environments: "apistudio_environments",
  variables: "apistudio_variables",
  history: "apistudio_history",
  settings: "apistudio_settings",
  monitors: "apistudio_monitors",
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  requestTimeoutMs: 30000,
  followRedirects: true,
  maxRedirects: 10,
  verifyTls: true,
  maxResponseSizeMb: 25,
  historyMaxEntries: 500,
  redactHistorySecrets: true,
  proxyUrl: "",
  useSystemProxy: true,
  customCaPath: "",
  clientCertPath: "",
  clientKeyPath: "",
};

const webAbortControllers = new Map<string, AbortController>();

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors in web fallback
  }
}

export function isDesktopRuntime(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

export async function pickLocalFile(title = "Select file"): Promise<string | null> {
  if (!isDesktopRuntime()) {
    return null;
  }
  const selected = await openDialog({
    title,
    multiple: false,
    directory: false,
  });
  return typeof selected === "string" ? selected : null;
}

export interface MockEndpoint {
  id: string;
  method: string;
  path: string;
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  delayMs: number;
  enabled: boolean;
}

export interface MockServerStatus {
  running: boolean;
  port: number;
  baseUrl: string;
  endpointCount: number;
}

export interface Monitor {
  id: string;
  name: string;
  collectionId: string;
  intervalSeconds: number;
  enabled: boolean;
  createdAt: string;
}

export async function exportTextFile(
  defaultFilename: string,
  content: string,
  ext = "json"
): Promise<boolean> {
  if (isDesktopRuntime()) {
    const targetPath = await saveDialog({
      defaultPath: defaultFilename,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (!targetPath) return false;
    await writeTextFile(targetPath, content);
    return true;
  }
  const mime = ext === "html" ? "text/html" : ext === "md" ? "text/markdown" : "application/json";
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultFilename;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

export const apiBridge = {
  // --- HTTP Engine ---
  async executeHttpRequest(payload: HttpRequestPayload): Promise<ExecuteRequestResult> {
    if (isDesktopRuntime()) {
      return invoke<ExecuteRequestResult>("execute_http_request", { payload });
    }
    return executeWebFallbackRequest(payload);
  },

  async cancelHttpRequest(requestId: string): Promise<boolean> {
    if (isDesktopRuntime()) {
      return invoke<boolean>("cancel_http_request", { requestId });
    }
    const controller = webAbortControllers.get(requestId);
    if (controller) {
      controller.abort();
      webAbortControllers.delete(requestId);
      return true;
    }
    return false;
  },

  // --- Workspaces ---
  async listWorkspaces(): Promise<Workspace[]> {
    if (isDesktopRuntime()) {
      return invoke<Workspace[]>("list_workspaces");
    }
    let list = readJson<Workspace[]>(STORAGE_KEYS.workspaces, []);
    if (list.length === 0) {
      const now = new Date().toISOString();
      list = [
        {
          id: createId(),
          name: "My Workspace",
          description: "Default API Studio workspace",
          createdAt: now,
          updatedAt: now,
        },
      ];
      writeJson(STORAGE_KEYS.workspaces, list);
    }
    return list;
  },

  async createWorkspace(name: string, description = ""): Promise<Workspace> {
    if (isDesktopRuntime()) {
      return invoke<Workspace>("create_workspace", { name, description });
    }
    const list = await this.listWorkspaces();
    const now = new Date().toISOString();
    const ws: Workspace = {
      id: createId(),
      name: name.trim(),
      description,
      createdAt: now,
      updatedAt: now,
    };
    list.push(ws);
    writeJson(STORAGE_KEYS.workspaces, list);
    return ws;
  },

  async renameWorkspace(id: string, name: string): Promise<Workspace> {
    if (isDesktopRuntime()) {
      return invoke<Workspace>("rename_workspace", { id, name });
    }
    const list = await this.listWorkspaces();
    const target = list.find((w) => w.id === id);
    if (!target) throw new Error("Workspace not found");
    target.name = name.trim();
    target.updatedAt = new Date().toISOString();
    writeJson(STORAGE_KEYS.workspaces, list);
    return target;
  },

  async deleteWorkspace(id: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("delete_workspace", { id });
    }
    const list = await this.listWorkspaces();
    if (list.length <= 1) throw new Error("Cannot delete the last workspace");
    writeJson(
      STORAGE_KEYS.workspaces,
      list.filter((w) => w.id !== id)
    );
  },

  // --- Collections ---
  async listCollections(workspaceId: string): Promise<Collection[]> {
    if (isDesktopRuntime()) {
      return invoke<Collection[]>("list_collections", { workspaceId });
    }
    return readJson<Collection[]>(STORAGE_KEYS.collections, []).filter(
      (c) => c.workspaceId === workspaceId
    );
  },

  async createCollection(
    workspaceId: string,
    parentId: string | null,
    name: string,
    description = ""
  ): Promise<Collection> {
    if (isDesktopRuntime()) {
      return invoke<Collection>("create_collection", {
        workspaceId,
        parentId,
        name,
        description,
      });
    }
    const all = readJson<Collection[]>(STORAGE_KEYS.collections, []);
    const now = new Date().toISOString();
    const col: Collection = {
      id: createId(),
      workspaceId,
      parentId,
      name: name.trim(),
      description,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };
    all.push(col);
    writeJson(STORAGE_KEYS.collections, all);
    return col;
  },

  async renameCollection(id: string, name: string): Promise<Collection> {
    if (isDesktopRuntime()) {
      return invoke<Collection>("rename_collection", { id, name });
    }
    const all = readJson<Collection[]>(STORAGE_KEYS.collections, []);
    const target = all.find((c) => c.id === id);
    if (!target) throw new Error("Collection not found");
    target.name = name.trim();
    target.updatedAt = new Date().toISOString();
    writeJson(STORAGE_KEYS.collections, all);
    return target;
  },

  async deleteCollection(id: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("delete_collection", { id });
    }
    const all = readJson<Collection[]>(STORAGE_KEYS.collections, []);
    writeJson(
      STORAGE_KEYS.collections,
      all.filter((c) => c.id !== id && c.parentId !== id)
    );
    const reqs = readJson<SavedRequest[]>(STORAGE_KEYS.requests, []);
    writeJson(
      STORAGE_KEYS.requests,
      reqs.filter((r) => r.collectionId !== id)
    );
  },

  async moveCollection(id: string, newParentId: string | null): Promise<Collection> {
    if (isDesktopRuntime()) {
      return invoke<Collection>("move_collection", { id, newParentId });
    }
    const all = readJson<Collection[]>(STORAGE_KEYS.collections, []);
    const target = all.find((c) => c.id === id);
    if (!target) throw new Error("Collection not found");
    if (newParentId === id) throw new Error("Cannot move a collection into itself");
    let cursor = newParentId;
    while (cursor) {
      const parent = all.find((c) => c.id === cursor)?.parentId ?? null;
      if (parent === id) throw new Error("Cannot move a collection into its own descendant");
      cursor = parent;
    }
    target.parentId = newParentId;
    target.updatedAt = new Date().toISOString();
    writeJson(STORAGE_KEYS.collections, all);
    return target;
  },

  async moveRequest(id: string, newCollectionId: string | null): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("move_request", { id, newCollectionId });
    }
    const all = readJson<SavedRequest[]>(STORAGE_KEYS.requests, []);
    const target = all.find((r) => r.id === id);
    if (!target) throw new Error("Request not found");
    target.collectionId = newCollectionId;
    target.updatedAt = new Date().toISOString();
    writeJson(STORAGE_KEYS.requests, all);
  },

  async duplicateRequest(id: string): Promise<SavedRequest> {
    if (isDesktopRuntime()) {
      return invoke<SavedRequest>("duplicate_request", { id });
    }
    const all = readJson<SavedRequest[]>(STORAGE_KEYS.requests, []);
    const src = all.find((r) => r.id === id);
    if (!src) throw new Error("Request not found");
    const now = new Date().toISOString();
    const copy: SavedRequest = {
      ...src,
      id: createId(),
      name: `${src.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    all.unshift(copy);
    writeJson(STORAGE_KEYS.requests, all);
    return copy;
  },

  // --- Environments & Variables ---
  async listEnvironments(workspaceId: string): Promise<Environment[]> {
    if (isDesktopRuntime()) {
      return invoke<Environment[]>("list_environments", { workspaceId });
    }
    return readJson<Environment[]>(STORAGE_KEYS.environments, []).filter(
      (e) => e.workspaceId === workspaceId
    );
  },

  async createEnvironment(workspaceId: string, name: string): Promise<Environment> {
    if (isDesktopRuntime()) {
      return invoke<Environment>("create_environment", { workspaceId, name });
    }
    const all = readJson<Environment[]>(STORAGE_KEYS.environments, []);
    const now = new Date().toISOString();
    const env: Environment = {
      id: createId(),
      workspaceId,
      name: name.trim(),
      createdAt: now,
      updatedAt: now,
    };
    all.push(env);
    writeJson(STORAGE_KEYS.environments, all);
    return env;
  },

  async renameEnvironment(id: string, name: string): Promise<Environment> {
    if (isDesktopRuntime()) {
      return invoke<Environment>("rename_environment", { id, name });
    }
    const all = readJson<Environment[]>(STORAGE_KEYS.environments, []);
    const target = all.find((e) => e.id === id);
    if (!target) throw new Error("Environment not found");
    target.name = name.trim();
    target.updatedAt = new Date().toISOString();
    writeJson(STORAGE_KEYS.environments, all);
    return target;
  },

  async deleteEnvironment(id: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("delete_environment", { id });
    }
    const all = readJson<Environment[]>(STORAGE_KEYS.environments, []);
    writeJson(
      STORAGE_KEYS.environments,
      all.filter((e) => e.id !== id)
    );
    const vars = readJson<VariableItem[]>(STORAGE_KEYS.variables, []);
    writeJson(
      STORAGE_KEYS.variables,
      vars.filter((v) => !(v.scopeType === "environment" && v.scopeId === id))
    );
  },

  async listVariables(scopeType: VariableItem["scopeType"], scopeId: string): Promise<VariableItem[]> {
    if (isDesktopRuntime()) {
      return invoke<VariableItem[]>("list_variables", { scopeType, scopeId });
    }
    return readJson<VariableItem[]>(STORAGE_KEYS.variables, []).filter(
      (v) => v.scopeType === scopeType && v.scopeId === scopeId
    );
  },

  async saveVariables(
    scopeType: VariableItem["scopeType"],
    scopeId: string,
    variables: VariableItem[]
  ): Promise<VariableItem[]> {
    if (isDesktopRuntime()) {
      return invoke<VariableItem[]>("save_variables", { scopeType, scopeId, variables });
    }
    const all = readJson<VariableItem[]>(STORAGE_KEYS.variables, []).filter(
      (v) => !(v.scopeType === scopeType && v.scopeId === scopeId)
    );
    const cleaned = variables
      .filter((v) => v.key.trim() !== "")
      .map((v) => ({
        ...v,
        id: v.id || createId(),
        scopeType,
        scopeId,
        key: v.key.trim(),
      }));
    writeJson(STORAGE_KEYS.variables, [...all, ...cleaned]);
    return cleaned;
  },

  // --- Saved Requests ---
  async listRequests(workspaceId: string): Promise<SavedRequest[]> {
    if (isDesktopRuntime()) {
      return invoke<SavedRequest[]>("list_requests", { workspaceId });
    }
    return readJson<SavedRequest[]>(STORAGE_KEYS.requests, []).filter(
      (r) => r.workspaceId === workspaceId
    );
  },

  async saveRequest(input: SaveRequestInput): Promise<SavedRequest> {
    if (isDesktopRuntime()) {
      return invoke<SavedRequest>("save_request", { input });
    }
    const all = readJson<SavedRequest[]>(STORAGE_KEYS.requests, []);
    const now = new Date().toISOString();
    const existingIdx = input.id ? all.findIndex((r) => r.id === input.id) : -1;
    if (existingIdx >= 0) {
      const updated: SavedRequest = {
        ...all[existingIdx],
        collectionId: input.collectionId ?? null,
        name: input.name.trim(),
        method: input.method,
        url: input.url,
        headersJson: input.headersJson,
        paramsJson: input.paramsJson,
        bodyJson: input.bodyJson,
        authJson: input.authJson,
        scriptsJson: input.scriptsJson ?? all[existingIdx].scriptsJson,
        description: input.description ?? all[existingIdx].description,
        updatedAt: now,
      };
      all[existingIdx] = updated;
      writeJson(STORAGE_KEYS.requests, all);
      return updated;
    }

    const created: SavedRequest = {
      id: createId(),
      workspaceId: input.workspaceId,
      collectionId: input.collectionId ?? null,
      name: input.name.trim(),
      method: input.method,
      url: input.url,
      headersJson: input.headersJson,
      paramsJson: input.paramsJson,
      bodyJson: input.bodyJson,
      authJson: input.authJson,
      scriptsJson: input.scriptsJson ?? JSON.stringify({ preRequest: "", postResponse: "" }),
      description: input.description ?? "",
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };
    all.unshift(created);
    writeJson(STORAGE_KEYS.requests, all);
    return created;
  },

  async deleteRequest(id: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("delete_request", { id });
    }
    const all = readJson<SavedRequest[]>(STORAGE_KEYS.requests, []);
    writeJson(
      STORAGE_KEYS.requests,
      all.filter((r) => r.id !== id)
    );
  },

  // --- History ---
  async listHistory(query: HistoryQuery): Promise<HistoryPage> {
    if (isDesktopRuntime()) {
      return invoke<HistoryPage>("list_history", { query });
    }
    let items = readJson<HistoryEntry[]>(STORAGE_KEYS.history, []).filter(
      (h) => h.workspaceId === query.workspaceId
    );
    if (query.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      items = items.filter(
        (h) => h.url.toLowerCase().includes(q) || h.requestName.toLowerCase().includes(q)
      );
    }
    if (query.method && query.method !== "ALL") {
      items = items.filter((h) => h.method === query.method);
    }
    if (query.statusGroup && query.statusGroup !== "ALL") {
      items = items.filter((h) => {
        if (query.statusGroup === "2xx") return h.statusCode >= 200 && h.statusCode < 300;
        if (query.statusGroup === "3xx") return h.statusCode >= 300 && h.statusCode < 400;
        if (query.statusGroup === "4xx") return h.statusCode >= 400 && h.statusCode < 500;
        if (query.statusGroup === "5xx") return h.statusCode >= 500 && h.statusCode < 600;
        return true;
      });
    }
    const total = items.length;
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    return { items: items.slice(offset, offset + limit), total };
  },

  async deleteHistory(id: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("delete_history", { id });
    }
    const all = readJson<HistoryEntry[]>(STORAGE_KEYS.history, []);
    writeJson(
      STORAGE_KEYS.history,
      all.filter((h) => h.id !== id)
    );
  },

  async clearHistory(workspaceId: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("clear_history", { workspaceId });
    }
    const all = readJson<HistoryEntry[]>(STORAGE_KEYS.history, []);
    writeJson(
      STORAGE_KEYS.history,
      all.filter((h) => h.workspaceId !== workspaceId)
    );
  },

  // --- Settings ---
  async getSettings(): Promise<AppSettings> {
    if (isDesktopRuntime()) {
      return invoke<AppSettings>("get_settings");
    }
    return { ...DEFAULT_SETTINGS, ...readJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {}) };
  },

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    if (isDesktopRuntime()) {
      return invoke<AppSettings>("save_settings", { settings });
    }
    writeJson(STORAGE_KEYS.settings, settings);
    return settings;
  },

  // --- WebSocket ---
  async wsConnect(
    connectionId: string,
    url: string,
    headers: { id: string; key: string; value: string; enabled: boolean; description: string }[]
  ): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("ws_connect", { connectionId, url, headers });
    }
    throw new Error("Native WebSocket with custom headers requires Tauri desktop runtime.");
  },

  async wsSend(connectionId: string, message: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("ws_send", { connectionId, message });
    }
  },

  async wsPing(connectionId: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("ws_ping", { connectionId });
    }
  },

  async wsDisconnect(connectionId: string): Promise<boolean> {
    if (isDesktopRuntime()) {
      return invoke<boolean>("ws_disconnect", { connectionId });
    }
    return false;
  },

  async onWsEvent(
    handler: (ev: { connectionId: string; eventType: string; data: string; timestamp: string }) => void
  ): Promise<UnlistenFn> {
    if (isDesktopRuntime()) {
      return listen("ws-event", (event) => handler(event.payload as never));
    }
    return () => {};
  },

  // --- Server-Sent Events (SSE) ---
  async sseConnect(
    connectionId: string,
    url: string,
    headers: { id: string; key: string; value: string; enabled: boolean; description: string }[]
  ): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("sse_connect", { connectionId, url, headers });
    }
    throw new Error("Native SSE client with custom headers requires Tauri desktop runtime.");
  },

  async sseStop(connectionId: string): Promise<boolean> {
    if (isDesktopRuntime()) {
      return invoke<boolean>("sse_stop", { connectionId });
    }
    return false;
  },

  async onSseEvent(
    handler: (ev: {
      connectionId: string;
      kind: string;
      eventId: string;
      eventType: string;
      data: string;
      retryMs: number | null;
      timestamp: string;
    }) => void
  ): Promise<UnlistenFn> {
    if (isDesktopRuntime()) {
      return listen("sse-event", (event) => handler(event.payload as never));
    }
    return () => {};
  },

  // --- Local Mock Server ---
  async mockServerStatus(): Promise<MockServerStatus> {
    if (isDesktopRuntime()) {
      return invoke<MockServerStatus>("mock_server_status");
    }
    return { running: false, port: 0, baseUrl: "", endpointCount: 0 };
  },

  async mockServerStart(port: number): Promise<MockServerStatus> {
    if (isDesktopRuntime()) {
      return invoke<MockServerStatus>("mock_server_start", { port });
    }
    throw new Error("Local Mock Server requires Tauri desktop runtime.");
  },

  async mockServerStop(): Promise<MockServerStatus> {
    if (isDesktopRuntime()) {
      return invoke<MockServerStatus>("mock_server_stop");
    }
    return { running: false, port: 0, baseUrl: "", endpointCount: 0 };
  },

  async mockServerListEndpoints(): Promise<MockEndpoint[]> {
    if (isDesktopRuntime()) {
      return invoke<MockEndpoint[]>("mock_server_list_endpoints");
    }
    return [];
  },

  async mockServerSetEndpoints(endpoints: MockEndpoint[]): Promise<MockServerStatus> {
    if (isDesktopRuntime()) {
      return invoke<MockServerStatus>("mock_server_set_endpoints", { endpoints });
    }
    return { running: false, port: 0, baseUrl: "", endpointCount: endpoints.length };
  },

  // --- Monitors ---
  async listMonitors(): Promise<Monitor[]> {
    if (isDesktopRuntime()) {
      return invoke<Monitor[]>("list_monitors");
    }
    return readJson<Monitor[]>(STORAGE_KEYS.monitors, []);
  },

  async createMonitor(
    name: string,
    collectionId: string,
    intervalSeconds: number
  ): Promise<Monitor> {
    if (isDesktopRuntime()) {
      return invoke<Monitor>("create_monitor", { name, collectionId, intervalSeconds });
    }
    const all = readJson<Monitor[]>(STORAGE_KEYS.monitors, []);
    const m: Monitor = {
      id: createId(),
      name: name.trim(),
      collectionId,
      intervalSeconds: Math.max(5, intervalSeconds),
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    all.unshift(m);
    writeJson(STORAGE_KEYS.monitors, all);
    return m;
  },

  async toggleMonitor(id: string, enabled: boolean): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("toggle_monitor", { id, enabled });
    }
    const all = readJson<Monitor[]>(STORAGE_KEYS.monitors, []);
    const target = all.find((m) => m.id === id);
    if (target) target.enabled = enabled;
    writeJson(STORAGE_KEYS.monitors, all);
  },

  async deleteMonitor(id: string): Promise<void> {
    if (isDesktopRuntime()) {
      return invoke<void>("delete_monitor", { id });
    }
    const all = readJson<Monitor[]>(STORAGE_KEYS.monitors, []);
    writeJson(
      STORAGE_KEYS.monitors,
      all.filter((m) => m.id !== id)
    );
  },
};

async function executeWebFallbackRequest(payload: HttpRequestPayload): Promise<ExecuteRequestResult> {
  const controller = new AbortController();
  webAbortControllers.set(payload.requestId, controller);

  const timeoutMs = payload.timeoutMs ?? 30000;
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let url = payload.url.trim();
  if (!url) throw new Error("URL cannot be empty");
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

  for (const pp of payload.pathParams) {
    if (pp.enabled && pp.key.trim()) {
      url = url.replace(`:${pp.key.trim()}`, encodeURIComponent(pp.value));
    }
  }
  url = buildUrlWithParams(url, payload.params);

  const headers = new Headers();
  for (const h of payload.headers) {
    if (h.enabled && h.key.trim()) {
      headers.append(h.key.trim(), h.value);
    }
  }

  if (payload.auth.type === "basic") {
    headers.set("Authorization", `Basic ${btoa(`${payload.auth.username}:${payload.auth.password}`)}`);
  } else if (payload.auth.type === "bearer" || payload.auth.type === "jwt") {
    if (payload.auth.token.trim()) {
      headers.set("Authorization", `${payload.auth.prefix || "Bearer"} ${payload.auth.token.trim()}`);
    }
  } else if (payload.auth.type === "apiKey" && payload.auth.key.trim()) {
    if (payload.auth.addTo === "header") {
      headers.set(payload.auth.key.trim(), payload.auth.value);
    } else {
      const sep = url.includes("?") ? "&" : "?";
      url += `${sep}${encodeURIComponent(payload.auth.key.trim())}=${encodeURIComponent(payload.auth.value)}`;
    }
  }

  let body: BodyInit | undefined;
  if (!["GET", "HEAD"].includes(payload.method)) {
    if (payload.body.mode === "raw") {
      body = payload.body.content;
      if (!headers.has("Content-Type")) {
        const ctMap: Record<string, string> = {
          json: "application/json",
          xml: "application/xml",
          html: "text/html",
          javascript: "application/javascript",
          text: "text/plain",
        };
        headers.set("Content-Type", ctMap[payload.body.language] ?? "text/plain");
      }
    } else if (payload.body.mode === "urlencoded") {
      const sp = new URLSearchParams();
      for (const item of payload.body.items) {
        if (item.enabled && item.key.trim()) sp.append(item.key, item.value);
      }
      body = sp;
    }
  }

  const startedAt = performance.now();
  try {
    const resp = await fetch(url, {
      method: payload.method,
      headers,
      body,
      signal: controller.signal,
    });
    const waitingMs = Math.round(performance.now() - startedAt);
    const dlStart = performance.now();
    const text = await resp.text();
    const contentDownloadMs = Math.round(performance.now() - dlStart);
    const totalMs = Math.round(performance.now() - startedAt);

    const respHeaders = Array.from(resp.headers.entries()).map(([key, value]) => ({ key, value }));
    const contentType = resp.headers.get("content-type") ?? "";
    const sizeBytes = new Blob([text]).size;

    const response: HttpResponsePayload = {
      requestId: payload.requestId,
      status: resp.status,
      statusText: resp.statusText,
      protocol: "HTTP/Web",
      headers: respHeaders,
      cookies: [],
      body: text,
      isBinary: false,
      contentType,
      sizeBytes,
      truncated: false,
      timeline: {
        dnsLookupMs: null,
        tcpConnectMs: null,
        tlsHandshakeMs: null,
        waitingMs,
        contentDownloadMs,
        totalMs,
      },
      timestamp: new Date().toISOString(),
      finalUrl: resp.url || url,
    };

    const historyEntry: HistoryEntry = {
      id: createId(),
      workspaceId: payload.workspaceId,
      requestName: payload.name,
      method: payload.method,
      url: response.finalUrl,
      requestSnapshotJson: JSON.stringify(payload),
      responseSnapshotJson: JSON.stringify(response),
      statusCode: response.status,
      durationMs: totalMs,
      responseSizeBytes: sizeBytes,
      environmentName: "",
      createdAt: response.timestamp,
    };

    const all = readJson<HistoryEntry[]>(STORAGE_KEYS.history, []);
    all.unshift(historyEntry);
    writeJson(STORAGE_KEYS.history, all.slice(0, 200));

    return { response, historyEntry };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Request cancelled or timed out");
    }
    throw new Error(
      err instanceof Error
        ? `${err.message} (Tip: Run inside Tauri desktop app for native Rust HTTP without browser CORS restrictions)`
        : "Network request failed"
    );
  } finally {
    window.clearTimeout(timer);
    webAbortControllers.delete(payload.requestId);
  }
}
