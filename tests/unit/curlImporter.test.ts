import { describe, expect, it } from "vitest";
import { parseCurlCommand } from "@/utils/curlImporter";

describe("cURL Importer", () => {
  it("parses multi-line POST JSON cURL with Bearer auth and headers", () => {
    const cmd = `curl -X POST 'https://api.example.com/v1/users?active=true' \\
      -H 'Content-Type: application/json' \\
      -H 'Authorization: Bearer secret_abc' \\
      --data-raw '{"name":"John Doe","role":"admin"}'`;

    const res = parseCurlCommand(cmd);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.request.method).toBe("POST");
    expect(res.request.url).toBe("https://api.example.com/v1/users?active=true");
    expect(res.request.params).toHaveLength(1);
    expect(res.request.params[0]).toMatchObject({ key: "active", value: "true" });
    expect(res.request.auth).toEqual({
      type: "bearer",
      prefix: "Bearer",
      token: "secret_abc",
    });
    expect(res.request.body).toEqual({
      mode: "raw",
      language: "json",
      content: '{"name":"John Doe","role":"admin"}',
    });
  });

  it("parses Basic Auth and multipart form-data with files", () => {
    const cmd = `curl -u "alice:pass123" -F "title=Report" -F "file=@/tmp/report.pdf" https://api.example.com/upload`;
    const res = parseCurlCommand(cmd);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.request.method).toBe("POST");
    expect(res.request.auth).toEqual({
      type: "basic",
      username: "alice",
      password: "pass123",
    });
    expect(res.request.body.mode).toBe("formdata");
    if (res.request.body.mode === "formdata") {
      expect(res.request.body.items).toHaveLength(2);
      expect(res.request.body.items[0]).toMatchObject({ key: "title", value: "Report", fieldType: "text" });
      expect(res.request.body.items[1]).toMatchObject({ key: "file", value: "/tmp/report.pdf", fieldType: "file" });
    }
  });

  it("returns validation errors on empty or missing URL input", () => {
    const empty = parseCurlCommand("   ");
    expect(empty.ok).toBe(false);

    const noUrl = parseCurlCommand("curl -X GET -H 'Accept: application/json'");
    expect(noUrl.ok).toBe(false);
  });
});
