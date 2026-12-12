import type {
  ConsoleLogEntry,
  HttpMethod,
  HttpRequestPayload,
  HttpResponsePayload,
  TestResultItem,
} from "@/types/api";
import { createId } from "@/utils/http";

export interface ScriptExecutionContext {
  phase: "prerequest" | "test";
  script: string;
  request: HttpRequestPayload;
  response?: HttpResponsePayload | null;
  environment: Record<string, string>;
  collectionVariables: Record<string, string>;
  globals: Record<string, string>;
  localVariables: Record<string, string>;
  dataVariables?: Record<string, string>;
  timeoutMs?: number;
  sendRequestHandler?: (req: SendRequestInput) => Promise<HttpResponsePayload>;
}

export interface SendRequestInput {
  url: string;
  method?: string;
  header?: Record<string, string> | Array<{ key: string; value: string }>;
  body?: { mode?: string; raw?: string };
}

export interface ScriptExecutionOutput {
  ok: boolean;
  error: string | null;
  testResults: TestResultItem[];
  logs: ConsoleLogEntry[];
  environment: Record<string, string>;
  collectionVariables: Record<string, string>;
  globals: Record<string, string>;
  localVariables: Record<string, string>;
  requestPatch: {
    url?: string;
    method?: HttpMethod;
    headers?: Array<{ key: string; value: string; enabled: boolean }>;
  };
}

/**
 * Self-contained runtime source that can execute inside a sandboxed Web Worker
 * OR in-process fallback (for Vitest/Node without Web Workers).
 */
