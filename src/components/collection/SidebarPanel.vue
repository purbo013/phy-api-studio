<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  Folder,
  FolderPlus,
  History,
  Layers,
  Plus,
  Search,
  Trash2,
  FileCode2,
  RotateCcw,
  Upload,
  BookmarkPlus,
  Globe,
  Check,
  Copy,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-vue-next";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { useUiStore } from "@/app/stores/uiStore";
import CollectionTreeNode from "@/components/collection/CollectionTreeNode.vue";
import { HTTP_METHODS, type HistoryEntry } from "@/types/api";
import { formatDuration } from "@/utils/http";

const workspaceStore = useWorkspaceStore();
const requestStore = useRequestStore();
const ui = useUiStore();

const reqFilter = ref("");
const newCollectionOpen = ref(false);
const newCollectionName = ref("");
const newEnvName = ref("");
const rootDragOver = ref(false);

let searchTimer: number | null = null;
watch(
  () => [
    workspaceStore.historySearch,
    workspaceStore.historyMethod,
    workspaceStore.historyStatusGroup,
    workspaceStore.historyMonth,
  ],
  () => {
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      workspaceStore.fetchHistory(0);
    }, 180);
  }
);

function shiftHistoryMonth(delta: number) {
  let year: number;
  let month: number;
  if (/^\d{4}-\d{2}$/.test(workspaceStore.historyMonth)) {
    const [y, m] = workspaceStore.historyMonth.split("-").map(Number);
    year = y;
    month = m - 1 + delta;
  } else {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + (delta < 0 ? 0 : 0);
  }
  const d = new Date(year, month, 1);
  workspaceStore.historyMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const rootCollections = computed(() =>
  workspaceStore.collections.filter((c) => !c.parentId)
);

const filteredRequests = computed(() => {
  const q = reqFilter.value.trim().toLowerCase();
  if (!q) return workspaceStore.savedRequests;
  return workspaceStore.savedRequests.filter(
    (r) =>
      r.name.toLowerCase().includes(q) ||
      r.url.toLowerCase().includes(q) ||
      r.method.toLowerCase().includes(q)
  );
});

const uncategorizedRequests = computed(() =>
  filteredRequests.value.filter((r) => !r.collectionId)
);

async function createCollection() {
  const name = newCollectionName.value.trim();
  if (!name) return;
  try {
    await workspaceStore.createCollection(name, null);
    newCollectionName.value = "";
    newCollectionOpen.value = false;
    ui.notify("success", `Collection "${name}" created`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function createEnvironmentQuick() {
  const name = newEnvName.value.trim();
  if (!name) return;
  try {
    await workspaceStore.createEnvironment(name);
    newEnvName.value = "";
    ui.notify("success", `Environment "${name}" created`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function handleDeleteRequest(id: string, name: string) {
  try {
    await workspaceStore.deleteRequest(id);
    ui.notify("info", `Deleted request "${name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function handleDuplicateRequest(id: string) {
  try {
    const copy = await workspaceStore.duplicateRequest(id);
    ui.notify("success", `Duplicated "${copy.name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

function newRequestInCollection(collectionId: string | null) {
  requestStore.addTab({ collectionId, name: "New Request", dirty: true });
}

function onDragStartRequest(e: DragEvent, reqId: string) {
  e.dataTransfer?.setData("application/x-apistudio-type", "request");
  e.dataTransfer?.setData("application/x-apistudio-id", reqId);
}

async function onDropToRoot(e: DragEvent) {
  e.preventDefault();
  rootDragOver.value = false;
  const type = e.dataTransfer?.getData("application/x-apistudio-type");
  const id = e.dataTransfer?.getData("application/x-apistudio-id");
  if (!type || !id) return;
  try {
    if (type === "request") {
      await workspaceStore.moveRequest(id, null);
      ui.notify("info", "Moved request to Uncategorized");
    } else if (type === "collection") {
      await workspaceStore.moveCollection(id, null);
      ui.notify("info", "Moved folder to root");
    }
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function saveHistoryAsRequest(entry: HistoryEntry) {
  try {
    let reqSnap: Record<string, unknown> = {};
    try {
      reqSnap = JSON.parse(entry.requestSnapshotJson || "{}");
    } catch {
      reqSnap = {};
    }
    const saved = await workspaceStore.saveRequest({
      workspaceId: workspaceStore.activeWorkspaceId,
      collectionId: rootCollections.value[0]?.id ?? null,
      name: entry.requestName || `${entry.method} ${entry.url}`,
      method: entry.method,
      url: String(reqSnap.url ?? entry.url),
      headersJson: JSON.stringify(reqSnap.headers ?? []),
      paramsJson: JSON.stringify(reqSnap.params ?? []),
      bodyJson: JSON.stringify(reqSnap.body ?? { mode: "none" }),
      authJson: JSON.stringify(reqSnap.auth ?? { type: "none" }),
    });
    ui.notify("success", `Saved "${saved.name}" to workspace`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

function statusClass(code: number): string {
  if (code >= 200 && code < 300) return "status-2xx";
  if (code >= 300 && code < 400) return "status-3xx";
  if (code >= 400 && code < 500) return "status-4xx";
  return "status-5xx";
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}
</script>

<template>
  <aside class="sidebar">
    <div class="sidebar-rail">
      <button
        class="rail-btn"
        :class="{ active: ui.activeSidebar === 'collections' }"
        title="Collections & Saved Requests"
        @click="ui.activeSidebar = 'collections'"
      >
        <Folder :size="17" />
        <span>Collections</span>
      </button>
      <button
        class="rail-btn"
        :class="{ active: ui.activeSidebar === 'environments' }"
        title="Environments & Variables"
        @click="ui.activeSidebar = 'environments'"
      >
        <Layers :size="17" />
        <span>Envs</span>
      </button>
      <button
        class="rail-btn"
        :class="{ active: ui.activeSidebar === 'history' }"
        title="Request History (Ctrl+H)"
        @click="ui.activeSidebar = 'history'"
      >
        <History :size="17" />
        <span>History</span>
      </button>
    </div>

    <div class="sidebar-content">
      <!-- Collections & Saved Requests -->
      <template v-if="ui.activeSidebar === 'collections'">
        <div class="panel-header">
          <span class="panel-title">Collections</span>
          <div class="panel-actions">
            <button
              class="btn-ghost btn-icon"
              title="Import Postman / cURL"
              @click="ui.importModalOpen = true"
            >
              <Upload :size="13" />
            </button>
            <button
              class="btn-ghost btn-icon"
              title="New Collection"
              @click="newCollectionOpen = !newCollectionOpen"
            >
              <FolderPlus :size="14" />
            </button>
            <button
              class="btn-ghost btn-icon"
              title="New Request (Ctrl+N)"
              @click="newRequestInCollection(null)"
            >
              <Plus :size="14" />
            </button>
          </div>
        </div>

        <div v-if="newCollectionOpen" class="inline-form">
          <input
            v-model="newCollectionName"
            class="input inline-input"
            placeholder="Collection name..."
            @keydown.enter="createCollection"
            @keydown.esc="newCollectionOpen = false"
          />
          <button class="btn-primary btn-sm" @click="createCollection">Add</button>
        </div>

        <div class="search-box">
          <Search :size="13" class="search-icon" />
          <input v-model="reqFilter" class="search-input" placeholder="Filter requests..." />
        </div>

        <div
          class="list-scroll"
          :class="{ 'root-drag-over': rootDragOver }"
          @dragover.prevent="rootDragOver = true"
          @dragleave="rootDragOver = false"
          @drop="onDropToRoot"
        >
          <div
            v-if="workspaceStore.collections.length === 0 && filteredRequests.length === 0"
            class="empty-state"
          >
            <FileCode2 :size="24" class="empty-icon" />
            <p>No collections or requests yet.</p>
            <div class="empty-btns">
              <button class="btn-secondary btn-sm" @click="newRequestInCollection(null)">
                <Plus :size="13" /> New Request
              </button>
              <button class="btn-secondary btn-sm" @click="ui.importModalOpen = true">
                <Upload :size="13" /> Import
              </button>
            </div>
          </div>

          <CollectionTreeNode
            v-for="col in rootCollections"
            :key="col.id"
            :collection="col"
            :all-collections="workspaceStore.collections"
            :filtered-requests="filteredRequests"
          />

          <div v-if="uncategorizedRequests.length > 0" class="uncategorized-section">
            <div v-if="workspaceStore.collections.length > 0" class="section-label">
              Uncategorized
            </div>
            <div
              v-for="req in uncategorizedRequests"
              :key="req.id"
              class="req-row"
              :class="{ active: requestStore.activeTab?.savedRequestId === req.id }"
              draggable="true"
              @click="requestStore.openSavedRequest(req)"
              @dragstart.stop="onDragStartRequest($event, req.id)"
            >
              <span class="method-badge" :class="`method-${req.method}`">{{ req.method }}</span>
              <span class="req-name" :title="req.url">{{ req.name }}</span>
              <button
                class="btn-ghost btn-icon row-action"
                title="Duplicate request"
                @click.stop="handleDuplicateRequest(req.id)"
              >
                <Copy :size="11" />
              </button>
              <button
                class="btn-ghost btn-icon row-action"
                title="Delete request"
                @click.stop="handleDeleteRequest(req.id, req.name)"
              >
                <Trash2 :size="11" />
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- Environments Panel -->
      <template v-else-if="ui.activeSidebar === 'environments'">
        <div class="panel-header">
          <span class="panel-title">Environments</span>
          <div class="panel-actions">
            <button
              class="btn-ghost btn-icon"
              title="Open Variable Editor"
              @click="ui.envModalOpen = true"
            >
              <Layers :size="14" />
            </button>
          </div>
        </div>

        <div class="inline-form">
          <input
            v-model="newEnvName"
            class="input inline-input"
            placeholder="New environment..."
            @keydown.enter="createEnvironmentQuick"
          />
          <button class="btn-primary btn-sm" @click="createEnvironmentQuick">Add</button>
        </div>

        <div class="list-scroll">
          <div class="env-row" @click="ui.envModalOpen = true">
            <Globe :size="14" class="col-icon" />
            <span class="req-name">Global Variables</span>
            <span class="col-count">{{ workspaceStore.globalVariables.length }}</span>
          </div>

          <div class="section-label">Workspace Environments</div>

          <div v-if="workspaceStore.environments.length === 0" class="empty-state">
            <Layers :size="22" class="empty-icon" />
            <p>No environments yet.</p>
          </div>

          <div
            v-for="env in workspaceStore.environments"
            :key="env.id"
            class="env-row"
            :class="{ active: workspaceStore.activeEnvironmentId === env.id }"
            @click="
              workspaceStore.selectEnvironment(env.id);
              ui.envModalOpen = true;
            "
          >
            <Check
              v-if="workspaceStore.activeEnvironmentId === env.id"
              :size="13"
              class="active-check"
            />
            <Layers v-else :size="13" class="col-icon" />
            <span class="req-name">{{ env.name }}</span>
            <span class="col-count">{{ (workspaceStore.envVariablesMap[env.id] ?? []).length }}</span>
          </div>
        </div>
      </template>

      <!-- History Panel -->
      <template v-else>
        <div class="panel-header">
          <span class="panel-title">History ({{ workspaceStore.historyTotal }})</span>
          <div class="panel-actions">
            <button
              class="btn-ghost btn-icon"
              title="Refresh History"
              @click="workspaceStore.fetchHistory(0)"
            >
              <RotateCcw :size="13" />
            </button>
            <button
              v-if="workspaceStore.history.length > 0"
              class="btn-ghost btn-icon"
              title="Clear All History"
              @click="workspaceStore.clearWorkspaceHistory()"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>

        <div class="search-box">
          <Search :size="13" class="search-icon" />
          <input
            v-model="workspaceStore.historySearch"
            class="search-input"
            placeholder="Search URL or name..."
          />
        </div>

        <div class="history-filters">
          <select v-model="workspaceStore.historyMethod" class="select filter-select">
            <option value="ALL">All Methods</option>
            <option v-for="m in HTTP_METHODS" :key="m" :value="m">{{ m }}</option>
          </select>
          <select v-model="workspaceStore.historyStatusGroup" class="select filter-select">
            <option value="ALL">All Status</option>
            <option value="2xx">2xx</option>
            <option value="3xx">3xx</option>
            <option value="4xx">4xx</option>
            <option value="5xx">5xx</option>
          </select>
        </div>

        <div class="month-nav">
          <button
            class="btn-ghost btn-icon month-btn"
            title="Previous Month"
            @click="shiftHistoryMonth(-1)"
          >
            <ChevronLeft :size="14" />
          </button>

          <input
            v-model="workspaceStore.historyMonth"
            type="month"
            class="input month-input"
            title="Select Month"
          />

          <button
            v-if="workspaceStore.historyMonth"
            class="btn-ghost btn-icon month-btn"
            title="Show All Months"
            @click="workspaceStore.historyMonth = ''"
          >
            <X :size="12" />
          </button>

          <button
            class="btn-ghost btn-icon month-btn"
            title="Next Month"
            @click="shiftHistoryMonth(1)"
          >
            <ChevronRight :size="14" />
          </button>
        </div>

        <div class="list-scroll">
          <div v-if="workspaceStore.history.length === 0" class="empty-state">
            <History :size="24" class="empty-icon" />
            <p>No request history yet.</p>
          </div>

          <div
            v-for="item in workspaceStore.history"
            :key="item.id"
            class="history-row"
            @click="requestStore.openHistoryEntry(item)"
          >
            <div class="history-top">
              <span class="method-badge" :class="`method-${item.method}`">{{ item.method }}</span>
              <span class="status-badge history-status" :class="statusClass(item.statusCode)">
                {{ item.statusCode || "ERR" }}
              </span>
              <span class="history-meta">{{ formatDuration(item.durationMs) }}</span>
              <span class="history-time">{{ formatTimeShort(item.createdAt) }}</span>
              <button
                class="btn-ghost btn-icon row-action"
                title="Save to Collection"
                @click.stop="saveHistoryAsRequest(item)"
              >
                <BookmarkPlus :size="12" />
              </button>
              <button
                class="btn-ghost btn-icon row-action"
                title="Delete entry"
                @click.stop="workspaceStore.deleteHistoryEntry(item.id)"
              >
                <Trash2 :size="12" />
              </button>
            </div>
            <div class="history-url mono" :title="item.url">{{ item.url }}</div>
            <div v-if="item.environmentName" class="history-env">{{ item.environmentName }}</div>
          </div>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  height: 100%;
  background: var(--color-surface);
  overflow: hidden;
}

.sidebar-rail {
  width: 62px;
  min-width: 62px;
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  padding: 6px 4px;
  gap: 4px;
  background: var(--color-bg);
}

.rail-btn {
  flex-direction: column;
  gap: 3px;
  padding: 8px 4px;
  border-radius: 10px;
  font-size: 9.5px;
  color: var(--color-text-muted);
}

.rail-btn:hover {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.rail-btn.active {
  background: var(--color-primary-muted);
  color: var(--color-primary);
}

.sidebar-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-bottom: 1px solid var(--color-border);
}

.panel-title {
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
}

.panel-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.inline-form {
  display: flex;
  gap: 6px;
  padding: 8px;
  border-bottom: 1px solid var(--color-border);
}

.inline-input {
  flex: 1;
  min-width: 0;
  padding: 4px 8px;
  font-size: 12px;
}

.search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px;
  padding: 5px 10px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: 10px;
}

.search-icon {
  color: var(--color-text-subtle);
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  outline: none;
  font-size: 12px;
  color: var(--color-text);
}

.history-filters {
  display: flex;
  gap: 6px;
  padding: 0 8px 6px;
}

.filter-select {
  flex: 1;
  min-width: 0;
  padding: 4px 6px;
  font-size: 11px;
}

.month-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px 8px;
}

.month-btn {
  width: 26px;
  height: 26px;
  flex-shrink: 0;
}

.month-input {
  flex: 1;
  min-width: 0;
  padding: 4px 8px;
  font-size: 11.5px;
  text-align: center;
}

.list-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 4px 6px 12px;
}

.root-drag-over {
  outline: 1px dashed var(--color-primary);
  outline-offset: -3px;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 28px 12px;
  color: var(--color-text-subtle);
  gap: 8px;
}

.empty-btns {
  display: flex;
  gap: 6px;
}

.empty-icon {
  opacity: 0.5;
}

.req-row,
.env-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 9px;
  cursor: pointer;
  user-select: none;
}

.req-row:hover,
.env-row:hover {
  background: var(--color-surface-hover);
}

.req-row.active,
.env-row.active {
  background: var(--color-primary-muted);
}

.col-icon {
  color: var(--color-primary);
  flex-shrink: 0;
}

.active-check {
  color: var(--color-success);
  flex-shrink: 0;
}

.req-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
}

.col-count {
  font-size: 11px;
  color: var(--color-text-subtle);
}

.section-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-subtle);
  padding: 8px 6px 4px;
  text-transform: uppercase;
}

.row-action {
  opacity: 0;
  width: 22px;
  height: 22px;
  padding: 2px;
}

.req-row:hover .row-action,
.history-row:hover .row-action {
  opacity: 1;
}

.history-row {
  padding: 7px 9px;
  border-radius: 9px;
  border-bottom: 1px solid var(--color-border);
  cursor: pointer;
}

.history-row:hover {
  background: var(--color-surface-hover);
}

.history-top {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 3px;
}

.history-status {
  padding: 1px 5px;
  font-size: 10.5px;
}

.history-meta,
.history-time {
  font-size: 11px;
  color: var(--color-text-subtle);
}

.history-time {
  margin-left: auto;
}

.history-url {
  font-size: 11.5px;
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-env {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--color-primary);
}
</style>
