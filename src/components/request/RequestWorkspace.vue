<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Send,
  Square,
  Save,
  Terminal,
  Wand2,
  Upload,
  Plus,
  Trash2,
  Eye,
  EyeOff,
} from "lucide-vue-next";
import { useRequestStore } from "@/app/stores/requestStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useUiStore } from "@/app/stores/uiStore";
import { pickLocalFile } from "@/services/apiBridge";
import KeyValueEditor from "@/components/common/KeyValueEditor.vue";
import MonacoEditor from "@/components/editor/MonacoEditor.vue";
import { HTTP_METHODS, type AuthConfig, type FormDataItem, type RawLanguage } from "@/types/api";
import { createId, formatJson } from "@/utils/http";
import { extractTemplateVariables, resolveTemplate } from "@/utils/variableResolver";
import {
  buildOAuth2AuthorizationUrl,
  exchangeOAuth2Token,
  generateCodeVerifier,
} from "@/utils/oauth2";

const requestStore = useRequestStore();
const workspaceStore = useWorkspaceStore();
const ui = useUiStore();

const activeSubTab = ref<"params" | "auth" | "headers" | "body" | "scripts">("params");
const activeScriptTab = ref<"pre" | "post">("post");
const urlInputRef = ref<HTMLInputElement | null>(null);
const showSecret = ref(false);
const oauthCodeInput = ref("");
const oauthVerifier = ref("");
const oauthLoading = ref(false);
const oauthAuthUrlPreview = ref("");

const tab = computed(() => requestStore.activeTab);

defineExpose({
  focusUrl() {
    urlInputRef.value?.focus();
    urlInputRef.value?.select();
  },
});

const enabledParamsCount = computed(
  () => (tab.value?.params.filter((p) => p.enabled && p.key.trim()).length ?? 0) + (tab.value?.pathParams.length ?? 0)
);

const enabledHeadersCount = computed(
  () => tab.value?.headers.filter((h) => h.enabled && h.key.trim()).length ?? 0
);

const activeVarMap = computed(() =>
  workspaceStore.getResolvedVariableMap(tab.value?.collectionId ?? null)
);

const urlVariableTokens = computed(() => {
  if (!tab.value?.url) return [];
  return extractTemplateVariables(tab.value.url).map((key) => {
    const found = activeVarMap.value.get(key);
    return {
      key,
      resolved: !!found || key.startsWith("$"),
      scope: found?.scope ?? (key.startsWith("$") ? "dynamic" : "missing"),
      displayValue: found
        ? found.isSecret
          ? "••••••••"
          : found.value
        : key.startsWith("$")
          ? "(dynamic)"
          : "Unresolved",
    };
  });
});

const resolvedUrlPreview = computed(() => {
  if (!tab.value?.url || urlVariableTokens.value.length === 0) return "";
  return resolveTemplate(tab.value.url, activeVarMap.value);
});

function setAuthType(type: AuthConfig["type"]) {
  if (!tab.value) return;
  if (type === "none") tab.value.auth = { type: "none" };
  else if (type === "basic") tab.value.auth = { type: "basic", username: "", password: "" };
  else if (type === "bearer") tab.value.auth = { type: "bearer", token: "", prefix: "Bearer" };
  else if (type === "jwt") tab.value.auth = { type: "jwt", token: "", prefix: "Bearer" };
  else if (type === "apiKey") {
    tab.value.auth = { type: "apiKey", key: "X-API-Key", value: "", addTo: "header" };
  } else if (type === "oauth2") {
    tab.value.auth = {
      type: "oauth2",
      grantType: "authorization_code_pkce",
      authUrl: "",
      tokenUrl: "",
      redirectUri: "http://localhost:1420/callback",
      clientId: "",
      clientSecret: "",
      scope: "",
      accessToken: "",
      refreshToken: "",
      tokenType: "Bearer",
    };
  }
  tab.value.dirty = true;
}

