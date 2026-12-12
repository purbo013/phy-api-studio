<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, GitCompare, CheckCircle2 } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { compareJsonStrings } from "@/utils/jsonDiff";

const ui = useUiStore();
const requestStore = useRequestStore();
const workspaceStore = useWorkspaceStore();

const diffMode = ref<"json" | "requests">("json");
const leftReqId = ref("");
const rightReqId = ref("");

const leftJson = ref("{\n  \"id\": 1,\n  \"name\": \"Alice\",\n  \"role\": \"admin\"\n}");
const rightJson = ref("{\n  \"id\": 1,\n  \"name\": \"Bob\",\n  \"active\": true\n}");

watch(
  () => ui.jsonDiffModalOpen,
  (open) => {
    if (open && requestStore.activeTab?.response?.body) {
      leftJson.value = requestStore.activeTab.response.body;
    }
    if (open && workspaceStore.savedRequests.length >= 2) {
      leftReqId.value = workspaceStore.savedRequests[0].id;
      rightReqId.value = workspaceStore.savedRequests[1].id;
    }
  }
);

const leftReq = computed(() => workspaceStore.savedRequests.find((r) => r.id === leftReqId.value) ?? null);
const rightReq = computed(() => workspaceStore.savedRequests.find((r) => r.id === rightReqId.value) ?? null);

const requestDiffRows = computed(() => {
  if (!leftReq.value || !rightReq.value) return [];
  const a = leftReq.value;
  const b = rightReq.value;
  const rows = [
    { field: "Method", left: a.method, right: b.method, changed: a.method !== b.method },
    { field: "URL", left: a.url, right: b.url, changed: a.url !== b.url },
    { field: "Headers", left: a.headersJson, right: b.headersJson, changed: a.headersJson !== b.headersJson },
    { field: "Params", left: a.paramsJson, right: b.paramsJson, changed: a.paramsJson !== b.paramsJson },
    { field: "Body", left: a.bodyJson, right: b.bodyJson, changed: a.bodyJson !== b.bodyJson },
  ];
  return rows;
});

const historyBodies = computed(() =>
  workspaceStore.history
    .map((h) => {
      try {
        const resp = JSON.parse(h.responseSnapshotJson || "{}");
        return {
          id: h.id,
          label: `${h.method} ${h.url} (${h.statusCode})`,
          body: String(resp.body ?? ""),
        };
      } catch {
        return null;
      }
    })
    .filter((x): x is { id: string; label: string; body: string } => !!x && x.body.trim().length > 0)
    .slice(0, 20)
);

const comparison = computed(() => compareJsonStrings(leftJson.value, rightJson.value));

function loadHistoryBody(side: "left" | "right", historyId: string) {
  const found = historyBodies.value.find((h) => h.id === historyId);
  if (!found) return;
  if (side === "left") leftJson.value = found.body;
  else rightJson.value = found.body;
}

function formatVal(val: unknown): string {
  if (val === undefined) return "(absent)";
  return JSON.stringify(val);
}
</script>

