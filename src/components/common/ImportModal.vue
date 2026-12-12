<script setup lang="ts">
import { computed, ref } from "vue";
import { X, Upload, CheckCircle2, AlertTriangle, AlertCircle, Terminal, FileJson } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { parseCurlCommand } from "@/utils/curlImporter";
import { parsePostmanCollection, parsePostmanEnvironment } from "@/utils/postmanCodec";
import { parseOpenApiSpec } from "@/utils/openApiCodec";
import { parseHarArchive, parseInsomniaExport } from "@/utils/harAndInsomniaCodec";

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();
const requestStore = useRequestStore();

const mode = ref<
  "postman_collection" | "openapi" | "insomnia" | "har" | "postman_env" | "curl"
>("postman_collection");
const rawText = ref("");
const importing = ref(false);

const collectionPreview = computed(() => {
  if (!rawText.value.trim()) return null;
  if (mode.value === "postman_collection") return parsePostmanCollection(rawText.value);
  if (mode.value === "openapi") return parseOpenApiSpec(rawText.value);
  if (mode.value === "insomnia") return parseInsomniaExport(rawText.value);
  if (mode.value === "har") return parseHarArchive(rawText.value);
  return null;
});

const envPreview = computed(() => {
  if (mode.value !== "postman_env" || !rawText.value.trim()) return null;
  return parsePostmanEnvironment(rawText.value);
});

const curlPreview = computed(() => {
  if (mode.value !== "curl" || !rawText.value.trim()) return null;
  return parseCurlCommand(rawText.value);
});

const canImport = computed(() => {
  if (
    mode.value === "postman_collection" ||
    mode.value === "openapi" ||
    mode.value === "insomnia" ||
    mode.value === "har"
  ) {
    return collectionPreview.value?.ok === true;
  }
  if (mode.value === "postman_env") return envPreview.value?.ok === true;
  if (mode.value === "curl") return curlPreview.value?.ok === true;
  return false;
});

function handleFileUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    rawText.value = typeof reader.result === "string" ? reader.result : "";
  };
  reader.readAsText(file);
  input.value = "";
}

async function performImport() {
  if (!canImport.value) return;
  importing.value = true;
  try {
    if (
      (mode.value === "postman_collection" ||
        mode.value === "openapi" ||
        mode.value === "insomnia" ||
        mode.value === "har") &&
      collectionPreview.value?.ok
    ) {
      await workspaceStore.importPostmanCollectionTree(collectionPreview.value);
      ui.notify(
        "success",
        `Imported "${collectionPreview.value.collectionName}" (${collectionPreview.value.requestCount} requests)`
      );
      closeModal();
    } else if (mode.value === "postman_env" && envPreview.value?.ok) {
      await workspaceStore.importPostmanEnvironment(envPreview.value);
      ui.notify(
        "success",
        `Imported environment "${envPreview.value.name}" (${envPreview.value.variables.length} variables)`
      );
      closeModal();
    } else if (mode.value === "curl" && curlPreview.value?.ok) {
      requestStore.openParsedCurl(curlPreview.value.request);
      ui.notify("success", "cURL imported into new tab");
      closeModal();
    }
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  } finally {
    importing.value = false;
  }
}

function closeModal() {
  ui.importModalOpen = false;
  rawText.value = "";
}
</script>

