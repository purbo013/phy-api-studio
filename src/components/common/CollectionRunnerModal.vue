<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, Play, Square, Upload, Download, CheckCircle2, XCircle } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { apiBridge, exportTextFile } from "@/services/apiBridge";
import type {
  AuthConfig,
  BodyConfig,
  CollectionRunItemResult,
  CollectionRunSummary,
  HttpMethod,
  HttpRequestPayload,
  KeyValueItem,
  SavedRequest,
  TestResultItem,
} from "@/types/api";
import { createId, formatDuration } from "@/utils/http";
import { resolveRequestPayload } from "@/utils/variableResolver";
import { executeScript } from "@/utils/scriptEngine";
import { exportRunResultsToCsv, parseCsvData, parseJsonData } from "@/utils/dataFileParser";

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();

const selectedCollectionId = ref<string>("");
const selectedRequestIds = ref<Record<string, boolean>>({});
const iterations = ref(1);
const delayMs = ref(0);
const stopOnFailure = ref(false);
const dataRows = ref<Record<string, string>[]>([]);
const dataColumns = ref<string[]>([]);
const dataFileName = ref("");
const dataError = ref<string | null>(null);

const running = ref(false);
const cancelled = ref(false);
const summary = ref<CollectionRunSummary | null>(null);

function collectRequestsInSubtree(rootId: string | null): SavedRequest[] {
  if (!rootId) return workspaceStore.savedRequests;
  const colIds = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of workspaceStore.collections) {
      if (c.parentId && colIds.has(c.parentId) && !colIds.has(c.id)) {
        colIds.add(c.id);
        added = true;
      }
    }
  }
  return workspaceStore.savedRequests.filter((r) => r.collectionId && colIds.has(r.collectionId));
}

const candidateRequests = computed(() =>
  collectRequestsInSubtree(selectedCollectionId.value || null)
);

watch(
  () => ui.runnerModalOpen,
  (open) => {
    if (open) {
      selectedCollectionId.value =
        ui.runnerCollectionId ?? workspaceStore.collections[0]?.id ?? "";
      syncCandidateSelection();
      summary.value = null;
    }
  }
);

watch(selectedCollectionId, () => {
  syncCandidateSelection();
});

function syncCandidateSelection() {
  const next: Record<string, boolean> = {};
  for (const r of candidateRequests.value) {
    next[r.id] = true;
  }
  selectedRequestIds.value = next;
}

const activeRequests = computed(() =>
  candidateRequests.value.filter((r) => selectedRequestIds.value[r.id])
);

function handleDataUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  dataFileName.value = file.name;
  dataError.value = null;

  const reader = new FileReader();
  reader.onload = () => {
    const text = typeof reader.result === "string" ? reader.result : "";
    const parsed = file.name.toLowerCase().endsWith(".json")
      ? parseJsonData(text)
      : parseCsvData(text);
    if (parsed.ok) {
      dataRows.value = parsed.rows;
      dataColumns.value = parsed.columns;
      iterations.value = parsed.rows.length;
    } else {
      dataError.value = parsed.error;
      dataRows.value = [];
      dataColumns.value = [];
    }
  };
  reader.readAsText(file);
  input.value = "";
}

