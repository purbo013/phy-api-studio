<script setup lang="ts">
import { computed, ref } from "vue";
import { X, Copy, Download } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { exportTextFile } from "@/services/apiBridge";
import { generateCurl } from "@/utils/http";
import { resolveRequestPayload } from "@/utils/variableResolver";
import { exportRequestToHar } from "@/utils/harAndInsomniaCodec";

const ui = useUiStore();
const requestStore = useRequestStore();
const workspaceStore = useWorkspaceStore();
const resolveVars = ref(true);

const curlCommand = computed(() => {
  const tab = requestStore.activeTab;
  if (!tab) return "";
  const basePayload = {
    requestId: "",
    workspaceId: workspaceStore.activeWorkspaceId,
    name: tab.name,
    method: tab.method,
    url: tab.url,
    params: tab.params,
    pathParams: tab.pathParams,
    headers: tab.headers,
    auth: tab.auth,
    body: tab.body,
  };
  const effective = resolveVars.value
    ? resolveRequestPayload(basePayload, workspaceStore.getResolvedVariableMap(tab.collectionId))
    : basePayload;
  return generateCurl(effective);
});

async function copyCurl() {
  await navigator.clipboard.writeText(curlCommand.value);
  ui.notify("success", "cURL copied to clipboard");
}

async function downloadHar() {
  const tab = requestStore.activeTab;
  if (!tab) return;
  const har = exportRequestToHar(
    {
      method: tab.method,
      url: tab.url,
      params: tab.params,
      headers: tab.headers,
      body: tab.body,
    },
    tab.response
  );
  const ok = await exportTextFile(`${tab.name.replace(/[^a-zA-Z0-9_-]+/g, "_")}.har.json`, har, "json");
  if (ok) ui.notify("success", "Exported HAR 1.2 archive");
}
</script>

<template>
  <div v-if="ui.curlModalOpen" class="modal-backdrop" @click.self="ui.curlModalOpen = false">
    <div class="modal-card">
      <div class="modal-header">
        <span>Generated cURL</span>
        <button class="btn-ghost btn-icon" @click="ui.curlModalOpen = false">
          <X :size="15" />
        </button>
      </div>
      <div class="modal-body">
        <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--color-text-muted)">
          <input v-model="resolveVars" type="checkbox" />
          Resolve <code v-pre>{{variables}}</code> with active environment
        </label>
        <pre class="curl-box mono">{{ curlCommand }}</pre>
      </div>
      <div class="modal-footer">
        <button class="btn-secondary" @click="downloadHar"><Download :size="14" /> Export HAR</button>
        <button class="btn-secondary" @click="ui.curlModalOpen = false">Close</button>
        <button class="btn-primary" @click="copyCurl"><Copy :size="14" /> Copy cURL</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.curl-box {
  margin: 0;
  padding: 12px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  font-size: 12px;
  max-height: 360px;
}
</style>
