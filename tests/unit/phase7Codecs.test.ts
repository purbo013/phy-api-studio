import { describe, expect, it } from "vitest";
import { exportRequestToHar, parseHarArchive, parseInsomniaExport } from "@/utils/harAndInsomniaCodec";
import { exportWorkspaceBundle, parseWorkspaceBundle } from "@/utils/workspaceBundle";

describe("HAR 1.2 & Insomnia v4 Codecs", () => {
  it("exports and re-imports HAR 1.2 entries cleanly", () => {
    const harJson = exportRequestToHar(
      {
        method: "POST",
        url: "https://api.example.com/items?dry=1",
        params: [{ id: "p1", key: "dry", value: "1", enabled: true, description: "" }],
        headers: [{ id: "h1", key: "Content-Type", value: "application/json", enabled: true, description: "" }],
        body: { mode: "raw", language: "json", content: '{"title":"Test"}' },
      },
      null
    );

    const parsed = parseHarArchive(harJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.requestCount).toBe(1);
    expect(parsed.rootFolder.requests[0].method).toBe("POST");
    expect(parsed.rootFolder.requests[0].body).toEqual({
      mode: "raw",
      language: "json",
      content: '{"title":"Test"}',
    });
  });

  it("imports Insomnia v4 workspace, folders, requests, and auth", () => {
    const insomnia = JSON.stringify({
      _type: "export",
      __export_format: 4,
      resources: [
        { _id: "wrk_1", _type: "workspace", name: "Insomnia Shop" },
        { _id: "fld_1", _type: "request_group", parentId: "wrk_1", name: "Auth" },
        {
          _id: "req_1",
          _type: "request",
          parentId: "fld_1",
          name: "Login",
          method: "POST",
          url: "https://shop.example.com/login",
          authentication: { type: "bearer", token: "tok-ins" },
          body: { mimeType: "application/json", text: '{"user":"dev"}' },
        },
      ],
    });

    const parsed = parseInsomniaExport(insomnia);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.collectionName).toBe("Insomnia Shop");
    expect(parsed.folderCount).toBe(1);
    expect(parsed.requestCount).toBe(1);
    expect(parsed.rootFolder.folders[0].requests[0].auth).toEqual({
      type: "bearer",
      token: "tok-ins",
      prefix: "Bearer",
    });
  });
});

describe("Workspace Bundle Export/Import", () => {
  it("exports bundle with redacted secrets and parses it back", () => {
    const json = exportWorkspaceBundle({
      workspace: { id: "w1", name: "Team WS", description: "Shared", createdAt: "", updatedAt: "" },
      collections: [],
      requests: [],
      environments: [{ id: "e1", workspaceId: "w1", name: "Prod", createdAt: "", updatedAt: "" }],
      globalVariables: [
        {
          id: "v1",
          scopeType: "global",
          scopeId: "w1",
          key: "secret_key",
          initialValue: "super-secret",
          currentValue: "super-secret",
          isSecret: true,
          enabled: true,
        },
      ],
      envVariablesMap: {},
    });

    expect(json).not.toContain("super-secret");
    const parsed = parseWorkspaceBundle(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bundle.workspace.name).toBe("Team WS");
      expect(parsed.bundle.globalVariables[0].currentValue).toBe("");
    }
  });
});