async function generateOAuthUrl() {
  if (!tab.value || tab.value.auth.type !== "oauth2") return;
  try {
    oauthVerifier.value = generateCodeVerifier();
    const url = await buildOAuth2AuthorizationUrl(tab.value.auth, createId(), oauthVerifier.value);
    oauthAuthUrlPreview.value = url;
    window.open(url, "_blank", "noopener");
    ui.notify("info", "Opened Authorization URL. Paste the returned ?code=... below to exchange.");
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  }
}

async function fetchOAuth2Token() {
  if (!tab.value || tab.value.auth.type !== "oauth2") return;
  oauthLoading.value = true;
  try {
    const res = await exchangeOAuth2Token(workspaceStore.activeWorkspaceId, tab.value.auth, {
      code: oauthCodeInput.value.trim(),
      codeVerifier: oauthVerifier.value || undefined,
    });
    tab.value.auth.accessToken = res.accessToken;
    tab.value.auth.tokenType = res.tokenType;
    if (res.refreshToken) tab.value.auth.refreshToken = res.refreshToken;
    tab.value.dirty = true;
    ui.notify("success", "OAuth 2.0 access token acquired");
  } catch (err) {
    ui.notify("error", err instanceof Error ? err.message : String(err));
  } finally {
    oauthLoading.value = false;
  }
}

function setBodyMode(mode: "none" | "raw" | "urlencoded" | "formdata" | "binary") {
  if (!tab.value) return;
  if (mode === "none") tab.value.body = { mode: "none" };
  else if (mode === "raw") {
    const prev = tab.value.body.mode === "raw" ? tab.value.body.content : "{\n  \n}";
    const lang = tab.value.body.mode === "raw" ? tab.value.body.language : "json";
    tab.value.body = { mode: "raw", content: prev, language: lang };
  } else if (mode === "urlencoded") {
    tab.value.body = { mode: "urlencoded", items: [] };
  } else if (mode === "formdata") {
    tab.value.body = { mode: "formdata", items: [] };
  } else if (mode === "binary") {
    tab.value.body = { mode: "binary", filePath: "" };
  }
  tab.value.dirty = true;
}

function formatRawBody() {
  if (!tab.value || tab.value.body.mode !== "raw") return;
  if (tab.value.body.language !== "json") {
    ui.notify("info", "Auto-format currently supports JSON payloads");
    return;
  }
  const res = formatJson(tab.value.body.content);
  if (res.ok) {
    tab.value.body.content = res.formatted;
    tab.value.dirty = true;
    ui.notify("success", "JSON formatted");
  } else {
    ui.notify("error", `Invalid JSON: ${res.error}`);
  }
}

function addFormDataRow() {
  if (!tab.value || tab.value.body.mode !== "formdata") return;
  const item: FormDataItem = {
    id: createId(),
    key: "",
    value: "",
    fieldType: "text",
    enabled: true,
    contentType: "",
  };
  tab.value.body.items.push(item);
  tab.value.dirty = true;
}

function removeFormDataRow(index: number) {
  if (!tab.value || tab.value.body.mode !== "formdata") return;
  tab.value.body.items.splice(index, 1);
  tab.value.dirty = true;
}

async function pickFormDataFile(item: FormDataItem) {
  const path = await pickLocalFile("Select file for form-data field");
  if (path) {
    item.value = path;
    if (tab.value) tab.value.dirty = true;
  } else {
    ui.notify("info", "File picker is available in the Tauri desktop app");
  }
}

async function pickBinaryFile() {
  if (!tab.value || tab.value.body.mode !== "binary") return;
  const path = await pickLocalFile("Select binary body file");
  if (path) {
    tab.value.body.filePath = path;
    tab.value.dirty = true;
  } else {
    ui.notify("info", "File picker is available in the Tauri desktop app");
  }
}

