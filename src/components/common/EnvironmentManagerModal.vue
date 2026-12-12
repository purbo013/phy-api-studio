<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  X,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Download,
  Globe,
  Layers,
  Folder,
  Save,
} from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import type { VariableItem } from "@/types/api";
import { createId } from "@/utils/http";

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();

type SelectedScope =
  | { type: "global"; id: string; label: string }
  | { type: "environment"; id: string; label: string }
  | { type: "collection"; id: string; label: string };

const selected = ref<SelectedScope | null>(null);
const draftVars = ref<VariableItem[]>([]);
const revealedIds = ref<Record<string, boolean>>({});
const newEnvName = ref("");
const dirty = ref(false);

const rootCollections = computed(() => workspaceStore.collections.filter((c) => !c.parentId));

watch(
  () => ui.envModalOpen,
  (open) => {
    if (open) {
      if (workspaceStore.activeEnvironment) {
        selectScope({
          type: "environment",
          id: workspaceStore.activeEnvironment.id,
          label: workspaceStore.activeEnvironment.name,
        });
      } else {
        selectScope({
          type: "global",
          id: workspaceStore.activeWorkspaceId,
          label: "Global Variables",
        });
      }
    }
  }
);

function selectScope(scope: SelectedScope) {
  selected.value = scope;
  dirty.value = false;
  let source: VariableItem[] = [];
  if (scope.type === "global") {
    source = workspaceStore.globalVariables;
  } else if (scope.type === "environment") {
    source = workspaceStore.envVariablesMap[scope.id] ?? [];
  } else {
    source = workspaceStore.collectionVariablesMap[scope.id] ?? [];
  }
  draftVars.value = JSON.parse(JSON.stringify(source));
}

function addVariable() {
  if (!selected.value) return;
  draftVars.value.push({
    id: createId(),
    scopeType: selected.value.type,
    scopeId: selected.value.id,
    key: "",
    initialValue: "",
    currentValue: "",
    isSecret: false,
    enabled: true,
  });
  dirty.value = true;
}

function removeVariable(idx: number) {
  draftVars.value.splice(idx, 1);
  dirty.value = true;
}

