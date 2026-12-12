<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, Server, Play, Square, Plus, Trash2, Save } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { apiBridge, type MockEndpoint, type MockServerStatus } from "@/services/apiBridge";
import MonacoEditor from "@/components/editor/MonacoEditor.vue";
import { HTTP_METHODS } from "@/types/api";
import { createId } from "@/utils/http";

const ui = useUiStore();

const port = ref(4010);
const status = ref<MockServerStatus>({ running: false, port: 0, baseUrl: "", endpointCount: 0 });
const endpoints = ref<MockEndpoint[]>([]);
const selectedId = ref<string>("");
const loading = ref(false);

const selectedEndpoint = computed(
  () => endpoints.value.find((e) => e.id === selectedId.value) ?? null
);

watch(
  () => ui.mockServerModalOpen,
  async (open) => {
    if (open) {
      status.value = await apiBridge.mockServerStatus();
      if (status.value.port > 0) port.value = status.value.port;
      endpoints.value = await apiBridge.mockServerListEndpoints();
      if (endpoints.value.length > 0 && !selectedId.value) {
        selectedId.value = endpoints.value[0].id;
      }
    }
  }
);

function addEndpoint() {
  const ep: MockEndpoint = {
    id: createId(),
    method: "GET",
    path: "/api/example",
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ok: true, id: "{{$guid}}", timestamp: "{{$isoTimestamp}}" }, null, 2),
    delayMs: 0,
    enabled: true,
  };
  endpoints.value.push(ep);
  selectedId.value = ep.id;
}

function removeEndpoint(id: string) {
  endpoints.value = endpoints.value.filter((e) => e.id !== id);
  if (selectedId.value === id) {
    selectedId.value = endpoints.value[0]?.id ?? "";
  }
}

async function syncEndpoints() {
  try {
    status.value = await apiBridge.mockServerSetEndpoints(endpoints.value);
    ui.notify("success", "Mock endpoints updated");
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function toggleServer() {
  loading.value = true;
  try {
    if (status.value.running) {
      status.value = await apiBridge.mockServerStop();
      ui.notify("info", "Mock server stopped");
    } else {
      await apiBridge.mockServerSetEndpoints(endpoints.value);
      status.value = await apiBridge.mockServerStart(port.value);
      ui.notify("success", `Mock server running at ${status.value.baseUrl}`);
    }
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div v-if="ui.mockServerModalOpen" class="modal-backdrop" @click.self="ui.mockServerModalOpen = false">
    <div class="modal-card mock-modal">
      <div class="modal-header">
        <span>
          <Server :size="15" /> Local Mock Server
          <span class="status-badge" :class="status.running ? 'status-2xx' : 'status-5xx'">
            {{ status.running ? `RUNNING (${status.baseUrl})` : "STOPPED" }}
          </span>
        </span>
        <button class="btn-ghost btn-icon" @click="ui.mockServerModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="mock-toolbar">
        <label class="port-label">Port:</label>
        <input v-model.number="port" type="number" min="1024" max="65535" class="input port-input" :disabled="status.running" />
        <button :class="status.running ? 'btn-danger' : 'btn-primary'" :disabled="loading" @click="toggleServer">
          <component :is="status.running ? Square : Play" :size="13" />
          {{ status.running ? "Stop Server" : "Start Server" }}
        </button>
        <div style="flex: 1"></div>
        <button class="btn-secondary btn-sm" @click="addEndpoint"><Plus :size="13" /> Add Endpoint</button>
        <button class="btn-primary btn-sm" @click="syncEndpoints"><Save :size="13" /> Apply Changes</button>
      </div>

      <div class="mock-split">
        <aside class="mock-list">
          <div
            v-for="ep in endpoints"
            :key="ep.id"
            class="mock-item"
            :class="{ active: ep.id === selectedId, disabled: !ep.enabled }"
            @click="selectedId = ep.id"
          >
            <input v-model="ep.enabled" type="checkbox" @click.stop />
            <span class="method-badge" :class="`method-${ep.method}`">{{ ep.method }}</span>
            <span class="mock-path mono">{{ ep.path }}</span>
            <button class="btn-ghost btn-icon" @click.stop="removeEndpoint(ep.id)">
              <Trash2 :size="12" />
            </button>
          </div>
        </aside>

        <div class="mock-editor">
          <div v-if="!selectedEndpoint" class="empty-mock">Select or add a mock endpoint.</div>
          <template v-else>
            <div class="ep-grid">
              <select v-model="selectedEndpoint.method" class="select mono">
                <option v-for="m in HTTP_METHODS" :key="m" :value="m">{{ m }}</option>
              </select>
              <input v-model="selectedEndpoint.path" class="input mono" placeholder="/api/users" />
              <input v-model.number="selectedEndpoint.statusCode" type="number" min="100" max="599" class="input" title="Status Code" />
              <input v-model.number="selectedEndpoint.delayMs" type="number" min="0" max="30000" step="100" class="input" title="Delay (ms)" />
            </div>

            <div class="mock-hint" v-pre>
              Supports dynamic mock variables in body: <code>{{$guid}}</code>, <code>{{$timestamp}}</code>, <code>{{$isoTimestamp}}</code>, <code>{{$randomInt}}</code>
            </div>

            <div class="monaco-wrap">
              <MonacoEditor
                v-model="selectedEndpoint.body"
                language="json"
                :theme="ui.settings.theme"
              />
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mock-modal {
  width: 1000px;
  max-width: 95vw;
  height: 660px;
}

.mock-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.port-label {
  font-weight: 600;
  font-size: 12px;
}

.port-input {
  width: 90px;
}

.mock-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 280px 1fr;
  overflow: hidden;
}

.mock-list {
  border-right: 1px solid var(--color-border);
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: var(--color-bg);
}

.mock-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 5px;
  cursor: pointer;
}

.mock-item:hover { background: var(--color-surface-hover); }
.mock-item.active { background: var(--color-primary-muted); }
.mock-item.disabled { opacity: 0.5; }

.mock-path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.mock-editor {
  display: flex;
  flex-direction: column;
  padding: 12px;
  gap: 10px;
  min-height: 0;
}

.ep-grid {
  display: grid;
  grid-template-columns: 100px 1fr 85px 95px;
  gap: 8px;
}

.mock-hint {
  font-size: 11.5px;
  color: var(--color-text-muted);
}

.monaco-wrap {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  overflow: hidden;
}

.empty-mock {
  margin: auto;
  color: var(--color-text-subtle);
}
</style>
