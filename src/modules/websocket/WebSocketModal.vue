<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { X, Plug, Unplug, Send, Radio, Trash2, Wand2 } from "lucide-vue-next";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { useUiStore } from "@/app/stores/uiStore";
import { apiBridge } from "@/services/apiBridge";
import KeyValueEditor from "@/components/common/KeyValueEditor.vue";
import type { KeyValueItem } from "@/types/api";
import { createId, formatJson } from "@/utils/http";

interface WsLogItem {
  id: string;
  direction: "in" | "out" | "sys";
  data: string;
  timestamp: string;
}

const ui = useUiStore();
const connectionId = ref(createId());
const url = ref("wss://echo.websocket.events");
const headers = ref<KeyValueItem[]>([]);
const messageInput = ref('{\n  "type": "ping"\n}');
const connected = ref(false);
const connecting = ref(false);
const logs = ref<WsLogItem[]>([]);
let unlisten: UnlistenFn | null = null;

onMounted(async () => {
  unlisten = await apiBridge.onWsEvent((ev) => {
    if (ev.connectionId !== connectionId.value) return;
    if (ev.eventType === "connected") {
      connected.value = true;
      connecting.value = false;
    } else if (ev.eventType === "closed") {
      connected.value = false;
      connecting.value = false;
    }
    logs.value.unshift({
      id: createId(),
      direction: ev.eventType === "message" ? "in" : "sys",
      data: ev.data,
      timestamp: ev.timestamp,
    });
  });
});

onBeforeUnmount(async () => {
  unlisten?.();
  if (connected.value) {
    await apiBridge.wsDisconnect(connectionId.value);
  }
});

async function toggleConnect() {
  if (connected.value) {
    await apiBridge.wsDisconnect(connectionId.value);
    connected.value = false;
    return;
  }
  connecting.value = true;
  try {
    await apiBridge.wsConnect(connectionId.value, url.value.trim(), headers.value);
  } catch (err) {
    connecting.value = false;
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function sendMsg() {
  if (!connected.value || !messageInput.value) return;
  try {
    await apiBridge.wsSend(connectionId.value, messageInput.value);
    logs.value.unshift({
      id: createId(),
      direction: "out",
      data: messageInput.value,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function sendPing() {
  if (!connected.value) return;
  try {
    await apiBridge.wsPing(connectionId.value);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

function formatMessageJson() {
  const res = formatJson(messageInput.value);
  if (res.ok) messageInput.value = res.formatted;
  else ui.notify("error", `Invalid JSON: ${res.error}`);
}
</script>

<template>
  <div v-if="ui.wsModalOpen" class="modal-backdrop" @click.self="ui.wsModalOpen = false">
    <div class="modal-card ws-modal">
      <div class="modal-header">
        <span>
          WebSocket Client
          <span class="status-badge" :class="connected ? 'status-2xx' : 'status-5xx'">
            {{ connected ? "CONNECTED" : "DISCONNECTED" }}
          </span>
        </span>
        <button class="btn-ghost btn-icon" @click="ui.wsModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="ws-bar">
        <input
          v-model="url"
          class="input mono"
          style="flex: 1"
          :disabled="connected"
          placeholder="wss://echo.websocket.events"
        />
        <button v-if="connected" class="btn-secondary" @click="sendPing">
          <Radio :size="13" /> Ping
        </button>
        <button
          :class="connected ? 'btn-danger' : 'btn-primary'"
          :disabled="connecting"
          @click="toggleConnect"
        >
          <component :is="connected ? Unplug : Plug" :size="13" />
          {{ connected ? "Disconnect" : connecting ? "Connecting..." : "Connect" }}
        </button>
      </div>

      <div class="ws-split">
        <div class="ws-left">
          <div class="sub-head">
            <span>Message Payload</span>
            <button class="btn-ghost btn-sm" @click="formatMessageJson">
              <Wand2 :size="12" /> Format JSON
            </button>
          </div>
          <textarea v-model="messageInput" class="textarea mono msg-area"></textarea>
          <button class="btn-primary" :disabled="!connected" @click="sendMsg">
            <Send :size="13" /> Send Message
          </button>

          <div class="sub-head" style="margin-top: 8px">Handshake Headers</div>
          <div style="flex: 1; min-height: 120px">
            <KeyValueEditor :items="headers" :allow-bulk="false" @change="headers = $event" />
          </div>
        </div>

        <div class="ws-right">
          <div class="sub-head">
            <span>Message History ({{ logs.length }})</span>
            <button class="btn-ghost btn-sm" @click="logs = []">
              <Trash2 :size="12" /> Clear
            </button>
          </div>
          <div class="logs-scroll">
            <div v-for="item in logs" :key="item.id" class="ws-log-row" :class="`dir-${item.direction}`">
              <div class="log-meta">
                <span class="dir-tag">{{ item.direction.toUpperCase() }}</span>
                <span>{{ new Date(item.timestamp).toLocaleTimeString() }}</span>
              </div>
              <pre class="log-data mono">{{ item.data }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ws-modal {
  width: 980px;
  max-width: 95vw;
  height: 660px;
}

.ws-bar {
  display: flex;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.ws-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1.1fr;
  overflow: hidden;
}

.ws-left,
.ws-right {
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
  gap: 8px;
  min-height: 0;
  overflow: hidden;
}

.ws-left {
  border-right: 1px solid var(--color-border);
}

.sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.msg-area {
  height: 140px;
  resize: none;
  font-size: 12px;
}

.logs-scroll {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ws-log-row {
  padding: 7px 9px;
  border-radius: 5px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
}

.dir-out { border-left: 3px solid var(--color-primary); }
.dir-in { border-left: 3px solid var(--color-success); }
.dir-sys { border-left: 3px solid var(--color-text-subtle); }

.log-meta {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--color-text-subtle);
  margin-bottom: 3px;
}

.dir-tag {
  font-weight: 700;
}

.log-data {
  margin: 0;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
