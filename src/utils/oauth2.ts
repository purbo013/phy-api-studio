import { apiBridge } from "@/services/apiBridge";
import type { OAuth2Config } from "@/types/api";
import { createEmptyKv, createId } from "@/utils/http";

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateCodeVerifier(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes).slice(0, length);
}

export async function generatePkceChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function buildOAuth2AuthorizationUrl(
  cfg: OAuth2Config,
  state: string,
  codeVerifier?: string
): Promise<string> {
  const url = new URL(cfg.authUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", cfg.clientId);
  if (cfg.redirectUri.trim()) url.searchParams.set("redirect_uri", cfg.redirectUri.trim());
  if (cfg.scope.trim()) url.searchParams.set("scope", cfg.scope.trim());
  url.searchParams.set("state", state);

  if (cfg.grantType === "authorization_code_pkce" && codeVerifier) {
    const challenge = await generatePkceChallenge(codeVerifier);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  return url.toString();
}

export interface OAuth2TokenResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresIn?: number;
}

export async function exchangeOAuth2Token(
  workspaceId: string,
  cfg: OAuth2Config,
  params: { code?: string; codeVerifier?: string }
): Promise<OAuth2TokenResponse> {
  if (!cfg.tokenUrl.trim()) {
    throw new Error("Token URL is required");
  }

  const formItems = [createEmptyKv("client_id", cfg.clientId, true)];
  if (cfg.clientSecret.trim()) {
    formItems.push(createEmptyKv("client_secret", cfg.clientSecret, true));
  }
  if (cfg.scope.trim()) {
    formItems.push(createEmptyKv("scope", cfg.scope.trim(), true));
  }

  if (cfg.grantType === "client_credentials") {
    formItems.push(createEmptyKv("grant_type", "client_credentials", true));
  } else if (cfg.grantType === "refresh_token") {
    formItems.push(createEmptyKv("grant_type", "refresh_token", true));
    formItems.push(createEmptyKv("refresh_token", cfg.refreshToken, true));
  } else {
    formItems.push(createEmptyKv("grant_type", "authorization_code", true));
    formItems.push(createEmptyKv("code", params.code ?? "", true));
    if (cfg.redirectUri.trim()) {
      formItems.push(createEmptyKv("redirect_uri", cfg.redirectUri.trim(), true));
    }
    if (cfg.grantType === "authorization_code_pkce" && params.codeVerifier) {
      formItems.push(createEmptyKv("code_verifier", params.codeVerifier, true));
    }
  }

  const res = await apiBridge.executeHttpRequest({
    requestId: createId(),
    workspaceId,
    name: "OAuth 2.0 Token Exchange",
    method: "POST",
    url: cfg.tokenUrl.trim(),
    params: [],
    pathParams: [],
    headers: [createEmptyKv("Accept", "application/json", true)],
    auth: { type: "none" },
    body: { mode: "urlencoded", items: formItems },
  });

  if (res.response.status < 200 || res.response.status >= 300) {
    throw new Error(`Token endpoint returned HTTP ${res.response.status}: ${res.response.body}`);
  }

  const data = JSON.parse(res.response.body) as Record<string, unknown>;
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("Token response did not contain access_token");
  }

  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : undefined,
    tokenType: typeof data.token_type === "string" ? data.token_type : "Bearer",
    expiresIn: typeof data.expires_in === "number" ? data.expires_in : undefined,
  };
}