<template>
  <div v-if="ui.jsonDiffModalOpen" class="modal-backdrop" @click.self="ui.jsonDiffModalOpen = false">
    <div class="modal-card diff-modal">
      <div class="modal-header">
        <span><GitCompare :size="15" /> JSON Diff &amp; Request Comparison</span>
        <div style="display: flex; gap: 6px; margin-left: auto; margin-right: 12px">
          <button class="btn-sm" :class="diffMode === 'json' ? 'btn-primary' : 'btn-secondary'" @click="diffMode = 'json'">
            Response / JSON Diff
          </button>
          <button class="btn-sm" :class="diffMode === 'requests' ? 'btn-primary' : 'btn-secondary'" @click="diffMode = 'requests'">
            Request Comparison
          </button>
        </div>
        <button class="btn-ghost btn-icon" @click="ui.jsonDiffModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div v-if="diffMode === 'requests'" class="diff-body">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px">
          <select v-model="leftReqId" class="select">
            <option v-for="r in workspaceStore.savedRequests" :key="r.id" :value="r.id">[{{ r.method }}] {{ r.name }}</option>
          </select>
          <select v-model="rightReqId" class="select">
            <option v-for="r in workspaceStore.savedRequests" :key="r.id" :value="r.id">[{{ r.method }}] {{ r.name }}</option>
          </select>
        </div>
        <div class="diff-table-wrap">
          <table class="diff-table">
            <thead>
              <tr><th>Field</th><th>Left Request</th><th>Right Request</th><th>Status</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in requestDiffRows" :key="row.field">
                <td><strong>{{ row.field }}</strong></td>
                <td class="mono">{{ row.left }}</td>
                <td class="mono">{{ row.right }}</td>
                <td>
                  <span class="kind-pill" :class="row.changed ? 'kind-value_changed' : 'kind-added'">
                    {{ row.changed ? "Different" : "Same" }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-else class="diff-body">
        <div class="editors-grid">
          <div class="editor-col">
            <div class="col-head">
              <strong>Left (Baseline JSON)</strong>
              <select
                v-if="historyBodies.length > 0"
                class="select hist-pick"
                @change="loadHistoryBody('left', ($event.target as HTMLSelectElement).value)"
              >
                <option value="">Load from history...</option>
                <option v-for="h in historyBodies" :key="h.id" :value="h.id">{{ h.label }}</option>
              </select>
            </div>
            <textarea v-model="leftJson" class="textarea mono json-area"></textarea>
          </div>

          <div class="editor-col">
            <div class="col-head">
              <strong>Right (Target JSON)</strong>
              <select
                v-if="historyBodies.length > 0"
                class="select hist-pick"
                @change="loadHistoryBody('right', ($event.target as HTMLSelectElement).value)"
              >
                <option value="">Load from history...</option>
                <option v-for="h in historyBodies" :key="h.id" :value="h.id">{{ h.label }}</option>
              </select>
            </div>
            <textarea v-model="rightJson" class="textarea mono json-area"></textarea>
          </div>
        </div>

        <div class="diff-results">
          <div v-if="!comparison.ok" class="diff-err">{{ comparison.error }}</div>
          <div v-else-if="comparison.summary.identical" class="diff-identical">
            <CheckCircle2 :size="16" /> Both JSON payloads are structurally and value-identical.
          </div>
          <template v-else>
            <div class="diff-stats">
              <span>Differences: <strong>{{ comparison.summary.totalDifferences }}</strong></span>
              <span class="badge-missing">Missing: {{ comparison.summary.missingCount }}</span>
              <span class="badge-added">Added: {{ comparison.summary.addedCount }}</span>
              <span class="badge-type">Type Mismatch: {{ comparison.summary.typeMismatchCount }}</span>
              <span class="badge-changed">Value Changed: {{ comparison.summary.valueChangedCount }}</span>
            </div>

            <div class="diff-table-wrap">
              <table class="diff-table">
                <thead>
                  <tr>
                    <th>JSON Path</th>
                    <th>Kind</th>
                    <th>Left</th>
                    <th>Right</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(entry, idx) in comparison.summary.entries" :key="idx">
                    <td class="mono">{{ entry.path }}</td>
                    <td>
                      <span class="kind-pill" :class="`kind-${entry.kind}`">{{ entry.kind }}</span>
                    </td>
                    <td class="mono">{{ formatVal(entry.leftValue) }}</td>
                    <td class="mono">{{ formatVal(entry.rightValue) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn-secondary" @click="ui.jsonDiffModalOpen = false">Close</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.diff-modal {
  width: 1000px;
  max-width: 95vw;
  height: 680px;
}

.diff-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  gap: 12px;
  overflow: hidden;
}

.editors-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  height: 240px;
}

.editor-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}

.col-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.hist-pick {
  max-width: 220px;
  padding: 3px 6px;
  font-size: 11.5px;
}

.json-area {
  flex: 1;
  resize: none;
  font-size: 12px;
}

.diff-results {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
}

.diff-err {
  color: var(--color-error);
  padding: 10px;
  border: 1px solid var(--color-error);
  border-radius: 6px;
}

.diff-identical {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-success);
  padding: 14px;
  border: 1px solid rgba(34, 160, 107, 0.35);
  border-radius: 6px;
}

.diff-stats {
  display: flex;
  gap: 12px;
  font-size: 12px;
}

.badge-missing { color: var(--color-error); }
.badge-added { color: var(--color-success); }
.badge-type { color: var(--color-warning); }
.badge-changed { color: var(--color-primary); }

.diff-table-wrap {
  flex: 1;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.diff-table {
  width: 100%;
  border-collapse: collapse;
}

.diff-table th {
  text-align: left;
  padding: 6px 8px;
  font-size: 11.5px;
  background: var(--color-surface-elevated);
  border-bottom: 1px solid var(--color-border);
  position: sticky;
  top: 0;
}

.diff-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--color-border);
  font-size: 12px;
  word-break: break-word;
}

.kind-pill {
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
}

.kind-missing { background: rgba(220, 85, 85, 0.16); color: var(--color-error); }
.kind-added { background: rgba(34, 160, 107, 0.16); color: var(--color-success); }
.kind-type_mismatch { background: rgba(217, 154, 50, 0.16); color: var(--color-warning); }
.kind-value_changed { background: rgba(54, 146, 199, 0.16); color: var(--color-primary); }
</style>
