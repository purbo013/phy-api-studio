<script setup lang="ts">
import { ref, watch } from "vue";
import { X, ShieldAlert, Upload } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { pickLocalFile } from "@/services/apiBridge";
import type { AppSettings } from "@/types/api";

const ui = useUiStore();
const draft = ref<AppSettings>({ ...ui.settings });

watch(
  () => ui.settingsModalOpen,
  (open) => {
    if (open) draft.value = { ...ui.settings };
  }
);

async function save() {
  await ui.updateSettings({ ...draft.value });
  ui.settingsModalOpen = false;
}

async function browseCert(field: "customCaPath" | "clientCertPath" | "clientKeyPath", title: string) {
  const path = await pickLocalFile(title);
  if (path) draft.value[field] = path;
}
</script>

<template>
  <div v-if="ui.settingsModalOpen" class="modal-backdrop" @click.self="ui.settingsModalOpen = false">
    <div class="modal-card">
      <div class="modal-header">
        <span>Settings</span>
        <button class="btn-ghost btn-icon" @click="ui.settingsModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="modal-body">
        <div class="field-row">
          <label>Theme</label>
          <select v-model="draft.theme" class="select">
            <option value="dark">Dark (#17191D)</option>
            <option value="light">Light (#F7F9FC)</option>
          </select>
        </div>

        <div class="field-row">
          <label>Request Timeout (ms)</label>
          <input
            v-model.number="draft.requestTimeoutMs"
            type="number"
            min="500"
            max="300000"
            step="500"
            class="input"
          />
        </div>

        <div class="field-row">
          <label>Max Response Size (MB)</label>
          <input
            v-model.number="draft.maxResponseSizeMb"
            type="number"
            min="1"
            max="200"
            class="input"
          />
        </div>

        <div class="field-row">
          <label>Follow Redirects</label>
          <input v-model="draft.followRedirects" type="checkbox" />
        </div>

        <div v-if="draft.followRedirects" class="field-row">
          <label>Max Redirects</label>
          <input v-model.number="draft.maxRedirects" type="number" min="1" max="50" class="input" />
        </div>

        <div class="field-row">
          <label>Verify TLS Certificates</label>
          <input v-model="draft.verifyTls" type="checkbox" />
        </div>

        <div v-if="!draft.verifyTls" class="tls-warning">
          <ShieldAlert :size="16" />
          <span>
            Disabling TLS verification exposes requests to MITM attacks. Only use this for local
            development with self-signed certificates.
          </span>
        </div>

        <div class="field-row">
          <label>Max History Entries (per workspace)</label>
          <input
            v-model.number="draft.historyMaxEntries"
            type="number"
            min="10"
            max="10000"
            class="input"
          />
        </div>

        <div class="field-row">
          <label>Redact Secrets in History</label>
          <input v-model="draft.redactHistorySecrets" type="checkbox" />
        </div>

        <hr class="divider" />
        <div class="section-heading">Proxy &amp; Certificates (mTLS / Custom CA)</div>

        <div class="field-row">
          <label>Proxy URL (HTTP/HTTPS/SOCKS5)</label>
          <input
            v-model="draft.proxyUrl"
            class="input mono"
            placeholder="http://127.0.0.1:8888 or socks5://..."
          />
        </div>

        <div class="field-row">
          <label>Use System Proxy (when Proxy URL is empty)</label>
          <input v-model="draft.useSystemProxy" type="checkbox" />
        </div>

        <div class="field-row">
          <label>Custom CA Certificate (.pem / .crt)</label>
          <div class="file-row">
            <input v-model="draft.customCaPath" class="input mono" placeholder="Path to CA PEM" />
            <button class="btn-secondary btn-sm" @click="browseCert('customCaPath', 'Select CA PEM')">
              <Upload :size="12" />
            </button>
          </div>
        </div>

        <div class="field-row">
          <label>Client Certificate mTLS (.pem)</label>
          <div class="file-row">
            <input v-model="draft.clientCertPath" class="input mono" placeholder="Path to Client Cert PEM" />
            <button class="btn-secondary btn-sm" @click="browseCert('clientCertPath', 'Select Client Cert PEM')">
              <Upload :size="12" />
            </button>
          </div>
        </div>

        <div class="field-row">
          <label>Client Private Key (.pem)</label>
          <div class="file-row">
            <input v-model="draft.clientKeyPath" class="input mono" placeholder="Optional separate Key PEM" />
            <button class="btn-secondary btn-sm" @click="browseCert('clientKeyPath', 'Select Client Key PEM')">
              <Upload :size="12" />
            </button>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn-secondary" @click="ui.settingsModalOpen = false">Cancel</button>
        <button class="btn-primary" @click="save">Save Settings</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.field-row label {
  color: var(--color-text);
  font-weight: 500;
}

.field-row .input,
.field-row .select {
  width: 220px;
}

.divider {
  border: none;
  border-top: 1px solid var(--color-border);
  margin: 4px 0;
}

.section-heading {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-primary);
}

.file-row {
  display: flex;
  gap: 4px;
  width: 220px;
}

.file-row .input {
  flex: 1;
  min-width: 0;
}

.tls-warning {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(217, 154, 50, 0.14);
  border: 1px solid var(--color-warning);
  color: var(--color-warning);
  font-size: 12px;
}
</style>
