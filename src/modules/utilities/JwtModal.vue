<script setup lang="ts">
import { computed, ref } from "vue";
import { X, KeyRound, ShieldAlert } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { decodeJwt } from "@/utils/jwtTools";

const ui = useUiStore();
const tokenInput = ref("");

const result = computed(() => (tokenInput.value.trim() ? decodeJwt(tokenInput.value) : null));
</script>

<template>
  <div v-if="ui.jwtModalOpen" class="modal-backdrop" @click.self="ui.jwtModalOpen = false">
    <div class="modal-card jwt-modal">
      <div class="modal-header">
        <span><KeyRound :size="15" /> JWT Decoder</span>
        <button class="btn-ghost btn-icon" @click="ui.jwtModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="modal-body">
        <div class="warn-banner">
          <ShieldAlert :size="15" />
          <span>
            Decoding inspects Base64URL header &amp; payload claims only. It does <strong>not</strong>
            verify the cryptographic signature.
          </span>
        </div>

        <textarea
          v-model="tokenInput"
          class="textarea mono jwt-input"
          placeholder="Paste JWT token (eyJhbGciOi...)..."
        ></textarea>

        <div v-if="result && !result.ok" class="err-box">{{ result.error }}</div>

        <template v-else-if="result && result.ok">
          <div class="claims-bar">
            <span v-if="result.decoded.isExpired !== null" class="status-badge" :class="result.decoded.isExpired ? 'status-5xx' : 'status-2xx'">
              {{ result.decoded.isExpired ? "EXPIRED" : "VALID (TIME)" }}
            </span>
            <span v-if="result.decoded.expiresAt" class="claim-meta">
              exp: {{ result.decoded.expiresAt }}
            </span>
            <span v-if="result.decoded.issuedAt" class="claim-meta">
              iat: {{ result.decoded.issuedAt }}
            </span>
          </div>

          <div class="jwt-grid">
            <div>
              <div class="pane-label">Header</div>
              <pre class="json-box mono">{{ JSON.stringify(result.decoded.header, null, 2) }}</pre>
            </div>
            <div>
              <div class="pane-label">Payload</div>
              <pre class="json-box mono">{{ JSON.stringify(result.decoded.payload, null, 2) }}</pre>
            </div>
          </div>
        </template>
      </div>

      <div class="modal-footer">
        <button class="btn-secondary" @click="ui.jwtModalOpen = false">Close</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.jwt-modal {
  width: 780px;
}

.warn-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(217, 154, 50, 0.14);
  border: 1px solid var(--color-warning);
  color: var(--color-warning);
  font-size: 12px;
}

.jwt-input {
  min-height: 90px;
  resize: vertical;
  font-size: 12px;
}

.err-box {
  color: var(--color-error);
  font-size: 12px;
}

.claims-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.claim-meta {
  font-size: 12px;
  color: var(--color-text-muted);
}

.jwt-grid {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
}

.pane-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}

.json-box {
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  font-size: 12px;
  max-height: 240px;
  overflow: auto;
}
</style>