const monacoLanguage = computed(() => {
  if (!tab.value || tab.value.body.mode !== "raw") return "plaintext";
  const lang: RawLanguage = tab.value.body.language;
  return lang === "text" ? "plaintext" : lang;
});

function insertScriptSnippet(snippet: string) {
  if (!tab.value) return;
  if (activeScriptTab.value === "pre") {
    tab.value.scripts.preRequest = tab.value.scripts.preRequest
      ? `${tab.value.scripts.preRequest}\n${snippet}`
      : snippet;
  } else {
    tab.value.scripts.postResponse = tab.value.scripts.postResponse
      ? `${tab.value.scripts.postResponse}\n${snippet}`
      : snippet;
  }
  tab.value.dirty = true;
}
</script>

<template>
  <section v-if="tab" class="request-workspace">
    <!-- Request Name & Save Target Bar -->
    <div class="request-meta-bar">
      <input
        v-model="tab.name"
        class="name-input"
        placeholder="Request name..."
        @input="tab.dirty = true"
      />
      <select
        class="select col-select"
        :value="tab.collectionId ?? ''"
        title="Save destination collection"
        @change="
          tab.collectionId = ($event.target as HTMLSelectElement).value || null;
          tab.dirty = true;
        "
      >
        <option value="">No Collection</option>
        <option v-for="col in workspaceStore.collections" :key="col.id" :value="col.id">
          {{ col.name }}
        </option>
      </select>
      <button class="btn-secondary btn-sm" title="Generate cURL" @click="ui.curlModalOpen = true">
        <Terminal :size="13" /> cURL
      </button>
      <button
        class="btn-secondary btn-sm"
        title="Save Request (Ctrl+S)"
        @click="requestStore.saveActiveRequest()"
      >
        <Save :size="13" /> Save
      </button>
    </div>

    <!-- URL Bar -->
    <div class="url-bar">
      <select
        v-model="tab.method"
        class="select method-select mono"
        :class="`method-${tab.method}`"
        @change="tab.dirty = true"
      >
        <option v-for="m in HTTP_METHODS" :key="m" :value="m">{{ m }}</option>
      </select>

      <input
        ref="urlInputRef"
        class="input url-input mono"
        :value="tab.url"
        placeholder="https://api.example.com/v1/users?page=1"
        @input="requestStore.updateUrl(tab, ($event.target as HTMLInputElement).value)"
        @keydown.enter="requestStore.sendActiveRequest()"
      />

      <button
        v-if="tab.loading"
        class="btn-danger send-btn"
        @click="requestStore.cancelActiveRequest()"
      >
        <Square :size="13" /> Cancel
      </button>
      <button
        v-else
        class="btn-primary send-btn"
        title="Send Request (Ctrl+Enter)"
        @click="requestStore.sendActiveRequest()"
      >
        <Send :size="13" /> Send
      </button>
    </div>

    <!-- Live Variable Preview Bar -->
    <div v-if="urlVariableTokens.length > 0" class="var-preview-bar">
      <span class="var-preview-url mono" :title="resolvedUrlPreview">
        Resolved: {{ resolvedUrlPreview }}
      </span>
      <div class="var-chips">
        <button
          v-for="v in urlVariableTokens"
          :key="v.key"
          class="var-chip mono"
          :class="v.resolved ? 'var-ok' : 'var-missing'"
          :title="`${v.key} (${v.scope}) = ${v.displayValue}`"
          @click="ui.envModalOpen = true"
        >
          {{ v.key }}: {{ v.displayValue }}
        </button>
      </div>
    </div>

    <!-- Config Sub-Tabs -->
    <div class="sub-tabs">
      <button
        class="sub-tab"
        :class="{ active: activeSubTab === 'params' }"
        @click="activeSubTab = 'params'"
      >
        Params
        <span v-if="enabledParamsCount > 0" class="tab-count">{{ enabledParamsCount }}</span>
      </button>
      <button
        class="sub-tab"
        :class="{ active: activeSubTab === 'auth' }"
        @click="activeSubTab = 'auth'"
      >
        Authorization
        <span v-if="tab.auth.type !== 'none'" class="tab-dot"></span>
      </button>
      <button
        class="sub-tab"
        :class="{ active: activeSubTab === 'headers' }"
        @click="activeSubTab = 'headers'"
      >
        Headers
        <span v-if="enabledHeadersCount > 0" class="tab-count">{{ enabledHeadersCount }}</span>
      </button>
      <button
        class="sub-tab"
        :class="{ active: activeSubTab === 'body' }"
        @click="activeSubTab = 'body'"
      >
        Body
        <span v-if="tab.body.mode !== 'none'" class="tab-dot"></span>
      </button>
      <button
        class="sub-tab"
        :class="{ active: activeSubTab === 'scripts' }"
        @click="activeSubTab = 'scripts'"
      >
        Scripts
        <span
          v-if="tab.scripts.preRequest.trim() || tab.scripts.postResponse.trim()"
          class="tab-dot"
        ></span>
      </button>
    </div>

    <!-- Tab Panels -->
    <div class="sub-panel">
      <!-- Params -->
      <div v-if="activeSubTab === 'params'" class="panel-stack">
        <div v-if="tab.pathParams.length > 0" class="path-params-block">
          <div class="block-label">Path Parameters (:param)</div>
          <KeyValueEditor
            :items="tab.pathParams"
            :allow-bulk="false"
            :readonly-keys="true"
            key-placeholder="Param"
            value-placeholder="Value"
            @change="
              tab.pathParams = $event;
              tab.dirty = true;
            "
          />
        </div>
        <div class="flex-fill">
          <KeyValueEditor
            :items="tab.params"
            key-placeholder="Query Key"
            value-placeholder="Value"
            @change="
              tab.params = $event;
              requestStore.syncUrlFromParams(tab);
            "
          />
        </div>
      </div>

      <!-- Authorization -->
      <div v-else-if="activeSubTab === 'auth'" class="auth-panel">
        <div class="auth-row">
          <label>Auth Type</label>
          <select
            class="select auth-select"
            :value="tab.auth.type"
            @change="setAuthType(($event.target as HTMLSelectElement).value as AuthConfig['type'])"
          >
            <option value="none">No Auth</option>
            <option value="bearer">Bearer Token</option>
            <option value="basic">Basic Auth</option>
            <option value="apiKey">API Key</option>
            <option value="jwt">JWT Bearer</option>
            <option value="oauth2">OAuth 2.0</option>
          </select>
        </div>

        <p v-if="tab.auth.type === 'none'" class="auth-hint">
          This request does not use any authorization header.
        </p>

        <template v-else-if="tab.auth.type === 'basic'">
          <div class="auth-row">
            <label>Username</label>
            <input
              v-model="tab.auth.username"
              class="input auth-input"
              placeholder="Username"
              @input="tab.dirty = true"
            />
          </div>
          <div class="auth-row">
            <label>Password</label>
            <div class="secret-input-wrap">
              <input
                v-model="tab.auth.password"
                :type="showSecret ? 'text' : 'password'"
                class="input auth-input"
                placeholder="Password"
                @input="tab.dirty = true"
              />
              <button class="btn-ghost btn-icon" @click="showSecret = !showSecret">
                <EyeOff v-if="showSecret" :size="14" />
                <Eye v-else :size="14" />
              </button>
            </div>
          </div>
        </template>

        <template v-else-if="tab.auth.type === 'bearer' || tab.auth.type === 'jwt'">
          <div class="auth-row">
            <label>Prefix</label>
            <input
              v-model="tab.auth.prefix"
              class="input auth-input mono"
              placeholder="Bearer"
              @input="tab.dirty = true"
            />
          </div>
          <div class="auth-row">
            <label>Token</label>
            <div class="secret-input-wrap">
              <input
                v-model="tab.auth.token"
                :type="showSecret ? 'text' : 'password'"
                class="input auth-input mono"
                placeholder="Enter token..."
                @input="tab.dirty = true"
              />
              <button class="btn-ghost btn-icon" @click="showSecret = !showSecret">
                <EyeOff v-if="showSecret" :size="14" />
                <Eye v-else :size="14" />
              </button>
            </div>
          </div>
        </template>

        <template v-else-if="tab.auth.type === 'apiKey'">
          <div class="auth-row">
            <label>Key</label>
            <input
              v-model="tab.auth.key"
              class="input auth-input mono"
              placeholder="X-API-Key"
              @input="tab.dirty = true"
            />
          </div>
          <div class="auth-row">
            <label>Value</label>
            <div class="secret-input-wrap">
              <input
                v-model="tab.auth.value"
                :type="showSecret ? 'text' : 'password'"
                class="input auth-input mono"
                placeholder="API key value"
                @input="tab.dirty = true"
              />
              <button class="btn-ghost btn-icon" @click="showSecret = !showSecret">
                <EyeOff v-if="showSecret" :size="14" />
                <Eye v-else :size="14" />
              </button>
            </div>
          </div>
          <div class="auth-row">
            <label>Add to</label>
            <select v-model="tab.auth.addTo" class="select auth-select" @change="tab.dirty = true">
              <option value="header">Header</option>
              <option value="query">Query Params</option>
            </select>
          </div>
        </template>

        <template v-else-if="tab.auth.type === 'oauth2'">
          <div class="auth-row">
            <label>Grant Type</label>
            <select v-model="tab.auth.grantType" class="select auth-select" @change="tab.dirty = true">
              <option value="authorization_code_pkce">Authorization Code (PKCE)</option>
              <option value="authorization_code">Authorization Code</option>
              <option value="client_credentials">Client Credentials</option>
              <option value="refresh_token">Refresh Token</option>
            </select>
          </div>

          <div
            v-if="tab.auth.grantType === 'authorization_code' || tab.auth.grantType === 'authorization_code_pkce'"
            class="auth-row"
          >
            <label>Auth URL</label>
            <input v-model="tab.auth.authUrl" class="input auth-input mono" placeholder="https://auth.example.com/authorize" @input="tab.dirty = true" />
          </div>

          <div class="auth-row">
            <label>Token URL</label>
            <input v-model="tab.auth.tokenUrl" class="input auth-input mono" placeholder="https://auth.example.com/oauth/token" @input="tab.dirty = true" />
          </div>

          <div
            v-if="tab.auth.grantType === 'authorization_code' || tab.auth.grantType === 'authorization_code_pkce'"
            class="auth-row"
          >
            <label>Redirect URI</label>
            <input v-model="tab.auth.redirectUri" class="input auth-input mono" @input="tab.dirty = true" />
          </div>

          <div class="auth-row">
            <label>Client ID</label>
            <input v-model="tab.auth.clientId" class="input auth-input mono" @input="tab.dirty = true" />
          </div>

          <div class="auth-row">
            <label>Client Secret</label>
            <div class="secret-input-wrap">
              <input
                v-model="tab.auth.clientSecret"
                :type="showSecret ? 'text' : 'password'"
                class="input auth-input mono"
                @input="tab.dirty = true"
              />
              <button class="btn-ghost btn-icon" @click="showSecret = !showSecret">
                <EyeOff v-if="showSecret" :size="14" />
                <Eye v-else :size="14" />
              </button>
            </div>
          </div>

          <div class="auth-row">
            <label>Scope</label>
            <input v-model="tab.auth.scope" class="input auth-input mono" placeholder="openid profile email" @input="tab.dirty = true" />
          </div>

          <div
            v-if="tab.auth.grantType === 'authorization_code' || tab.auth.grantType === 'authorization_code_pkce'"
            class="auth-row"
          >
            <label>Auth Code</label>
            <div class="secret-input-wrap">
              <button class="btn-secondary btn-sm" @click="generateOAuthUrl">Authorize</button>
              <input v-model="oauthCodeInput" class="input auth-input mono" placeholder="Paste returned code..." />
            </div>
          </div>

          <div v-if="tab.auth.grantType === 'refresh_token'" class="auth-row">
            <label>Refresh Token</label>
            <input v-model="tab.auth.refreshToken" class="input auth-input mono" @input="tab.dirty = true" />
          </div>

          <div class="auth-row">
            <label>Access Token</label>
            <div class="secret-input-wrap">
              <input
                v-model="tab.auth.accessToken"
                :type="showSecret ? 'text' : 'password'"
                class="input auth-input mono"
                placeholder="Acquired token..."
                @input="tab.dirty = true"
              />
              <button class="btn-primary btn-sm" :disabled="oauthLoading" @click="fetchOAuth2Token">
                {{ oauthLoading ? "Fetching..." : "Get Token" }}
              </button>
            </div>
          </div>
        </template>

        <div v-if="tab.auth.type !== 'none'" class="auth-security-note">
          Credentials are encrypted with AES-256-GCM before saving to local SQLite and redacted from
          history logs by default.
        </div>
      </div>

      <!-- Headers -->
      <div v-else-if="activeSubTab === 'headers'" class="flex-fill">
        <KeyValueEditor
          :items="tab.headers"
          key-placeholder="Header"
          value-placeholder="Value"
          @change="
            tab.headers = $event;
            tab.dirty = true;
          "
        />
      </div>

      <!-- Body -->
      <div v-else-if="activeSubTab === 'body'" class="body-panel">
        <div class="body-mode-bar">
          <label
            v-for="m in ['none', 'raw', 'urlencoded', 'formdata', 'binary'] as const"
            :key="m"
            class="radio-label"
          >
            <input
              type="radio"
              name="bodyMode"
              :checked="tab.body.mode === m"
              @change="setBodyMode(m)"
            />
            <span>{{
              m === "none"
                ? "None"
                : m === "raw"
                  ? "Raw"
                  : m === "urlencoded"
                    ? "x-www-form-urlencoded"
                    : m === "formdata"
                      ? "Form Data"
                      : "Binary"
            }}</span>
          </label>

          <template v-if="tab.body.mode === 'raw'">
            <select
              v-model="tab.body.language"
              class="select lang-select"
              @change="tab.dirty = true"
            >
              <option value="json">JSON</option>
              <option value="xml">XML</option>
              <option value="html">HTML</option>
              <option value="javascript">JavaScript</option>
              <option value="text">Text</option>
            </select>
            <button
              v-if="tab.body.language === 'json'"
              class="btn-ghost btn-sm"
              @click="formatRawBody"
            >
              <Wand2 :size="13" /> Format JSON
            </button>
          </template>
        </div>

        <div v-if="tab.body.mode === 'none'" class="body-empty">
          This request does not have a body.
        </div>

        <div v-else-if="tab.body.mode === 'raw'" class="editor-box">
          <MonacoEditor
            :model-value="tab.body.content"
            :language="monacoLanguage"
            :theme="ui.settings.theme"
            @update:model-value="
              tab.body.mode === 'raw' && (tab.body.content = $event);
              tab.dirty = true;
            "
          />
        </div>

        <div v-else-if="tab.body.mode === 'urlencoded'" class="flex-fill">
          <KeyValueEditor
            :items="tab.body.items"
            key-placeholder="Field"
            value-placeholder="Value"
            @change="
              tab.body.mode === 'urlencoded' && (tab.body.items = $event);
              tab.dirty = true;
            "
          />
        </div>

        <div v-else-if="tab.body.mode === 'formdata'" class="formdata-wrap">
          <div class="kv-toolbar">
            <button class="btn-secondary btn-sm" @click="addFormDataRow">
              <Plus :size="13" /> Add Field
            </button>
          </div>
          <div class="fd-table-wrap">
            <table class="fd-table">
              <thead>
                <tr>
                  <th style="width: 32px"></th>
                  <th>Key</th>
                  <th style="width: 90px">Type</th>
                  <th>Value / File Path</th>
                  <th style="width: 36px"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="tab.body.items.length === 0">
                  <td colspan="5" class="fd-empty">No form-data fields yet.</td>
                </tr>
                <tr v-for="(item, idx) in tab.body.items" :key="item.id">
                  <td style="text-align: center">
                    <input v-model="item.enabled" type="checkbox" @change="tab.dirty = true" />
                  </td>
                  <td>
                    <input
                      v-model="item.key"
                      class="cell-input mono"
                      placeholder="field_name"
                      @input="tab.dirty = true"
                    />
                  </td>
                  <td>
                    <select
                      v-model="item.fieldType"
                      class="cell-input"
                      @change="tab.dirty = true"
                    >
                      <option value="text">Text</option>
                      <option value="file">File</option>
                    </select>
                  </td>
                  <td>
                    <div class="fd-value-cell">
                      <input
                        v-model="item.value"
                        class="cell-input mono"
                        :placeholder="item.fieldType === 'file' ? 'File path...' : 'Value'"
                        @input="tab.dirty = true"
                      />
                      <button
                        v-if="item.fieldType === 'file'"
                        class="btn-secondary btn-sm"
                        @click="pickFormDataFile(item)"
                      >
                        <Upload :size="12" /> Browse
                      </button>
                    </div>
                  </td>
                  <td style="text-align: center">
                    <button class="btn-ghost btn-icon" @click="removeFormDataRow(idx)">
                      <Trash2 :size="13" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-else-if="tab.body.mode === 'binary'" class="binary-panel">
          <input
            v-model="tab.body.filePath"
            class="input mono"
            style="flex: 1"
            placeholder="Absolute path to binary file..."
            @input="tab.dirty = true"
          />
          <button class="btn-secondary" @click="pickBinaryFile">
            <Upload :size="14" /> Select File
          </button>
        </div>
      </div>

      <!-- Scripts -->
      <div v-else-if="activeSubTab === 'scripts'" class="body-panel">
        <div class="body-mode-bar">
          <button
            class="btn-sm"
            :class="activeScriptTab === 'pre' ? 'btn-primary' : 'btn-secondary'"
            @click="activeScriptTab = 'pre'"
          >
            Pre-request Script
          </button>
          <button
            class="btn-sm"
            :class="activeScriptTab === 'post' ? 'btn-primary' : 'btn-secondary'"
            @click="activeScriptTab = 'post'"
          >
            Post-response Script (Tests)
          </button>

          <div class="spacer"></div>

          <template v-if="activeScriptTab === 'pre'">
            <button
              class="btn-ghost btn-sm"
              @click="insertScriptSnippet(`pm.environment.set(&quot;timestamp&quot;, Date.now());`)"
            >
              + Set Env Var
            </button>
          </template>
          <template v-else>
            <button
              class="btn-ghost btn-sm"
              @click="insertScriptSnippet(`pm.test(&quot;Status code is 200&quot;, function () {\n  pm.response.to.have.status(200);\n});`)"
            >
              + Status 200
            </button>
            <button
              class="btn-ghost btn-sm"
              @click="insertScriptSnippet(`pm.test(&quot;Response has data&quot;, function () {\n  const json = pm.response.json();\n  pm.expect(json).to.be.an(&quot;object&quot;);\n});`)"
            >
              + JSON Check
            </button>
          </template>
        </div>

        <div class="editor-box">
          <MonacoEditor
            v-if="activeScriptTab === 'pre'"
            :model-value="tab.scripts.preRequest"
            language="javascript"
            :theme="ui.settings.theme"
            @update:model-value="
              tab.scripts.preRequest = $event;
              tab.dirty = true;
            "
          />
          <MonacoEditor
            v-else
            :model-value="tab.scripts.postResponse"
            language="javascript"
            :theme="ui.settings.theme"
            @update:model-value="
              tab.scripts.postResponse = $event;
              tab.dirty = true;
            "
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.request-workspace {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--color-bg);
  overflow: hidden;
}

