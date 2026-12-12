<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import {
  Search,
  Settings,
  Sun,
  Moon,
  Plus,
  PanelLeft,
  Cpu,
  Globe,
  Trash2,
  Upload,
  Layers,
  Play,
  GitCompare,
  Braces,
  Radio,
  Activity,
  KeyRound,
  BookOpen,
  Server,
  Workflow,
  Wrench,
  Gauge,
  ChevronDown,
} from "lucide-vue-next";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useUiStore } from "@/app/stores/uiStore";
import { isDesktopRuntime } from "@/services/apiBridge";

const workspaceStore = useWorkspaceStore();
const ui = useUiStore();
const desktop = isDesktopRuntime();

const newWorkspaceOpen = ref(false);
const newWorkspaceName = ref("");
const openMenu = ref<"protocols" | "automation" | "tools" | null>(null);
const navRef = ref<HTMLElement | null>(null);

function toggleMenu(name: "protocols" | "automation" | "tools") {
  openMenu.value = openMenu.value === name ? null : name;
}

function closeMenus() {
  openMenu.value = null;
}

function runMenuAction(action: () => void) {
  closeMenus();
  action();
}

function handleDocClick(e: MouseEvent) {
  if (navRef.value && !navRef.value.contains(e.target as Node)) {
    closeMenus();
  }
}

onMounted(() => {
  document.addEventListener("click", handleDocClick);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", handleDocClick);
});

