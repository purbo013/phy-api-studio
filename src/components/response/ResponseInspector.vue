<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Copy,
  AlertCircle,
  Loader2,
  Send,
  AlertTriangle,
  WrapText,
} from "lucide-vue-next";
import { useRequestStore } from "@/app/stores/requestStore";
import { useUiStore } from "@/app/stores/uiStore";
import MonacoEditor from "@/components/editor/MonacoEditor.vue";
import {
  detectResponseLanguage,
  formatBytes,
  formatDuration,
  formatJson,
} from "@/utils/http";

const requestStore = useRequestStore();
const ui = useUiStore();

const activeTab = ref<"body" | "headers" | "cookies" | "tests" | "console" | "timeline">("body");
const bodyMode = ref<"pretty" | "raw" | "preview">("pretty");
const wordWrap = ref<"on" | "off">("on");

const reqTab = computed(() => requestStore.activeTab);
const resp = computed(() => reqTab.value?.response ?? null);
const testResults = computed(() => reqTab.value?.testResults ?? []);
const passedCount = computed(() => testResults.value.filter((t) => t.status === "passed").length);
const failedCount = computed(() => testResults.value.filter((t) => t.status === "failed").length);
const scriptLogs = computed(() => reqTab.value?.scriptLogs ?? []);

const detectedLang = computed(() => {
  if (!resp.value) return "plaintext";
  return detectResponseLanguage(resp.value.contentType, resp.value.body);
});

const formattedBody = computed(() => {
  if (!resp.value) return "";
  if (resp.value.isBinary) {
    return `[Binary response: ${resp.value.contentType || "application/octet-stream"}, ${formatBytes(resp.value.sizeBytes)}]`;
  }
  if (detectedLang.value === "json") {
    const res = formatJson(resp.value.body);
    if (res.ok) return res.formatted;
  }
  return resp.value.body;
});

const isImagePreview = computed(
  () => !!resp.value && resp.value.isBinary && resp.value.contentType.toLowerCase().startsWith("image/")
);

const isHtmlPreview = computed(
  () => !!resp.value && !resp.value.isBinary && detectedLang.value === "html"
);

function statusClass(status: number): string {
  if (status >= 200 && status < 300) return "status-2xx";
  if (status >= 300 && status < 400) return "status-3xx";
  if (status >= 400 && status < 500) return "status-4xx";
  return "status-5xx";
}

async function copyResponseBody() {
  if (!resp.value) return;
  await navigator.clipboard.writeText(bodyMode.value === "pretty" ? formattedBody.value : resp.value.body);
  ui.notify("success", "Response body copied");
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}
</script>

