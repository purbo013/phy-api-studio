import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { apiBridge, exportTextFile } from "@/services/apiBridge";
import type {
  Collection,
  Environment,
  HistoryEntry,
  HistoryQuery,
  SavedRequest,
  SaveRequestInput,
  VariableItem,
  Workspace,
} from "@/types/api";
import {
  exportPostmanCollectionV21,
  exportPostmanEnvironment,
  type ImportedFolderNode,
  type PostmanCollectionPreview,
  type PostmanEnvironmentPreview,
} from "@/utils/postmanCodec";
import { buildVariableMap, type ResolvedVariable } from "@/utils/variableResolver";

export const useWorkspaceStore = defineStore("workspace", () => {
  const workspaces = ref<Workspace[]>([]);
  const activeWorkspaceId = ref<string>("");
  const collections = ref<Collection[]>([]);
  const savedRequests = ref<SavedRequest[]>([]);
  const environments = ref<Environment[]>([]);
  const activeEnvironmentId = ref<string>("");

  const globalVariables = ref<VariableItem[]>([]);
  const envVariablesMap = ref<Record<string, VariableItem[]>>({});
  const collectionVariablesMap = ref<Record<string, VariableItem[]>>({});

  const history = ref<HistoryEntry[]>([]);
  const historyTotal = ref(0);
  const loadingWorkspace = ref(false);
  const loadingHistory = ref(false);

  const historySearch = ref("");
  const historyMethod = ref("ALL");
  const historyStatusGroup = ref("ALL");
  const historyMonth = ref(""); // "" = All Months, or "YYYY-MM"

  const activeWorkspace = computed(
    () => workspaces.value.find((w) => w.id === activeWorkspaceId.value) ?? null
  );

  const activeEnvironment = computed(
    () => environments.value.find((e) => e.id === activeEnvironmentId.value) ?? null
  );

  const activeEnvVariables = computed<VariableItem[]>(() =>
    activeEnvironmentId.value ? envVariablesMap.value[activeEnvironmentId.value] ?? [] : []
  );

  async function initialize() {
    loadingWorkspace.value = true;
    try {
      workspaces.value = await apiBridge.listWorkspaces();
      if (workspaces.value.length > 0) {
        const storedId = localStorage.getItem("apistudio_active_workspace");
        const found = workspaces.value.find((w) => w.id === storedId);
        activeWorkspaceId.value = found ? found.id : workspaces.value[0].id;
        await refreshWorkspaceData();
      }
    } finally {
      loadingWorkspace.value = false;
    }
  }

  async function selectWorkspace(id: string) {
    activeWorkspaceId.value = id;
    localStorage.setItem("apistudio_active_workspace", id);
    await refreshWorkspaceData();
  }

  async function refreshWorkspaceData() {
    if (!activeWorkspaceId.value) return;
    const [cols, reqs, envs, globals] = await Promise.all([
      apiBridge.listCollections(activeWorkspaceId.value),
      apiBridge.listRequests(activeWorkspaceId.value),
      apiBridge.listEnvironments(activeWorkspaceId.value),
      apiBridge.listVariables("global", activeWorkspaceId.value),
    ]);
    collections.value = cols;
    savedRequests.value = reqs;
    environments.value = envs;
    globalVariables.value = globals;

    // Restore active environment for this workspace
    const storedEnv = localStorage.getItem(`apistudio_active_env_${activeWorkspaceId.value}`);
    if (storedEnv && envs.some((e) => e.id === storedEnv)) {
      activeEnvironmentId.value = storedEnv;
    } else {
      activeEnvironmentId.value = "";
    }

    // Load environment variables for all environments in workspace
    const nextEnvVars: Record<string, VariableItem[]> = {};
    await Promise.all(
      envs.map(async (env) => {
        nextEnvVars[env.id] = await apiBridge.listVariables("environment", env.id);
      })
    );
    envVariablesMap.value = nextEnvVars;

    // Load collection variables for root collections
    const nextColVars: Record<string, VariableItem[]> = {};
    const rootCols = cols.filter((c) => !c.parentId);
    await Promise.all(
      rootCols.map(async (col) => {
        nextColVars[col.id] = await apiBridge.listVariables("collection", col.id);
      })
    );
    collectionVariablesMap.value = nextColVars;

    await fetchHistory();
  }

  function selectEnvironment(envId: string) {
    activeEnvironmentId.value = envId;
    if (activeWorkspaceId.value) {
      localStorage.setItem(`apistudio_active_env_${activeWorkspaceId.value}`, envId);
    }
  }

  function findRootCollectionId(collectionId: string | null): string | null {
    if (!collectionId) return null;
    let cursor: string | null = collectionId;
    const visited = new Set<string>();
    while (cursor) {
      if (visited.has(cursor)) break;
      visited.add(cursor);
      const col = collections.value.find((c) => c.id === cursor);
      if (!col) return null;
      if (!col.parentId) return col.id;
      cursor = col.parentId;
    }
    return cursor;
  }

  /**
   * Returns merged variable map (Global < Collection < Environment < Data < Local).
   */
  function getResolvedVariableMap(
    collectionId: string | null = null,
    overrides?: { data?: Record<string, string>; local?: Record<string, string> }
  ): Map<string, ResolvedVariable> {
    const rootColId = findRootCollectionId(collectionId);
    const colVars = rootColId ? collectionVariablesMap.value[rootColId] ?? [] : [];
    return buildVariableMap({
      global: globalVariables.value,
      collection: colVars,
      environment: activeEnvVariables.value,
      data: overrides?.data,
      local: overrides?.local,
    });
  }

  // --- Workspace CRUD ---
  async function createWorkspace(name: string, description = "") {
    const ws = await apiBridge.createWorkspace(name, description);
    workspaces.value.push(ws);
    await selectWorkspace(ws.id);
    return ws;
  }

  async function renameWorkspace(id: string, name: string) {
    const updated = await apiBridge.renameWorkspace(id, name);
    const idx = workspaces.value.findIndex((w) => w.id === id);
    if (idx >= 0) workspaces.value[idx] = updated;
    return updated;
  }

  async function deleteWorkspace(id: string) {
    await apiBridge.deleteWorkspace(id);
    workspaces.value = workspaces.value.filter((w) => w.id !== id);
    if (activeWorkspaceId.value === id && workspaces.value.length > 0) {
      await selectWorkspace(workspaces.value[0].id);
    }
  }

  // --- Collection CRUD & Drag-and-Drop ---
  async function createCollection(name: string, parentId: string | null = null, description = "") {
    if (!activeWorkspaceId.value) return null;
    const col = await apiBridge.createCollection(activeWorkspaceId.value, parentId, name, description);
    collections.value.push(col);
    if (!parentId) {
      collectionVariablesMap.value[col.id] = [];
    }
    return col;
  }

  async function renameCollection(id: string, name: string) {
    const updated = await apiBridge.renameCollection(id, name);
    const idx = collections.value.findIndex((c) => c.id === id);
    if (idx >= 0) collections.value[idx] = updated;
    return updated;
  }

  async function deleteCollection(id: string) {
    await apiBridge.deleteCollection(id);
    // Collect entire subtree ids for local state cleanup
    const toRemove = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const c of collections.value) {
        if (c.parentId && toRemove.has(c.parentId) && !toRemove.has(c.id)) {
          toRemove.add(c.id);
          added = true;
        }
      }
    }
    collections.value = collections.value.filter((c) => !toRemove.has(c.id));
    savedRequests.value = savedRequests.value.filter(
      (r) => !r.collectionId || !toRemove.has(r.collectionId)
    );
  }

  async function moveCollection(id: string, newParentId: string | null) {
    const updated = await apiBridge.moveCollection(id, newParentId);
    const idx = collections.value.findIndex((c) => c.id === id);
    if (idx >= 0) collections.value[idx] = updated;
    return updated;
  }

  async function moveRequest(id: string, newCollectionId: string | null) {
    await apiBridge.moveRequest(id, newCollectionId);
    const target = savedRequests.value.find((r) => r.id === id);
    if (target) target.collectionId = newCollectionId;
  }

  async function duplicateRequest(id: string) {
    const copy = await apiBridge.duplicateRequest(id);
    savedRequests.value.unshift(copy);
    return copy;
  }

  async function saveRequest(input: SaveRequestInput): Promise<SavedRequest> {
    const saved = await apiBridge.saveRequest(input);
    const idx = savedRequests.value.findIndex((r) => r.id === saved.id);
    if (idx >= 0) {
      savedRequests.value[idx] = saved;
    } else {
      savedRequests.value.unshift(saved);
    }
    return saved;
  }

  async function deleteRequest(id: string) {
    await apiBridge.deleteRequest(id);
    savedRequests.value = savedRequests.value.filter((r) => r.id !== id);
  }

  // --- Environments & Variables CRUD ---
  async function createEnvironment(name: string) {
    if (!activeWorkspaceId.value) return null;
    const env = await apiBridge.createEnvironment(activeWorkspaceId.value, name);
    environments.value.push(env);
    envVariablesMap.value[env.id] = [];
    selectEnvironment(env.id);
    return env;
  }

  async function renameEnvironment(id: string, name: string) {
    const updated = await apiBridge.renameEnvironment(id, name);
    const idx = environments.value.findIndex((e) => e.id === id);
    if (idx >= 0) environments.value[idx] = updated;
    return updated;
  }

  async function deleteEnvironment(id: string) {
    await apiBridge.deleteEnvironment(id);
    environments.value = environments.value.filter((e) => e.id !== id);
    delete envVariablesMap.value[id];
    if (activeEnvironmentId.value === id) {
      selectEnvironment("");
    }
  }

  async function saveGlobalVariables(vars: VariableItem[]) {
    if (!activeWorkspaceId.value) return;
    globalVariables.value = await apiBridge.saveVariables(
      "global",
      activeWorkspaceId.value,
      vars
    );
  }

  async function saveEnvironmentVariables(envId: string, vars: VariableItem[]) {
    envVariablesMap.value[envId] = await apiBridge.saveVariables("environment", envId, vars);
  }

  async function saveCollectionVariables(collectionId: string, vars: VariableItem[]) {
    collectionVariablesMap.value[collectionId] = await apiBridge.saveVariables(
      "collection",
      collectionId,
      vars
    );
  }

  // --- Postman Import & Export ---
  async function importPostmanCollectionTree(preview: PostmanCollectionPreview): Promise<Collection | null> {
    if (!activeWorkspaceId.value) return null;

    async function persistFolder(
      node: ImportedFolderNode,
      parentId: string | null
    ): Promise<Collection> {
      const createdCol = await apiBridge.createCollection(
        activeWorkspaceId.value,
        parentId,
        node.name,
        node.description
      );
      collections.value.push(createdCol);

      for (const req of node.requests) {
        const saved = await apiBridge.saveRequest({
          workspaceId: activeWorkspaceId.value,
          collectionId: createdCol.id,
          name: req.name,
          method: req.method,
          url: req.url,
          headersJson: JSON.stringify(req.headers),
          paramsJson: JSON.stringify(req.params),
          bodyJson: JSON.stringify(req.body),
          authJson: JSON.stringify(req.auth),
          scriptsJson: JSON.stringify(req.scripts),
          description: req.description,
        });
        savedRequests.value.unshift(saved);
      }

      for (const sub of node.folders) {
        await persistFolder(sub, createdCol.id);
      }

      return createdCol;
    }

    const rootCol = await persistFolder(preview.rootFolder, null);

    if (preview.variables.length > 0) {
      const varsWithScope: VariableItem[] = preview.variables.map((v) => ({
        ...v,
        scopeType: "collection",
        scopeId: rootCol.id,
      }));
      await saveCollectionVariables(rootCol.id, varsWithScope);
    } else {
      collectionVariablesMap.value[rootCol.id] = [];
    }

    return rootCol;
  }

  async function importPostmanEnvironment(preview: PostmanEnvironmentPreview): Promise<Environment | null> {
    const env = await createEnvironment(preview.name);
    if (!env) return null;
    const vars: VariableItem[] = preview.variables.map((v) => ({
      ...v,
      scopeType: "environment",
      scopeId: env.id,
    }));
    await saveEnvironmentVariables(env.id, vars);
    return env;
  }

  async function exportCollectionToPostman(collectionId: string): Promise<boolean> {
    const col = collections.value.find((c) => c.id === collectionId);
    if (!col) return false;
    const colVars = collectionVariablesMap.value[col.id] ?? [];
    const json = exportPostmanCollectionV21(col, collections.value, savedRequests.value, colVars);
    const safeName = col.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
    return exportTextFile(`${safeName}.postman_collection.json`, json);
  }

  async function exportEnvironmentToPostman(envId: string): Promise<boolean> {
    const env = environments.value.find((e) => e.id === envId);
    if (!env) return false;
    const vars = envVariablesMap.value[env.id] ?? [];
    const json = exportPostmanEnvironment(env, vars, false);
    const safeName = env.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
    return exportTextFile(`${safeName}.postman_environment.json`, json);
  }

  // --- History ---
  async function fetchHistory(offset = 0) {
    if (!activeWorkspaceId.value) return;
    loadingHistory.value = true;
    try {
      let dateFrom: string | undefined;
      let dateTo: string | undefined;
      if (/^\d{4}-\d{2}$/.test(historyMonth.value)) {
        const [yStr, mStr] = historyMonth.value.split("-");
        const y = Number(yStr);
        const m = Number(mStr);
        const lastDay = new Date(y, m, 0).getDate();
        dateFrom = `${historyMonth.value}-01T00:00:00Z`;
        dateTo = `${historyMonth.value}-${String(lastDay).padStart(2, "0")}T23:59:59Z`;
      }

      const query: HistoryQuery = {
        workspaceId: activeWorkspaceId.value,
        search: historySearch.value || undefined,
        method: historyMethod.value !== "ALL" ? historyMethod.value : undefined,
        statusGroup: historyStatusGroup.value !== "ALL" ? historyStatusGroup.value : undefined,
        dateFrom,
        dateTo,
        limit: 100,
        offset,
      };
      const page = await apiBridge.listHistory(query);
      history.value = offset === 0 ? page.items : [...history.value, ...page.items];
      historyTotal.value = page.total;
    } finally {
      loadingHistory.value = false;
    }
  }

  function prependHistoryEntry(entry: HistoryEntry) {
    history.value.unshift(entry);
    historyTotal.value += 1;
  }

  async function deleteHistoryEntry(id: string) {
    await apiBridge.deleteHistory(id);
    history.value = history.value.filter((h) => h.id !== id);
    historyTotal.value = Math.max(0, historyTotal.value - 1);
  }

  async function clearWorkspaceHistory() {
    if (!activeWorkspaceId.value) return;
    await apiBridge.clearHistory(activeWorkspaceId.value);
    history.value = [];
    historyTotal.value = 0;
  }

  return {
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    collections,
    savedRequests,
    environments,
    activeEnvironmentId,
    activeEnvironment,
    globalVariables,
    envVariablesMap,
    activeEnvVariables,
    collectionVariablesMap,
    history,
    historyTotal,
    loadingWorkspace,
    loadingHistory,
    historySearch,
    historyMethod,
    historyStatusGroup,
    historyMonth,
    initialize,
    selectWorkspace,
    refreshWorkspaceData,
    selectEnvironment,
    getResolvedVariableMap,
    createWorkspace,
    renameWorkspace,
    deleteWorkspace,
    createCollection,
    renameCollection,
    deleteCollection,
    moveCollection,
    moveRequest,
    duplicateRequest,
    saveRequest,
    deleteRequest,
    createEnvironment,
    renameEnvironment,
    deleteEnvironment,
    saveGlobalVariables,
    saveEnvironmentVariables,
    saveCollectionVariables,
    importPostmanCollectionTree,
    importPostmanEnvironment,
    exportCollectionToPostman,
    exportEnvironmentToPostman,
    fetchHistory,
    prependHistoryEntry,
    deleteHistoryEntry,
    clearWorkspaceHistory,
  };
});
