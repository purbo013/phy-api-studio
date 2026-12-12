import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import { createPinia, setActivePinia } from "pinia";
import { useWorkspaceStore } from "@/app/stores/workspaceStore";
import { useRequestStore } from "@/app/stores/requestStore";
import { executeScript } from "@/utils/scriptEngine";
import { exportPostmanCollectionV21, parsePostmanCollection } from "@/utils/postmanCodec";
import { exportCollectionToOpenApi3, parseOpenApiSpec } from "@/utils/openApiCodec";
import { createId } from "@/utils/http";

let server: http.Server;
let baseUrl = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/api/ping" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "api-studio-e2e" }));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false }));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("E2E 10-Step API Studio Workflow", () => {
  it("completes workspace -> collection -> request -> env -> send -> test -> export -> import", async () => {
    localStorage.clear();
    setActivePinia(createPinia());

    const wsStore = useWorkspaceStore();
    const reqStore = useRequestStore();

    // 1. Create workspace
    await wsStore.initialize();
    const ws = await wsStore.createWorkspace("E2E Workspace", "Automated E2E");
    expect(ws.name).toBe("E2E Workspace");

    // 2. Create collection
    const col = await wsStore.createCollection("Core Endpoints");
    expect(col).not.toBeNull();
    if (!col) return;

    // 3. Create & save request
    reqStore.addTab({
      collectionId: col.id,
      name: "Ping Service",
      method: "GET",
      url: "{{base_url}}/api/ping",
      scripts: {
        preRequest: "",
        postResponse: `
          pm.test("Status is 200", function () { pm.response.to.have.status(200); });
          pm.test("Service is api-studio-e2e", function () {
            pm.expect(pm.response.json().service).to.equal("api-studio-e2e");
          });
        `,
      },
    });
    const saved = await reqStore.saveActiveRequest();
    expect(saved?.id).toBeTruthy();

    // 4. Configure environment
    const env = await wsStore.createEnvironment("Local E2E");
    expect(env).not.toBeNull();
    if (!env) return;
    await wsStore.saveEnvironmentVariables(env.id, [
      {
        id: createId(),
        scopeType: "environment",
        scopeId: env.id,
        key: "base_url",
        initialValue: baseUrl,
        currentValue: baseUrl,
        isSecret: false,
        enabled: true,
      },
    ]);

    // 5. Send request & 6. Inspect response & 7. Execute test assertions
    await reqStore.sendActiveRequest();
    expect(reqStore.activeTab.error).toBeNull();
    expect(reqStore.activeTab.response?.status).toBe(200);
    expect(reqStore.activeTab.testResults).toHaveLength(2);
    expect(reqStore.activeTab.testResults.every((t) => t.status === "passed")).toBe(true);

    // 8. Simulate runner script execution check
    const scriptCheck = await executeScript({
      phase: "test",
      script: reqStore.activeTab.scripts.postResponse,
      request: {
        requestId: "e2e",
        workspaceId: ws.id,
        name: "Ping Service",
        method: "GET",
        url: `${baseUrl}/api/ping`,
        params: [],
        pathParams: [],
        headers: [],
        auth: { type: "none" },
        body: { mode: "none" },
      },
      response: reqStore.activeTab.response,
      environment: { base_url: baseUrl },
      collectionVariables: {},
      globals: {},
      localVariables: {},
    });
    expect(scriptCheck.testResults.filter((t) => t.status === "passed")).toHaveLength(2);

    // 9. Export collection (Postman v2.1 & OpenAPI 3.0)
    const postmanJson = exportPostmanCollectionV21(col, wsStore.collections, wsStore.savedRequests, []);
    const openApiJson = exportCollectionToOpenApi3(col, wsStore.collections, wsStore.savedRequests);

    // 10. Import collection back & verify parity
    const reimportedPostman = parsePostmanCollection(postmanJson);
    expect(reimportedPostman.ok).toBe(true);
    if (reimportedPostman.ok) {
      expect(reimportedPostman.requestCount).toBe(1);
      await wsStore.importPostmanCollectionTree(reimportedPostman);
    }

    const reimportedOpenApi = parseOpenApiSpec(openApiJson);
    expect(reimportedOpenApi.ok).toBe(true);
    if (reimportedOpenApi.ok) {
      expect(reimportedOpenApi.requestCount).toBe(1);
    }
  });
});