.request-meta-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.name-input {
  flex: 1;
  min-width: 120px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  padding: 4px 6px;
  font-weight: 600;
  font-size: 13px;
  outline: none;
}

.name-input:hover,
.name-input:focus {
  border-color: var(--color-border);
  background: var(--color-bg);
}

.col-select {
  padding: 4px 8px;
  font-size: 12px;
  max-width: 180px;
}

.url-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px 8px;
}

.method-select {
  width: 110px;
  font-weight: 700;
  padding: 7px 8px;
}

.url-input {
  flex: 1;
  padding: 7px 10px;
  font-size: 13px;
}

.send-btn {
  min-width: 92px;
  padding: 7px 14px;
}

.var-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 4px 12px 6px;
  font-size: 11.5px;
  flex-wrap: wrap;
}

.var-preview-url {
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 60%;
}

.var-chips {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.var-chip {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  border: 1px solid transparent;
}

.var-ok {
  background: rgba(34, 160, 107, 0.14);
  color: var(--color-success);
  border-color: rgba(34, 160, 107, 0.3);
}

.var-missing {
  background: rgba(220, 85, 85, 0.14);
  color: var(--color-error);
  border-color: rgba(220, 85, 85, 0.35);
}

.sub-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 12px;
  border-bottom: 1px solid var(--color-border);
}

