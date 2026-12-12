<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { X, Play, Square, Trash2 } from "lucide-vue-next";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { useUiStore } from "@/app/stores/uiStore";
import { apiBridge } from "@/services/apiBridge";
import KeyValueEditor from "@/components/common/KeyValueEditor.vue";
import type { KeyValueItem } from "@/types/api";
import { createId } from "@/utils/http";

interface SseRow {
  id: string;
  eventId: string;
  eventType: string;
  data: string;
  retryMs: number | null;
  timestamp: string;
}

const ui = useUiStore();
const connectionId = ref(createId());
const url = ref("https://sse.dev/test");
const headers = ref<KeyValueItem[]>([]);
const autoReconnect = ref(false);
const connected = ref(false);
const events = ref<SseRow[]>([]);
let unlisten: UnlistenFn | null = null;
let reconnectTimer: number | null = null;

onMounted(async () => {
  unlisten = await apiBridge.onSseEvent((ev) => {
    if (ev.connectionId !== connectionId.value) return;
    if (ev.kind === "connected") {
      connected.value = true;
    } else if (ev.kind === "closed") {
      connected.value = false;
      if (autoReconnect.value && ui.sseModalOpen) {
        reconnectTimer = window.setTimeout(() => startStream(), ev.retryMs ?? 2000);
      }
    }
    events.value.unshift({
      id: createId(),
      eventId: ev.eventId,
      eventType: ev.eventType,
      data: ev.data,
      retryMs: ev.retryMs,
      timestamp: ev.timestamp,
    });
  });
});

onBeforeUnmount(async () => {
  unlisten?.();
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  if (connected.value) await apiBridge.sseStop(connectionId.value);
});

async function startStream() {
  try {
    await apiBridge.sseConnect(connectionId.value, url.value.trim(), headers.value);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function stopStream() {
  autoReconnect.value = false;
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  await apiBridge.sseStop(connectionId.value);
  connected.value = false;
}
</script>

<template>
  <div v-if="ui.sseModalOpen" class="modal-backdrop" @click.self="ui.sseModalOpen = false">
    <div class="modal-card sse-modal">
      <div class="modal-header">
        <span>
          Server-Sent Events (SSE)
          <span class="status-badge" :class="connected ? 'status-2xx' : 'status-5xx'">
            {{ connected ? "STREAMING" : "STOPPED" }}
          </span>
        </span>
        <button class="btn-ghost btn-icon" @click="ui.sseModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="sse-bar">
        <input v-model="url" class="input mono" style="flex: 1" :disabled="connected" placeholder="https://api.example.com/events" />
        <label class="reconn-check">
          <input v-model="autoReconnect" type="checkbox" /> Auto-reconnect
        </label>
        <button v-if="connected" class="btn-danger" @click="stopStream">
          <Square :size="13" /> Stop
        </button>
        <button v-else class="btn-primary" @click="startStream">
          <Play :size="13" /> Connect
        </button>
      </div>

      <div class="sse-body">
        <div class="sse-headers">
          <div class="sec-title">Custom Headers</div>
          <KeyValueEditor :items="headers" :allow-bulk="false" @change="headers = $event" />
        </div>

        <div class="sse-stream">
          <div class="sec-head">
            <span class="sec-title">Event Stream ({{ events.length }})</span>
            <button class="btn-ghost btn-sm" @click="events = []"><Trash2 :size="12" /> Clear</button>
          </div>
          <div class="stream-scroll">
            <div v-for="ev in events" :key="ev.id" class="ev-row">
              <div class="ev-meta mono">
                <span class="ev-type">{{ ev.eventType }}</span>
                <span v-if="ev.eventId">id: {{ ev.eventId }}</span>
                <span v-if="ev.retryMs !== null">retry: {{ ev.retryMs }}ms</span>
                <span style="margin-left: auto">{{ new Date(ev.timestamp).toLocaleTimeString() }}</span>
              </div>
              <pre class="ev-data mono">{{ ev.data }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sse-modal {
  width: 960px;
  max-width: 95vw;
  height: 640px;
}

.sse-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.reconn-check {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}

.sse-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 0.85fr 1.15fr;
  overflow: hidden;
}

.sse-headers,
.sse-stream {
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
  gap: 8px;
  min-height: 0;
  overflow: hidden;
}

.sse-headers {
  border-right: 1px solid var(--color-border);
}

.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sec-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.stream-scroll {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ev-row {
  padding: 7px 9px;
  border-radius: 5px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
}

.ev-meta {
  display: flex;
  gap: 10px;
  font-size: 11px;
  color: var(--color-text-subtle);
  margin-bottom: 3px;
}

.ev-type {
  color: var(--color-primary);
  font-weight: 700;
}

.ev-data {
  margin: 0;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
