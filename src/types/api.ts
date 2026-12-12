export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS"
  | "TRACE";

export const HTTP_METHODS: HttpMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "TRACE",
];

export interface KeyValueItem {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description: string;
}

export interface FormDataItem {
  id: string;
  key: string;
  value: string;
  fieldType: "text" | "file";
  enabled: boolean;
  contentType: string;
}

export interface OAuth2Config {
  grantType: "authorization_code" | "authorization_code_pkce" | "client_credentials" | "refresh_token";
  authUrl: string;
  tokenUrl: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  accessToken: string;
  refreshToken: string;
  tokenType: string;
}

export type AuthConfig =
  | { type: "none" }
  | { type: "basic"; username: string; password: string }
  | { type: "bearer"; token: string; prefix: string }
  | { type: "jwt"; token: string; prefix: string }
  | { type: "apiKey"; key: string; value: string; addTo: "header" | "query" }
  | ({ type: "oauth2" } & OAuth2Config);

export type RawLanguage = "json" | "xml" | "html" | "text" | "javascript";

export type BodyConfig =
  | { mode: "none" }
  | { mode: "raw"; content: string; language: RawLanguage }
  | { mode: "urlencoded"; items: KeyValueItem[] }
  | { mode: "formdata"; items: FormDataItem[] }
  | { mode: "binary"; filePath: string };

export interface Workspace {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface Collection {
  id: string;
  workspaceId: string;
  parentId: string | null;
  name: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedRequest {
  id: string;
  workspaceId: string;
  collectionId: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  headersJson: string;
  paramsJson: string;
  bodyJson: string;
  authJson: string;
  scriptsJson: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaveRequestInput {
  id?: string | null;
  workspaceId: string;
  collectionId?: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  headersJson: string;
  paramsJson: string;
  bodyJson: string;
  authJson: string;
  scriptsJson?: string;
  description?: string;
}

export interface HttpRequestPayload {
  requestId: string;
  workspaceId: string;
  name: string;
  method: HttpMethod;
  url: string;
  params: KeyValueItem[];
  pathParams: KeyValueItem[];
  headers: KeyValueItem[];
  auth: AuthConfig;
  body: BodyConfig;
  timeoutMs?: number;
  followRedirects?: boolean;
  maxRedirects?: number;
  verifyTls?: boolean;
  maxResponseSizeMb?: number;
  environmentName?: string;
  proxyUrl?: string;
  useSystemProxy?: boolean;
  customCaPath?: string;
  clientCertPath?: string;
  clientKeyPath?: string;
}

export interface ResponseHeader {
  key: string;
  value: string;
}

export interface ResponseCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
}

export interface ResponseTimeline {
  dnsLookupMs: number | null;
  tcpConnectMs: number | null;
  tlsHandshakeMs: number | null;
  waitingMs: number;
  contentDownloadMs: number;
  totalMs: number;
}

export interface HttpResponsePayload {
  requestId: string;
  status: number;
  statusText: string;
  protocol: string;
  headers: ResponseHeader[];
  cookies: ResponseCookie[];
  body: string;
  isBinary: boolean;
  contentType: string;
  sizeBytes: number;
  truncated: boolean;
  timeline: ResponseTimeline;
  timestamp: string;
  finalUrl: string;
}

export interface HistoryEntry {
  id: string;
  workspaceId: string;
  requestName: string;
  method: HttpMethod;
  url: string;
  requestSnapshotJson: string;
  responseSnapshotJson: string;
  statusCode: number;
  durationMs: number;
  responseSizeBytes: number;
  environmentName: string;
  createdAt: string;
}

export interface HistoryQuery {
  workspaceId: string;
  search?: string;
  method?: string;
  statusGroup?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface Environment {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface VariableItem {
  id: string;
  scopeType: "global" | "collection" | "environment" | "local" | "data";
  scopeId: string;
  key: string;
  initialValue: string;
  currentValue: string;
  isSecret: boolean;
  enabled: boolean;
}

export interface HistoryPage {
  items: HistoryEntry[];
  total: number;
}

export interface AppSettings {
  theme: "dark" | "light";
  requestTimeoutMs: number;
  followRedirects: boolean;
  maxRedirects: number;
  verifyTls: boolean;
  maxResponseSizeMb: number;
  historyMaxEntries: number;
  redactHistorySecrets: boolean;
  proxyUrl: string;
  useSystemProxy: boolean;
  customCaPath: string;
  clientCertPath: string;
  clientKeyPath: string;
}

export interface ExecuteRequestResult {
  response: HttpResponsePayload;
  historyEntry: HistoryEntry | null;
}

export interface RequestScripts {
  preRequest: string;
  postResponse: string;
}

export interface TestResultItem {
  id: string;
  testName: string;
  status: "passed" | "failed" | "skipped";
  errorMessage: string;
  executionTimeMs: number;
}

export interface ConsoleLogEntry {
  level: "log" | "info" | "warn" | "error";
  message: string;
  timestamp: string;
}

export interface CollectionRunItemResult {
  index: number;
  iteration: number;
  requestId: string;
  requestName: string;
  method: HttpMethod;
  url: string;
  status: number;
  durationMs: number;
  sizeBytes: number;
  error: string | null;
  testResults: TestResultItem[];
}

export interface CollectionRunSummary {
  totalRequests: number;
  passedRequests: number;
  failedRequests: number;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  skippedTests: number;
  totalDurationMs: number;
  results: CollectionRunItemResult[];
}

export interface RequestTab {
  tabId: string;
  savedRequestId: string | null;
  collectionId: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  params: KeyValueItem[];
  pathParams: KeyValueItem[];
  headers: KeyValueItem[];
  auth: AuthConfig;
  body: BodyConfig;
  scripts: RequestScripts;
  description: string;
  dirty: boolean;
  loading: boolean;
  activeRequestId: string | null;
  error: string | null;
  response: HttpResponsePayload | null;
  testResults: TestResultItem[];
  scriptLogs: ConsoleLogEntry[];
}