async function handleCreateWorkspace() {
  const name = newWorkspaceName.value.trim();
  if (!name) return;
  try {
    await workspaceStore.createWorkspace(name);
    newWorkspaceName.value = "";
    newWorkspaceOpen.value = false;
    ui.notify("success", `Workspace "${name}" created`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function handleDeleteCurrentWorkspace() {
  if (!workspaceStore.activeWorkspace) return;
  if (workspaceStore.workspaces.length <= 1) {
    ui.notify("warning", "Cannot delete the last workspace");
    return;
  }
  const name = workspaceStore.activeWorkspace.name;
  try {
    await workspaceStore.deleteWorkspace(workspaceStore.activeWorkspace.id);
    ui.notify("info", `Deleted workspace "${name}"`);
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}
</script>

<template>
  <header ref="navRef" class="top-nav">
    <div class="nav-left">
      <button
        class="btn-ghost btn-icon"
        title="Toggle Sidebar"
        @click="ui.sidebarCollapsed = !ui.sidebarCollapsed"
      >
        <PanelLeft :size="16" />
      </button>

      <div class="brand">
        <img src="/logo.png" alt="API Studio" class="brand-logo" />
        <span class="brand-name">API Studio</span>
      </div>

      <div class="ws-picker">
        <select
          class="select ws-select"
          :value="workspaceStore.activeWorkspaceId"
          @change="workspaceStore.selectWorkspace(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="ws in workspaceStore.workspaces" :key="ws.id" :value="ws.id">
            {{ ws.name }}
          </option>
        </select>
        <button
          class="btn-ghost btn-icon"
          title="New Workspace"
          @click="newWorkspaceOpen = !newWorkspaceOpen"
        >
          <Plus :size="14" />
        </button>
        <button
          v-if="workspaceStore.workspaces.length > 1"
          class="btn-ghost btn-icon"
          title="Delete Current Workspace"
          @click="handleDeleteCurrentWorkspace"
        >
          <Trash2 :size="13" />
        </button>
      </div>

      <div v-if="newWorkspaceOpen" class="ws-inline-create">
        <input
          v-model="newWorkspaceName"
          class="input ws-input"
          placeholder="Workspace name..."
          @keydown.enter="handleCreateWorkspace"
          @keydown.esc="newWorkspaceOpen = false"
        />
        <button class="btn-primary btn-sm" @click="handleCreateWorkspace">Create</button>
      </div>
    </div>

    <div class="nav-center">
      <button class="search-trigger" @click="ui.commandPaletteOpen = true">
        <Search :size="13" class="shrink-0" />
        <span class="search-label">Search requests &amp; commands...</span>
        <kbd>Ctrl+Shift+P</kbd>
      </button>
    </div>

    <div class="nav-right">
      <!-- Protocols Dropdown -->
      <div class="menu-wrap">
        <button
          class="btn-secondary btn-sm menu-btn"
          :class="{ active: openMenu === 'protocols' }"
          @click.stop="toggleMenu('protocols')"
        >
          <Braces :size="13" />
          <span>Protocols</span>
          <ChevronDown :size="12" />
        </button>
        <div v-if="openMenu === 'protocols'" class="menu-dropdown">
          <button class="menu-item" @click="runMenuAction(() => (ui.graphqlModalOpen = true))">
            <Braces :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>GraphQL Client</strong>
              <span>Query, Mutation &amp; Schema Explorer</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.wsModalOpen = true))">
            <Radio :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>WebSocket Client</strong>
              <span>Native ws:// &amp; wss:// messaging</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.sseModalOpen = true))">
            <Activity :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>Server-Sent Events (SSE)</strong>
              <span>Live event stream inspector</span>
            </div>
          </button>
        </div>
      </div>

      <!-- Automation Dropdown -->
      <div class="menu-wrap">
        <button
          class="btn-secondary btn-sm menu-btn"
          :class="{ active: openMenu === 'automation' }"
          @click.stop="toggleMenu('automation')"
        >
          <Play :size="13" />
          <span>Automation</span>
          <ChevronDown :size="12" />
        </button>
        <div v-if="openMenu === 'automation'" class="menu-dropdown">
          <button class="menu-item" @click="runMenuAction(() => ui.openCollectionRunner(null))">
            <Play :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>Collection Runner</strong>
              <span>Sequential &amp; CSV/JSON data-driven runs</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.flowModalOpen = true))">
            <Workflow :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>API Flow Builder</strong>
              <span>Chain requests, conditions &amp; scripts</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.monitoringModalOpen = true))">
            <Gauge :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>API Monitoring</strong>
              <span>Scheduled collection health checks</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.mockServerModalOpen = true))">
            <Server :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>Local Mock Server</strong>
              <span>Simulate endpoints locally (Axum)</span>
            </div>
          </button>
        </div>
      </div>

      <!-- Tools & Import Dropdown -->
      <div class="menu-wrap">
        <button
          class="btn-secondary btn-sm menu-btn"
          :class="{ active: openMenu === 'tools' }"
          @click.stop="toggleMenu('tools')"
        >
          <Wrench :size="13" />
          <span>Tools</span>
          <ChevronDown :size="12" />
        </button>
        <div v-if="openMenu === 'tools'" class="menu-dropdown">
          <button class="menu-item" @click="runMenuAction(() => (ui.importModalOpen = true))">
            <Upload :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>Import</strong>
              <span>Postman, OpenAPI, Insomnia, HAR, cURL</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => ui.openCollectionDocs(null))">
            <BookOpen :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>API Documentation</strong>
              <span>View &amp; export Markdown / HTML / OpenAPI</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.jsonDiffModalOpen = true))">
            <GitCompare :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>Diff &amp; Comparison</strong>
              <span>Compare JSON responses or requests</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.jwtModalOpen = true))">
            <KeyRound :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>JWT Decoder</strong>
              <span>Inspect JWT header, payload &amp; claims</span>
            </div>
          </button>
          <button class="menu-item" @click="runMenuAction(() => (ui.devToolsModalOpen = true))">
            <Wrench :size="14" class="menu-icon" />
            <div class="menu-text">
              <strong>Developer Utilities</strong>
              <span>JSON→TS/PHP/SQL, Base64, URL, XML</span>
            </div>
          </button>
        </div>
      </div>

      <div class="nav-divider"></div>

      <!-- Environment Picker -->
      <div class="env-picker">
        <select
          class="select env-select"
          :value="workspaceStore.activeEnvironmentId"
          title="Active Environment"
          @change="workspaceStore.selectEnvironment(($event.target as HTMLSelectElement).value)"
        >
          <option value="">No Environment</option>
          <option v-for="env in workspaceStore.environments" :key="env.id" :value="env.id">
            {{ env.name }}
          </option>
        </select>
        <button
          class="btn-ghost btn-icon"
          title="Manage Environments & Variables"
          @click="ui.envModalOpen = true"
        >
          <Layers :size="14" />
        </button>
      </div>

      <span
        class="runtime-pill"
        :class="desktop ? 'runtime-native' : 'runtime-web'"
        :title="
          desktop
            ? 'Native Tauri 2 + Rust HTTP Engine + SQLite'
            : 'Web preview mode (browser fetch + localStorage)'
        "
      >
        <Cpu v-if="desktop" :size="12" />
        <Globe v-else :size="12" />
        {{ desktop ? "Rust" : "Web" }}
      </span>

      <button
        class="btn-ghost btn-icon"
        :title="`Switch to ${ui.settings.theme === 'dark' ? 'Light' : 'Dark'} theme`"
        @click="ui.toggleTheme"
      >
        <Sun v-if="ui.settings.theme === 'dark'" :size="15" />
        <Moon v-else :size="15" />
      </button>

      <button class="btn-ghost btn-icon" title="Settings" @click="ui.settingsModalOpen = true">
        <Settings :size="15" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.top-nav {
  height: 44px;
  min-height: 44px;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  gap: 10px;
  user-select: none;
  position: relative;
  z-index: 50;
}

