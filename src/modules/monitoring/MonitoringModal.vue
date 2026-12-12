<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { X, Activity, Plus, Trash2, Play } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { apiBridge, type Monitor } from "@/services/apiBridge";
import type { AuthConfig, BodyConfig, KeyValueItem } from "@/types/api";
import { createId, formatDuration } from "@/utils/http";
import { resolveRequestPayload } from "@/utils/variableResolver";

interface MonitorRunLog {
  id: string;
  monitorId: string;
  timestamp: string;
  passed: number;
  failed: number;
  avgMs: number;
  errors: string[];
}

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();

const monitors = ref<Monitor[]>([]);
const logs = ref<MonitorRunLog[]>([]);
const newName = ref("");
const newCollectionId = ref("");
const newIntervalSec = ref(60);
const timers = new Map<string, number>();

const rootCollections = computed(() => workspaceStore.collections.filter((c) => !c.parentId));

onMounted(async () => {
  monitors.value = await apiBridge.listMonitors();
  if (rootCollections.value.length > 0) {
    newCollectionId.value = rootCollections.value[0].id;
  }
  syncTimers();
});

onBeforeUnmount(() => {
  for (const t of timers.values()) window.clearInterval(t);
  timers.clear();
});

function syncTimers() {
  for (const t of timers.values()) window.clearInterval(t);
  timers.clear();
  for (const m of monitors.value) {
    if (m.enabled) {
      const id = window.setInterval(() => runMonitorOnce(m), m.intervalSeconds * 1000);
      timers.set(m.id, id);
    }
  }
}

