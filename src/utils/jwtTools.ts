export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
  issuedAt: string | null;
  notBefore: string | null;
  expiresAt: string | null;
  isExpired: boolean | null;
}

export type JwtDecodeResult =
  | { ok: true; decoded: DecodedJwt }
  | { ok: false; error: string };

function decodeBase64Url(segment: string): string {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4;
  const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Decodes a JWT's header and payload without verifying the cryptographic signature.
 */
export function decodeJwt(token: string): JwtDecodeResult {
  const clean = token.trim().replace(/^Bearer\s+/i, "");
  if (!clean) {
    return { ok: false, error: "JWT token is empty." };
  }

  const parts = clean.split(".");
  if (parts.length < 2 || parts.length > 3) {
    return { ok: false, error: "JWT must have 2 or 3 dot-separated segments (header.payload.signature)." };
  }

  try {
    const header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
    const signature = parts[2] ?? "";

    const toIso = (claim: unknown): string | null => {
      if (typeof claim !== "number" || !Number.isFinite(claim)) return null;
      return new Date(claim * 1000).toISOString();
    };

    const exp = typeof payload.exp === "number" ? payload.exp : null;
    const isExpired = exp !== null ? Date.now() >= exp * 1000 : null;

    return {
      ok: true,
      decoded: {
        header,
        payload,
        signature,
        issuedAt: toIso(payload.iat),
        notBefore: toIso(payload.nbf),
        expiresAt: toIso(payload.exp),
        isExpired,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to decode JWT: ${err instanceof Error ? err.message : "Invalid Base64Url/JSON"}`,
    };
  }
}
