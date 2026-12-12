import type {
  AuthConfig,
  BodyConfig,
  Collection,
  HttpMethod,
  KeyValueItem,
  SavedRequest,
} from "@/types/api";
import { HTTP_METHODS } from "@/types/api";
import { createEmptyKv, createId } from "@/utils/http";
import type {
  ImportedFolderNode,
  ImportedRequestNode,
  PostmanCollectionImportResult,
} from "@/utils/postmanCodec";

/**
 * Parses OpenAPI 3.x or Swagger 2.0 JSON into an importable Collection tree with validation.
 */
export function parseOpenApiSpec(jsonText: string): PostmanCollectionImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : "Parse error"}`],
    };
  }

  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["OpenAPI/Swagger root must be a JSON object."] };
  }

  const spec = raw as Record<string, unknown>;
  const isOas3 = typeof spec.openapi === "string" && spec.openapi.startsWith("3.");
  const isSwagger2 = typeof spec.swagger === "string" && spec.swagger.startsWith("2.");

  if (!isOas3 && !isSwagger2) {
    return {
      ok: false,
      errors: ["Unrecognized specification: expected 'openapi: 3.x' or 'swagger: 2.0'."],
    };
  }

  const info = (spec.info ?? {}) as Record<string, unknown>;
  const title = typeof info.title === "string" && info.title.trim() ? info.title.trim() : "Imported API";
  const description = typeof info.description === "string" ? info.description : "";

  const paths = spec.paths as Record<string, unknown> | undefined;
  if (!paths || typeof paths !== "object") {
    return { ok: false, errors: ["Missing 'paths' object in specification."] };
  }

  let baseUrl = "{{base_url}}";
  if (isOas3 && Array.isArray(spec.servers) && spec.servers.length > 0) {
    const first = spec.servers[0] as Record<string, unknown>;
    if (typeof first?.url === "string" && first.url.trim()) {
      baseUrl = first.url.replace(/\/+$/, "");
    }
  } else if (isSwagger2 && typeof spec.host === "string") {
    const scheme = Array.isArray(spec.schemes) && spec.schemes[0] ? String(spec.schemes[0]) : "https";
    const basePath = typeof spec.basePath === "string" ? spec.basePath : "";
    baseUrl = `${scheme}://${spec.host}${basePath}`.replace(/\/+$/, "");
  }

  const tagFolders = new Map<string, ImportedRequestNode[]>();
  const rootRequests: ImportedRequestNode[] = [];
  const warnings: string[] = [];
  let requestCount = 0;

  for (const [rawPath, pathItemRaw] of Object.entries(paths)) {
    if (!pathItemRaw || typeof pathItemRaw !== "object") continue;
    const pathItem = pathItemRaw as Record<string, unknown>;
    const pathLevelParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const [methodKey, opRaw] of Object.entries(pathItem)) {
      const upper = methodKey.toUpperCase() as HttpMethod;
      if (!HTTP_METHODS.includes(upper) || !opRaw || typeof opRaw !== "object") continue;

      const op = opRaw as Record<string, unknown>;
      requestCount++;

      // Convert {id} OpenAPI path params to :id
      const studioPath = rawPath.replace(/\{([^}]+)\}/g, ":$1");
      const fullUrl = `${baseUrl}${studioPath.startsWith("/") ? studioPath : `/${studioPath}`}`;

      const opParams = Array.isArray(op.parameters) ? op.parameters : [];
      const allParams = [...pathLevelParams, ...opParams];

      const queryParams: KeyValueItem[] = [];
      const headers: KeyValueItem[] = [];
      let body: BodyConfig = { mode: "none" };

      for (const pRaw of allParams) {
        if (!pRaw || typeof pRaw !== "object") continue;
        const p = pRaw as Record<string, unknown>;
        const pIn = String(p.in ?? "");
        const pName = String(p.name ?? "");
        const exampleVal =
          p.example !== undefined
            ? String(p.example)
            : (p.schema as Record<string, unknown> | undefined)?.default !== undefined
              ? String((p.schema as Record<string, unknown>).default)
              : "";

        if (pIn === "query" && pName) {
          queryParams.push({
            id: createId(),
            key: pName,
            value: exampleVal,
            enabled: p.required === true,
            description: String(p.description ?? ""),
          });
        } else if (pIn === "header" && pName) {
          headers.push({
            id: createId(),
            key: pName,
            value: exampleVal,
            enabled: true,
            description: String(p.description ?? ""),
          });
        } else if (isSwagger2 && pIn === "body" && p.schema) {
          body = {
            mode: "raw",
            language: "json",
            content: JSON.stringify(buildExampleFromSchema(p.schema), null, 2),
          };
        }
      }

      if (isOas3 && op.requestBody && typeof op.requestBody === "object") {
        const rb = op.requestBody as Record<string, unknown>;
        const content = rb.content as Record<string, unknown> | undefined;
        if (content?.["application/json"] && typeof content["application/json"] === "object") {
          const jsonMedia = content["application/json"] as Record<string, unknown>;
          const sample =
            jsonMedia.example !== undefined
              ? jsonMedia.example
              : jsonMedia.schema
                ? buildExampleFromSchema(jsonMedia.schema)
                : {};
          body = {
            mode: "raw",
            language: "json",
            content: JSON.stringify(sample, null, 2),
          };
          headers.push(createEmptyKv("Content-Type", "application/json", true));
        } else if (content?.["application/x-www-form-urlencoded"]) {
          body = { mode: "urlencoded", items: [] };
        }
      }

      const name =
        typeof op.summary === "string" && op.summary.trim()
          ? op.summary.trim()
          : typeof op.operationId === "string" && op.operationId.trim()
            ? op.operationId.trim()
            : `${upper} ${rawPath}`;

      const reqNode: ImportedRequestNode = {
        name,
        description: typeof op.description === "string" ? op.description : "",
        method: upper,
        url: fullUrl,
        params: queryParams,
        headers,
        auth: { type: "none" },
        body,
        scripts: { preRequest: "", postResponse: "" },
      };

      const tags = Array.isArray(op.tags) ? op.tags.map(String).filter(Boolean) : [];
      if (tags.length > 0) {
        const tag = tags[0];
        const bucket = tagFolders.get(tag) ?? [];
        bucket.push(reqNode);
        tagFolders.set(tag, bucket);
      } else {
        rootRequests.push(reqNode);
      }
    }
  }

  const folders: ImportedFolderNode[] = Array.from(tagFolders.entries()).map(([tag, reqs]) => ({
    name: tag,
    description: "",
    folders: [],
    requests: reqs,
  }));

  return {
    ok: true,
    collectionName: title,
    description,
    schemaVersion: "unknown",
    folderCount: folders.length,
    requestCount,
    variableCount: 1,
    rootFolder: {
      name: title,
      description,
      folders,
      requests: rootRequests,
    },
    variables: [
      {
        id: createId(),
        scopeType: "collection",
        key: "base_url",
        initialValue: baseUrl.startsWith("http") ? baseUrl : "https://api.example.com",
        currentValue: baseUrl.startsWith("http") ? baseUrl : "https://api.example.com",
        isSecret: false,
        enabled: true,
      },
    ],
    warnings,
  };
}

