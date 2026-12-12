<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, BookOpen, Download } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { exportTextFile } from "@/services/apiBridge";
import {
  buildCollectionDocModel,
  renderDocumentationHtml,
  renderDocumentationMarkdown,
} from "@/utils/docGenerator";
import { exportCollectionToOpenApi3 } from "@/utils/openApiCodec";

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();

const selectedCollectionId = ref("");
const rootCollections = computed(() => workspaceStore.collections.filter((c) => !c.parentId));

watch(
  () => ui.docsModalOpen,
  (open) => {
    if (open) {
      selectedCollectionId.value = ui.docsCollectionId ?? rootCollections.value[0]?.id ?? "";
    }
  }
);

const targetCollection = computed(
  () => workspaceStore.collections.find((c) => c.id === selectedCollectionId.value) ?? null
);

const docModel = computed(() => {
  if (!targetCollection.value) return null;
  return buildCollectionDocModel(
    targetCollection.value,
    workspaceStore.collections,
    workspaceStore.savedRequests
  );
});

async function exportMarkdown() {
  if (!docModel.value) return;
  const md = renderDocumentationMarkdown(docModel.value);
  const safe = docModel.value.title.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const ok = await exportTextFile(`${safe}_docs.md`, md, "md");
  if (ok) ui.notify("success", "Exported Markdown documentation");
}

async function exportHtml() {
  if (!docModel.value) return;
  const html = renderDocumentationHtml(docModel.value);
  const safe = docModel.value.title.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const ok = await exportTextFile(`${safe}_docs.html`, html, "html");
  if (ok) ui.notify("success", "Exported HTML documentation");
}

async function exportOpenApi() {
  if (!targetCollection.value) return;
  const json = exportCollectionToOpenApi3(
    targetCollection.value,
    workspaceStore.collections,
    workspaceStore.savedRequests
  );
  const safe = targetCollection.value.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const ok = await exportTextFile(`${safe}.openapi.json`, json, "json");
  if (ok) ui.notify("success", "Exported OpenAPI 3.0.3 JSON");
}
</script>

<template>
  <div v-if="ui.docsModalOpen" class="modal-backdrop" @click.self="ui.docsModalOpen = false">
    <div class="modal-card docs-modal">
      <div class="modal-header">
        <span><BookOpen :size="15" /> API Documentation</span>
        <button class="btn-ghost btn-icon" @click="ui.docsModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="docs-toolbar">
        <select v-model="selectedCollectionId" class="select">
          <option v-for="col in rootCollections" :key="col.id" :value="col.id">
            {{ col.name }}
          </option>
        </select>
        <div style="flex: 1"></div>
        <button class="btn-secondary btn-sm" :disabled="!docModel" @click="exportMarkdown">
          <Download :size="12" /> Export Markdown
        </button>
        <button class="btn-secondary btn-sm" :disabled="!docModel" @click="exportHtml">
          <Download :size="12" /> Export HTML
        </button>
        <button class="btn-primary btn-sm" :disabled="!docModel" @click="exportOpenApi">
          <Download :size="12" /> Export OpenAPI 3.0
        </button>
      </div>

      <div class="docs-scroll">
        <div v-if="!docModel" class="empty-docs">
          Create or import a collection first to generate API documentation.
        </div>

        <template v-else>
          <h2 class="doc-title">{{ docModel.title }}</h2>
          <p v-if="docModel.description" class="doc-desc">{{ docModel.description }}</p>

          <div v-if="docModel.endpoints.length === 0" class="empty-docs">
            This collection has no saved requests yet.
          </div>

          <div v-for="ep in docModel.endpoints" :key="ep.id" class="ep-card">
            <div class="ep-top">
              <span class="method-badge" :class="`method-${ep.method}`">{{ ep.method }}</span>
              <strong>{{ ep.name }}</strong>
              <span class="ep-folder">{{ ep.folderPath }}</span>
            </div>
            <div class="ep-url mono">{{ ep.url || "<no url>" }}</div>
            <div class="ep-auth"><strong>Auth:</strong> {{ ep.authSummary }}</div>
            <p v-if="ep.description" class="ep-desc">{{ ep.description }}</p>

            <div v-if="ep.params.length > 0" class="ep-sec">
              <div class="sec-label">Query Parameters</div>
              <div v-for="p in ep.params" :key="p.id" class="kv-line mono">
                <code>{{ p.key }}</code> = <code>{{ p.value }}</code>
              </div>
            </div>

            <div v-if="ep.headers.length > 0" class="ep-sec">
              <div class="sec-label">Headers</div>
              <div v-for="h in ep.headers" :key="h.id" class="kv-line mono">
                <code>{{ h.key }}</code>: <code>{{ h.value }}</code>
              </div>
            </div>

            <div v-if="ep.bodyExample" class="ep-sec">
              <div class="sec-label">Body Example</div>
              <pre class="ep-pre mono">{{ ep.bodyExample }}</pre>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.docs-modal {
  width: 960px;
  max-width: 95vw;
  height: 680px;
}

.docs-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.docs-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.doc-title {
  margin: 0;
  color: var(--color-primary);
}

.doc-desc {
  margin: 0;
  color: var(--color-text-muted);
}

.empty-docs {
  text-align: center;
  padding: 32px;
  color: var(--color-text-subtle);
}

.ep-card {
  border: 1px solid var(--color-border);
  border-radius: 7px;
  padding: 12px 14px;
  background: var(--color-bg);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ep-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ep-folder {
  margin-left: auto;
  font-size: 11px;
  color: var(--color-text-subtle);
}

.ep-url {
  font-size: 12px;
  color: var(--color-text-muted);
  word-break: break-all;
}

.ep-auth,
.ep-desc {
  font-size: 12px;
  margin: 0;
}

.sec-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-muted);
  margin-bottom: 3px;
}

.kv-line {
  font-size: 11.5px;
  color: var(--color-text-muted);
}

.ep-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 5px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  font-size: 11.5px;
  overflow-x: auto;
}
</style>