async function addMonitor() {
  if (!newName.value.trim() || !newCollectionId.value) return;
  try {
    const m = await apiBridge.createMonitor(
      newName.value.trim(),
      newCollectionId.value,
      newIntervalSec.value
    );
    monitors.value.unshift(m);
    newName.value = "";
    syncTimers();
    ui.notify("success", `Monitor "${m.name}" created`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function toggleMonitor(m: Monitor) {
  m.enabled = !m.enabled;
  await apiBridge.toggleMonitor(m.id, m.enabled);
  syncTimers();
}

async function removeMonitor(id: string) {
  await apiBridge.deleteMonitor(id);
  monitors.value = monitors.value.filter((m) => m.id !== id);
  syncTimers();
}

async function runMonitorOnce(m: Monitor) {
  const reqs = workspaceStore.savedRequests.filter((r) => r.collectionId === m.collectionId);
  if (reqs.length === 0) return;

  let passed = 0;
  let failed = 0;
  let totalMs = 0;
  const errors: string[] = [];

  for (const r of reqs) {
    let headers: KeyValueItem[] = [];
    let params: KeyValueItem[] = [];
    let auth: AuthConfig = { type: "none" };
    let body: BodyConfig = { mode: "none" };
    try { headers = JSON.parse(r.headersJson || "[]"); } catch { headers = []; }
    try { params = JSON.parse(r.paramsJson || "[]"); } catch { params = []; }
    try { auth = JSON.parse(r.authJson || '{"type":"none"}'); } catch { auth = { type: "none" }; }
    try { body = JSON.parse(r.bodyJson || '{"mode":"none"}'); } catch { body = { mode: "none" }; }

    const varMap = workspaceStore.getResolvedVariableMap(r.collectionId);
    const payload = resolveRequestPayload(
      {
        requestId: createId(),
        workspaceId: workspaceStore.activeWorkspaceId,
        name: `[Monitor] ${r.name}`,
        method: r.method,
        url: r.url,
        params,
        pathParams: [],
        headers,
        auth,
        body,
        timeoutMs: ui.settings.requestTimeoutMs,
        verifyTls: ui.settings.verifyTls,
      },
      varMap
    );

    try {
      const res = await apiBridge.executeHttpRequest(payload);
      totalMs += res.response.timeline.totalMs;
      if (res.response.status >= 200 && res.response.status < 400) passed++;
      else {
        failed++;
        errors.push(`${r.name}: HTTP ${res.response.status}`);
      }
    } catch (err) {
      failed++;
      errors.push(`${r.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  logs.value.unshift({
    id: createId(),
    monitorId: m.id,
    timestamp: new Date().toISOString(),
    passed,
    failed,
    avgMs: Math.round(totalMs / reqs.length),
    errors,
  });
  if (logs.value.length > 100) logs.value.pop();
}

function statsFor(monitorId: string) {
  const mLogs = logs.value.filter((l) => l.monitorId === monitorId);
  const total = mLogs.reduce((acc, l) => acc + l.passed + l.failed, 0);
  const passed = mLogs.reduce((acc, l) => acc + l.passed, 0);
  const availability = total > 0 ? `${((passed / total) * 100).toFixed(1)}%` : "N/A";
  const avgMs =
    mLogs.length > 0
      ? Math.round(mLogs.reduce((acc, l) => acc + l.avgMs, 0) / mLogs.length)
      : 0;
  return { runs: mLogs.length, availability, avgMs };
}
</script>

<template>
  <div v-if="ui.monitoringModalOpen" class="modal-backdrop" @click.self="ui.monitoringModalOpen = false">
    <div class="modal-card mon-modal">
      <div class="modal-header">
        <span><Activity :size="15" /> API Monitoring</span>
        <button class="btn-ghost btn-icon" @click="ui.monitoringModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="mon-create">
        <input v-model="newName" class="input" placeholder="Monitor name..." style="flex: 1" />
        <select v-model="newCollectionId" class="select">
          <option v-for="col in rootCollections" :key="col.id" :value="col.id">{{ col.name }}</option>
        </select>
        <input v-model.number="newIntervalSec" type="number" min="5" max="86400" class="input" style="width: 90px" title="Interval (seconds)" />
        <button class="btn-primary btn-sm" @click="addMonitor"><Plus :size="13" /> Add Monitor</button>
      </div>

      <div class="mon-body">
        <div class="mon-list">
          <div v-if="monitors.length === 0" class="empty-mon">No monitors configured yet.</div>
          <div v-for="m in monitors" :key="m.id" class="mon-card">
            <div class="mon-top">
              <input type="checkbox" :checked="m.enabled" @change="toggleMonitor(m)" />
              <strong>{{ m.name }}</strong>
              <span class="meta-pill">Every {{ m.intervalSeconds }}s</span>
              <span class="meta-pill">Avail: {{ statsFor(m.id).availability }}</span>
              <span class="meta-pill">Avg: {{ formatDuration(statsFor(m.id).avgMs) }}</span>
              <div style="flex: 1"></div>
              <button class="btn-secondary btn-sm" @click="runMonitorOnce(m)">
                <Play :size="12" /> Run Now
              </button>
              <button class="btn-ghost btn-icon" @click="removeMonitor(m.id)">
                <Trash2 :size="13" />
              </button>
            </div>
          </div>
        </div>

        <div class="mon-logs">
          <div class="logs-title">Execution History</div>
          <div v-if="logs.length === 0" class="empty-mon">Waiting for first monitor run...</div>
          <div v-for="l in logs" :key="l.id" class="log-row">
            <span class="status-badge" :class="l.failed === 0 ? 'status-2xx' : 'status-5xx'">
              {{ l.passed }}/{{ l.passed + l.failed }} OK
            </span>
            <span class="mono">{{ formatDuration(l.avgMs) }}</span>
            <span style="color: var(--color-text-subtle)">{{ new Date(l.timestamp).toLocaleTimeString() }}</span>
            <span v-if="l.errors.length > 0" class="err-line mono">{{ l.errors.join("; ") }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mon-modal {
  width: 920px;
  max-width: 95vw;
  height: 640px;
}

.mon-create {
  display: flex;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.mon-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 14px;
  gap: 12px;
  overflow: hidden;
}

.mon-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 240px;
  overflow-y: auto;
}

.mon-card {
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
}

.mon-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.meta-pill {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--color-surface-elevated);
  color: var(--color-text-muted);
}

.mon-logs {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.logs-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-border);
}

.err-line {
  color: var(--color-error);
  font-size: 11px;
}

.empty-mon {
  text-align: center;
  padding: 18px;
  color: var(--color-text-subtle);
}
</style>
