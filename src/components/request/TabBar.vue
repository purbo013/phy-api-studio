<script setup lang="ts">
import { ref } from "vue";
import { Plus, X, Copy, RotateCcw } from "lucide-vue-next";
import { useRequestStore } from "@/app/stores/requestStore";

const requestStore = useRequestStore();

const dragFromIndex = ref<number | null>(null);
const contextMenu = ref<{ x: number; y: number; tabId: string } | null>(null);

function onDragStart(idx: number) {
  dragFromIndex.value = idx;
}

function onDrop(toIdx: number) {
  if (dragFromIndex.value !== null) {
    requestStore.reorderTabs(dragFromIndex.value, toIdx);
    dragFromIndex.value = null;
  }
}

function openContextMenu(e: MouseEvent, tabId: string) {
  e.preventDefault();
  contextMenu.value = { x: e.clientX, y: e.clientY, tabId };
}

function closeContextMenu() {
  contextMenu.value = null;
}
</script>

<template>
  <div class="tab-bar" @click="closeContextMenu">
    <div class="tabs-scroll">
      <div
        v-for="(tab, idx) in requestStore.tabs"
        :key="tab.tabId"
        class="tab-item"
        :class="{ active: tab.tabId === requestStore.activeTabId }"
        draggable="true"
        @click="requestStore.selectTab(tab.tabId)"
        @contextmenu="openContextMenu($event, tab.tabId)"
        @dragstart="onDragStart(idx)"
        @dragover.prevent
        @drop="onDrop(idx)"
      >
        <span class="method-badge tab-method" :class="`method-${tab.method}`">{{ tab.method }}</span>
        <span class="tab-title" :title="tab.url || tab.name">{{ tab.name }}</span>
        <span v-if="tab.dirty" class="dirty-dot" title="Unsaved changes"></span>
        <button
          class="tab-close"
          title="Close tab (Ctrl+W)"
          @click.stop="requestStore.closeTab(tab.tabId)"
        >
          <X :size="12" />
        </button>
      </div>
    </div>

    <div class="tab-bar-actions">
      <button class="btn-ghost btn-icon" title="New Tab (Ctrl+T)" @click="requestStore.addTab()">
        <Plus :size="14" />
      </button>
      <button
        v-if="requestStore.closedTabs.length > 0"
        class="btn-ghost btn-icon"
        title="Restore Closed Tab"
        @click="requestStore.restoreClosedTab()"
      >
        <RotateCcw :size="13" />
      </button>
    </div>

    <div
      v-if="contextMenu"
      class="context-menu"
      :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
      @click.stop
    >
      <button
        class="ctx-item"
        @click="
          requestStore.duplicateTab(contextMenu.tabId);
          closeContextMenu();
        "
      >
        <Copy :size="13" /> Duplicate Tab
      </button>
      <button
        class="ctx-item"
        @click="
          requestStore.closeTab(contextMenu.tabId);
          closeContextMenu();
        "
      >
        <X :size="13" /> Close Tab
      </button>
      <button
        class="ctx-item"
        @click="
          requestStore.closeOtherTabs(contextMenu.tabId);
          closeContextMenu();
        "
      >
        Close Other Tabs
      </button>
    </div>
  </div>
</template>

<style scoped>
.tab-bar {
  height: 36px;
  min-height: 36px;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
  display: flex;
  align-items: stretch;
  user-select: none;
}

.tabs-scroll {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  overflow-x: auto;
  overflow-y: hidden;
}

.tabs-scroll::-webkit-scrollbar {
  height: 3px;
}

.tab-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  height: 28px;
  min-width: 130px;
  max-width: 220px;
  border: 1px solid transparent;
  border-radius: 9px;
  cursor: pointer;
  color: var(--color-text-muted);
  position: relative;
  background: transparent;
}

.tab-item:hover {
  background: var(--color-surface-hover);
  color: var(--color-text);
}

.tab-item.active {
  background: var(--color-bg);
  color: var(--color-text);
  border-color: var(--color-border);
  box-shadow: inset 0 2px 0 var(--color-primary);
}

.tab-method {
  font-size: 10px;
  flex-shrink: 0;
}

.tab-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-warning);
  flex-shrink: 0;
}

.tab-close {
  padding: 2px;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  color: var(--color-text-subtle);
}

.tab-close:hover {
  background: var(--color-surface-elevated);
  color: var(--color-text);
}

.tab-bar-actions {
  display: flex;
  align-items: center;
  padding: 0 6px;
  gap: 2px;
  border-left: 1px solid var(--color-border);
}

.context-menu {
  position: fixed;
  z-index: 1500;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 12px;
  box-shadow: var(--shadow-modal);
  padding: 5px;
  min-width: 165px;
  display: flex;
  flex-direction: column;
}

.ctx-item {
  justify-content: flex-start;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--color-text);
  border-radius: 8px;
}

.ctx-item:hover {
  background: var(--color-surface-hover);
}
</style>
