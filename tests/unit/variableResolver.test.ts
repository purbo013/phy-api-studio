import { describe, expect, it } from "vitest";
import {
  buildVariableMap,
  extractTemplateVariables,
  resolveRequestPayload,
  resolveTemplate,
} from "@/utils/variableResolver";
import type { HttpRequestPayload, VariableItem } from "@/types/api";

function makeVar(
  key: string,
  currentValue: string,
  scopeType: VariableItem["scopeType"],
  enabled = true,
  isSecret = false
): VariableItem {
  return {
    id: `${scopeType}-${key}`,
    scopeType,
    scopeId: "s1",
    key,
    initialValue: currentValue,
    currentValue,
    isSecret,
    enabled,
  };
}

describe("5-scope Variable Resolver", () => {
  it("enforces Global < Collection < Environment < Data < Local priority", () => {
    const map = buildVariableMap({
      global: [
        makeVar("host", "global.local", "global"),
        makeVar("shared", "from-global", "global"),
      ],
      collection: [makeVar("host", "collection.local", "collection")],
      environment: [
        makeVar("host", "env.local", "environment"),
        makeVar("token", "env-secret", "environment", true, true),
        makeVar("disabled_var", "ignored", "environment", false),
      ],
      data: { host: "data.local" },
      local: { host: "local.override" },
    });

    expect(map.get("host")?.value).toBe("local.override");
    expect(map.get("host")?.scope).toBe("local");
    expect(map.get("shared")?.value).toBe("from-global");
    expect(map.get("token")?.isSecret).toBe(true);
    expect(map.has("disabled_var")).toBe(false);
  });

  it("resolves nested templates, dynamic variables, and preserves unknown tokens", () => {
    const map = buildVariableMap({
      environment: [
        makeVar("host", "api.example.com", "environment"),
        makeVar("base_url", "https://{{host}}/v1", "environment"),
      ],
    });

    expect(resolveTemplate("{{base_url}}/users/{{missing}}", map)).toBe(
      "https://api.example.com/v1/users/{{missing}}"
    );

    const withDynamic = resolveTemplate("id={{$guid}}&ts={{$timestamp}}", map);
    expect(withDynamic).not.toContain("{{$guid}}");
    expect(withDynamic).not.toContain("{{$timestamp}}");

    expect(extractTemplateVariables("{{base_url}}/{{user_id}}/{{base_url}}")).toEqual([
      "base_url",
      "user_id",
    ]);
  });

  it("resolves URL, headers, auth, and body in HttpRequestPayload", () => {
    const map = buildVariableMap({
      environment: [
        makeVar("base_url", "https://api.example.com", "environment"),
        makeVar("api_token", "tok_999", "environment", true, true),
        makeVar("user_name", "Alice", "environment"),
      ],
    });

    const payload: HttpRequestPayload = {
      requestId: "r1",
      workspaceId: "w1",
      name: "Create User",
      method: "POST",
      url: "{{base_url}}/users",
      params: [{ id: "p1", key: "env", value: "{{user_name}}", enabled: true, description: "" }],
      pathParams: [],
      headers: [{ id: "h1", key: "X-User", value: "{{user_name}}", enabled: true, description: "" }],
      auth: { type: "bearer", token: "{{api_token}}", prefix: "Bearer" },
      body: { mode: "raw", language: "json", content: '{"name":"{{user_name}}"}' },
    };

    const resolved = resolveRequestPayload(payload, map);
    expect(resolved.url).toBe("https://api.example.com/users");
    expect(resolved.params[0].value).toBe("Alice");
    expect(resolved.headers[0].value).toBe("Alice");
    expect(resolved.auth).toEqual({ type: "bearer", token: "tok_999", prefix: "Bearer" });
    expect(resolved.body).toEqual({
      mode: "raw",
      language: "json",
      content: '{"name":"Alice"}',
    });
  });
});
