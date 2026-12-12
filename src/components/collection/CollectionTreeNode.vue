<script setup lang="ts">
import { computed, ref } from "vue";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  FolderPlus,
  Plus,
  Trash2,
  Pencil,
  Download,
  Copy,
  Play,
  BookOpen,
} from "lucide-vue-next";
import type { Collection, SavedRequest } from "@/types/api";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { useUiStore } from "@/app/stores/uiStore";

defineOptions({ name: "CollectionTreeNode" });

const props = withDefaults(
  defineProps<{
    collection: Collection;
    allCollections: Collection[];
    filteredRequests: SavedRequest[];
    depth?: number;
  }>(),
  { depth: 0 }
);

const workspaceStore = useWorkspaceStore();
const requestStore = useRequestStore();
const ui = useUiStore();

const expanded = ref(true);
const renaming = ref(false);
const renameDraft = ref("");
const addingSubfolder = ref(false);
const subfolderName = ref("");
const dragOver = ref(false);

const childFolders = computed(() =>
  props.allCollections.filter((c) => c.parentId === props.collection.id)
);

const childRequests = computed(() =>
  props.filteredRequests.filter((r) => r.collectionId === props.collection.id)
);

const totalCount = computed(() => childFolders.value.length + childRequests.value.length);

function startRename() {
  renameDraft.value = props.collection.name;
  renaming.value = true;
}

