import { defineStore } from "pinia";
import { ref } from "vue";
import { apiBridge } from "@/services/apiBridge";
import type { AppSettings } from "@/types/api";

export interface ToastMessage {
  id: string;
  type: "info" | "success" | "warning" | "error";
  message: string;
}

export type SidebarSection = "collections" | "environments" | "history";

export const useUiStore = defineStore("ui", () => {
  const settings = ref<AppSettings>({
    theme: "dark",
    requestTimeoutMs: 30000,
    followRedirects: true,
    maxRedirects: 10,
    verifyTls: true,
    maxResponseSizeMb: 25,
    historyMaxEntries: 500,
    redactHistorySecrets: true,
    proxyUrl: "",
    useSystemProxy: true,
    customCaPath: "",
    clientCertPath: "",
    clientKeyPath: "",
  });

  const activeSidebar = ref<SidebarSection>("collections");
  const sidebarCollapsed = ref(false);
  const settingsModalOpen = ref(false);
  const commandPaletteOpen = ref(false);
  const curlModalOpen = ref(false);
  const importModalOpen = ref(false);
  const envModalOpen = ref(false);
  const runnerModalOpen = ref(false);
  const runnerCollectionId = ref<string | null>(null);
  const jsonDiffModalOpen = ref(false);
  const graphqlModalOpen = ref(false);
  const wsModalOpen = ref(false);
  const sseModalOpen = ref(false);
  const jwtModalOpen = ref(false);
  const docsModalOpen = ref(false);
  const docsCollectionId = ref<string | null>(null);
  const mockServerModalOpen = ref(false);
  const monitoringModalOpen = ref(false);
  const flowModalOpen = ref(false);
  const devToolsModalOpen = ref(false);
  const toasts = ref<ToastMessage[]>([]);

  function openCollectionRunner(collectionId: string | null = null) {
    runnerCollectionId.value = collectionId;
    runnerModalOpen.value = true;
  }

  function openCollectionDocs(collectionId: string | null = null) {
    docsCollectionId.value = collectionId;
    docsModalOpen.value = true;
  }

  function applyTheme(theme: "dark" | "light") {
    document.documentElement.setAttribute("data-theme", theme);
  }

  async function loadSettings() {
    const loaded = await apiBridge.getSettings();
    settings.value = loaded;
    applyTheme(loaded.theme);
  }

  async function updateSettings(next: AppSettings) {
    const saved = await apiBridge.saveSettings(next);
    settings.value = saved;
    applyTheme(saved.theme);
    notify("success", "Settings saved");
  }

  async function toggleTheme() {
    const nextTheme = settings.value.theme === "dark" ? "light" : "dark";
    await updateSettings({ ...settings.value, theme: nextTheme });
  }

  function notify(type: ToastMessage["type"], message: string, durationMs = 3500) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    toasts.value.push({ id, type, message });
    window.setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id);
    }, durationMs);
  }

  function dismissToast(id: string) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  return {
    settings,
    activeSidebar,
    sidebarCollapsed,
    settingsModalOpen,
    commandPaletteOpen,
    curlModalOpen,
    importModalOpen,
    envModalOpen,
    runnerModalOpen,
    runnerCollectionId,
    jsonDiffModalOpen,
    graphqlModalOpen,
    wsModalOpen,
    sseModalOpen,
    jwtModalOpen,
    docsModalOpen,
    docsCollectionId,
    mockServerModalOpen,
    monitoringModalOpen,
    flowModalOpen,
    devToolsModalOpen,
    openCollectionRunner,
    openCollectionDocs,
    toasts,
    loadSettings,
    updateSettings,
    toggleTheme,
    notify,
    dismissToast,
  };
});
