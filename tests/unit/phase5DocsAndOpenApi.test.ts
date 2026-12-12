import { describe, expect, it } from "vitest";
import { exportCollectionToOpenApi3, parseOpenApiSpec } from "@/utils/openApiCodec";
import {
  buildCollectionDocModel,
  renderDocumentationHtml,
  renderDocumentationMarkdown,
} from "@/utils/docGenerator";
import type { Collection, SavedRequest } from "@/types/api";

const SAMPLE_OPENAPI = JSON.stringify({
  openapi: "3.0.3",
  info: { title: "Pet Store", version: "1.0.0", description: "Manage pets" },
  servers: [{ url: "https://pets.example.com/v1" }],
  paths: {
    "/pets/{petId}": {
      get: {
        summary: "Get Pet",
        tags: ["Pets"],
        parameters: [{ name: "includeOwner", in: "query", required: true, example: "true" }],
        responses: { "200": { description: "OK" } },
      },
    },
    "/pets": {
      post: {
        summary: "Create Pet",
        tags: ["Pets"],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { name: { type: "string" }, age: { type: "integer" } },
              },
            },
          },
        },
      },
    },
  },
});

describe("OpenAPI 3.x / Swagger 2.0 Codec", () => {
  it("imports OpenAPI 3.0 spec into tagged folders and requests", () => {
    const res = parseOpenApiSpec(SAMPLE_OPENAPI);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.collectionName).toBe("Pet Store");
    expect(res.folderCount).toBe(1);
    expect(res.requestCount).toBe(2);
    expect(res.rootFolder.folders[0].name).toBe("Pets");
    expect(res.rootFolder.folders[0].requests[0].url).toBe("https://pets.example.com/v1/pets/:petId");
    expect(res.rootFolder.folders[0].requests[1].body.mode).toBe("raw");
  });

  it("exports API Studio collection to OpenAPI 3.0.3 JSON", () => {
    const col: Collection = {
      id: "c1",
      workspaceId: "w1",
      parentId: null,
      name: "Orders API",
      description: "Order endpoints",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };
    const req: SavedRequest = {
      id: "r1",
      workspaceId: "w1",
      collectionId: "c1",
      name: "Get Order",
      method: "GET",
      url: "https://api.example.com/orders/:orderId",
      headersJson: "[]",
      paramsJson: JSON.stringify([{ id: "p1", key: "expand", value: "items", enabled: true, description: "" }]),
      bodyJson: JSON.stringify({ mode: "none" }),
      authJson: JSON.stringify({ type: "bearer", token: "x", prefix: "Bearer" }),
      scriptsJson: "{}",
      description: "Fetch order",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };

    const exported = JSON.parse(exportCollectionToOpenApi3(col, [col], [req]));
    expect(exported.openapi).toBe("3.0.3");
    expect(exported.info.title).toBe("Orders API");
    expect(exported.paths["/orders/{orderId}"].get.summary).toBe("Get Order");
  });
});

describe("API Documentation Generator", () => {
  it("generates Markdown and HTML documentation from a collection", () => {
    const col: Collection = {
      id: "c1",
      workspaceId: "w1",
      parentId: null,
      name: "Users API",
      description: "User endpoints",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };
    const req: SavedRequest = {
      id: "r1",
      workspaceId: "w1",
      collectionId: "c1",
      name: "List Users",
      method: "GET",
      url: "https://api.example.com/users",
      headersJson: "[]",
      paramsJson: "[]",
      bodyJson: JSON.stringify({ mode: "none" }),
      authJson: JSON.stringify({ type: "none" }),
      scriptsJson: "{}",
      description: "Returns all users",
      sortOrder: 0,
      createdAt: "",
      updatedAt: "",
    };

    const model = buildCollectionDocModel(col, [col], [req]);
    expect(model.endpoints).toHaveLength(1);

    const md = renderDocumentationMarkdown(model);
    expect(md).toContain("# Users API");
    expect(md).toContain("## `GET` List Users");

    const html = renderDocumentationHtml(model);
    expect(html).toContain("<title>Users API — API Documentation</title>");
    expect(html).toContain("List Users");
  });
});
