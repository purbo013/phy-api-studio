import { describe, expect, it } from "vitest";
import {
  exportPostmanCollectionV21,
  parsePostmanCollection,
  parsePostmanEnvironment,
} from "@/utils/postmanCodec";
import type { Collection, SavedRequest } from "@/types/api";

const SAMPLE_V21 = JSON.stringify({
  info: {
    name: "Users API",
    description: "User management endpoints",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  variable: [{ key: "base_url", value: "https://api.example.com" }],
  item: [
    {
      name: "Authentication",
      item: [
        {
          name: "Login",
          request: {
            method: "POST",
            header: [{ key: "Content-Type", value: "application/json" }],
            body: {
              mode: "raw",
              raw: '{"email":"dev@example.com"}',
              options: { raw: { language: "json" } },
            },
            url: {
              raw: "{{base_url}}/login?remember=1",
              query: [{ key: "remember", value: "1" }],
            },
          },
        },
      ],
    },
    {
      name: "Get Profile",
      request: {
        method: "GET",
        auth: {
          type: "bearer",
          bearer: [{ key: "token", value: "{{access_token}}", type: "string" }],
        },
        url: "{{base_url}}/profile",
      },
    },
  ],
});

const SAMPLE_V20 = JSON.stringify({
  info: {
    name: "Legacy v2.0 API",
    schema: "https://schema.getpostman.com/json/collection/v2.0.0/collection.json",
  },
  item: [
    {
      name: "Basic Endpoint",
      request: {
        method: "GET",
        auth: {
          type: "basic",
          basic: { username: "admin", password: "secret" },
        },
        url: "https://legacy.example.com/status",
      },
    },
  ],
});

describe("Postman Collection v2.0 / v2.1 & Environment Codec", () => {
  it("imports Postman v2.1 nested folders, requests, auth, and variables", () => {
    const parsed = parsePostmanCollection(SAMPLE_V21);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.schemaVersion).toBe("v2.1");
    expect(parsed.collectionName).toBe("Users API");
    expect(parsed.folderCount).toBe(1);
    expect(parsed.requestCount).toBe(2);
    expect(parsed.variableCount).toBe(1);
    expect(parsed.rootFolder.folders[0].name).toBe("Authentication");
    expect(parsed.rootFolder.folders[0].requests[0].method).toBe("POST");
    expect(parsed.rootFolder.requests[0].auth).toEqual({
      type: "bearer",
      token: "{{access_token}}",
      prefix: "Bearer",
    });
  });

  it("imports Postman v2.0 object-style auth", () => {
    const parsed = parsePostmanCollection(SAMPLE_V20);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.schemaVersion).toBe("v2.0");
    expect(parsed.rootFolder.requests[0].auth).toEqual({
      type: "basic",
      username: "admin",
      password: "secret",
    });
  });

  it("exports collection to Postman v2.1 JSON and roundtrips cleanly", () => {
    const root: Collection = {
      id: "c-root",
      workspaceId: "w1",
      parentId: null,
      name: "Shop API",
      description: "Shop endpoints",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };
    const sub: Collection = {
      id: "c-sub",
      workspaceId: "w1",
      parentId: "c-root",
      name: "Orders",
      description: "",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };
    const req: SavedRequest = {
      id: "r1",
      workspaceId: "w1",
      collectionId: "c-sub",
      name: "List Orders",
      method: "GET",
      url: "{{base_url}}/orders",
      headersJson: JSON.stringify([{ id: "h1", key: "Accept", value: "application/json", enabled: true, description: "" }]),
      paramsJson: "[]",
      bodyJson: JSON.stringify({ mode: "none" }),
      authJson: JSON.stringify({ type: "none" }),
      scriptsJson: JSON.stringify({ preRequest: "", postResponse: "" }),
      description: "",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };

    const exported = exportPostmanCollectionV21(root, [root, sub], [req], []);
    const reimported = parsePostmanCollection(exported);
    expect(reimported.ok).toBe(true);
    if (!reimported.ok) return;

    expect(reimported.collectionName).toBe("Shop API");
    expect(reimported.folderCount).toBe(1);
    expect(reimported.requestCount).toBe(1);
    expect(reimported.rootFolder.folders[0].requests[0].url).toBe("{{base_url}}/orders");
  });

  it("parses Postman Environment JSON and rejects invalid input", () => {
    const envRes = parsePostmanEnvironment(
      JSON.stringify({
        name: "Production",
        values: [
          { key: "base_url", value: "https://api.prod.com", type: "default", enabled: true },
          { key: "api_key", value: "prod-secret", type: "secret", enabled: true },
        ],
      })
    );
    expect(envRes.ok).toBe(true);
    if (envRes.ok) {
      expect(envRes.name).toBe("Production");
      expect(envRes.variables).toHaveLength(2);
      expect(envRes.variables[1].isSecret).toBe(true);
    }

    const bad = parsePostmanCollection('{"not_postman": true}');
    expect(bad.ok).toBe(false);
  });
});
