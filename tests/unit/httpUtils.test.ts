import { describe, expect, it } from "vitest";
import {
  buildUrlWithParams,
  createEmptyKv,
  detectResponseLanguage,
  extractPathParamKeys,
  formatBytes,
  formatDuration,
  formatJson,
  generateCurl,
  parseBulkKeyValue,
  parseQueryParamsFromUrl,
  serializeBulkKeyValue,
} from "@/utils/http";

describe("HTTP utility functions", () => {
  it("parses and rebuilds query parameters", () => {
    const parsed = parseQueryParamsFromUrl("https://api.example.com/users?page=2&search=John%20Doe");
    expect(parsed).toHaveLength(2);
    expect(parsed[0].key).toBe("page");
    expect(parsed[0].value).toBe("2");
    expect(parsed[1].key).toBe("search");
    expect(parsed[1].value).toBe("John Doe");

    parsed[0].enabled = false;
    const rebuilt = buildUrlWithParams("https://api.example.com/users?page=2&search=John%20Doe", parsed);
    expect(rebuilt).toBe("https://api.example.com/users?search=John%20Doe");
  });

  it("extracts :param path parameters without matching ports", () => {
    const keys = extractPathParamKeys("http://localhost:8000/api/users/:userId/orders/:order_id?limit=10");
    expect(keys).toEqual(["userId", "order_id"]);
  });

  it("parses and serializes bulk key-value lines", () => {
    const items = parseBulkKeyValue("Accept: application/json\n// X-Debug: true\nAuthorization: Bearer abc");
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ key: "Accept", value: "application/json", enabled: true });
    expect(items[1]).toMatchObject({ key: "X-Debug", value: "true", enabled: false });
    expect(items[2]).toMatchObject({ key: "Authorization", value: "Bearer abc", enabled: true });

    const serialized = serializeBulkKeyValue(items);
    expect(serialized).toContain("// X-Debug: true");
    expect(serialized).toContain("Accept: application/json");
  });

  it("formats valid JSON and reports invalid JSON cleanly", () => {
    const ok = formatJson('{"a":1,"b":[2,3]}');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.formatted).toContain('\n  "a": 1');
    }

    const bad = formatJson('{"a": }');
    expect(bad.ok).toBe(false);
  });

  it("formats bytes and durations", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.00 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.00 MB");
    expect(formatDuration(245)).toBe("245 ms");
    expect(formatDuration(1500)).toBe("1.50 s");
  });

  it("generates cURL with headers, auth, query params, and JSON body", () => {
    const cmd = generateCurl({
      method: "POST",
      url: "https://api.example.com/items",
      params: [createEmptyKv("dryRun", "true", true)],
      headers: [createEmptyKv("Content-Type", "application/json", true)],
      auth: { type: "bearer", token: "my-token", prefix: "Bearer" },
      body: { mode: "raw", content: '{"name":"API Studio"}', language: "json" },
    });

    expect(cmd).toContain("curl -X POST 'https://api.example.com/items?dryRun=true'");
    expect(cmd).toContain("-H 'Content-Type: application/json'");
    expect(cmd).toContain("-H 'Authorization: Bearer my-token'");
    expect(cmd).toContain(`--data-raw '{"name":"API Studio"}'`);
  });

  it("detects response language from content-type and body heuristics", () => {
    expect(detectResponseLanguage("application/json; charset=utf-8", "{}")).toBe("json");
    expect(detectResponseLanguage("text/html", "<html></html>")).toBe("html");
    expect(detectResponseLanguage("application/xml", "<root/>")).toBe("xml");
    expect(detectResponseLanguage("", '{"inferred":true}')).toBe("json");
    expect(detectResponseLanguage("text/plain", "hello")).toBe("plaintext");
  });
});