function clearDataFile() {
  dataRows.value = [];
  dataColumns.value = [];
  dataFileName.value = "";
  dataError.value = null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startRun() {
  if (activeRequests.value.length === 0) return;
  running.value = true;
  cancelled.value = false;

  const totalIters = Math.max(1, Math.min(100, iterations.value));
  const results: CollectionRunItemResult[] = [];
  const startedAt = performance.now();

  let passedRequests = 0;
  let failedRequests = 0;
  let totalTests = 0;
  let passedTests = 0;
  let failedTests = 0;
  let skippedTests = 0;

  summary.value = {
    totalRequests: 0,
    passedRequests: 0,
    failedRequests: 0,
    totalTests: 0,
    passedTests: 0,
    failedTests: 0,
    skippedTests: 0,
    totalDurationMs: 0,
    results: [],
  };

  let seq = 0;
  let abortedByFailure = false;

  for (let iter = 1; iter <= totalIters; iter++) {
    if (cancelled.value || abortedByFailure) break;
    const dataRow = dataRows.value.length > 0 ? dataRows.value[(iter - 1) % dataRows.value.length] : {};

    for (const req of activeRequests.value) {
      if (cancelled.value || abortedByFailure) break;
      seq++;

      let headers: KeyValueItem[] = [];
      let params: KeyValueItem[] = [];
      let auth: AuthConfig = { type: "none" };
      let body: BodyConfig = { mode: "none" };
      let scripts = { preRequest: "", postResponse: "" };
      try { headers = JSON.parse(req.headersJson || "[]"); } catch { headers = []; }
      try { params = JSON.parse(req.paramsJson || "[]"); } catch { params = []; }
      try { auth = JSON.parse(req.authJson || '{"type":"none"}'); } catch { auth = { type: "none" }; }
      try { body = JSON.parse(req.bodyJson || '{"mode":"none"}'); } catch { body = { mode: "none" }; }
      try { scripts = JSON.parse(req.scriptsJson || '{"preRequest":"","postResponse":""}'); } catch { /* ignore */ }

      const rawPayload: HttpRequestPayload = {
        requestId: createId(),
        workspaceId: workspaceStore.activeWorkspaceId,
        name: req.name,
        method: req.method,
        url: req.url,
        params,
        pathParams: [],
        headers,
        auth,
        body,
        timeoutMs: ui.settings.requestTimeoutMs,
        followRedirects: ui.settings.followRedirects,
        maxRedirects: ui.settings.maxRedirects,
        verifyTls: ui.settings.verifyTls,
        maxResponseSizeMb: ui.settings.maxResponseSizeMb,
        environmentName: workspaceStore.activeEnvironment?.name ?? "",
      };

      let localVars: Record<string, string> = {};
      const envRec: Record<string, string> = {};
      for (const v of workspaceStore.activeEnvVariables) {
        if (v.enabled && v.key.trim()) envRec[v.key.trim()] = v.currentValue || v.initialValue;
      }

      if (scripts.preRequest?.trim()) {
        const pre = await executeScript({
          phase: "prerequest",
          script: scripts.preRequest,
          request: rawPayload,
          environment: envRec,
          collectionVariables: {},
          globals: {},
          localVariables: localVars,
          dataVariables: dataRow,
        });
        localVars = pre.localVariables;
        if (pre.requestPatch.url) rawPayload.url = pre.requestPatch.url;
        if (pre.requestPatch.method) rawPayload.method = pre.requestPatch.method as HttpMethod;
      }

      const varMap = workspaceStore.getResolvedVariableMap(req.collectionId, {
        data: dataRow,
        local: localVars,
      });
      const resolved = resolveRequestPayload(rawPayload, varMap);

      let itemResult: CollectionRunItemResult;
      try {
        const execRes = await apiBridge.executeHttpRequest(resolved);
        if (execRes.historyEntry) {
          workspaceStore.prependHistoryEntry(execRes.historyEntry);
        }
        let testResults: TestResultItem[] = [];
        if (scripts.postResponse?.trim()) {
          const post = await executeScript({
            phase: "test",
            script: scripts.postResponse,
            request: resolved,
            response: execRes.response,
            environment: envRec,
            collectionVariables: {},
            globals: {},
            localVariables: localVars,
            dataVariables: dataRow,
          });
          testResults = post.testResults;
        }

        const hasFailedTest = testResults.some((t) => t.status === "failed");
        if (hasFailedTest) failedRequests++;
        else passedRequests++;

        totalTests += testResults.length;
        passedTests += testResults.filter((t) => t.status === "passed").length;
        failedTests += testResults.filter((t) => t.status === "failed").length;
        skippedTests += testResults.filter((t) => t.status === "skipped").length;

        itemResult = {
          index: seq,
          iteration: iter,
          requestId: req.id,
          requestName: req.name,
          method: req.method,
          url: execRes.response.finalUrl,
          status: execRes.response.status,
          durationMs: execRes.response.timeline.totalMs,
          sizeBytes: execRes.response.sizeBytes,
          error: null,
          testResults,
        };
        if (stopOnFailure.value && hasFailedTest) abortedByFailure = true;
      } catch (err) {
        failedRequests++;
        itemResult = {
          index: seq,
          iteration: iter,
          requestId: req.id,
          requestName: req.name,
          method: req.method,
          url: resolved.url,
          status: 0,
          durationMs: 0,
          sizeBytes: 0,
          error: err instanceof Error ? err.message : String(err),
          testResults: [],
        };
        if (stopOnFailure.value) abortedByFailure = true;
      }

      results.push(itemResult);
      summary.value = {
        totalRequests: results.length,
        passedRequests,
        failedRequests,
        totalTests,
        passedTests,
        failedTests,
        skippedTests,
        totalDurationMs: Math.round(performance.now() - startedAt),
        results: [...results],
      };

      if (delayMs.value > 0 && !cancelled.value && !abortedByFailure) {
        await sleep(delayMs.value);
      }
    }
  }

  running.value = false;
}

async function exportCsv() {
  if (!summary.value) return;
  const ok = await exportTextFile("collection-run-results.csv", exportRunResultsToCsv(summary.value));
  if (ok) ui.notify("success", "Exported run results CSV");
}

async function exportJson() {
  if (!summary.value) return;
  const ok = await exportTextFile(
    "collection-run-results.json",
    JSON.stringify(summary.value, null, 2)
  );
  if (ok) ui.notify("success", "Exported run results JSON");
}
</script>

<template>
  <div v-if="ui.runnerModalOpen" class="modal-backdrop" @click.self="!running && (ui.runnerModalOpen = false)">
    <div class="modal-card runner-modal">
      <div class="modal-header">
        <span>Collection Runner</span>
        <button class="btn-ghost btn-icon" :disabled="running" @click="ui.runnerModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="runner-body">
        <!-- Left Config -->
        <aside class="runner-config">
          <div class="cfg-field">
            <label>Collection / Folder</label>
            <select v-model="selectedCollectionId" class="select" :disabled="running">
              <option value="">All Workspace Requests</option>
              <option v-for="col in workspaceStore.collections" :key="col.id" :value="col.id">
                {{ col.name }}
              </option>
            </select>
          </div>

          <div class="cfg-row">
            <div class="cfg-field">
              <label>Iterations</label>
              <input v-model.number="iterations" type="number" min="1" max="100" class="input" :disabled="running" />
            </div>
            <div class="cfg-field">
              <label>Delay (ms)</label>
              <input v-model.number="delayMs" type="number" min="0" max="30000" step="100" class="input" :disabled="running" />
            </div>
          </div>

          <label class="check-row">
            <input v-model="stopOnFailure" type="checkbox" :disabled="running" />
            Stop on first failure
          </label>

          <div class="cfg-field">
            <label>Data File (CSV / JSON)</label>
            <div class="data-upload-row">
              <label class="btn-secondary btn-sm" style="cursor: pointer">
                <Upload :size="12" /> Select File
                <input type="file" accept=".csv,.json" hidden :disabled="running" @change="handleDataUpload" />
              </label>
              <button v-if="dataFileName" class="btn-ghost btn-sm" @click="clearDataFile">Clear</button>
            </div>
            <div v-if="dataFileName" class="data-info">
              {{ dataFileName }} ({{ dataRows.length }} rows, cols: {{ dataColumns.join(", ") }})
            </div>
            <div v-if="dataError" class="data-err">{{ dataError }}</div>
          </div>

          <div class="req-list-box">
            <div class="req-list-title">Requests ({{ activeRequests.length }}/{{ candidateRequests.length }})</div>
            <div class="req-list-scroll">
              <label v-for="r in candidateRequests" :key="r.id" class="req-check-item">
                <input v-model="selectedRequestIds[r.id]" type="checkbox" :disabled="running" />
                <span class="method-badge" :class="`method-${r.method}`">{{ r.method }}</span>
                <span class="req-item-name">{{ r.name }}</span>
              </label>
            </div>
          </div>
        </aside>

        <!-- Right Results -->
        <div class="runner-results">
          <div v-if="!summary" class="empty-run">
            Select requests and click <strong>Run</strong> to execute sequentially with Pre-request
            &amp; Post-response scripts.
          </div>

          <template v-else>
            <div class="summary-bar">
              <span class="sum-pill">Requests: <strong>{{ summary.totalRequests }}</strong></span>
              <span class="sum-pill sum-pass">Passed Tests: <strong>{{ summary.passedTests }}</strong></span>
              <span class="sum-pill sum-fail">Failed Tests: <strong>{{ summary.failedTests }}</strong></span>
              <span class="sum-pill">Time: <strong>{{ formatDuration(summary.totalDurationMs) }}</strong></span>
              <div style="flex: 1"></div>
              <button class="btn-secondary btn-sm" :disabled="running" @click="exportCsv">
                <Download :size="12" /> CSV
              </button>
              <button class="btn-secondary btn-sm" :disabled="running" @click="exportJson">
                <Download :size="12" /> JSON
              </button>
            </div>

            <div class="results-scroll">
              <div v-for="res in summary.results" :key="res.index" class="run-row">
                <div class="run-row-top">
                  <span class="iter-badge">#{{ res.iteration }}.{{ res.index }}</span>
                  <span class="method-badge" :class="`method-${res.method}`">{{ res.method }}</span>
                  <strong>{{ res.requestName }}</strong>
                  <span class="status-badge" :class="res.status >= 200 && res.status < 300 ? 'status-2xx' : 'status-5xx'">
                    {{ res.status || "ERR" }}
                  </span>
                  <span class="run-meta">{{ formatDuration(res.durationMs) }}</span>
                </div>
                <div v-if="res.error" class="run-error mono">{{ res.error }}</div>
                <div v-if="res.testResults.length > 0" class="run-tests">
                  <div v-for="t in res.testResults" :key="t.id" class="run-test-item">
                    <CheckCircle2 v-if="t.status === 'passed'" :size="13" class="pass-icon" />
                    <XCircle v-else :size="13" class="fail-icon" />
                    <span>{{ t.testName }}</span>
                    <span v-if="t.errorMessage" class="fail-msg mono">— {{ t.errorMessage }}</span>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn-secondary" :disabled="running" @click="ui.runnerModalOpen = false">Close</button>
        <button v-if="running" class="btn-danger" @click="cancelled = true">
          <Square :size="13" /> Stop Run
        </button>
        <button v-else class="btn-primary" :disabled="activeRequests.length === 0" @click="startRun">
          <Play :size="13" /> Run ({{ activeRequests.length }})
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.runner-modal {
  width: 980px;
  max-width: 95vw;
  height: 660px;
}

.runner-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.runner-config {
  width: 290px;
  min-width: 290px;
  border-right: 1px solid var(--color-border);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--color-bg);
  overflow: hidden;
}

