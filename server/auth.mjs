// HatuaAI Authentication & Role-Based Access Control (RBAC)
// SPDX-License-Identifier: MIT
import crypto from "node:crypto";

export const ROLES = ["chp", "supervisor", "clinician", "county_manager", "admin"];

export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

/**
 * Create a lightweight HMAC-SHA256 signed session token (zero external deps).
 */
export function signJwt(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token, secret) {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Authenticate an HTTP request via Authorization: Bearer <token>.
 * Supports both DB-backed API tokens (hashed with SHA-256) and signed JWTs.
 */
export function authenticateRequest(req, store, authSecret = "") {
  const hdr = req.headers?.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(hdr.trim());
  if (!match) return null;
  const raw = match[1].trim();

  if (authSecret && raw.includes(".")) {
    const jwtUser = verifyJwt(raw, authSecret);
    if (jwtUser && ROLES.includes(jwtUser.role)) {
      return {
        id: jwtUser.sub || jwtUser.id,
        username: jwtUser.username || jwtUser.sub,
        role: jwtUser.role,
        county: jwtUser.county || "*",
        chu: jwtUser.chu || "",
      };
    }
  }

  const user = store.findUserByTokenHash(hashToken(raw));
  if (!user || !user.active) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    county: user.county,
    chu: user.chu,
  };
}

export function canAccessCounty(actor, targetCounty) {
  if (!actor) return false;
  if (actor.role === "admin" || actor.county === "*") return true;
  if (!targetCounty || targetCounty === "Unspecified") return true;
  return actor.county.toLowerCase() === String(targetCounty).toLowerCase();
}