const SANDBOX_RUNTIME_SOURCE = `
function buildPmRuntime(state, sendRequestBridge) {
  const testResults = [];
  const logs = [];
  const pendingPromises = [];

  function recordLog(level, args) {
    const msg = args.map(a => {
      if (typeof a === "string") return a;
      try { return JSON.stringify(a); } catch { return String(a); }
    }).join(" ");
    logs.push({ level, message: msg, timestamp: new Date().toISOString() });
  }

  const sandboxConsole = {
    log: (...a) => recordLog("log", a),
    info: (...a) => recordLog("info", a),
    warn: (...a) => recordLog("warn", a),
    error: (...a) => recordLog("error", a),
  };

  function makeScopeAccessor(storeObj) {
    return {
      get: (k) => (Object.prototype.hasOwnProperty.call(storeObj, k) ? storeObj[k] : undefined),
      set: (k, v) => { storeObj[String(k)] = v === undefined || v === null ? "" : String(v); },
      unset: (k) => { delete storeObj[String(k)]; },
      has: (k) => Object.prototype.hasOwnProperty.call(storeObj, k),
      clear: () => { for (const k of Object.keys(storeObj)) delete storeObj[k]; },
      toObject: () => ({ ...storeObj }),
    };
  }

  const envAccessor = makeScopeAccessor(state.environment);
  const colAccessor = makeScopeAccessor(state.collectionVariables);
  const globAccessor = makeScopeAccessor(state.globals);
  const localAccessor = makeScopeAccessor(state.localVariables);
  const dataObj = state.dataVariables || {};

  const variablesAccessor = {
    get: (k) => {
      if (Object.prototype.hasOwnProperty.call(state.localVariables, k)) return state.localVariables[k];
      if (Object.prototype.hasOwnProperty.call(dataObj, k)) return dataObj[k];
      if (Object.prototype.hasOwnProperty.call(state.environment, k)) return state.environment[k];
      if (Object.prototype.hasOwnProperty.call(state.collectionVariables, k)) return state.collectionVariables[k];
      if (Object.prototype.hasOwnProperty.call(state.globals, k)) return state.globals[k];
      return undefined;
    },
    set: (k, v) => localAccessor.set(k, v),
    has: (k) => variablesAccessor.get(k) !== undefined,
    toObject: () => ({
      ...state.globals,
      ...state.collectionVariables,
      ...state.environment,
      ...dataObj,
      ...state.localVariables,
    }),
  };

  function deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (typeof a !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
    }
    return true;
  }

  function formatVal(v) {
    try { return JSON.stringify(v); } catch { return String(v); }
  }

  function createExpect(actual, negate = false, deep = false) {
    function assert(cond, msg, negMsg) {
      const ok = negate ? !cond : cond;
      if (!ok) {
        throw new Error(negate ? (negMsg || "Expected condition not to pass") : msg);
      }
    }

    const api = {
      get to() { return api; },
      get be() { return api; },
      get been() { return api; },
      get is() { return api; },
      get that() { return api; },
      get which() { return api; },
      get and() { return api; },
      get has() { return api; },
      get have() { return api; },
      get with() { return api; },
      get at() { return api; },
      get of() { return api; },
      get same() { return api; },
      get not() { return createExpect(actual, !negate, deep); },
      get deep() { return createExpect(actual, negate, true); },
      equal(expected) {
        const match = deep ? deepEqual(actual, expected) : actual === expected;
        assert(match, "Expected " + formatVal(actual) + " to equal " + formatVal(expected),
          "Expected " + formatVal(actual) + " not to equal " + formatVal(expected));
        return api;
      },
      equals(expected) { return api.equal(expected); },
      eql(expected) {
        assert(deepEqual(actual, expected),
          "Expected " + formatVal(actual) + " to deeply equal " + formatVal(expected),
          "Expected " + formatVal(actual) + " not to deeply equal " + formatVal(expected));
        return api;
      },
      a(typeName) {
        const t = String(typeName).toLowerCase();
        let actualType = actual === null ? "null" : Array.isArray(actual) ? "array" : typeof actual;
        assert(actualType === t, "Expected " + formatVal(actual) + " to be a " + t + " (got " + actualType + ")",
          "Expected " + formatVal(actual) + " not to be a " + t);
        return api;
      },
      an(typeName) { return api.a(typeName); },
      include(item) {
        let found = false;
        if (typeof actual === "string") found = actual.includes(String(item));
        else if (Array.isArray(actual)) found = actual.some(x => deepEqual(x, item));
        else if (actual && typeof actual === "object" && item && typeof item === "object") {
          found = Object.keys(item).every(k => deepEqual(actual[k], item[k]));
        }
        assert(found, "Expected " + formatVal(actual) + " to include " + formatVal(item),
          "Expected " + formatVal(actual) + " not to include " + formatVal(item));
        return api;
      },
      contain(item) { return api.include(item); },
      property(prop, val) {
        const hasProp = actual !== null && actual !== undefined && Object.prototype.hasOwnProperty.call(Object(actual), prop);
        if (arguments.length === 1) {
          assert(hasProp, "Expected object to have property '" + prop + "'",
            "Expected object not to have property '" + prop + "'");
        } else {
          const propMatch = hasProp && (deep ? deepEqual(actual[prop], val) : actual[prop] === val);
          assert(propMatch, "Expected property '" + prop + "' to equal " + formatVal(val),
            "Expected property '" + prop + "' not to equal " + formatVal(val));
        }
        return api;
      },
      lengthOf(len) {
        const actualLen = actual && actual.length !== undefined ? actual.length : (actual && typeof actual === "object" ? Object.keys(actual).length : -1);
        assert(actualLen === len, "Expected length " + actualLen + " to equal " + len,
          "Expected length not to equal " + len);
        return api;
      },
      length(len) { return api.lengthOf(len); },
      above(n) {
        assert(Number(actual) > n, "Expected " + actual + " to be above " + n, "Expected " + actual + " not to be above " + n);
        return api;
      },
      below(n) {
        assert(Number(actual) < n, "Expected " + actual + " to be below " + n, "Expected " + actual + " not to be below " + n);
        return api;
      },
      least(n) {
        assert(Number(actual) >= n, "Expected " + actual + " to be at least " + n, "Expected " + actual + " not to be at least " + n);
        return api;
      },
      most(n) {
        assert(Number(actual) <= n, "Expected " + actual + " to be at most " + n, "Expected " + actual + " not to be at most " + n);
        return api;
      },
      match(regex) {
        assert(regex.test(String(actual)), "Expected " + formatVal(actual) + " to match " + regex,
          "Expected " + formatVal(actual) + " not to match " + regex);
        return api;
      },
      get true() {
        assert(actual === true, "Expected " + formatVal(actual) + " to be true", "Expected value not to be true");
        return api;
      },
      get false() {
        assert(actual === false, "Expected " + formatVal(actual) + " to be false", "Expected value not to be false");
        return api;
      },
      get null() {
        assert(actual === null, "Expected " + formatVal(actual) + " to be null", "Expected value not to be null");
        return api;
      },
      get undefined() {
        assert(actual === undefined, "Expected " + formatVal(actual) + " to be undefined", "Expected value not to be undefined");
        return api;
      },
      get exist() {
        assert(actual !== null && actual !== undefined, "Expected value to exist", "Expected value not to exist");
        return api;
      },
      get empty() {
        const isEmpty = actual === "" || (Array.isArray(actual) && actual.length === 0) ||
          (actual && typeof actual === "object" && Object.keys(actual).length === 0);
        assert(isEmpty, "Expected " + formatVal(actual) + " to be empty", "Expected " + formatVal(actual) + " not to be empty");
        return api;
      },
    };
    return api;
  }

  const reqHeadersList = (state.request.headers || []).map(h => ({ ...h }));
  const requestObj = {
    url: state.request.url,
    method: state.request.method,
    headers: {
      add(header) {
        if (header && header.key) {
          reqHeadersList.push({ key: String(header.key), value: String(header.value ?? ""), enabled: true });
        }
      },
      upsert(header) {
        if (!header || !header.key) return;
        const idx = reqHeadersList.findIndex(h => h.key.toLowerCase() === String(header.key).toLowerCase());
        if (idx >= 0) reqHeadersList[idx].value = String(header.value ?? "");
        else reqHeadersList.push({ key: String(header.key), value: String(header.value ?? ""), enabled: true });
      },
      remove(key) {
        for (let i = reqHeadersList.length - 1; i >= 0; i--) {
          if (reqHeadersList[i].key.toLowerCase() === String(key).toLowerCase()) reqHeadersList.splice(i, 1);
        }
      },
      get(key) {
        return reqHeadersList.find(h => h.enabled && h.key.toLowerCase() === String(key).toLowerCase())?.value;
      },
      all() { return reqHeadersList; },
    },
    body: state.request.body,
  };

  let responseObj = undefined;
  if (state.response) {
    const resp = state.response;
    const headerMap = new Map();
    for (const h of (resp.headers || [])) {
      headerMap.set(String(h.key).toLowerCase(), h.value);
    }
    const respExpect = {
      status(expected) {
        if (typeof expected === "number") {
          if (resp.status !== expected) throw new Error("Expected status " + expected + " but got " + resp.status);
        } else {
          if (String(resp.statusText).toLowerCase() !== String(expected).toLowerCase()) {
            throw new Error("Expected status '" + expected + "' but got '" + resp.statusText + "'");
          }
        }
      },
      header(name, expectedVal) {
        const actualVal = headerMap.get(String(name).toLowerCase());
        if (actualVal === undefined) throw new Error("Expected header '" + name + "' to be present");
        if (expectedVal !== undefined && actualVal !== String(expectedVal)) {
          throw new Error("Expected header '" + name + "' to equal '" + expectedVal + "' but got '" + actualVal + "'");
        }
      },
      get ok() {
        if (resp.status < 200 || resp.status >= 300) {
          throw new Error("Expected 2xx status but got " + resp.status);
        }
      },
      get json() {
        try { JSON.parse(resp.body); } catch {
          throw new Error("Expected response body to be valid JSON");
        }
      },
    };

    responseObj = {
      code: resp.status,
      status: resp.statusText,
      responseTime: resp.timeline ? resp.timeline.totalMs : 0,
      responseSize: resp.sizeBytes || 0,
      text: () => resp.body,
      json: () => JSON.parse(resp.body),
      headers: {
        get: (k) => headerMap.get(String(k).toLowerCase()),
        has: (k) => headerMap.has(String(k).toLowerCase()),
        all: () => resp.headers || [],
      },
      to: {
        have: respExpect,
        be: respExpect,
      },
    };
  }

  function pmTest(name, fn) {
    const start = Date.now();
    try {
      const res = fn();
      if (res && typeof res.then === "function") {
        pendingPromises.push(
          res.then(
            () => testResults.push({ id: String(testResults.length + 1), testName: String(name), status: "passed", errorMessage: "", executionTimeMs: Date.now() - start }),
            (err) => testResults.push({ id: String(testResults.length + 1), testName: String(name), status: "failed", errorMessage: err && err.message ? err.message : String(err), executionTimeMs: Date.now() - start })
          )
        );
      } else {
        testResults.push({ id: String(testResults.length + 1), testName: String(name), status: "passed", errorMessage: "", executionTimeMs: Date.now() - start });
      }
    } catch (err) {
      testResults.push({
        id: String(testResults.length + 1),
        testName: String(name),
        status: "failed",
        errorMessage: err && err.message ? err.message : String(err),
        executionTimeMs: Date.now() - start,
      });
    }
  }
  pmTest.skip = function(name) {
    testResults.push({ id: String(testResults.length + 1), testName: String(name), status: "skipped", errorMessage: "", executionTimeMs: 0 });
  };

  let sendCount = 0;
  function pmSendRequest(req, cb) {
    sendCount++;
    if (sendCount > 5) {
      const err = new Error("pm.sendRequest limit exceeded (max 5 per script)");
      if (typeof cb === "function") cb(err, null);
      return Promise.reject(err);
    }
    const p = sendRequestBridge(req).then(
      (resp) => {
        const wrapped = {
          code: resp.status,
          status: resp.statusText,
          responseTime: resp.timeline ? resp.timeline.totalMs : 0,
          text: () => resp.body,
          json: () => JSON.parse(resp.body),
        };
        if (typeof cb === "function") cb(null, wrapped);
        return wrapped;
      },
      (err) => {
        if (typeof cb === "function") cb(err, null);
        throw err;
      }
    );
    pendingPromises.push(p.catch(() => {}));
    return p;
  }

  const pm = {
    environment: envAccessor,
    collectionVariables: colAccessor,
    globals: globAccessor,
    variables: variablesAccessor,
    request: requestObj,
    response: responseObj,
    test: pmTest,
    expect: (val) => createExpect(val),
    sendRequest: pmSendRequest,
  };

  return {
    pm,
    console: sandboxConsole,
    async finalize() {
      await Promise.allSettled(pendingPromises);
      return {
        testResults,
        logs,
        environment: state.environment,
        collectionVariables: state.collectionVariables,
        globals: state.globals,
        localVariables: state.localVariables,
        requestPatch: {
          url: requestObj.url !== state.request.url ? requestObj.url : undefined,
          method: requestObj.method !== state.request.method ? requestObj.method : undefined,
          headers: reqHeadersList,
        },
      };
    },
  };
}
`;

