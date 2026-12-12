<script setup lang="ts">
import { X, CheckCircle2, AlertCircle, AlertTriangle, Info } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";

const ui = useUiStore();
</script>

<template>
  <div class="toast-container">
    <div v-for="t in ui.toasts" :key="t.id" class="toast-item" :class="`toast-${t.type}`">
      <CheckCircle2 v-if="t.type === 'success'" :size="15" />
      <AlertCircle v-else-if="t.type === 'error'" :size="15" />
      <AlertTriangle v-else-if="t.type === 'warning'" :size="15" />
      <Info v-else :size="15" />
      <span class="toast-msg">{{ t.message }}</span>
      <button class="btn-ghost btn-icon" @click="ui.dismissToast(t.id)">
        <X :size="13" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.toast-container {
  position: fixed;
  right: 16px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 2000;
  max-width: 380px;
}

.toast-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 11px 9px 13px;
  border-radius: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  box-shadow: var(--shadow-modal);
  font-size: 12.5px;
}

.toast-success { border-left: 3px solid var(--color-success); color: var(--color-text); }
.toast-error { border-left: 3px solid var(--color-error); color: var(--color-text); }
.toast-warning { border-left: 3px solid var(--color-warning); color: var(--color-text); }
.toast-info { border-left: 3px solid var(--color-primary); color: var(--color-text); }

.toast-msg {
  flex: 1;
  word-break: break-word;
}
</style>