.cfg-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cfg-field label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.cfg-row {
  display: flex;
  gap: 8px;
}

.cfg-row .cfg-field {
  flex: 1;
}

.check-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.data-upload-row {
  display: flex;
  gap: 6px;
}

.data-info {
  font-size: 11px;
  color: var(--color-success);
}

.data-err {
  font-size: 11px;
  color: var(--color-error);
}

.req-list-box {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  overflow: hidden;
}

.req-list-title {
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 600;
  background: var(--color-surface-elevated);
  border-bottom: 1px solid var(--color-border);
}

.req-list-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 4px;
}

.req-check-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  font-size: 12px;
  cursor: pointer;
}

.req-item-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.runner-results {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 12px;
  gap: 10px;
  overflow: hidden;
}

.empty-run {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: var(--color-text-subtle);
  padding: 24px;
}

.summary-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.sum-pill {
  padding: 4px 9px;
  border-radius: 5px;
  background: var(--color-surface-elevated);
  font-size: 12px;
}

.sum-pass { color: var(--color-success); }
.sum-fail { color: var(--color-error); }

.results-scroll {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.run-row {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 8px 10px;
  background: var(--color-bg);
}

.run-row-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.iter-badge {
  font-size: 11px;
  color: var(--color-text-subtle);
}

.run-meta {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--color-text-muted);
}

.run-error {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--color-error);
}

.run-tests {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.run-test-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.pass-icon { color: var(--color-success); }
.fail-icon { color: var(--color-error); }
.fail-msg { color: var(--color-error); font-size: 11px; }
</style>