/**
 * Executes a pre-request or post-response script in an isolated runtime with timeout protection.
 */
export async function executeScript(ctx: ScriptExecutionContext): Promise<ScriptExecutionOutput> {
  const emptyOutput: ScriptExecutionOutput = {
    ok: true,
    error: null,
    testResults: [],
    logs: [],
    environment: { ...ctx.environment },
    collectionVariables: { ...ctx.collectionVariables },
    globals: { ...ctx.globals },
    localVariables: { ...ctx.localVariables },
    requestPatch: {},
  };

  if (!ctx.script || !ctx.script.trim()) {
    return emptyOutput;
  }

  const timeoutMs = ctx.timeoutMs ?? 3000;

  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL.createObjectURL === "function") {
    return runInWebWorker(ctx, timeoutMs);
  }

  return runInLockedFunction(ctx, timeoutMs);
}

async function runInWebWorker(
  ctx: ScriptExecutionContext,
  timeoutMs: number
): Promise<ScriptExecutionOutput> {
  const workerScript = `
    ${SANDBOX_RUNTIME_SOURCE}
    const pendingSendRequests = new Map();
    let reqSeq = 0;

    self.onmessage = async function(ev) {
      const msg = ev.data;
      if (msg.type === "sendRequestResponse") {
        const entry = pendingSendRequests.get(msg.id);
        if (entry) {
          pendingSendRequests.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error));
          else entry.resolve(msg.response);
        }
        return;
      }

      if (msg.type === "run") {
        const state = msg.state;
        const sendBridge = (req) => new Promise((resolve, reject) => {
          const id = ++reqSeq;
          pendingSendRequests.set(id, { resolve, reject });
          self.postMessage({ type: "sendRequest", id, req });
        });

        const runtime = buildPmRuntime(state, sendBridge);
        try {
          const AsyncFn = Object.getPrototypeOf(async function(){}).constructor;
          const fn = new AsyncFn(
            "pm", "console", "window", "document", "localStorage", "sessionStorage",
            "fetch", "XMLHttpRequest", "WebSocket", "eval", "Function",
            msg.script
          );
          await fn(
            runtime.pm, runtime.console,
            undefined, undefined, undefined, undefined,
            undefined, undefined, undefined, undefined, undefined
          );
          const result = await runtime.finalize();
          self.postMessage({ type: "done", ok: true, error: null, result });
        } catch (err) {
          const result = await runtime.finalize();
          self.postMessage({
            type: "done",
            ok: false,
            error: err && err.message ? err.message : String(err),
            result,
          });
        }
      }
    };
  `;

  const blob = new Blob([workerScript], { type: "application/javascript" });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl);

  return new Promise<ScriptExecutionOutput>((resolve) => {
    let settled = false;
    const cleanup = () => {
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: false,
        error: `Script timed out after ${timeoutMs} ms`,
        testResults: [],
        logs: [
          {
            level: "error",
            message: `Script execution aborted: exceeded ${timeoutMs} ms timeout.`,
            timestamp: new Date().toISOString(),
          },
        ],
        environment: { ...ctx.environment },
        collectionVariables: { ...ctx.collectionVariables },
        globals: { ...ctx.globals },
        localVariables: { ...ctx.localVariables },
        requestPatch: {},
      });
    }, timeoutMs);

    worker.onmessage = async (ev) => {
      const msg = ev.data;
      if (msg.type === "sendRequest") {
        if (!ctx.sendRequestHandler) {
          worker.postMessage({
            type: "sendRequestResponse",
            id: msg.id,
            error: "pm.sendRequest handler is not available",
          });
          return;
        }
        try {
          const response = await ctx.sendRequestHandler(msg.req);
          worker.postMessage({ type: "sendRequestResponse", id: msg.id, response });
        } catch (err) {
          worker.postMessage({
            type: "sendRequestResponse",
            id: msg.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }

      if (msg.type === "done" && !settled) {
        settled = true;
        clearTimeout(timer);
        cleanup();
        const r = msg.result;
        resolve({
          ok: msg.ok,
          error: msg.error,
          testResults: (r.testResults ?? []).map((t: TestResultItem) => ({
            ...t,
            id: createId(),
          })),
          logs: r.logs ?? [],
          environment: r.environment ?? ctx.environment,
          collectionVariables: r.collectionVariables ?? ctx.collectionVariables,
          globals: r.globals ?? ctx.globals,
          localVariables: r.localVariables ?? ctx.localVariables,
          requestPatch: r.requestPatch ?? {},
        });
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({
        ok: false,
        error: err.message || "Script worker error",
        testResults: [],
        logs: [],
        environment: { ...ctx.environment },
        collectionVariables: { ...ctx.collectionVariables },
        globals: { ...ctx.globals },
        localVariables: { ...ctx.localVariables },
        requestPatch: {},
      });
    };

    worker.postMessage({
      type: "run",
      script: ctx.script,
      state: {
        request: {
          url: ctx.request.url,
          method: ctx.request.method,
          headers: ctx.request.headers,
          body: ctx.request.body,
        },
        response: ctx.response ?? null,
        environment: { ...ctx.environment },
        collectionVariables: { ...ctx.collectionVariables },
        globals: { ...ctx.globals },
        localVariables: { ...ctx.localVariables },
        dataVariables: ctx.dataVariables ?? {},
      },
    });
  });
}

async function runInLockedFunction(
  ctx: ScriptExecutionContext,
  timeoutMs: number
): Promise<ScriptExecutionOutput> {
  const state = {
    request: {
      url: ctx.request.url,
      method: ctx.request.method,
      headers: ctx.request.headers,
      body: ctx.request.body,
    },
    response: ctx.response ?? null,
    environment: { ...ctx.environment },
    collectionVariables: { ...ctx.collectionVariables },
    globals: { ...ctx.globals },
    localVariables: { ...ctx.localVariables },
    dataVariables: ctx.dataVariables ?? {},
  };

  const sendBridge = (req: SendRequestInput) => {
    if (!ctx.sendRequestHandler) {
      return Promise.reject(new Error("pm.sendRequest handler is not available"));
    }
    return ctx.sendRequestHandler(req);
  };

  const factory = new Function(
    "state",
    "sendRequestBridge",
    `${SANDBOX_RUNTIME_SOURCE} return buildPmRuntime(state, sendRequestBridge);`
  );
  const runtime = factory(state, sendBridge);

  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  const userFn = new AsyncFn(
    "pm",
    "console",
    "window",
    "document",
    "localStorage",
    "sessionStorage",
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "eval",
    "Function",
    ctx.script
  );

  let ok = true;
  let error: string | null = null;
  try {
    await Promise.race([
      userFn(
        runtime.pm,
        runtime.console,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
      ),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Script timed out after ${timeoutMs} ms`)), timeoutMs)
      ),
    ]);
  } catch (err) {
    ok = false;
    error = err instanceof Error ? err.message : String(err);
  }

  const finalized = await runtime.finalize();
  return {
    ok,
    error,
    testResults: (finalized.testResults ?? []).map((t: TestResultItem) => ({
      ...t,
      id: createId(),
    })),
    logs: finalized.logs ?? [],
    environment: finalized.environment,
    collectionVariables: finalized.collectionVariables,
    globals: finalized.globals,
    localVariables: finalized.localVariables,
    requestPatch: finalized.requestPatch ?? {},
  };
}
