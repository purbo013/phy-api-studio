<script setup lang="ts">
import { ref } from "vue";
import { X, Workflow, Play, Plus, Trash2, ArrowDown } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { apiBridge } from "@/services/apiBridge";
import type { AuthConfig, BodyConfig, KeyValueItem } from "@/types/api";
import { createId } from "@/utils/http";
import { resolveRequestPayload } from "@/utils/variableResolver";
import { executeScript } from "@/utils/scriptEngine";

type FlowNodeType = "request" | "condition" | "script" | "delay" | "variable" | "output";

interface FlowNode {
  id: string;
  type: FlowNodeType;
  label: string;
  requestId: string;
  conditionExpr: string;
  scriptCode: string;
  delayMs: number;
  varKey: string;
  varValue: string;
}

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();

const nodes = ref<FlowNode[]>([
  {
    id: createId(),
    type: "variable",
    label: "Init Variable",
    requestId: "",
    conditionExpr: "",
    scriptCode: "",
    delayMs: 0,
    varKey: "flow_started",
    varValue: "true",
  },
  {
    id: createId(),
    type: "output",
    label: "Final Output",
    requestId: "",
    conditionExpr: "",
    scriptCode: "",
    delayMs: 0,
    varKey: "",
    varValue: "",
  },
]);

const running = ref(false);
const executionLogs = ref<string[]>([]);

function addNode(type: FlowNodeType) {
  nodes.value.push({
    id: createId(),
    type,
    label: `${type.toUpperCase()} Node`,
    requestId: workspaceStore.savedRequests[0]?.id ?? "",
    conditionExpr: "prev.status >= 200 && prev.status < 300",
    scriptCode: 'pm.variables.set("next_step", "ok");',
    delayMs: 500,
    varKey: "token",
    varValue: "",
  });
}

function removeNode(idx: number) {
  nodes.value.splice(idx, 1);
}

