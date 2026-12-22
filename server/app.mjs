// HatuaAI Full-Stack HTTP Server — REST API + HL7 FHIR R4 + KHIS/DHIS2 Export + Static PWA/Dashboard
// SPDX-License-Identifier: MIT
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION, validateScreening } from "../app/screening.js";
import { createStore } from "./db.mjs";
import { authenticateRequest, canAccessCounty } from "./auth.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const MAX_BODY_BYTES = 256 * 1024; // 256 KB hard cap — raw video uploads are physically rejected

function setSecurityHeaders(res, corsOrigin = "*") {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Access-Control-Allow-Origin", corsOrigin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res, status, data, contentType = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": contentType });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload exceeds 256KB privacy limit (videos must never be uploaded)"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error("Malformed JSON payload"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

export function createHatuaServer({
  dbPath = ":memory:",
  seedDemoUsers = true,
  requireAuth = false,
  authSecret = process.env.AUTH_SECRET || "",
  corsOrigin = process.env.CORS_ORIGIN || "*",
  rateLimitPerMin = 180,
} = {}) {
  const store = createStore({ dbPath, seedDemoUsers });
  const hits = new Map();

  function checkRateLimit(ip) {
    const now = Date.now();
    const bucket = hits.get(ip);
    if (!bucket || now - bucket.start > 60_000) {
      hits.set(ip, { start: now, count: 1 });
      return true;
    }
    bucket.count++;
    return bucket.count <= rateLimitPerMin;
  }

  function resolveActor(req, allowedRoles = null) {
    const user = authenticateRequest(req, store, authSecret);
    if (user) {
      if (allowedRoles && !allowedRoles.includes(user.role)) {
        return { forbidden: true, actor: user };
      }
      return { actor: user };
    }
    if (requireAuth) {
      return { unauthorized: true };
    }
    // Unauthenticated local/pilot-sandbox fallback when requireAuth === false
    return {
      actor: { id: "local-sandbox", username: "sandbox", role: "county_manager", county: "*", chu: "" },
    };
  }

  const server = http.createServer(async (req, res) => {
    setSecurityHeaders(res, corsOrigin);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const ip = req.socket?.remoteAddress || "local";
    if (!checkRateLimit(ip)) {
      return sendJson(res, 429, { error: "Rate limit exceeded. Try again in 1 minute." });
    }

    const url = new URL(req.url || "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    try {
      // ---------------- Health & Metadata ----------------
      if (req.method === "GET" && pathname === "/api/v1/health") {
        return sendJson(res, 200, {
          status: "ok",
          service: "hatua-ai-api",
          engineVersion: VERSION,
          migrations: store.getMigrationVersions(),
          requireAuth,
        });
      }

      // ---------------- Public De-identified Stats (<5 cell suppression) ----------------
      if (req.method === "GET" && pathname === "/api/v1/stats/public") {
        return sendJson(res, 200, store.computePublicStats());
      }

      // ---------------- Consent Events (MEL OC6) ----------------
      if (req.method === "POST" && pathname === "/api/v1/consent-events") {
        const auth = resolveActor(req, ["chp", "supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Insufficient role permissions" });
        const body = await readJsonBody(req);
        const evt = store.recordConsentEvent(body);
        return sendJson(res, 201, evt);
      }

      // ---------------- Screenings Sync & Listing ----------------
      const putScreeningMatch = /^\/api\/v1\/screenings\/([A-Za-z0-9-]+)$/.exec(pathname);
      if ((req.method === "PUT" && putScreeningMatch) || (req.method === "POST" && pathname === "/api/v1/screenings")) {
        const auth = resolveActor(req, ["chp", "supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Insufficient role permissions" });

        const body = await readJsonBody(req);
        if (putScreeningMatch) body.id = putScreeningMatch[1];
        if (body.consent === undefined) body.consent = true;

        const check = validateScreening(body);
        if (!check.ok) {
          store.logAudit({
            actorId: auth.actor.id,
            actorRole: auth.actor.role,
            action: "screening.validation_rejected",
            resourceType: "Screening",
            resourceId: String(body?.id || "invalid"),
            details: { errors: check.errors },
          });
          return sendJson(res, 422, { error: "Validation failed", details: check.errors });
        }

        const saved = store.upsertScreening(body, auth.actor);
        return sendJson(res, 200, saved);
      }

      if (req.method === "GET" && pathname === "/api/v1/screenings") {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin", "chp"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Insufficient role permissions" });

        const reqCounty = url.searchParams.get("county");
        const effectiveCounty =
          auth.actor.role === "admin" || auth.actor.county === "*"
            ? reqCounty
            : auth.actor.county;
        const list = store.listScreenings({
          county: effectiveCounty,
          tier: url.searchParams.get("tier"),
          sex: url.searchParams.get("sex"),
          limit: url.searchParams.get("limit") || 500,
        });
        return sendJson(res, 200, { count: list.length, screenings: list });
      }

      // ---------------- Referrals Follow-up Workflow ----------------
      if (req.method === "GET" && pathname === "/api/v1/referrals") {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Insufficient role permissions" });

        const reqCounty = url.searchParams.get("county");
        const effectiveCounty =
          auth.actor.role === "admin" || auth.actor.county === "*"
            ? reqCounty
            : auth.actor.county;
        const referrals = store.listReferrals({
          county: effectiveCounty,
          status: url.searchParams.get("status"),
          limit: url.searchParams.get("limit") || 500,
        });
        return sendJson(res, 200, { count: referrals.length, referrals });
      }

      const patchRefMatch = /^\/api\/v1\/referrals\/([A-Za-z0-9-]+)$/.exec(pathname);
      if (req.method === "PATCH" && patchRefMatch) {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Insufficient role permissions" });

        const screening = store.getScreeningById(patchRefMatch[1]);
        if (!screening || !screening.referral) {
          return sendJson(res, 404, { error: "Referral not found for screening ID" });
        }
        if (!canAccessCounty(auth.actor, screening.county)) {
          return sendJson(res, 403, { error: "Cannot modify referral outside assigned county" });
        }

        const body = await readJsonBody(req);
        const updated = store.updateReferral(patchRefMatch[1], body, auth.actor);
        return sendJson(res, 200, updated);
      }

      // ---------------- MEL Indicators & DHIS2 / KHIS Export ----------------
      if (req.method === "GET" && pathname === "/api/v1/stats/mel") {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Insufficient role permissions" });

        const reqCounty = url.searchParams.get("county");
        const effectiveCounty =
          auth.actor.role === "admin" || auth.actor.county === "*"
            ? reqCounty
            : auth.actor.county;
        store.logAudit({
          actorId: auth.actor.id,
          actorRole: auth.actor.role,
          action: "dashboard.mel_view",
          resourceType: "MELStats",
          resourceId: effectiveCounty || "*",
          county: effectiveCounty || "*",
        });
        return sendJson(res, 200, store.computeMelStats({ county: effectiveCounty }));
      }

      if (req.method === "GET" && pathname === "/api/v1/exports/dhis2") {
        const auth = resolveActor(req, ["county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "County manager or admin role required" });

        const reqCounty = url.searchParams.get("county");
        const effectiveCounty =
          auth.actor.role === "admin" || auth.actor.county === "*"
            ? reqCounty
            : auth.actor.county;
        return sendJson(res, 200, store.exportDhis2DataValueSet({ county: effectiveCounty }));
      }

      if (req.method === "GET" && pathname === "/api/v1/audit-log") {
        const auth = resolveActor(req, ["county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        if (auth.forbidden) return sendJson(res, 403, { error: "Admin or county manager role required" });
        return sendJson(res, 200, { entries: store.listAuditLog(url.searchParams.get("limit") || 100) });
      }

      // ---------------- HL7 FHIR R4 Interoperability Endpoints ----------------
      if (req.method === "GET" && pathname === "/fhir/metadata") {
        return sendJson(
          res,
          200,
          {
            resourceType: "CapabilityStatement",
            status: "active",
            date: "2026-12-18",
            kind: "instance",
            fhirVersion: "4.0.1",
            format: ["application/fhir+json"],
            software: { name: "HatuaAI FHIR R4 Gateway", version: VERSION },
            rest: [
              {
                mode: "server",
                resource: [
                  { type: "Observation", interaction: [{ code: "read" }, { code: "update" }, { code: "search-type" }] },
                  { type: "ServiceRequest", interaction: [{ code: "search-type" }] },
                ],
              },
            ],
          },
          "application/fhir+json; charset=utf-8"
        );
      }

      const fhirObsIdMatch = /^\/(?:fhir\/)?Observation\/([A-Za-z0-9-]+)$/.exec(pathname);
      if (fhirObsIdMatch && req.method === "GET") {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin", "chp"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        const rec = store.getScreeningById(fhirObsIdMatch[1]);
        if (!rec) return sendJson(res, 404, { resourceType: "OperationOutcome", issue: [{ severity: "error", code: "not-found" }] }, "application/fhir+json");
        return sendJson(res, 200, rec.fhir, "application/fhir+json; charset=utf-8");
      }

      if (fhirObsIdMatch && req.method === "PUT") {
        const auth = resolveActor(req, ["chp", "supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        const obs = await readJsonBody(req);
        if (obs.resourceType !== "Observation") {
          return sendJson(res, 400, { error: "Expected FHIR R4 Observation" });
        }
        const ageExt = (obs.extension || []).find((x) => x.url?.endsWith("ageMonths"));
        const locExt = (obs.extension || []).find((x) => x.url?.endsWith("location"));
        const mapped = {
          id: fhirObsIdMatch[1],
          childId: obs.subject?.identifier?.value || "UNKNOWN-01",
          ageMonths: Number(ageExt?.valueDecimal ?? 12),
          sex: "U",
          date: obs.effectiveDateTime || new Date().toISOString(),
          location: locExt?.valueString || "",
          chpId: obs.performer?.[0]?.identifier?.value || "CHP-FHIR",
          consent: true,
          achieved: [],
          flags: [],
          riskFactors: [],
          result: {
            tier: obs.valueCodeableConcept?.text || "INCONCLUSIVE",
            reasons: (obs.note || []).map((n) => ({ level: "INFO", en: n.text, sw: n.text })),
            engine: VERSION,
          },
          joints: null,
          fhir: obs,
        };
        const check = validateScreening(mapped);
        if (!check.ok) return sendJson(res, 422, { error: "Invalid FHIR Observation fields", details: check.errors });
        const saved = store.upsertScreening(mapped, auth.actor);
        return sendJson(res, 200, saved.fhir, "application/fhir+json; charset=utf-8");
      }

      if (req.method === "GET" && pathname === "/fhir/Observation") {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        const list = store.listScreenings({ county: url.searchParams.get("county"), limit: 200 });
        return sendJson(
          res,
          200,
          {
            resourceType: "Bundle",
            type: "searchset",
            total: list.length,
            entry: list.map((r) => ({ resource: r.fhir })),
          },
          "application/fhir+json; charset=utf-8"
        );
      }

      if (req.method === "GET" && pathname === "/fhir/ServiceRequest") {
        const auth = resolveActor(req, ["supervisor", "clinician", "county_manager", "admin"]);
        if (auth.unauthorized) return sendJson(res, 401, { error: "Authentication required" });
        const refs = store.listReferrals({ county: url.searchParams.get("county"), status: url.searchParams.get("status"), limit: 200 });
        return sendJson(
          res,
          200,
          {
            resourceType: "Bundle",
            type: "searchset",
            total: refs.length,
            entry: refs.map((r) => ({ resource: JSON.parse(r.fhir_service_request_json) })),
          },
          "application/fhir+json; charset=utf-8"
        );
      }

      // ---------------- Static PWA & County Dashboard Serving ----------------
      if (req.method === "GET" || req.method === "HEAD") {
        let rel = pathname === "/" ? "/index.html" : pathname;
        if (rel.endsWith("/")) rel += "index.html";
        const safePath = path.resolve(PROJECT_ROOT, "." + rel);
        // Prevent directory traversal or serving server/.git/env internals
        const relFromRoot = path.relative(PROJECT_ROOT, safePath);
        if (
          !relFromRoot.startsWith("..") &&
          !relFromRoot.startsWith(".git") &&
          !relFromRoot.startsWith("server") &&
          !relFromRoot.startsWith(".env") &&
          fs.existsSync(safePath) &&
          fs.statSync(safePath).isFile()
        ) {
          const ext = path.extname(safePath).toLowerCase();
          res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
          if (req.method === "HEAD") return res.end();
          return fs.createReadStream(safePath).pipe(res);
        }
      }

      return sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const status = err.status || 500;
      return sendJson(res, status, { error: err.message || "Internal server error" });
    }
  });

  return { server, store };
}
