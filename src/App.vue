<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { Splitpanes, Pane } from "splitpanes";
import "splitpanes/dist/splitpanes.css";

import TopNav from "@/app/layouts/TopNav.vue";
import SidebarPanel from "@/components/collection/SidebarPanel.vue";
import TabBar from "@/components/request/TabBar.vue";
import RequestWorkspace from "@/components/request/RequestWorkspace.vue";
import ResponseInspector from "@/components/response/ResponseInspector.vue";
import SettingsModal from "@/components/common/SettingsModal.vue";
import CommandPalette from "@/components/common/CommandPalette.vue";
import CurlModal from "@/components/common/CurlModal.vue";
import EnvironmentManagerModal from "@/components/common/EnvironmentManagerModal.vue";
import ImportModal from "@/components/common/ImportModal.vue";
import CollectionRunnerModal from "@/components/common/CollectionRunnerModal.vue";
import JsonDiffModal from "@/components/common/JsonDiffModal.vue";
import GraphqlModal from "@/modules/graphql/GraphqlModal.vue";
import WebSocketModal from "@/modules/websocket/WebSocketModal.vue";
import SseModal from "@/modules/utilities/SseModal.vue";
import JwtModal from "@/modules/utilities/JwtModal.vue";
import DocumentationModal from "@/modules/documentation/DocumentationModal.vue";
import MockServerModal from "@/modules/mock-server/MockServerModal.vue";
import MonitoringModal from "@/modules/monitoring/MonitoringModal.vue";
import FlowBuilderModal from "@/modules/flows/FlowBuilderModal.vue";
import DevToolsModal from "@/modules/utilities/DevToolsModal.vue";
import ToastContainer from "@/components/common/ToastContainer.vue";

import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useRequestStore } from "@/app/stores/requestStore";

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();
const requestStore = useRequestStore();

const requestWorkspaceRef = ref<InstanceType<typeof RequestWorkspace> | null>(null);

function handleKeydown(e: KeyboardEvent) {
  const ctrl = e.ctrlKey || e.metaKey;
  if (!ctrl) return;

  const key = e.key.toLowerCase();

  if (e.shiftKey && key === "p") {
    e.preventDefault();
    ui.commandPaletteOpen = !ui.commandPaletteOpen;
    return;
  }

  if (key === "enter") {
    e.preventDefault();
    requestStore.sendActiveRequest();
  } else if (key === "s") {
    e.preventDefault();
    requestStore.saveActiveRequest();
  } else if (key === "t" || key === "n") {
    e.preventDefault();
    requestStore.addTab();
  } else if (key === "w") {
    e.preventDefault();
    if (requestStore.activeTab) {
      requestStore.closeTab(requestStore.activeTab.tabId);
    }
  } else if (key === "h") {
    e.preventDefault();
    ui.activeSidebar = "history";
    ui.sidebarCollapsed = false;
  } else if (key === "l") {
    e.preventDefault();
    requestWorkspaceRef.value?.focusUrl();
  }
}

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  await ui.loadSettings();
  await workspaceStore.initialize();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
});
</script>

<template>
  <div class="app-shell">
    <TopNav />

    <div class="app-body">
      <Splitpanes class="default-theme main-split">
        <Pane v-if="!ui.sidebarCollapsed" :size="22" :min-size="15" :max-size="40">
          <SidebarPanel />
        </Pane>

        <Pane :size="ui.sidebarCollapsed ? 100 : 78" :min-size="50">
          <div class="workspace-column">
            <TabBar />
            <div class="workspace-panes">
              <Splitpanes horizontal>
                <Pane :size="52" :min-size="25">
                  <RequestWorkspace ref="requestWorkspaceRef" />
                </Pane>
                <Pane :size="48" :min-size="20">
                  <ResponseInspector />
                </Pane>
              </Splitpanes>
            </div>
          </div>
        </Pane>
      </Splitpanes>
    </div>

    <SettingsModal />
    <CommandPalette />
    <CurlModal />
    <EnvironmentManagerModal />
    <ImportModal />
    <CollectionRunnerModal />
    <JsonDiffModal />
    <GraphqlModal />
    <WebSocketModal />
    <SseModal />
    <JwtModal />
    <DocumentationModal />
    <MockServerModal />
    <MonitoringModal />
    <FlowBuilderModal />
    <DevToolsModal />
    <ToastContainer />
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.app-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.main-split {
  height: 100%;
}

.workspace-column {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.workspace-panes {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
