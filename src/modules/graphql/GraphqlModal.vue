<script setup lang="ts">
import { computed, ref } from "vue";
import { X, Send, BookOpen, RefreshCw } from "lucide-vue-next";
import { useUiStore } from "@/app/stores/uiStore";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { apiBridge } from "@/services/apiBridge";
import MonacoEditor from "@/components/editor/MonacoEditor.vue";
import KeyValueEditor from "@/components/common/KeyValueEditor.vue";
import type { KeyValueItem } from "@/types/api";
import { createEmptyKv, createId, formatJson } from "@/utils/http";
import { GRAPHQL_INTROSPECTION_QUERY, parseGraphqlIntrospection, type GraphqlSchemaSummary } from "@/utils/graphql";

const ui = useUiStore();
const workspaceStore = useWorkspaceStore();

const endpoint = ref("https://countries.trevorblades.com/graphql");
const queryText = ref(`query {\n  countries {\n    code\n    name\n  }\n}`);
const variablesText = ref("{\n  \n}");
const headers = ref<KeyValueItem[]>([createEmptyKv("Content-Type", "application/json", true)]);
const leftTab = ref<"query" | "variables" | "headers">("query");
const loading = ref(false);
const introspecting = ref(false);
const responseBody = ref("");
const responseStatus = ref<number | null>(null);
const errorMsg = ref<string | null>(null);
const schema = ref<GraphqlSchemaSummary | null>(null);

const formattedResponse = computed(() => {
  if (!responseBody.value) return "";
  const res = formatJson(responseBody.value);
  return res.ok ? res.formatted : responseBody.value;
});