<template>
  <section class="response-inspector">
    <!-- Loading State -->
    <div v-if="reqTab?.loading" class="center-state">
      <Loader2 :size="26" class="spin primary-icon" />
      <p>Sending {{ reqTab.method }} request...</p>
      <button class="btn-danger btn-sm" @click="requestStore.cancelActiveRequest()">
        Cancel Request
      </button>
    </div>

    <!-- Error State -->
    <div v-else-if="reqTab?.error" class="center-state error-state">
      <AlertCircle :size="28" />
      <h4>Request Failed</h4>
      <p class="error-text mono">{{ reqTab.error }}</p>
    </div>

    <!-- Empty State -->
    <div v-else-if="!resp" class="center-state empty-state">
      <Send :size="26" class="muted-icon" />
      <p>Enter a URL and click <strong>Send</strong> (or press <kbd>Ctrl+Enter</kbd>) to inspect the response.</p>
    </div>

    <!-- Response Content -->
    <template v-else>
      <div class="response-header">
        <div class="resp-tabs">
          <button
            class="resp-tab"
            :class="{ active: activeTab === 'body' }"
            @click="activeTab = 'body'"
          >
            Body
          </button>
          <button
            class="resp-tab"
            :class="{ active: activeTab === 'headers' }"
            @click="activeTab = 'headers'"
          >
            Headers <span class="count-pill">{{ resp.headers.length }}</span>
          </button>
          <button
            class="resp-tab"
            :class="{ active: activeTab === 'cookies' }"
            @click="activeTab = 'cookies'"
          >
            Cookies <span class="count-pill">{{ resp.cookies.length }}</span>
          </button>
          <button
            class="resp-tab"
            :class="{ active: activeTab === 'tests' }"
            @click="activeTab = 'tests'"
          >
            Test Results
            <span
              v-if="testResults.length > 0"
              class="count-pill"
              :class="failedCount > 0 ? 'pill-fail' : 'pill-pass'"
            >
              {{ passedCount }}/{{ testResults.length }}
            </span>
          </button>
          <button
            class="resp-tab"
            :class="{ active: activeTab === 'console' }"
            @click="activeTab = 'console'"
          >
            Console
            <span v-if="scriptLogs.length > 0" class="count-pill">{{ scriptLogs.length }}</span>
          </button>
          <button
            class="resp-tab"
            :class="{ active: activeTab === 'timeline' }"
            @click="activeTab = 'timeline'"
          >
            Timeline
          </button>
        </div>

        <div class="resp-metrics">
          <span class="status-badge" :class="statusClass(resp.status)">
            {{ resp.status }} {{ resp.statusText }}
          </span>
          <span class="metric" title="Total Response Time">
            <strong>{{ formatDuration(resp.timeline.totalMs) }}</strong>
          </span>
          <span class="metric" title="Response Size">
            <strong>{{ formatBytes(resp.sizeBytes) }}</strong>
          </span>
          <span class="metric mono">{{ resp.protocol }}</span>
        </div>
      </div>

      <div v-if="resp.truncated" class="truncated-banner">
        <AlertTriangle :size="14" />
        <span>
          Response exceeded configured max size and was truncated safely. Increase Max Response Size
          in Settings if needed.
        </span>
      </div>

      <!-- Body Tab -->
      <div v-if="activeTab === 'body'" class="resp-body-panel">
        <div class="body-toolbar">
          <div class="segmented">
            <button
              class="seg-btn"
              :class="{ active: bodyMode === 'pretty' }"
              @click="bodyMode = 'pretty'"
            >
              Pretty
            </button>
            <button
              class="seg-btn"
              :class="{ active: bodyMode === 'raw' }"
              @click="bodyMode = 'raw'"
            >
              Raw
            </button>
            <button
              class="seg-btn"
              :class="{ active: bodyMode === 'preview' }"
              @click="bodyMode = 'preview'"
            >
              Preview
            </button>
          </div>

          <span class="lang-tag mono">{{ detectedLang.toUpperCase() }}</span>
          <div class="spacer"></div>

          <button
            v-if="bodyMode === 'pretty'"
            class="btn-ghost btn-sm"
            title="Toggle Word Wrap"
            @click="wordWrap = wordWrap === 'on' ? 'off' : 'on'"
          >
            <WrapText :size="13" /> Wrap: {{ wordWrap === "on" ? "On" : "Off" }}
          </button>
          <button class="btn-ghost btn-sm" @click="copyResponseBody">
            <Copy :size="13" /> Copy
          </button>
        </div>

        <div v-if="bodyMode === 'pretty'" class="editor-fill">
          <MonacoEditor
            :model-value="formattedBody"
            :language="detectedLang"
            :read-only="true"
            :theme="ui.settings.theme"
            :word-wrap="wordWrap"
          />
        </div>

        <pre v-else-if="bodyMode === 'raw'" class="raw-pre mono">{{ resp.body }}</pre>

        <div v-else class="preview-box">
          <img
            v-if="isImagePreview"
            :src="`data:${resp.contentType};base64,${resp.body}`"
            alt="Response image preview"
            class="preview-img"
          />
          <iframe
            v-else-if="isHtmlPreview"
            class="preview-iframe"
            sandbox=""
            :srcdoc="resp.body"
          ></iframe>
          <pre v-else class="raw-pre mono">{{ formattedBody }}</pre>
        </div>
      </div>

      <!-- Headers Tab -->
      <div v-else-if="activeTab === 'headers'" class="table-panel">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width: 34%">Header</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="resp.headers.length === 0">
              <td colspan="2" class="empty-cell">No response headers.</td>
            </tr>
            <tr v-for="(h, idx) in resp.headers" :key="idx">
              <td class="mono key-col">{{ h.key }}</td>
              <td class="mono val-col">{{ h.value }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Cookies Tab -->
      <div v-else-if="activeTab === 'cookies'" class="table-panel">
        <table class="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Value</th>
              <th>Domain</th>
              <th>Path</th>
              <th>Expires</th>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="resp.cookies.length === 0">
              <td colspan="6" class="empty-cell">No cookies returned in Set-Cookie headers.</td>
            </tr>
            <tr v-for="(c, idx) in resp.cookies" :key="idx">
              <td class="mono key-col">{{ c.name }}</td>
              <td class="mono val-col">{{ c.value }}</td>
              <td class="mono">{{ c.domain || "-" }}</td>
              <td class="mono">{{ c.path }}</td>
              <td class="mono">{{ c.expires || "Session" }}</td>
              <td class="mono">
                {{
                  [
                    c.secure ? "Secure" : null,
                    c.httpOnly ? "HttpOnly" : null,
                    c.sameSite ? `SameSite=${c.sameSite}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ") || "-"
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Test Results Tab -->
      <div v-else-if="activeTab === 'tests'" class="table-panel">
        <div v-if="testResults.length === 0" class="empty-cell">
          No tests executed. Add <code>pm.test(...)</code> assertions in the <strong>Scripts</strong> tab.
        </div>
        <table v-else class="data-table">
          <thead>
            <tr>
              <th style="width: 90px">Status</th>
              <th>Test Name</th>
              <th>Error Message</th>
              <th style="width: 90px">Time</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in testResults" :key="t.id">
              <td>
                <span
                  class="status-badge"
                  :class="
                    t.status === 'passed'
                      ? 'status-2xx'
                      : t.status === 'failed'
                        ? 'status-5xx'
                        : 'status-3xx'
                  "
                >
                  {{ t.status.toUpperCase() }}
                </span>
              </td>
              <td>{{ t.testName }}</td>
              <td class="mono error-msg-cell">{{ t.errorMessage || "-" }}</td>
              <td class="mono">{{ t.executionTimeMs }} ms</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Console Logs Tab -->
      <div v-else-if="activeTab === 'console'" class="table-panel">
        <div v-if="scriptLogs.length === 0" class="empty-cell">
          No console logs from pre-request or post-response scripts.
        </div>
        <div v-else class="console-list">
          <div v-for="(log, idx) in scriptLogs" :key="idx" class="console-row" :class="`log-${log.level}`">
            <span class="log-level mono">{{ log.level.toUpperCase() }}</span>
            <span class="log-msg mono">{{ log.message }}</span>
          </div>
        </div>
      </div>

      <!-- Timeline Tab -->
      <div v-else-if="activeTab === 'timeline'" class="timeline-panel">
        <div class="timeline-meta">
          <div><strong>Timestamp:</strong> {{ formatTimestamp(resp.timestamp) }}</div>
          <div><strong>Final URL:</strong> <span class="mono">{{ resp.finalUrl }}</span></div>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th>Phase</th>
              <th>Duration</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>DNS Lookup</td>
              <td class="mono muted">
                {{ resp.timeline.dnsLookupMs !== null ? formatDuration(resp.timeline.dnsLookupMs) : "Unavailable" }}
              </td>
              <td class="muted">Not exposed by HTTP client transport</td>
            </tr>
            <tr>
              <td>TCP Connection</td>
              <td class="mono muted">
                {{ resp.timeline.tcpConnectMs !== null ? formatDuration(resp.timeline.tcpConnectMs) : "Unavailable" }}
              </td>
              <td class="muted">Not exposed by HTTP client transport</td>
            </tr>
            <tr>
              <td>TLS Handshake</td>
              <td class="mono muted">
                {{ resp.timeline.tlsHandshakeMs !== null ? formatDuration(resp.timeline.tlsHandshakeMs) : "Unavailable" }}
              </td>
              <td class="muted">Not exposed by HTTP client transport</td>
            </tr>
            <tr>
              <td>Waiting (TTFB)</td>
              <td class="mono">{{ formatDuration(resp.timeline.waitingMs) }}</td>
              <td>Measured from request dispatch to response headers</td>
            </tr>
            <tr>
              <td>Content Download</td>
              <td class="mono">{{ formatDuration(resp.timeline.contentDownloadMs) }}</td>
              <td>Measured while streaming response body</td>
            </tr>
            <tr class="total-row">
              <td><strong>Total</strong></td>
              <td class="mono"><strong>{{ formatDuration(resp.timeline.totalMs) }}</strong></td>
              <td>End-to-end execution duration</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.response-inspector {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--color-bg);
  overflow: hidden;
}

.center-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  color: var(--color-text-muted);
}

.primary-icon {
  color: var(--color-primary);
}

.muted-icon {
  opacity: 0.45;
}

.error-state {
  color: var(--color-error);
}

.error-state h4 {
  margin: 0;
}

.error-text {
  max-width: 600px;
  padding: 10px 14px;
  border-radius: 6px;
  background: rgba(220, 85, 85, 0.1);
  border: 1px solid rgba(220, 85, 85, 0.35);
  color: var(--color-text);
  word-break: break-word;
}

.spin {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.response-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  flex-wrap: wrap;
  gap: 8px;
}

.resp-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
}

.resp-tab {
  padding: 8px 10px;
  border-radius: 0;
  border-bottom: 2px solid transparent;
  color: var(--color-text-muted);
  font-size: 12.5px;
  font-weight: 500;
}

.resp-tab:hover {
  color: var(--color-text);
}

.resp-tab.active {
  color: var(--color-text);
  border-bottom-color: var(--color-primary);
}

.count-pill {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-surface-elevated);
  color: var(--color-text-muted);
}

.resp-metrics {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 0;
}

.metric {
  font-size: 12px;
  color: var(--color-text-muted);
}

.truncated-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: rgba(217, 154, 50, 0.14);
  color: var(--color-warning);
  border-bottom: 1px solid var(--color-warning);
  font-size: 12px;
}

.resp-body-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.body-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--color-border);
}

.segmented {
  display: inline-flex;
  background: var(--color-surface-elevated);
  padding: 3px;
  border-radius: 10px;
  border: 1px solid var(--color-border);
}

.seg-btn {
  padding: 3px 11px;
  font-size: 12px;
  color: var(--color-text-muted);
  border-radius: 8px;
}

.seg-btn.active {
  background: var(--color-surface);
  color: var(--color-text);
  font-weight: 600;
}

.lang-tag {
  font-size: 11px;
  color: var(--color-text-subtle);
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
}

.spacer {
  flex: 1;
}

.editor-fill {
  flex: 1;
  min-height: 0;
}

.raw-pre {
  flex: 1;
  margin: 0;
  padding: 12px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
}

.preview-box {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: auto;
  background: var(--color-surface);
}

.preview-iframe {
  width: 100%;
  height: 100%;
  border: none;
  background: #ffffff;
}

.preview-img {
  max-width: 100%;
  max-height: 100%;
  margin: auto;
  object-fit: contain;
}

.table-panel,
.timeline-panel {
  flex: 1;
  overflow: auto;
  padding: 10px 12px;
}

.timeline-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  border: 1px solid var(--color-border);
}

.data-table th {
  text-align: left;
  padding: 7px 10px;
  font-size: 11.5px;
  background: var(--color-surface-elevated);
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-muted);
}

.data-table td {
  padding: 6px 10px;
  border-bottom: 1px solid var(--color-border);
  vertical-align: top;
  word-break: break-word;
}

.key-col {
  font-weight: 600;
  color: var(--color-primary);
}

.muted {
  color: var(--color-text-subtle);
}

.total-row td {
  background: var(--color-surface);
}

.empty-cell {
  text-align: center;
  padding: 20px !important;
  color: var(--color-text-subtle);
}

.pill-pass {
  background: rgba(34, 160, 107, 0.2);
  color: var(--color-success);
}

.pill-fail {
  background: rgba(220, 85, 85, 0.2);
  color: var(--color-error);
}

.error-msg-cell {
  color: var(--color-error);
  font-size: 12px;
}

.console-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.console-row {
  display: flex;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 4px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  font-size: 12px;
}

.log-level {
  font-weight: 700;
  min-width: 48px;
}

.log-error .log-level { color: var(--color-error); }
.log-warn .log-level { color: var(--color-warning); }
.log-info .log-level { color: var(--color-primary); }
.log-log .log-level { color: var(--color-text-muted); }

.log-msg {
  flex: 1;
  word-break: break-word;
}
</style>