.nav-left,
.nav-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.nav-center {
  flex: 1;
  min-width: 180px;
  max-width: 380px;
  display: flex;
  justify-content: center;
}

.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.brand-logo {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  object-fit: contain;
}

.ws-picker {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: 4px;
}

.ws-select {
  padding: 4px 8px;
  font-size: 12.5px;
  min-width: 130px;
  max-width: 170px;
}

.ws-inline-create {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ws-input {
  padding: 4px 8px;
  width: 140px;
  font-size: 12px;
}

.search-trigger {
  width: 100%;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  justify-content: flex-start;
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
}

.search-trigger:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.search-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shrink-0 {
  flex-shrink: 0;
}

.search-trigger kbd {
  margin-left: auto;
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--color-surface-elevated);
  border: 1px solid var(--color-border);
  color: var(--color-text-subtle);
  flex-shrink: 0;
}

.menu-wrap {
  position: relative;
}

.menu-btn {
  white-space: nowrap;
}

.menu-btn.active {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.menu-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 270px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 14px;
  box-shadow: var(--shadow-modal);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  z-index: 200;
}

.menu-item {
  width: 100%;
  justify-content: flex-start;
  padding: 8px 10px;
  border-radius: 10px;
  text-align: left;
  gap: 10px;
}

.menu-item:hover {
  background: var(--color-surface-hover);
}

.menu-icon {
  color: var(--color-primary);
  flex-shrink: 0;
}

.menu-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.menu-text strong {
  font-size: 12.5px;
  color: var(--color-text);
}

.menu-text span {
  font-size: 11px;
  color: var(--color-text-subtle);
}

.nav-divider {
  width: 1px;
  height: 20px;
  background: var(--color-border);
  margin: 0 2px;
}

.env-picker {
  display: flex;
  align-items: center;
  gap: 2px;
}

.env-select {
  padding: 4px 8px;
  font-size: 12px;
  min-width: 125px;
  max-width: 160px;
}

.runtime-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  white-space: nowrap;
}

.runtime-native {
  color: var(--color-success);
  background: rgba(34, 160, 107, 0.12);
  border-color: rgba(34, 160, 107, 0.3);
}

.runtime-web {
  color: var(--color-warning);
  background: rgba(217, 154, 50, 0.12);
  border-color: rgba(217, 154, 50, 0.3);
}
</style>
