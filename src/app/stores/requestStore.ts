import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { apiBridge } from "@/services/apiBridge";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useUiStore } from "@/app/stores/uiStore";
import type {
  AuthConfig,
  BodyConfig,
  HistoryEntry,
  HttpMethod,
  HttpRequestPayload,
  HttpResponsePayload,
  KeyValueItem,
  RequestTab,
  SavedRequest,
} from "@/types/api";
import {
  buildUrlWithParams,
  createEmptyKv,
  createId,
  extractPathParamKeys,
  parseQueryParamsFromUrl,
} from "@/utils/http";
import { resolveRequestPayload } from "@/utils/variableResolver";
import { executeScript, type SendRequestInput } from "@/utils/scriptEngine";
import type { ParsedCurlRequest } from "@/utils/curlImporter";
import type { VariableItem } from "@/types/api";

function makeDefaultTab(partial: Partial<RequestTab> = {}): RequestTab {
  return {
    tabId: createId(),
    savedRequestId: null,
    collectionId: null,
    name: "Untitled Request",
    method: "GET",
    url: "",
    params: [],
    pathParams: [],
    headers: [createEmptyKv("Accept", "*/*", true)],
    auth: { type: "none" },
    body: { mode: "none" },
    scripts: { preRequest: "", postResponse: "" },
    description: "",
    dirty: false,
    loading: false,
    activeRequestId: null,
    error: null,
    response: null,
    testResults: [],
    scriptLogs: [],
    ...partial,
  };
}