.sub-tab {
  padding: 7px 12px;
  border-radius: 0;
  border-bottom: 2px solid transparent;
  color: var(--color-text-muted);
  font-weight: 500;
  font-size: 12.5px;
}

.sub-tab:hover {
  color: var(--color-text);
}

.sub-tab.active {
  color: var(--color-text);
  border-bottom-color: var(--color-primary);
}

.tab-count {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-primary-muted);
  color: var(--color-primary);
}

.tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-success);
}

.sub-panel {
  flex: 1;
  min-height: 0;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
}

.path-params-block {
  max-height: 140px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.block-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.flex-fill {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.auth-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 560px;
}

.auth-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.auth-row label {
  width: 110px;
  color: var(--color-text-muted);
  font-weight: 500;
}

.auth-select {
  width: 220px;
}

.auth-input {
  flex: 1;
}

.secret-input-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 4px;
}

.auth-hint {
  color: var(--color-text-subtle);
  margin: 4px 0;
}

.auth-security-note {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--color-text-muted);
  padding: 8px 10px;
  border-radius: 5px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
}

.body-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 8px;
}

.body-mode-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.radio-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  cursor: pointer;
  color: var(--color-text-muted);
}

.lang-select {
  padding: 3px 8px;
  font-size: 12px;
}

.body-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-subtle);
  border: 1px dashed var(--color-border);
  border-radius: 6px;
}

.editor-box {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  overflow: hidden;
}

.formdata-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.fd-table-wrap {
  flex: 1;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 11px;
}

.fd-table {
  width: 100%;
  border-collapse: collapse;
}

.fd-table th {
  text-align: left;
  padding: 6px 8px;
  font-size: 11.5px;
  background: var(--color-surface-elevated);
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-muted);
}

.fd-table td {
  border-bottom: 1px solid var(--color-border);
  padding: 0;
}

.cell-input {
  width: 100%;
  border: none;
  background: transparent;
  padding: 6px 8px;
  outline: none;
}

.fd-value-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-right: 4px;
}

.fd-empty {
  text-align: center;
  padding: 18px !important;
  color: var(--color-text-subtle);
}

.binary-panel {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: var(--color-surface);
}
</style>
