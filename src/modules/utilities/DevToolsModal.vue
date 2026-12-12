<script setup lang="ts">
import { computed, ref } from "vue";
import { X, Wrench, Copy } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import {
  decodeBase64,
  encodeBase64,
  formatXml,
  jsonToPhpArray,
  jsonToPhpClass,
  jsonToSqlSchema,
  jsonToTypeScript,
} from "@/utils/devConverters";
import { formatJson } from "@/utils/http";

const ui = useUiStore();

type ToolMode =
  | "base64_enc"
  | "base64_dec"
  | "url_enc"
  | "url_dec"
  | "json_fmt"
  | "xml_fmt"
  | "json_ts"
  | "json_php_arr"
  | "json_php_cls"
  | "json_sql";

const mode = ref<ToolMode>("json_ts");
const input = ref('{\n  "id": 1,\n  "name": "John Doe",\n  "isActive": true\n}');

const output = computed<{ ok: true; text: string } | { ok: false; error: string }>(() => {
  try {
    switch (mode.value) {
      case "base64_enc":
        return { ok: true, text: encodeBase64(input.value) };
      case "base64_dec":
        return { ok: true, text: decodeBase64(input.value) };
      case "url_enc":
        return { ok: true, text: encodeURIComponent(input.value) };
      case "url_dec":
        return { ok: true, text: decodeURIComponent(input.value) };
      case "json_fmt": {
        const res = formatJson(input.value);
        return res.ok ? { ok: true, text: res.formatted } : { ok: false, error: res.error };
      }
      case "xml_fmt":
        return { ok: true, text: formatXml(input.value) };
      case "json_ts":
        return { ok: true, text: jsonToTypeScript(input.value, "ApiResponse") };
      case "json_php_arr":
        return { ok: true, text: jsonToPhpArray(input.value) };
      case "json_php_cls":
        return { ok: true, text: jsonToPhpClass(input.value, "ApiPayload") };
      case "json_sql":
        return { ok: true, text: jsonToSqlSchema(input.value, "api_records") };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

async function copyOutput() {
  if (!output.value.ok) return;
  await navigator.clipboard.writeText(output.value.text);
  ui.notify("success", "Output copied to clipboard");
}
</script>

<template>
  <div v-if="ui.devToolsModalOpen" class="modal-backdrop" @click.self="ui.devToolsModalOpen = false">
    <div class="modal-card tools-modal">
      <div class="modal-header">
        <span><Wrench :size="15" /> Developer Utilities</span>
        <button class="btn-ghost btn-icon" @click="ui.devToolsModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="tools-bar">
        <select v-model="mode" class="select">
          <option value="json_ts">JSON → TypeScript</option>
          <option value="json_php_arr">JSON → PHP Array</option>
          <option value="json_php_cls">JSON → PHP Class</option>
          <option value="json_sql">JSON → SQL Schema</option>
          <option value="json_fmt">JSON Formatter &amp; Validator</option>
          <option value="xml_fmt">XML Formatter</option>
          <option value="base64_enc">Base64 Encode</option>
          <option value="base64_dec">Base64 Decode</option>
          <option value="url_enc">URL Encode</option>
          <option value="url_dec">URL Decode</option>
        </select>
        <div style="flex: 1"></div>
        <button class="btn-primary btn-sm" :disabled="!output.ok" @click="copyOutput">
          <Copy :size="13" /> Copy Output
        </button>
      </div>

      <div class="tools-split">
        <div class="pane">
          <div class="pane-label">Input</div>
          <textarea v-model="input" class="textarea mono area"></textarea>
        </div>
        <div class="pane">
          <div class="pane-label">Output</div>
          <div v-if="!output.ok" class="err-box mono">{{ output.error }}</div>
          <pre v-else class="out-pre mono">{{ output.text }}</pre>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tools-modal {
  width: 980px;
  max-width: 95vw;
  height: 640px;
}

.tools-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.tools-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  padding: 12px 14px;
  overflow: hidden;
}

.pane {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}

.pane-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.area {
  flex: 1;
  resize: none;
  font-size: 12px;
}

.out-pre {
  flex: 1;
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  overflow: auto;
  font-size: 12px;
  white-space: pre-wrap;
}

.err-box {
  padding: 10px;
  border-radius: 6px;
  background: rgba(220, 85, 85, 0.14);
  border: 1px solid var(--color-error);
  color: var(--color-error);
  font-size: 12px;
}
</style>