export const useRequestStore = defineStore("request", () => {
  const tabs = ref<RequestTab[]>([makeDefaultTab()]);
  const activeTabId = ref<string>(tabs.value[0].tabId);
  const closedTabs = ref<RequestTab[]>([]);

  const activeTab = computed(
    () => tabs.value.find((t) => t.tabId === activeTabId.value) ?? tabs.value[0]
  );

  function addTab(partial: Partial<RequestTab> = {}) {
    const tab = makeDefaultTab(partial);
    tabs.value.push(tab);
    activeTabId.value = tab.tabId;
    return tab;
  }

  function selectTab(tabId: string) {
    if (tabs.value.some((t) => t.tabId === tabId)) {
      activeTabId.value = tabId;
    }
  }

  function duplicateTab(tabId: string) {
    const source = tabs.value.find((t) => t.tabId === tabId);
    if (!source) return;
    const clone: RequestTab = JSON.parse(JSON.stringify(source));
    clone.tabId = createId();
    clone.savedRequestId = null;
    clone.name = `${source.name} (Copy)`;
    clone.dirty = true;
    clone.loading = false;
    clone.activeRequestId = null;
    tabs.value.push(clone);
    activeTabId.value = clone.tabId;
  }

  function closeTab(tabId: string) {
    const idx = tabs.value.findIndex((t) => t.tabId === tabId);
    if (idx === -1) return;
    const [removed] = tabs.value.splice(idx, 1);
    if (removed) {
      closedTabs.value.unshift({ ...removed, loading: false, activeRequestId: null });
      if (closedTabs.value.length > 20) closedTabs.value.pop();
    }
    if (tabs.value.length === 0) {
      const fresh = makeDefaultTab();
      tabs.value.push(fresh);
      activeTabId.value = fresh.tabId;
    } else if (activeTabId.value === tabId) {
      const nextIdx = Math.min(idx, tabs.value.length - 1);
      activeTabId.value = tabs.value[nextIdx].tabId;
    }
  }

  function closeOtherTabs(keepTabId: string) {
    tabs.value = tabs.value.filter((t) => t.tabId === keepTabId);
    activeTabId.value = keepTabId;
  }

  function restoreClosedTab() {
    const last = closedTabs.value.shift();
    if (!last) return;
    last.tabId = createId();
    tabs.value.push(last);
    activeTabId.value = last.tabId;
  }

  function reorderTabs(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= tabs.value.length ||
      toIndex >= tabs.value.length
    ) {
      return;
    }
    const [moved] = tabs.value.splice(fromIndex, 1);
    tabs.value.splice(toIndex, 0, moved);
  }

  function openSavedRequest(req: SavedRequest) {
    const existing = tabs.value.find((t) => t.savedRequestId === req.id);
    if (existing) {
      activeTabId.value = existing.tabId;
      return;
    }

    let params: KeyValueItem[] = [];
    let headers: KeyValueItem[] = [];
    let auth: AuthConfig = { type: "none" };
    let body: BodyConfig = { mode: "none" };
    let scripts = { preRequest: "", postResponse: "" };
    try {
      params = JSON.parse(req.paramsJson || "[]");
    } catch {
      params = [];
    }
    try {
      headers = JSON.parse(req.headersJson || "[]");
    } catch {
      headers = [];
    }
    try {
      auth = JSON.parse(req.authJson || '{"type":"none"}');
    } catch {
      auth = { type: "none" };
    }
    try {
      body = JSON.parse(req.bodyJson || '{"mode":"none"}');
    } catch {
      body = { mode: "none" };
    }
    try {
      const parsedScripts = JSON.parse(req.scriptsJson || "{}");
      scripts = {
        preRequest: String(parsedScripts.preRequest ?? ""),
        postResponse: String(parsedScripts.postResponse ?? ""),
      };
    } catch {
      scripts = { preRequest: "", postResponse: "" };
    }

    const pathKeys = extractPathParamKeys(req.url);
    const pathParams = pathKeys.map((k) => createEmptyKv(k, "", true));

    addTab({
      savedRequestId: req.id,
      collectionId: req.collectionId,
      name: req.name,
      method: req.method,
      url: req.url,
      params,
      pathParams,
      headers,
      auth,
      body,
      scripts,
      description: req.description,
      dirty: false,
    });
  }

  function openHistoryEntry(entry: HistoryEntry) {
    let reqSnap: Partial<HttpRequestPayload> = {};
    let respSnap: HttpResponsePayload | null = null;
    try {
      reqSnap = JSON.parse(entry.requestSnapshotJson || "{}");
    } catch {
      reqSnap = {};
    }
    try {
      respSnap = JSON.parse(entry.responseSnapshotJson || "null");
    } catch {
      respSnap = null;
    }

    addTab({
      name: entry.requestName || `${entry.method} ${entry.url}`,
      method: (reqSnap.method ?? entry.method) as HttpMethod,
      url: reqSnap.url ?? entry.url,
      params: reqSnap.params ?? parseQueryParamsFromUrl(entry.url),
      pathParams: reqSnap.pathParams ?? [],
      headers: reqSnap.headers ?? [],
      auth: reqSnap.auth ?? { type: "none" },
      body: reqSnap.body ?? { mode: "none" },
      response: respSnap,
      dirty: true,
    });
  }

  function updateUrl(tab: RequestTab, nextUrl: string) {
    tab.url = nextUrl;
    tab.dirty = true;

    // Sync query parameters from URL
    const parsedParams = parseQueryParamsFromUrl(nextUrl);
    const disabledParams = tab.params.filter((p) => !p.enabled);
    tab.params = [...parsedParams, ...disabledParams];

    // Sync :param path parameters while preserving existing values
    const keys = extractPathParamKeys(nextUrl);
    const existingByKey = new Map(tab.pathParams.map((p) => [p.key, p]));
    tab.pathParams = keys.map((k) => existingByKey.get(k) ?? createEmptyKv(k, "", true));
  }

  function syncUrlFromParams(tab: RequestTab) {
    tab.url = buildUrlWithParams(tab.url, tab.params);
    tab.dirty = true;
  }

  async function sendActiveRequest() {
    const tab = activeTab.value;
    if (!tab) return;
    const workspaceStore = useWorkspaceStore();
    const uiStore = useUiStore();

    if (!tab.url.trim()) {
      tab.error = "Please enter a request URL before sending.";
      uiStore.notify("warning", "Enter a request URL first");
      return;
    }

    const reqId = createId();
    tab.loading = true;
    tab.activeRequestId = reqId;
    tab.error = null;
    tab.testResults = [];
    tab.scriptLogs = [];

    let rawPayload: HttpRequestPayload = {
      requestId: reqId,
      workspaceId: workspaceStore.activeWorkspaceId,
      name: tab.name,
      method: tab.method,
      url: tab.url,
      params: tab.params,
      pathParams: tab.pathParams,
      headers: tab.headers,
      auth: tab.auth,
      body: tab.body,
      timeoutMs: uiStore.settings.requestTimeoutMs,
      followRedirects: uiStore.settings.followRedirects,
      maxRedirects: uiStore.settings.maxRedirects,
      verifyTls: uiStore.settings.verifyTls,
      maxResponseSizeMb: uiStore.settings.maxResponseSizeMb,
      environmentName: workspaceStore.activeEnvironment?.name ?? "",
    };

    const sendRequestBridge = async (subReq: SendRequestInput): Promise<HttpResponsePayload> => {
      const hdrs: KeyValueItem[] = Array.isArray(subReq.header)
        ? subReq.header.map((h) => createEmptyKv(h.key, h.value, true))
        : Object.entries(subReq.header ?? {}).map(([k, v]) => createEmptyKv(k, String(v), true));
      const subPayload: HttpRequestPayload = {
        requestId: createId(),
        workspaceId: workspaceStore.activeWorkspaceId,
        name: "pm.sendRequest",
        method: ((subReq.method || "GET").toUpperCase() as HttpMethod),
        url: subReq.url,
        params: [],
        pathParams: [],
        headers: hdrs,
        auth: { type: "none" },
        body: subReq.body?.raw
          ? { mode: "raw", content: subReq.body.raw, language: "json" }
          : { mode: "none" },
        timeoutMs: uiStore.settings.requestTimeoutMs,
        verifyTls: uiStore.settings.verifyTls,
      };
      const subResult = await apiBridge.executeHttpRequest(subPayload);
      return subResult.response;
    };

    const toRecord = (items: VariableItem[]) => {
      const rec: Record<string, string> = {};
      for (const item of items) {
        if (item.enabled && item.key.trim()) {
          rec[item.key.trim()] = item.currentValue !== "" ? item.currentValue : item.initialValue;
        }
      }
      return rec;
    };

    const applyScopeUpdates = async (
      scopeType: "global" | "environment" | "collection",
      scopeId: string,
      existing: VariableItem[],
      nextRec: Record<string, string>
    ) => {
      const merged = [...existing];
      const existingKeys = new Set(merged.map((m) => m.key));
      let changed = false;
      for (const item of merged) {
        if (!item.enabled || !item.key.trim()) continue;
        if (!(item.key in nextRec)) {
          item.enabled = false;
          changed = true;
        } else if ((item.currentValue || item.initialValue) !== nextRec[item.key]) {
          item.currentValue = nextRec[item.key];
          changed = true;
        }
      }
      for (const [k, v] of Object.entries(nextRec)) {
        if (!existingKeys.has(k)) {
          merged.push({
            id: createId(),
            scopeType,
            scopeId,
            key: k,
            initialValue: v,
            currentValue: v,
            isSecret: false,
            enabled: true,
          });
          changed = true;
        }
      }
      if (!changed) return;
      if (scopeType === "global") await workspaceStore.saveGlobalVariables(merged);
      else if (scopeType === "environment" && scopeId)
        await workspaceStore.saveEnvironmentVariables(scopeId, merged);
      else if (scopeType === "collection" && scopeId)
        await workspaceStore.saveCollectionVariables(scopeId, merged);
    };

    const rootColId = tab.collectionId
      ? (() => {
          let c: string | null = tab.collectionId;
          while (c) {
            const col = workspaceStore.collections.find((x) => x.id === c);
            if (!col || !col.parentId) return col?.id ?? null;
            c = col.parentId;
          }
          return null;
        })()
      : null;

    let localVars: Record<string, string> = {};

    try {
      // 1. Pre-request Script
      if (tab.scripts.preRequest.trim()) {
        const preRes = await executeScript({
          phase: "prerequest",
          script: tab.scripts.preRequest,
          request: rawPayload,
          environment: toRecord(workspaceStore.activeEnvVariables),
          collectionVariables: toRecord(
            rootColId ? workspaceStore.collectionVariablesMap[rootColId] ?? [] : []
          ),
          globals: toRecord(workspaceStore.globalVariables),
          localVariables: localVars,
          sendRequestHandler: sendRequestBridge,
        });
        tab.scriptLogs.push(...preRes.logs);
        localVars = preRes.localVariables;
        if (workspaceStore.activeEnvironmentId) {
          await applyScopeUpdates(
            "environment",
            workspaceStore.activeEnvironmentId,
            workspaceStore.activeEnvVariables,
            preRes.environment
          );
        }
        await applyScopeUpdates(
          "global",
          workspaceStore.activeWorkspaceId,
          workspaceStore.globalVariables,
          preRes.globals
        );
        if (rootColId) {
          await applyScopeUpdates(
            "collection",
            rootColId,
            workspaceStore.collectionVariablesMap[rootColId] ?? [],
            preRes.collectionVariables
          );
        }
        if (preRes.requestPatch.url) rawPayload.url = preRes.requestPatch.url;
        if (preRes.requestPatch.method) rawPayload.method = preRes.requestPatch.method;
        if (preRes.requestPatch.headers) {
          rawPayload.headers = preRes.requestPatch.headers.map((h) =>
            createEmptyKv(h.key, h.value, h.enabled)
          );
        }
        if (!preRes.ok && preRes.error) {
          tab.scriptLogs.push({
            level: "error",
            message: `Pre-request script error: ${preRes.error}`,
            timestamp: new Date().toISOString(),
          });
        }
      }

      // 2. Resolve {{variables}} & Execute HTTP Request
      const varMap = workspaceStore.getResolvedVariableMap(tab.collectionId, { local: localVars });
      const payload = resolveRequestPayload(rawPayload, varMap);

      const result = await apiBridge.executeHttpRequest(payload);
      tab.response = result.response;
      if (result.historyEntry) {
        workspaceStore.prependHistoryEntry(result.historyEntry);
      }

      // 3. Post-response Script & Test Assertions
      if (tab.scripts.postResponse.trim()) {
        const postRes = await executeScript({
          phase: "test",
          script: tab.scripts.postResponse,
          request: payload,
          response: result.response,
          environment: toRecord(workspaceStore.activeEnvVariables),
          collectionVariables: toRecord(
            rootColId ? workspaceStore.collectionVariablesMap[rootColId] ?? [] : []
          ),
          globals: toRecord(workspaceStore.globalVariables),
          localVariables: localVars,
          sendRequestHandler: sendRequestBridge,
        });
        tab.testResults = postRes.testResults;
        tab.scriptLogs.push(...postRes.logs);
        if (workspaceStore.activeEnvironmentId) {
          await applyScopeUpdates(
            "environment",
            workspaceStore.activeEnvironmentId,
            workspaceStore.activeEnvVariables,
            postRes.environment
          );
        }
        await applyScopeUpdates(
          "global",
          workspaceStore.activeWorkspaceId,
          workspaceStore.globalVariables,
          postRes.globals
        );
        if (rootColId) {
          await applyScopeUpdates(
            "collection",
            rootColId,
            workspaceStore.collectionVariablesMap[rootColId] ?? [],
            postRes.collectionVariables
          );
        }
        if (!postRes.ok && postRes.error) {
          tab.scriptLogs.push({
            level: "error",
            message: `Post-response script error: ${postRes.error}`,
            timestamp: new Date().toISOString(),
          });
        }
      }
    } catch (err) {
      tab.error = err instanceof Error ? err.message : String(err);
      uiStore.notify("error", tab.error);
    } finally {
      tab.loading = false;
      tab.activeRequestId = null;
    }
  }

  async function cancelActiveRequest() {
    const tab = activeTab.value;
    if (!tab || !tab.activeRequestId) return;
    await apiBridge.cancelHttpRequest(tab.activeRequestId);
  }

  async function saveActiveRequest(overrides?: { name?: string; collectionId?: string | null }) {
    const tab = activeTab.value;
    if (!tab) return null;
    const workspaceStore = useWorkspaceStore();
    const uiStore = useUiStore();

    const name = (overrides?.name ?? tab.name).trim() || "Untitled Request";
    const collectionId =
      overrides && "collectionId" in overrides ? overrides.collectionId : tab.collectionId;

    const saved = await workspaceStore.saveRequest({
      id: tab.savedRequestId,
      workspaceId: workspaceStore.activeWorkspaceId,
      collectionId,
      name,
      method: tab.method,
      url: tab.url,
      headersJson: JSON.stringify(tab.headers),
      paramsJson: JSON.stringify(tab.params),
      bodyJson: JSON.stringify(tab.body),
      authJson: JSON.stringify(tab.auth),
      scriptsJson: JSON.stringify(tab.scripts),
      description: tab.description,
    });

    tab.savedRequestId = saved.id;
    tab.collectionId = saved.collectionId;
    tab.name = saved.name;
    tab.dirty = false;
    uiStore.notify("success", `Saved "${saved.name}"`);
    return saved;
  }

  function openParsedCurl(parsed: ParsedCurlRequest) {
    const pathKeys = extractPathParamKeys(parsed.url);
    addTab({
      name: parsed.name,
      method: parsed.method,
      url: parsed.url,
      params: parsed.params,
      pathParams: pathKeys.map((k) => createEmptyKv(k, "", true)),
      headers: parsed.headers,
      auth: parsed.auth,
      body: parsed.body,
      dirty: true,
    });
  }

  return {
    tabs,
    activeTabId,
    activeTab,
    closedTabs,
    addTab,
    selectTab,
    duplicateTab,
    closeTab,
    closeOtherTabs,
    restoreClosedTab,
    reorderTabs,
    openSavedRequest,
    openHistoryEntry,
    openParsedCurl,
    updateUrl,
    syncUrlFromParams,
    sendActiveRequest,
    cancelActiveRequest,
    saveActiveRequest,
  };
});
