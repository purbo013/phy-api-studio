import { describe, expect, it } from "vitest";
import { executeScript } from "@/utils/scriptEngine";
import type { HttpRequestPayload, HttpResponsePayload } from "@/types/api";

const baseRequest: HttpRequestPayload = {
  requestId: "r1",
  workspaceId: "w1",
  name: "Test Req",
  method: "GET",
  url: "https://api.example.com/users",
  params: [],
  pathParams: [],
  headers: [{ id: "h1", key: "Accept", value: "application/json", enabled: true, description: "" }],
  auth: { type: "none" },
  body: { mode: "none" },
};

const baseResponse: HttpResponsePayload = {
  requestId: "r1",
  status: 200,
  statusText: "OK",
  protocol: "HTTP/1.1",
  headers: [{ key: "Content-Type", value: "application/json" }],
  cookies: [],
  body: JSON.stringify({
    success: true,
    data: { id: 42, name: "Alice", tags: ["admin", "dev"] },
  }),
  isBinary: false,
  contentType: "application/json",
  sizeBytes: 64,
  truncated: false,
  timeline: {
    dnsLookupMs: null,
    tcpConnectMs: null,
    tlsHandshakeMs: null,
    waitingMs: 12,
    contentDownloadMs: 3,
    totalMs: 15,
  },
  timestamp: "2026-12-12T00:00:00Z",
  finalUrl: "https://api.example.com/users",
};

describe("Isolated JS Script Engine (pm.* compatibility)", () => {
  it("runs pre-request scripts to mutate variables and request headers", async () => {
    const out = await executeScript({
      phase: "prerequest",
      script: `
        pm.environment.set("ts", 12345);
        pm.globals.set("global_flag", "yes");
        pm.collectionVariables.set("col_var", "abc");
        pm.request.headers.upsert({ key: "X-Trace", value: "trace-1" });
        console.log("Pre-request done");
      `,
      request: baseRequest,
      environment: {},
      collectionVariables: {},
      globals: {},
      localVariables: {},
    });

    expect(out.ok).toBe(true);
    expect(out.environment.ts).toBe("12345");
    expect(out.globals.global_flag).toBe("yes");
    expect(out.collectionVariables.col_var).toBe("abc");
    expect(out.requestPatch.headers?.some((h) => h.key === "X-Trace" && h.value === "trace-1")).toBe(true);
    expect(out.logs).toHaveLength(1);
    expect(out.logs[0].message).toBe("Pre-request done");
  });

  it("evaluates pm.test, pm.test.skip, pm.response, and pm.expect assertions", async () => {
    const out = await executeScript({
      phase: "test",
      script: `
        pm.test("Status is 200", function () {
          pm.response.to.have.status(200);
          pm.response.to.be.json;
        });

        pm.test("Data structure matches", function () {
          const json = pm.response.json();
          pm.expect(json.success).to.be.true;
          pm.expect(json.data).to.have.property("name", "Alice");
          pm.expect(json.data.tags).to.be.an("array");
          pm.expect(json.data.tags).to.include("admin");
          pm.expect(json.data.id).to.be.above(10);
        });

        pm.test("Intentional failure", function () {
          pm.expect(1).to.equal(2);
        });

        pm.test.skip("Skipped test", function () {});
      `,
      request: baseRequest,
      response: baseResponse,
      environment: {},
      collectionVariables: {},
      globals: {},
      localVariables: {},
    });

    expect(out.ok).toBe(true);
    expect(out.testResults).toHaveLength(4);
    expect(out.testResults[0].status).toBe("passed");
    expect(out.testResults[1].status).toBe("passed");
    expect(out.testResults[2].status).toBe("failed");
    expect(out.testResults[2].errorMessage).toContain("Expected 1 to equal 2");
    expect(out.testResults[3].status).toBe("skipped");
  });

  it("supports pm.sendRequest via sandboxed bridge and blocks window/fetch access", async () => {
    const out = await executeScript({
      phase: "test",
      script: `
        pm.test("Sandbox hides host globals", function () {
          pm.expect(typeof window).to.equal("undefined");
          pm.expect(typeof fetch).to.equal("undefined");
        });

        await pm.sendRequest({ url: "https://api.example.com/auth", method: "GET" }, function (err, res) {
          pm.expect(err).to.be.null;
          pm.environment.set("sub_status", res.code);
        });
      `,
      request: baseRequest,
      response: baseResponse,
      environment: {},
      collectionVariables: {},
      globals: {},
      localVariables: {},
      sendRequestHandler: async () => ({
        ...baseResponse,
        status: 201,
      }),
    });

    expect(out.ok).toBe(true);
    expect(out.testResults[0].status).toBe("passed");
    expect(out.environment.sub_status).toBe("201");
  });
});