async function saveCurrentVariables() {
  if (!selected.value) return;
  try {
    if (selected.value.type === "global") {
      await workspaceStore.saveGlobalVariables(draftVars.value);
    } else if (selected.value.type === "environment") {
      await workspaceStore.saveEnvironmentVariables(selected.value.id, draftVars.value);
    } else {
      await workspaceStore.saveCollectionVariables(selected.value.id, draftVars.value);
    }
    dirty.value = false;
    ui.notify("success", `Saved variables for ${selected.value.label}`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function handleCreateEnv() {
  const name = newEnvName.value.trim();
  if (!name) return;
  try {
    const env = await workspaceStore.createEnvironment(name);
    newEnvName.value = "";
    if (env) {
      selectScope({ type: "environment", id: env.id, label: env.name });
      ui.notify("success", `Environment "${name}" created`);
    }
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function handleDeleteEnv(id: string, name: string) {
  try {
    await workspaceStore.deleteEnvironment(id);
    if (selected.value?.type === "environment" && selected.value.id === id) {
      selectScope({
        type: "global",
        id: workspaceStore.activeWorkspaceId,
        label: "Global Variables",
      });
    }
    ui.notify("info", `Deleted environment "${name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function handleExportEnv(id: string, name: string) {
  try {
    const ok = await workspaceStore.exportEnvironmentToPostman(id);
    if (ok) ui.notify("success", `Exported "${name}" (Postman Environment JSON)`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}
</script>

<template>
  <div v-if="ui.envModalOpen" class="modal-backdrop" @click.self="ui.envModalOpen = false">
    <div class="modal-card env-modal">
      <div class="modal-header">
        <span>Environments & Variables</span>
        <button class="btn-ghost btn-icon" @click="ui.envModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="env-layout">
        <!-- Left Scopes List -->
        <aside class="env-sidebar">
          <div class="scope-section">
            <div class="scope-heading">Workspace</div>
            <button
              class="scope-item"
              :class="{ active: selected?.type === 'global' }"
              @click="
                selectScope({
                  type: 'global',
                  id: workspaceStore.activeWorkspaceId,
                  label: 'Global Variables',
                })
              "
            >
              <Globe :size="13" />
              <span>Global Variables</span>
              <span class="scope-count">{{ workspaceStore.globalVariables.length }}</span>
            </button>
          </div>

          <div class="scope-section">
            <div class="scope-heading">Environments</div>
            <div class="env-create-row">
              <input
                v-model="newEnvName"
                class="input env-create-input"
                placeholder="New environment..."
                @keydown.enter="handleCreateEnv"
              />
              <button class="btn-primary btn-sm" @click="handleCreateEnv">
                <Plus :size="12" />
              </button>
            </div>

            <div
              v-for="env in workspaceStore.environments"
              :key="env.id"
              class="scope-item"
              :class="{ active: selected?.type === 'environment' && selected.id === env.id }"
              @click="selectScope({ type: 'environment', id: env.id, label: env.name })"
            >
              <Layers :size="13" />
              <span class="scope-label">{{ env.name }}</span>
              <button
                class="btn-ghost btn-icon mini-btn"
                title="Export Postman Environment"
                @click.stop="handleExportEnv(env.id, env.name)"
              >
                <Download :size="11" />
              </button>
              <button
                class="btn-ghost btn-icon mini-btn"
                title="Delete Environment"
                @click.stop="handleDeleteEnv(env.id, env.name)"
              >
                <Trash2 :size="11" />
              </button>
            </div>
          </div>

          <div v-if="rootCollections.length > 0" class="scope-section">
            <div class="scope-heading">Collection Variables</div>
            <button
              v-for="col in rootCollections"
              :key="col.id"
              class="scope-item"
              :class="{ active: selected?.type === 'collection' && selected.id === col.id }"
              @click="selectScope({ type: 'collection', id: col.id, label: col.name })"
            >
              <Folder :size="13" />
              <span class="scope-label">{{ col.name }}</span>
              <span class="scope-count">{{ (workspaceStore.collectionVariablesMap[col.id] ?? []).length }}</span>
            </button>
          </div>
        </aside>

        <!-- Right Variable Editor -->
        <div class="env-editor">
          <div class="editor-top">
            <div>
              <strong>{{ selected?.label }}</strong>
              <span class="priority-note">
                Priority: Global &lt; Collection &lt; Environment &lt; Data &lt; Local
              </span>
            </div>
            <div class="editor-actions">
              <button class="btn-secondary btn-sm" @click="addVariable">
                <Plus :size="13" /> Add Variable
              </button>
              <button
                class="btn-primary btn-sm"
                :disabled="!dirty"
                @click="saveCurrentVariables"
              >
                <Save :size="13" /> Save
              </button>
            </div>
          </div>

          <div class="var-table-wrap">
            <table class="var-table">
              <thead>
                <tr>
                  <th style="width: 30px"></th>
                  <th>Variable Key</th>
                  <th>Initial Value</th>
                  <th>Current Value</th>
                  <th style="width: 68px">Secret</th>
                  <th style="width: 34px"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="draftVars.length === 0">
                  <td colspan="6" class="empty-cell">
                    No variables in this scope. Use <code v-pre>{{variable_name}}</code> in URLs,
                    headers, auth, or body.
                  </td>
                </tr>
                <tr v-for="(v, idx) in draftVars" :key="v.id" :class="{ disabled: !v.enabled }">
                  <td style="text-align: center">
                    <input v-model="v.enabled" type="checkbox" @change="dirty = true" />
                  </td>
                  <td>
                    <input
                      v-model="v.key"
                      class="cell-input mono"
                      placeholder="base_url"
                      @input="dirty = true"
                    />
                  </td>
                  <td>
                    <input
                      v-model="v.initialValue"
                      :type="v.isSecret && !revealedIds[v.id] ? 'password' : 'text'"
                      class="cell-input mono"
                      placeholder="Initial value"
                      @input="dirty = true"
                    />
                  </td>
                  <td>
                    <div class="secret-cell">
                      <input
                        v-model="v.currentValue"
                        :type="v.isSecret && !revealedIds[v.id] ? 'password' : 'text'"
                        class="cell-input mono"
                        placeholder="Current value"
                        @input="dirty = true"
                      />
                      <button
                        v-if="v.isSecret"
                        class="btn-ghost btn-icon mini-btn"
                        @click="revealedIds[v.id] = !revealedIds[v.id]"
                      >
                        <EyeOff v-if="revealedIds[v.id]" :size="12" />
                        <Eye v-else :size="12" />
                      </button>
                    </div>
                  </td>
                  <td style="text-align: center">
                    <input v-model="v.isSecret" type="checkbox" @change="dirty = true" />
                  </td>
                  <td style="text-align: center">
                    <button class="btn-ghost btn-icon mini-btn" @click="removeVariable(idx)">
                      <Trash2 :size="12" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="secret-note">
            Variables marked as <strong>Secret</strong> are masked in the UI and encrypted with
            AES-256-GCM in SQLite.
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.env-modal {
  width: 920px;
  max-width: 94vw;
  height: 620px;
}

.env-layout {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.env-sidebar {
  width: 240px;
  min-width: 240px;
  border-right: 1px solid var(--color-border);
  background: var(--color-bg);
  overflow-y: auto;
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.scope-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.scope-heading {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--color-text-subtle);
  padding: 0 6px;
}

.env-create-row {
  display: flex;
  gap: 4px;
  margin-bottom: 4px;
}

.env-create-input {
  flex: 1;
  min-width: 0;
  padding: 4px 7px;
  font-size: 12px;
}

.scope-item {
  width: 100%;
  justify-content: flex-start;
  padding: 6px 8px;
  border-radius: 5px;
  color: var(--color-text-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
}

.scope-item:hover {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.scope-item.active {
  background: var(--color-primary-muted);
  color: var(--color-primary);
  font-weight: 600;
}

.scope-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.scope-count {
  margin-left: auto;
  font-size: 11px;
  color: var(--color-text-subtle);
}

.mini-btn {
  width: 22px;
  height: 22px;
  padding: 2px;
}

.env-editor {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 14px;
  gap: 10px;
  overflow: hidden;
}

.editor-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.priority-note {
  display: block;
  font-size: 11px;
  color: var(--color-text-subtle);
}

.editor-actions {
  display: flex;
  gap: 6px;
}

.var-table-wrap {
  flex: 1;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.var-table {
  width: 100%;
  border-collapse: collapse;
}

.var-table th {
  text-align: left;
  padding: 7px 8px;
  font-size: 11.5px;
  background: var(--color-surface-elevated);
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-muted);
  position: sticky;
  top: 0;
}

.var-table td {
  border-bottom: 1px solid var(--color-border);
  padding: 0;
}

.var-table tr.disabled td {
  opacity: 0.55;
}

.cell-input {
  width: 100%;
  border: none;
  background: transparent;
  padding: 6px 8px;
  outline: none;
}

.cell-input:focus {
  background: var(--color-primary-muted);
}

.secret-cell {
  display: flex;
  align-items: center;
  padding-right: 4px;
}

.empty-cell {
  text-align: center;
  padding: 24px !important;
  color: var(--color-text-subtle);
}

.secret-note {
  font-size: 11.5px;
  color: var(--color-text-muted);
}
</style>
