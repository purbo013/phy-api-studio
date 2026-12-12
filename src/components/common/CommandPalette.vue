<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Search, Plus, Send, Save, Moon, Settings, Terminal, History, Upload, Layers, Play, GitCompare, Gauge, Workflow, Wrench, BookOpen, Server } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";

const ui = useUiStore();
const requestStore = useRequestStore();
const workspaceStore = useWorkspaceStore();

const query = ref("");
const inputRef = ref<HTMLInputElement | null>(null);

watch(
  () => ui.commandPaletteOpen,
  async (open) => {
    if (open) {
      query.value = "";
      await nextTick();
      inputRef.value?.focus();
    }
  }
);

interface PaletteItem {
  id: string;
  label: string;
  subtitle: string;
  badge?: string;
  icon: unknown;
  action: () => void;
}

const items = computed<PaletteItem[]>(() => {
  const actions: PaletteItem[] = [
    {
      id: "new-req",
      label: "New Request Tab",
      subtitle: "Ctrl+T",
      icon: Plus,
      action: () => requestStore.addTab(),
    },
    {
      id: "send-req",
      label: "Send Active Request",
      subtitle: "Ctrl+Enter",
      icon: Send,
      action: () => requestStore.sendActiveRequest(),
    },
    {
      id: "save-req",
      label: "Save Active Request",
      subtitle: "Ctrl+S",
      icon: Save,
      action: () => requestStore.saveActiveRequest(),
    },
    {
      id: "show-curl",
      label: "Generate cURL Command",
      subtitle: "Copy request as cURL",
      icon: Terminal,
      action: () => {
        ui.curlModalOpen = true;
      },
    },
    {
      id: "import-data",
      label: "Import Postman Collection / Environment / cURL",
      subtitle: "Postman v2.0, v2.1, cURL",
      icon: Upload,
      action: () => {
        ui.importModalOpen = true;
      },
    },
    {
      id: "run-collection",
      label: "Open Collection Runner",
      subtitle: "Run requests sequentially with tests & CSV/JSON data",
      icon: Play,
      action: () => {
        ui.openCollectionRunner(null);
      },
    },
    {
      id: "json-diff",
      label: "Open JSON Diff & Response Comparison",
      subtitle: "Compare two JSON payloads or responses",
      icon: GitCompare,
      action: () => {
        ui.jsonDiffModalOpen = true;
      },
    },
    {
      id: "open-monitoring",
      label: "Open API Monitoring",
      subtitle: "Schedule collection health checks",
      icon: Gauge,
      action: () => {
        ui.monitoringModalOpen = true;
      },
    },
    {
      id: "open-flows",
      label: "Open API Flow Builder",
      subtitle: "Chain requests, conditions, scripts, and delays",
      icon: Workflow,
      action: () => {
        ui.flowModalOpen = true;
      },
    },
    {
      id: "open-devtools",
      label: "Open Developer Utilities",
      subtitle: "Base64, URL, XML, JSON to TS/PHP/SQL",
      icon: Wrench,
      action: () => {
        ui.devToolsModalOpen = true;
      },
    },
    {
      id: "open-docs",
      label: "Open API Documentation",
      subtitle: "Generate & export Markdown/HTML/OpenAPI docs",
      icon: BookOpen,
      action: () => {
        ui.openCollectionDocs(null);
      },
    },
    {
      id: "open-mock",
      label: "Open Local Mock Server",
      subtitle: "Simulate API endpoints locally",
      icon: Server,
      action: () => {
        ui.mockServerModalOpen = true;
      },
    },
    {
      id: "manage-envs",
      label: "Manage Environments & Variables",
      subtitle: "Global, Collection, Environment scopes",
      icon: Layers,
      action: () => {
        ui.envModalOpen = true;
      },
    },
    {
      id: "toggle-theme",
      label: `Switch to ${ui.settings.theme === "dark" ? "Light" : "Dark"} Theme`,
      subtitle: "Appearance",
      icon: Moon,
      action: () => ui.toggleTheme(),
    },
    {
      id: "open-history",
      label: "Show Request History",
      subtitle: "Ctrl+H",
      icon: History,
      action: () => {
        ui.activeSidebar = "history";
        ui.sidebarCollapsed = false;
      },
    },
    {
      id: "open-settings",
      label: "Open Settings",
      subtitle: "Timeout, TLS, History, Theme",
      icon: Settings,
      action: () => {
        ui.settingsModalOpen = true;
      },
    },
  ];

  const savedItems: PaletteItem[] = workspaceStore.savedRequests.map((req) => ({
    id: `req-${req.id}`,
    label: req.name,
    subtitle: req.url || "No URL",
    badge: req.method,
    icon: Send,
    action: () => requestStore.openSavedRequest(req),
  }));

  const combined = [...actions, ...savedItems];
  const q = query.value.trim().toLowerCase();
  if (!q) return combined.slice(0, 20);
  return combined
    .filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.subtitle.toLowerCase().includes(q) ||
        (i.badge && i.badge.toLowerCase().includes(q))
    )
    .slice(0, 25);
});

function runItem(item: PaletteItem) {
  ui.commandPaletteOpen = false;
  item.action();
}
</script>

<template>
  <div
    v-if="ui.commandPaletteOpen"
    class="modal-backdrop"
    @click.self="ui.commandPaletteOpen = false"
  >
    <div class="modal-card palette-card">
      <div class="palette-search">
        <Search :size="15" class="search-icon" />
        <input
          ref="inputRef"
          v-model="query"
          class="palette-input"
          placeholder="Search commands or saved requests..."
          @keydown.esc="ui.commandPaletteOpen = false"
          @keydown.enter="items[0] && runItem(items[0])"
        />
      </div>
      <div class="palette-list">
        <div v-if="items.length === 0" class="palette-empty">No matching commands or requests.</div>
        <button
          v-for="item in items"
          :key="item.id"
          class="palette-item"
          @click="runItem(item)"
        >
          <span v-if="item.badge" class="method-badge" :class="`method-${item.badge}`">
            {{ item.badge }}
          </span>
          <component :is="item.icon" v-else :size="14" class="item-icon" />
          <span class="item-label">{{ item.label }}</span>
          <span class="item-sub">{{ item.subtitle }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.palette-card {
  width: 580px;
  align-self: flex-start;
  margin-top: 10vh;
}

.palette-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.search-icon {
  color: var(--color-text-muted);
}

.palette-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  font-size: 13.5px;
  color: var(--color-text);
}

.palette-list {
  max-height: 360px;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.palette-item {
  width: 100%;
  justify-content: flex-start;
  padding: 8px 10px;
  border-radius: 5px;
  text-align: left;
}

.palette-item:hover {
  background: var(--color-surface-hover);
}

.item-icon {
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.item-label {
  font-weight: 500;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-sub {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--color-text-subtle);
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.palette-empty {
  padding: 20px;
  text-align: center;
  color: var(--color-text-subtle);
}
</style>