async function commitRename() {
  const next = renameDraft.value.trim();
  renaming.value = false;
  if (!next || next === props.collection.name) return;
  try {
    await workspaceStore.renameCollection(props.collection.id, next);
    ui.notify("success", `Renamed to "${next}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function createSubfolder() {
  const name = subfolderName.value.trim();
  if (!name) return;
  try {
    await workspaceStore.createCollection(name, props.collection.id);
    subfolderName.value = "";
    addingSubfolder.value = false;
    expanded.value = true;
    ui.notify("success", `Folder "${name}" created`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

function addRequestHere() {
  expanded.value = true;
  requestStore.addTab({ collectionId: props.collection.id, name: "New Request", dirty: true });
}

async function exportPostman() {
  try {
    const ok = await workspaceStore.exportCollectionToPostman(props.collection.id);
    if (ok) ui.notify("success", `Exported "${props.collection.name}" (Postman v2.1)`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function deleteSelf() {
  try {
    await workspaceStore.deleteCollection(props.collection.id);
    ui.notify("info", `Deleted "${props.collection.name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function duplicateReq(id: string) {
  try {
    const copy = await workspaceStore.duplicateRequest(id);
    ui.notify("success", `Duplicated "${copy.name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function deleteReq(id: string, name: string) {
  try {
    await workspaceStore.deleteRequest(id);
    ui.notify("info", `Deleted "${name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

// --- Drag & Drop ---
function onDragStartFolder(e: DragEvent) {
  e.dataTransfer?.setData("application/x-apistudio-type", "collection");
  e.dataTransfer?.setData("application/x-apistudio-id", props.collection.id);
}

function onDragStartRequest(e: DragEvent, reqId: string) {
  e.dataTransfer?.setData("application/x-apistudio-type", "request");
  e.dataTransfer?.setData("application/x-apistudio-id", reqId);
}

function onDragOver(e: DragEvent) {
  e.preventDefault();
  dragOver.value = true;
}

function onDragLeave() {
  dragOver.value = false;
}

async function onDrop(e: DragEvent) {
  e.preventDefault();
  dragOver.value = false;
  const type = e.dataTransfer?.getData("application/x-apistudio-type");
  const id = e.dataTransfer?.getData("application/x-apistudio-id");
  if (!type || !id) return;

  try {
    if (type === "request") {
      await workspaceStore.moveRequest(id, props.collection.id);
      expanded.value = true;
      ui.notify("info", `Moved request into "${props.collection.name}"`);
    } else if (type === "collection" && id !== props.collection.id) {
      await workspaceStore.moveCollection(id, props.collection.id);
      expanded.value = true;
      ui.notify("info", `Moved folder into "${props.collection.name}"`);
    }
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}
</script>

<template>
  <div class="tree-node">
    <div
      class="folder-row"
      :class="{ 'drag-over': dragOver }"
      :style="{ paddingLeft: `${6 + depth * 14}px` }"
      draggable="true"
      @click="expanded = !expanded"
      @dragstart.stop="onDragStartFolder"
      @dragover.stop="onDragOver"
      @dragleave.stop="onDragLeave"
      @drop.stop="onDrop"
    >
      <component :is="expanded ? ChevronDown : ChevronRight" :size="13" class="chev-icon" />
      <component :is="expanded ? FolderOpen : Folder" :size="14" class="col-icon" />

      <input
        v-if="renaming"
        v-model="renameDraft"
        class="input rename-input"
        @click.stop
        @keydown.enter="commitRename"
        @keydown.esc="renaming = false"
        @blur="commitRename"
      />
      <span v-else class="col-name" :title="collection.name">{{ collection.name }}</span>

      <span class="col-count">{{ totalCount }}</span>

      <div class="row-actions" @click.stop>
        <button
          class="btn-ghost btn-icon act-btn"
          title="Run Folder / Collection"
          @click="ui.openCollectionRunner(collection.id)"
        >
          <Play :size="11" />
        </button>
        <button class="btn-ghost btn-icon act-btn" title="Add Request" @click="addRequestHere">
          <Plus :size="12" />
        </button>
        <button
          class="btn-ghost btn-icon act-btn"
          title="Add Subfolder"
          @click="addingSubfolder = !addingSubfolder"
        >
          <FolderPlus :size="12" />
        </button>
        <button class="btn-ghost btn-icon act-btn" title="Rename" @click="startRename">
          <Pencil :size="11" />
        </button>
        <button
          v-if="depth === 0"
          class="btn-ghost btn-icon act-btn"
          title="View API Docs"
          @click="ui.openCollectionDocs(collection.id)"
        >
          <BookOpen :size="11" />
        </button>
        <button
          v-if="depth === 0"
          class="btn-ghost btn-icon act-btn"
          title="Export Postman v2.1 JSON"
          @click="exportPostman"
        >
          <Download :size="11" />
        </button>
        <button class="btn-ghost btn-icon act-btn" title="Delete Folder" @click="deleteSelf">
          <Trash2 :size="11" />
        </button>
      </div>
    </div>

    <div
      v-if="addingSubfolder"
      class="sub-inline"
      :style="{ paddingLeft: `${22 + depth * 14}px` }"
    >
      <input
        v-model="subfolderName"
        class="input sub-input"
        placeholder="Subfolder name..."
        @keydown.enter="createSubfolder"
        @keydown.esc="addingSubfolder = false"
      />
      <button class="btn-primary btn-sm" @click="createSubfolder">Add</button>
    </div>

    <div v-if="expanded" class="folder-children">
      <CollectionTreeNode
        v-for="sub in childFolders"
        :key="sub.id"
        :collection="sub"
        :all-collections="allCollections"
        :filtered-requests="filteredRequests"
        :depth="depth + 1"
      />

      <div
        v-for="req in childRequests"
        :key="req.id"
        class="req-row"
        :class="{ active: requestStore.activeTab?.savedRequestId === req.id }"
        :style="{ paddingLeft: `${24 + depth * 14}px` }"
        draggable="true"
        @click="requestStore.openSavedRequest(req)"
        @dragstart.stop="onDragStartRequest($event, req.id)"
      >
        <span class="method-badge" :class="`method-${req.method}`">{{ req.method }}</span>
        <span class="req-name" :title="req.url">{{ req.name }}</span>
        <div class="row-actions" @click.stop>
          <button
            class="btn-ghost btn-icon act-btn"
            title="Duplicate Request"
            @click="duplicateReq(req.id)"
          >
            <Copy :size="11" />
          </button>
          <button
            class="btn-ghost btn-icon act-btn"
            title="Delete Request"
            @click="deleteReq(req.id, req.name)"
          >
            <Trash2 :size="11" />
          </button>
        </div>
      </div>

      <div
        v-if="childFolders.length === 0 && childRequests.length === 0"
        class="empty-sub"
        :style="{ paddingLeft: `${26 + depth * 14}px` }"
      >
        Empty folder
      </div>
    </div>
  </div>
</template>

<style scoped>
.folder-row,
.req-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 8px;
  border-radius: 9px;
  cursor: pointer;
  user-select: none;
  border: 1px solid transparent;
}

.folder-row:hover,
.req-row:hover {
  background: var(--color-surface-hover);
}

.folder-row.drag-over {
  border-color: var(--color-primary);
  background: var(--color-primary-muted);
}

.req-row.active {
  background: var(--color-primary-muted);
}

.chev-icon {
  color: var(--color-text-subtle);
  flex-shrink: 0;
}

.col-icon {
  color: var(--color-primary);
  flex-shrink: 0;
}

.col-name,
.req-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
}

.col-count {
  font-size: 10.5px;
  color: var(--color-text-subtle);
}

.row-actions {
  display: none;
  align-items: center;
  gap: 1px;
}

.folder-row:hover .row-actions,
.req-row:hover .row-actions {
  display: flex;
}

.folder-row:hover .col-count {
  display: none;
}

.act-btn {
  width: 20px;
  height: 20px;
  padding: 2px;
}

.rename-input,
.sub-input {
  flex: 1;
  min-width: 0;
  padding: 2px 6px;
  font-size: 12px;
}

.sub-inline {
  display: flex;
  gap: 4px;
  padding: 4px 6px;
}

.empty-sub {
  font-size: 11px;
  color: var(--color-text-subtle);
  padding: 3px 6px;
}
</style>