function buildExampleFromSchema(schemaRaw: unknown, depth = 0): unknown {
  if (depth > 3 || !schemaRaw || typeof schemaRaw !== "object") return {};
  const s = schemaRaw as Record<string, unknown>;
  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;

  if (s.type === "string") return "string";
  if (s.type === "integer" || s.type === "number") return 0;
  if (s.type === "boolean") return true;
  if (s.type === "array") {
    return s.items ? [buildExampleFromSchema(s.items, depth + 1)] : [];
  }
  if (s.type === "object" || s.properties) {
    const out: Record<string, unknown> = {};
    const props = (s.properties ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(props)) {
      out[k] = buildExampleFromSchema(v, depth + 1);
    }
    return out;
  }
  return {};
}

/**
 * Exports an API Studio Collection (including nested folders) to OpenAPI 3.0.3 JSON.
 */
export function exportCollectionToOpenApi3(
  rootCollection: Collection,
  allCollections: Collection[],
  allRequests: SavedRequest[]
): string {
  const colIds = new Set<string>([rootCollection.id]);
  let added = true;
  while (added) {
    added = false;
    for (const c of allCollections) {
      if (c.parentId && colIds.has(c.parentId) && !colIds.has(c.id)) {
        colIds.add(c.id);
        added = true;
      }
    }
  }

  const colMap = new Map(allCollections.map((c) => [c.id, c]));
  const requests = allRequests.filter((r) => r.collectionId && colIds.has(r.collectionId));

  const paths: Record<string, Record<string, unknown>> = {};

  for (const req of requests) {
    const cleanPath = extractOpenApiPath(req.url);
    const methodKey = req.method.toLowerCase();
    if (!paths[cleanPath]) paths[cleanPath] = {};

    const params = safeJson<KeyValueItem[]>(req.paramsJson, []);
    const headers = safeJson<KeyValueItem[]>(req.headersJson, []);
    const body = safeJson<BodyConfig>(req.bodyJson, { mode: "none" });
    const auth = safeJson<AuthConfig>(req.authJson, { type: "none" });

    const oasParams: unknown[] = [];
    for (const p of params) {
      if (!p.key.trim()) continue;
      oasParams.push({
        name: p.key,
        in: "query",
        required: p.enabled,
        description: p.description || undefined,
        schema: { type: "string" },
        example: p.value || undefined,
      });
    }
    for (const h of headers) {
      if (!h.key.trim() || h.key.toLowerCase() === "content-type") continue;
      oasParams.push({
        name: h.key,
        in: "header",
        required: false,
        schema: { type: "string" },
        example: h.value || undefined,
      });
    }

    let requestBody: unknown = undefined;
    if (body.mode === "raw" && body.content.trim()) {
      let example: unknown = body.content;
      if (body.language === "json") {
        try {
          example = JSON.parse(body.content);
        } catch {
          example = body.content;
        }
      }
      requestBody = {
        content: {
          [body.language === "json" ? "application/json" : "text/plain"]: {
            schema: { type: body.language === "json" ? "object" : "string" },
            example,
          },
        },
      };
    } else if (body.mode === "urlencoded") {
      requestBody = {
        content: {
          "application/x-www-form-urlencoded": {
            schema: { type: "object" },
          },
        },
      };
    }

    const folderName = req.collectionId ? colMap.get(req.collectionId)?.name : undefined;

    paths[cleanPath][methodKey] = {
      summary: req.name,
      description: req.description || undefined,
      tags: folderName && folderName !== rootCollection.name ? [folderName] : undefined,
      parameters: oasParams.length > 0 ? oasParams : undefined,
      requestBody,
      security: auth.type !== "none" ? [{ [auth.type]: [] }] : undefined,
      responses: {
        "200": {
          description: "Successful response",
        },
      },
    };
  }

  const doc = {
    openapi: "3.0.3",
    info: {
      title: rootCollection.name,
      version: "1.0.0",
      description: rootCollection.description || undefined,
    },
    paths,
  };

  return JSON.stringify(doc, null, 2);
}

function extractOpenApiPath(rawUrl: string): string {
  const withoutQuery = rawUrl.split("?")[0].split("#")[0];
  const stripped = withoutQuery
    .replace(/^\{\{[^}]+\}\}/, "")
    .replace(/^https?:\/\/[^/]*/i, "");
  const normalized = stripped.startsWith("/") ? stripped : `/${stripped}`;
  return normalized.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}") || "/";
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