<template>
  <div v-if="ui.importModalOpen" class="modal-backdrop" @click.self="closeModal">
    <div class="modal-card import-modal">
      <div class="modal-header">
        <span>Import</span>
        <button class="btn-ghost btn-icon" @click="closeModal">
          <X :size="15" />
        </button>
      </div>

      <div class="mode-tabs">
        <button
          class="mode-tab"
          :class="{ active: mode === 'postman_collection' }"
          @click="
            mode = 'postman_collection';
            rawText = '';
          "
        >
          <FileJson :size="14" /> Postman Collection
        </button>
        <button
          class="mode-tab"
          :class="{ active: mode === 'openapi' }"
          @click="
            mode = 'openapi';
            rawText = '';
          "
        >
          <FileJson :size="14" /> OpenAPI / Swagger
        </button>
        <button
          class="mode-tab"
          :class="{ active: mode === 'insomnia' }"
          @click="
            mode = 'insomnia';
            rawText = '';
          "
        >
          <FileJson :size="14" /> Insomnia
        </button>
        <button
          class="mode-tab"
          :class="{ active: mode === 'har' }"
          @click="
            mode = 'har';
            rawText = '';
          "
        >
          <FileJson :size="14" /> HAR
        </button>
        <button
          class="mode-tab"
          :class="{ active: mode === 'postman_env' }"
          @click="
            mode = 'postman_env';
            rawText = '';
          "
        >
          <FileJson :size="14" /> Postman Environment
        </button>
        <button
          class="mode-tab"
          :class="{ active: mode === 'curl' }"
          @click="
            mode = 'curl';
            rawText = '';
          "
        >
          <Terminal :size="14" /> cURL Command
        </button>
      </div>

      <div class="modal-body">
        <div v-if="mode !== 'curl'" class="upload-bar">
          <label class="btn-secondary btn-sm upload-btn">
            <Upload :size="13" /> Choose JSON File
            <input type="file" accept=".json,application/json" hidden @change="handleFileUpload" />
          </label>
          <span class="upload-hint">or paste JSON directly below</span>
        </div>

        <textarea
          v-model="rawText"
          class="textarea mono import-textarea"
          :placeholder="
            mode === 'curl'
              ? `curl -X POST 'https://api.example.com/users' -H 'Content-Type: application/json' -d '{&quot;name&quot;:&quot;Alice&quot;}'`
              : 'Paste Postman JSON export here...'
          "
        ></textarea>

        <!-- Validation & Preview Panel -->
        <div v-if="collectionPreview" class="preview-panel">
          <template v-if="collectionPreview.ok">
            <div class="preview-ok">
              <CheckCircle2 :size="15" />
              <strong>{{ collectionPreview.collectionName }}</strong>
              <span class="schema-badge">{{ collectionPreview.schemaVersion }}</span>
            </div>
            <div class="preview-stats">
              <span>Folders: <strong>{{ collectionPreview.folderCount }}</strong></span>
              <span>Requests: <strong>{{ collectionPreview.requestCount }}</strong></span>
              <span>Variables: <strong>{{ collectionPreview.variableCount }}</strong></span>
            </div>
            <div v-for="(w, i) in collectionPreview.warnings" :key="i" class="preview-warn">
              <AlertTriangle :size="13" /> {{ w }}
            </div>
          </template>
          <template v-else>
            <div v-for="(e, i) in collectionPreview.errors" :key="i" class="preview-err">
              <AlertCircle :size="14" /> {{ e }}
            </div>
          </template>
        </div>

        <div v-if="envPreview" class="preview-panel">
          <template v-if="envPreview.ok">
            <div class="preview-ok">
              <CheckCircle2 :size="15" />
              <strong>{{ envPreview.name }}</strong>
            </div>
            <div class="preview-stats">
              <span>Variables: <strong>{{ envPreview.variables.length }}</strong></span>
            </div>
          </template>
          <template v-else>
            <div v-for="(e, i) in envPreview.errors" :key="i" class="preview-err">
              <AlertCircle :size="14" /> {{ e }}
            </div>
          </template>
        </div>

        <div v-if="curlPreview" class="preview-panel">
          <template v-if="curlPreview.ok">
            <div class="preview-ok">
              <CheckCircle2 :size="15" />
              <span class="method-badge" :class="`method-${curlPreview.request.method}`">
                {{ curlPreview.request.method }}
              </span>
              <span class="mono preview-url">{{ curlPreview.request.url }}</span>
            </div>
            <div class="preview-stats">
              <span>Headers: <strong>{{ curlPreview.request.headers.length }}</strong></span>
              <span>Auth: <strong>{{ curlPreview.request.auth.type }}</strong></span>
              <span>Body: <strong>{{ curlPreview.request.body.mode }}</strong></span>
            </div>
            <div v-for="(w, i) in curlPreview.warnings" :key="i" class="preview-warn">
              <AlertTriangle :size="13" /> {{ w }}
            </div>
          </template>
          <template v-else>
            <div v-for="(e, i) in curlPreview.errors" :key="i" class="preview-err">
              <AlertCircle :size="14" /> {{ e }}
            </div>
          </template>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn-secondary" @click="closeModal">Cancel</button>
        <button class="btn-primary" :disabled="!canImport || importing" @click="performImport">
          {{
            importing
              ? "Importing..."
              : mode === "curl"
                ? "Open in New Tab"
                : "Import"
          }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.import-modal {
  width: 680px;
}

.mode-tabs {
  display: flex;
  border-bottom: 1px solid var(--color-border);
  padding: 0 12px;
  gap: 4px;
}

.mode-tab {
  padding: 9px 12px;
  border-radius: 0;
  border-bottom: 2px solid transparent;
  color: var(--color-text-muted);
  font-size: 12.5px;
  font-weight: 500;
}

.mode-tab.active {
  color: var(--color-text);
  border-bottom-color: var(--color-primary);
}

.upload-bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.upload-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.upload-hint {
  font-size: 12px;
  color: var(--color-text-subtle);
}

.import-textarea {
  min-height: 200px;
  resize: vertical;
  font-size: 12px;
}

.preview-panel {
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-ok {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-success);
}

.preview-url {
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schema-badge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--color-primary-muted);
  color: var(--color-primary);
}

.preview-stats {
  display: flex;
  gap: 16px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.preview-warn {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--color-warning);
}

.preview-err {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-error);
}
</style>
