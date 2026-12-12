import { describe, expect, it } from "vitest";
import { decodeJwt } from "@/utils/jwtTools";
import { buildOAuth2AuthorizationUrl, generateCodeVerifier, generatePkceChallenge } from "@/utils/oauth2";
import { parseGraphqlIntrospection } from "@/utils/graphql";

function makeJwt(header: object, payload: object, sig = "sig"): string {
  const enc = (o: object) =>
    btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${enc(header)}.${enc(payload)}.${sig}`;
}

describe("JWT Decoder", () => {
  it("decodes header, payload, and detects expiration", () => {
    const pastExp = Math.floor(Date.now() / 1000) - 3600;
    const token = makeJwt({ alg: "HS256", typ: "JWT" }, { sub: "123", exp: pastExp });
    const res = decodeJwt(`Bearer ${token}`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.decoded.header.alg).toBe("HS256");
    expect(res.decoded.payload.sub).toBe("123");
    expect(res.decoded.isExpired).toBe(true);
  });

  it("rejects malformed JWT tokens", () => {
    const bad = decodeJwt("not-a-jwt");
    expect(bad.ok).toBe(false);
  });
});

describe("OAuth 2.0 & PKCE helpers", () => {
  it("generates PKCE challenge and authorization URL", async () => {
    const verifier = generateCodeVerifier(64);
    expect(verifier.length).toBe(64);
    const challenge = await generatePkceChallenge(verifier);
    expect(challenge.length).toBeGreaterThan(20);

    const authUrl = await buildOAuth2AuthorizationUrl(
      {
        grantType: "authorization_code_pkce",
        authUrl: "https://auth.example.com/authorize",
        tokenUrl: "https://auth.example.com/token",
        redirectUri: "http://localhost:1420/cb",
        clientId: "client-123",
        clientSecret: "",
        scope: "openid profile",
        accessToken: "",
        refreshToken: "",
        tokenType: "Bearer",
      },
      "state-xyz",
      verifier
    );

    const parsed = new URL(authUrl);
    expect(parsed.searchParams.get("client_id")).toBe("client-123");
    expect(parsed.searchParams.get("code_challenge")).toBe(challenge);
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("state")).toBe("state-xyz");
  });
});

describe("GraphQL Introspection parser", () => {
  it("extracts queries, mutations, and types from introspection JSON", () => {
    const sample = JSON.stringify({
      data: {
        __schema: {
          queryType: { name: "Query" },
          mutationType: { name: "Mutation" },
          types: [
            {
              kind: "OBJECT",
              name: "Query",
              fields: [
                {
                  name: "users",
                  description: "List users",
                  args: [],
                  type: { kind: "LIST", ofType: { kind: "OBJECT", name: "User" } },
                },
              ],
            },
            {
              kind: "OBJECT",
              name: "Mutation",
              fields: [
                {
                  name: "createUser",
                  description: "",
                  args: [{ name: "name", type: { kind: "NON_NULL", ofType: { kind: "SCALAR", name: "String" } } }],
                  type: { kind: "OBJECT", name: "User" },
                },
              ],
            },
            { kind: "OBJECT", name: "User", fields: [] },
          ],
        },
      },
    });

    const summary = parseGraphqlIntrospection(sample);
    expect(summary).not.toBeNull();
    expect(summary?.queries[0]).toMatchObject({ name: "users", returnType: "[User]" });
    expect(summary?.mutations[0]).toMatchObject({ name: "createUser", returnType: "User" });
    expect(summary?.typeNames).toContain("User");
  });
});
