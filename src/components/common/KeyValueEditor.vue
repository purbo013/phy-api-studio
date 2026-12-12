<script setup lang="ts">
import { ref, watch } from "vue";
import { Plus, Trash2, FileText, Table } from "lucide-vue-next";
import type { KeyValueItem } from "@/types/api";
import { createEmptyKv, parseBulkKeyValue, serializeBulkKeyValue } from "@/utils/http";

const props = withDefaults(
  defineProps<{
    items: KeyValueItem[];
    keyPlaceholder?: string;
    valuePlaceholder?: string;
    allowBulk?: boolean;
    readonlyKeys?: boolean;
  }>(),
  {
    keyPlaceholder: "Key",
    valuePlaceholder: "Value",
    allowBulk: true,
    readonlyKeys: false,
  }
);

const emit = defineEmits<{
  (e: "change", items: KeyValueItem[]): void;
}>();

const bulkMode = ref(false);
const bulkText = ref("");

watch(bulkMode, (isBulk) => {
  if (isBulk) {
    bulkText.value = serializeBulkKeyValue(props.items);
  }
});

function addRow() {
  emit("change", [...props.items, createEmptyKv()]);
}

function updateRow(index: number, patch: Partial<KeyValueItem>) {
  const next = props.items.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
  emit("change", next);
}

function removeRow(index: number) {
  emit(
    "change",
    props.items.filter((_, idx) => idx !== index)
  );
}

function applyBulk() {
  emit("change", parseBulkKeyValue(bulkText.value));
  bulkMode.value = false;
}
</script>

<template>
  <div class="kv-editor">
    <div class="kv-toolbar">
      <button v-if="!readonlyKeys" class="btn-secondary btn-sm" @click="addRow">
        <Plus :size="13" /> Add Row
      </button>
      <div class="spacer"></div>
      <button
        v-if="allowBulk"
        class="btn-ghost btn-sm"
        @click="bulkMode ? applyBulk() : (bulkMode = true)"
      >
        <component :is="bulkMode ? Table : FileText" :size="13" />
        {{ bulkMode ? "Apply & Key-Value Edit" : "Bulk Edit" }}
      </button>
    </div>

    <div v-if="bulkMode" class="bulk-wrap">
      <textarea
        v-model="bulkText"
        class="textarea mono bulk-area"
        placeholder="key: value&#10;// disabled_key: value"
      ></textarea>
      <div class="bulk-hint">One <code>key: value</code> per line. Prefix with <code>//</code> to disable.</div>
    </div>

    <div v-else class="kv-table-wrap">
      <table class="kv-table">
        <thead>
          <tr>
            <th style="width: 32px"></th>
            <th>{{ keyPlaceholder }}</th>
            <th>{{ valuePlaceholder }}</th>
            <th>Description</th>
            <th v-if="!readonlyKeys" style="width: 36px"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="items.length === 0">
            <td :colspan="readonlyKeys ? 4 : 5" class="kv-empty">
              No items yet. Click <strong>Add Row</strong> to add one.
            </td>
          </tr>
          <tr v-for="(item, idx) in items" :key="item.id" :class="{ disabled: !item.enabled }">
            <td class="cell-check">
              <input
                type="checkbox"
                :checked="item.enabled"
                @change="updateRow(idx, { enabled: ($event.target as HTMLInputElement).checked })"
              />
            </td>
            <td>
              <input
                class="cell-input mono"
                :value="item.key"
                :readonly="readonlyKeys"
                :placeholder="keyPlaceholder"
                @input="updateRow(idx, { key: ($event.target as HTMLInputElement).value })"
              />
            </td>
            <td>
              <input
                class="cell-input mono"
                :value="item.value"
                :placeholder="valuePlaceholder"
                @input="updateRow(idx, { value: ($event.target as HTMLInputElement).value })"
              />
            </td>
            <td>
              <input
                class="cell-input"
                :value="item.description"
                placeholder="Description"
                @input="updateRow(idx, { description: ($event.target as HTMLInputElement).value })"
              />
            </td>
            <td v-if="!readonlyKeys" class="cell-actions">
              <button class="btn-ghost btn-icon" title="Remove row" @click="removeRow(idx)">
                <Trash2 :size="13" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.kv-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  gap: 8px;
}

.kv-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.spacer {
  flex: 1;
}

.kv-table-wrap {
  flex: 1;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 11px;
}

.kv-table {
  width: 100%;
  border-collapse: collapse;
}

.kv-table th {
  text-align: left;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--color-text-muted);
  background: var(--color-surface-elevated);
  padding: 6px 8px;
  border-bottom: 1px solid var(--color-border);
  position: sticky;
  top: 0;
  z-index: 1;
}

.kv-table td {
  border-bottom: 1px solid var(--color-border);
  padding: 0;
}

.kv-table tr.disabled td {
  opacity: 0.55;
}

.cell-check {
  text-align: center;
}

.cell-input {
  width: 100%;
  background: transparent;
  border: none;
  padding: 6px 8px;
  outline: none;
  color: var(--color-text);
}

.cell-input:focus {
  background: var(--color-primary-muted);
}

.cell-actions {
  text-align: center;
}

.kv-empty {
  text-align: center;
  color: var(--color-text-subtle);
  padding: 18px !important;
}

.bulk-wrap {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 6px;
}

.bulk-area {
  flex: 1;
  resize: none;
  min-height: 140px;
}

.bulk-hint {
  font-size: 11.5px;
  color: var(--color-text-muted);
}
</style>