async function executeQuery() {
  if (!endpoint.value.trim()) return;
  loading.value = true;
  errorMsg.value = null;
  let parsedVars: Record<string, unknown> = {};
  if (variablesText.value.trim()) {
    try {
      parsedVars = JSON.parse(variablesText.value);
    } catch (err) {
      errorMsg.value = `Invalid Variables JSON: ${err instanceof Error ? err.message : "Parse error"}`;
      loading.value = false;
      return;
    }
  }

  try {
    const res = await apiBridge.executeHttpRequest({
      requestId: createId(),
      workspaceId: workspaceStore.activeWorkspaceId,
      name: "GraphQL Query",
      method: "POST",
      url: endpoint.value.trim(),
      params: [],
      pathParams: [],
      headers: headers.value,
      auth: { type: "none" },
      body: {
        mode: "raw",
        language: "json",
        content: JSON.stringify({ query: queryText.value, variables: parsedVars }),
      },
      timeoutMs: ui.settings.requestTimeoutMs,
      verifyTls: ui.settings.verifyTls,
    });
    responseStatus.value = res.response.status;
    responseBody.value = res.response.body;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
}

async function fetchSchema() {
  if (!endpoint.value.trim()) return;
  introspecting.value = true;
  errorMsg.value = null;
  try {
    const res = await apiBridge.executeHttpRequest({
      requestId: createId(),
      workspaceId: workspaceStore.activeWorkspaceId,
      name: "GraphQL Introspection",
      method: "POST",
      url: endpoint.value.trim(),
      params: [],
      pathParams: [],
      headers: headers.value,
      auth: { type: "none" },
      body: {
        mode: "raw",
        language: "json",
        content: JSON.stringify({ query: GRAPHQL_INTROSPECTION_QUERY }),
      },
      timeoutMs: ui.settings.requestTimeoutMs,
      verifyTls: ui.settings.verifyTls,
    });
    const parsed = parseGraphqlIntrospection(res.response.body);
    if (!parsed) {
      throw new Error("Endpoint did not return a valid GraphQL __schema introspection response.");
    }
    schema.value = parsed;
    ui.notify("success", `Loaded schema (${parsed.queries.length} queries, ${parsed.mutations.length} mutations)`);
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    introspecting.value = false;
  }
}
</script>

<template>
  <div v-if="ui.graphqlModalOpen" class="modal-backdrop" @click.self="ui.graphqlModalOpen = false">
    <div class="modal-card gql-modal">
      <div class="modal-header">
        <span>GraphQL Client</span>
        <button class="btn-ghost btn-icon" @click="ui.graphqlModalOpen = false">
          <X :size="15" />
        </button>
      </div>

      <div class="gql-toolbar">
        <input
          v-model="endpoint"
          class="input mono"
          style="flex: 1"
          placeholder="https://api.example.com/graphql"
          @keydown.enter="executeQuery"
        />
        <button class="btn-secondary" :disabled="introspecting" @click="fetchSchema">
          <RefreshCw :size="13" /> {{ introspecting ? "Introspecting..." : "Fetch Schema" }}
        </button>
        <button class="btn-primary" :disabled="loading" @click="executeQuery">
          <Send :size="13" /> {{ loading ? "Running..." : "Execute" }}
        </button>
      </div>

      <div class="gql-grid">
        <!-- Query / Variables / Headers -->
        <div class="gql-pane">
          <div class="pane-tabs">
            <button class="pane-tab" :class="{ active: leftTab === 'query' }" @click="leftTab = 'query'">
              Query / Mutation
            </button>
            <button class="pane-tab" :class="{ active: leftTab === 'variables' }" @click="leftTab = 'variables'">
              Variables
            </button>
            <button class="pane-tab" :class="{ active: leftTab === 'headers' }" @click="leftTab = 'headers'">
              Headers ({{ headers.length }})
            </button>
          </div>
          <div class="pane-body">
            <MonacoEditor
              v-if="leftTab === 'query'"
              v-model="queryText"
              language="graphql"
              :theme="ui.settings.theme"
            />
            <MonacoEditor
              v-else-if="leftTab === 'variables'"
              v-model="variablesText"
              language="json"
              :theme="ui.settings.theme"
            />
            <div v-else style="padding: 8px; height: 100%">
              <KeyValueEditor :items="headers" @change="headers = $event" />
            </div>
          </div>
        </div>

        <!-- Response -->
        <div class="gql-pane">
          <div class="pane-tabs">
            <span class="pane-title">Response</span>
            <span v-if="responseStatus !== null" class="status-badge status-2xx">{{ responseStatus }}</span>
          </div>
          <div class="pane-body">
            <div v-if="errorMsg" class="err-box mono">{{ errorMsg }}</div>
            <MonacoEditor
              v-else
              :model-value="formattedResponse"
              language="json"
              :read-only="true"
              :theme="ui.settings.theme"
            />
          </div>
        </div>

        <!-- Schema Explorer -->
        <div class="gql-pane schema-pane">
          <div class="pane-tabs">
            <BookOpen :size="13" />
            <span class="pane-title">Schema Explorer</span>
          </div>
          <div class="schema-scroll">
            <div v-if="!schema" class="schema-empty">
              Click <strong>Fetch Schema</strong> to introspect queries, mutations, and types.
            </div>
            <template v-else>
              <div class="schema-sec">Queries ({{ schema.queries.length }})</div>
              <div v-for="q in schema.queries" :key="q.name" class="schema-field mono">
                <strong>{{ q.name }}</strong>: {{ q.returnType }}
              </div>
              <div class="schema-sec">Mutations ({{ schema.mutations.length }})</div>
              <div v-for="m in schema.mutations" :key="m.name" class="schema-field mono">
                <strong>{{ m.name }}</strong>: {{ m.returnType }}
              </div>
              <div class="schema-sec">Types ({{ schema.typeNames.length }})</div>
              <div class="schema-types mono">{{ schema.typeNames.join(", ") }}</div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.gql-modal {
  width: 1120px;
  max-width: 96vw;
  height: 700px;
}

.gql-toolbar {
  display: flex;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
}

.gql-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1.1fr 1.1fr 0.8fr;
  overflow: hidden;
}

.gql-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--color-border);
}

.gql-pane:last-child {
  border-right: none;
}

.pane-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-elevated);
}

.pane-tab {
  padding: 3px 8px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.pane-tab.active {
  background: var(--color-primary-muted);
  color: var(--color-primary);
  font-weight: 600;
}

.pane-title {
  font-size: 12px;
  font-weight: 600;
}

.pane-body {
  flex: 1;
  min-height: 0;
}

.err-box {
  padding: 12px;
  color: var(--color-error);
  font-size: 12px;
  word-break: break-word;
}

.schema-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 8px 10px;
}

.schema-empty {
  color: var(--color-text-subtle);
  font-size: 12px;
  padding: 12px 4px;
}

.schema-sec {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--color-primary);
  margin: 10px 0 4px;
}

.schema-field {
  font-size: 11.5px;
  padding: 2px 0;
  color: var(--color-text-muted);
}

.schema-types {
  font-size: 11px;
  color: var(--color-text-subtle);
  line-height: 1.5;
}
</style>