async function runFlow() {
  running.value = true;
  executionLogs.value = [`[${new Date().toLocaleTimeString()}] Starting flow (${nodes.value.length} nodes)...`];
  const localVars: Record<string, string> = {};
  let prev: { status: number; body: string; json: unknown } = { status: 0, body: "", json: null };

  try {
    for (let i = 0; i < nodes.value.length; i++) {
      const node = nodes.value[i];
      executionLogs.value.push(`-> Step ${i + 1}: [${node.type.toUpperCase()}] ${node.label}`);

      if (node.type === "variable") {
        if (node.varKey.trim()) {
          localVars[node.varKey.trim()] = node.varValue;
          executionLogs.value.push(`   Set local var ${node.varKey} = ${node.varValue}`);
        }
      } else if (node.type === "delay") {
        await new Promise((r) => setTimeout(r, Math.max(0, node.delayMs)));
        executionLogs.value.push(`   Delayed ${node.delayMs} ms`);
      } else if (node.type === "request") {
        const req = workspaceStore.savedRequests.find((r) => r.id === node.requestId);
        if (!req) {
          executionLogs.value.push(`   [ERROR] Saved request not selected/found. Stopping flow.`);
          break;
        }
        let headers: KeyValueItem[] = [];
        let params: KeyValueItem[] = [];
        let auth: AuthConfig = { type: "none" };
        let body: BodyConfig = { mode: "none" };
        try { headers = JSON.parse(req.headersJson || "[]"); } catch { headers = []; }
        try { params = JSON.parse(req.paramsJson || "[]"); } catch { params = []; }
        try { auth = JSON.parse(req.authJson || '{"type":"none"}'); } catch { auth = { type: "none" }; }
        try { body = JSON.parse(req.bodyJson || '{"mode":"none"}'); } catch { body = { mode: "none" }; }

        const varMap = workspaceStore.getResolvedVariableMap(req.collectionId, { local: localVars });
        const payload = resolveRequestPayload(
          {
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
            verifyTls: ui.settings.verifyTls,
          },
          varMap
        );
        const res = await apiBridge.executeHttpRequest(payload);
        let parsedJson: unknown = null;
        try { parsedJson = JSON.parse(res.response.body); } catch { parsedJson = null; }
        prev = { status: res.response.status, body: res.response.body, json: parsedJson };
        executionLogs.value.push(
          `   ${req.method} ${res.response.finalUrl} -> HTTP ${res.response.status} (${res.response.timeline.totalMs} ms)`
        );
      } else if (node.type === "condition") {
        const fn = new Function("prev", "vars", `return Boolean(${node.conditionExpr});`);
        const passed = Boolean(fn(prev, localVars));
        executionLogs.value.push(`   Condition (${node.conditionExpr}) => ${passed}`);
        if (!passed) {
          executionLogs.value.push(`   Condition evaluated false. Halting workflow.`);
          break;
        }
      } else if (node.type === "script") {
        const scriptOut = await executeScript({
          phase: "test",
          script: node.scriptCode,
          request: {
            requestId: "flow",
            workspaceId: workspaceStore.activeWorkspaceId,
            name: node.label,
            method: "GET",
            url: "",
            params: [],
            pathParams: [],
            headers: [],
            auth: { type: "none" },
            body: { mode: "none" },
          },
          response: {
            requestId: "flow",
            status: prev.status,
            statusText: "",
            protocol: "HTTP/1.1",
            headers: [],
            cookies: [],
            body: prev.body,
            isBinary: false,
            contentType: "application/json",
            sizeBytes: prev.body.length,
            truncated: false,
            timeline: { dnsLookupMs: null, tcpConnectMs: null, tlsHandshakeMs: null, waitingMs: 0, contentDownloadMs: 0, totalMs: 0 },
            timestamp: new Date().toISOString(),
            finalUrl: "",
          },
          environment: {},
          collectionVariables: {},
          globals: {},
          localVariables: localVars,
        });
        Object.assign(localVars, scriptOut.localVariables);
        if (!scriptOut.ok && scriptOut.error) {
          executionLogs.value.push(`   [SCRIPT ERROR] ${scriptOut.error}`);
        }
      } else if (node.type === "output") {
        executionLogs.value.push(`   Output prev.status=${prev.status}, vars=${JSON.stringify(localVars)}`);
      }
    }
    executionLogs.value.push(`[${new Date().toLocaleTimeString()}] Flow finished.`);
  } catch (err) {
    executionLogs.value.push(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <div v-if="ui.flowModalOpen" class="modal-backdrop" @click.self="!running && (ui.flowModalOpen = false)">
    <div class="modal-card flow-modal">
      <div class="modal-header">
        <span><Workflow :size="15" /> API Flow Builder</span>
        <button class="btn-ghost btn-icon" :disabled="running" @click="ui.flowModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="flow-toolbar">
        <button class="btn-secondary btn-sm" @click="addNode('request')"><Plus :size="12" /> Request</button>
        <button class="btn-secondary btn-sm" @click="addNode('condition')"><Plus :size="12" /> Condition</button>
        <button class="btn-secondary btn-sm" @click="addNode('script')"><Plus :size="12" /> Script</button>
        <button class="btn-secondary btn-sm" @click="addNode('variable')"><Plus :size="12" /> Variable</button>
        <button class="btn-secondary btn-sm" @click="addNode('delay')"><Plus :size="12" /> Delay</button>
        <button class="btn-secondary btn-sm" @click="addNode('output')"><Plus :size="12" /> Output</button>
        <div style="flex: 1"></div>
        <button class="btn-primary btn-sm" :disabled="running || nodes.length === 0" @click="runFlow">
          <Play :size="13" /> {{ running ? "Running..." : "Run Workflow" }}
        </button>
      </div>

      <div class="flow-split">
        <div class="flow-canvas">
          <div v-for="(node, idx) in nodes" :key="node.id" class="node-wrap">
            <div class="flow-node">
              <div class="node-head">
                <span class="node-badge">{{ node.type.toUpperCase() }}</span>
                <input v-model="node.label" class="node-label-input" />
                <button class="btn-ghost btn-icon" @click="removeNode(idx)"><Trash2 :size="12" /></button>
              </div>

              <select v-if="node.type === 'request'" v-model="node.requestId" class="select">
                <option v-for="r in workspaceStore.savedRequests" :key="r.id" :value="r.id">
                  [{{ r.method }}] {{ r.name }}
                </option>
              </select>

              <input
                v-else-if="node.type === 'condition'"
                v-model="node.conditionExpr"
                class="input mono"
                placeholder="prev.status === 200"
              />

              <textarea
                v-else-if="node.type === 'script'"
                v-model="node.scriptCode"
                class="textarea mono"
                rows="2"
              ></textarea>

              <div v-else-if="node.type === 'variable'" class="var-pair">
                <input v-model="node.varKey" class="input mono" placeholder="key" />
                <input v-model="node.varValue" class="input mono" placeholder="value" />
              </div>

              <input
                v-else-if="node.type === 'delay'"
                v-model.number="node.delayMs"
                type="number"
                class="input"
                placeholder="Delay ms"
              />
            </div>
            <ArrowDown v-if="idx < nodes.length - 1" :size="15" class="arrow-down" />
          </div>
        </div>

        <div class="flow-logs">
          <div class="logs-head">Execution Logs</div>
          <pre class="logs-pre mono">{{ executionLogs.join("\n") || "Click Run Workflow to execute nodes sequentially." }}</pre>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.flow-modal {
  width: 1020px;
  max-width: 95vw;
  height: 680px;
}

.flow-toolbar {
  display: flex;
  gap: 6px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
  flex-wrap: wrap;
}

.flow-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1.1fr 0.9fr;
  overflow: hidden;
}

.flow-canvas {
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  border-right: 1px solid var(--color-border);
}

.node-wrap {
  width: 100%;
  max-width: 460px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.flow-node {
  width: 100%;
  padding: 10px 12px;
  border-radius: 7px;
  background: var(--color-bg);
  border: 1px solid var(--color-border-strong);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.node-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.node-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--color-primary-muted);
  color: var(--color-primary);
}

.node-label-input {
  flex: 1;
  background: transparent;
  border: none;
  font-weight: 600;
  outline: none;
}

.var-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.arrow-down {
  color: var(--color-text-subtle);
}

.flow-logs {
  display: flex;
  flex-direction: column;
  padding: 12px;
  min-height: 0;
}

.logs-head {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
  margin-bottom: 6px;
}

.logs-pre {
  flex: 1;
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  overflow: auto;
  font-size: 11.5px;
  white-space: pre-wrap;
}
</style>
