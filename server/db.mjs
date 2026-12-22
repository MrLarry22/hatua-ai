// HatuaAI Database Layer (Node built-in SQLite + PostgreSQL DDL parity)
// SPDX-License-Identifier: MIT
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  correctedAgeMonths,
  recompute,
  toFhirObservation,
  toFhirBundle,
} from "../app/screening.js";
import { hashToken } from "./auth.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SQLITE_MIGRATION_001 = path.join(__dirname, "migrations", "001_initial_schema.sqlite.sql");

export const REFERRAL_STATUSES = [
  "referred",
  "attended",
  "confirmed",
  "not_confirmed",
  "lost_to_follow_up",
];

/** Extract county prefix from "Kisumu – Nyalenda B" or "Kisumu - Manyatta" -> "Kisumu". */
export function parseCounty(location = "") {
  const s = String(location || "").trim();
  if (!s) return "Unspecified";
  const parts = s.split(/\s*[–—-]\s*/);
  return (parts[0] || "Unspecified").trim().slice(0, 80);
}

/** Suppress non-zero cells < 5 on public aggregate endpoints to prevent re-identification. */
export function suppressSmallCell(n, minCell = 5) {
  if (!Number.isFinite(n) || n === 0) return 0;
  return n < minCell ? `<${minCell}` : n;
}

export function createStore({ dbPath = ":memory:", seedDemoUsers = true } = {}) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

  const sql = fs.readFileSync(SQLITE_MIGRATION_001, "utf8");
  db.exec(sql);
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)"
  ).run("001_initial_schema", new Date().toISOString());

  if (seedDemoUsers) {
    const now = new Date().toISOString();
    const demoUsers = [
      { id: "CHP-001", username: "chp_nyalenda", role: "chp", county: "Kisumu", chu: "Nyalenda B", token: "chp-demo-token", sex: "F" },
      { id: "CLIN-001", username: "physio_kisumu", role: "clinician", county: "Kisumu", chu: "JOOTRH Rehab", token: "clinician-demo-token", sex: "F" },
      { id: "MGR-001", username: "county_focal_kisumu", role: "county_manager", county: "Kisumu", chu: "", token: "county-demo-token", sex: "F" },
      { id: "ADM-001", username: "hatua_admin", role: "admin", county: "*", chu: "", token: "admin-demo-token", sex: "M" },
    ];
    const insUser = db.prepare(`
      INSERT OR IGNORE INTO users (id, username, role, county, chu, token_hash, training_completed, sex, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, ?)
    `);
    for (const u of demoUsers) {
      insUser.run(u.id, u.username, u.role, u.county, u.chu, hashToken(u.token), u.sex, now);
    }
  }

  function logAudit({ actorId = "anonymous", actorRole = "public", action, resourceType, resourceId, county = "*", details = {} }) {
    db.prepare(`
      INSERT INTO audit_log (ts, actor_id, actor_role, action, resource_type, resource_id, county, details_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      new Date().toISOString(),
      String(actorId),
      String(actorRole),
      String(action),
      String(resourceType),
      String(resourceId),
      String(county),
      JSON.stringify(details)
    );
  }

  function findUserByTokenHash(tokenHash) {
    return db.prepare("SELECT * FROM users WHERE token_hash = ? AND active = 1").get(tokenHash) || null;
  }

  function upsertScreening(rec, actor = { id: "chp-sync", role: "chp", county: "*" }) {
    const now = new Date().toISOString();
    const county = rec.county || parseCounty(rec.location);
    const assessedAge =
      rec.result?.assessedAgeMonths ?? correctedAgeMonths(rec.ageMonths, rec.gestationWeeks ?? null);
    const recomputed = recompute(rec);
    const fhirObs = rec.fhir || toFhirObservation(rec);
    const bundle = toFhirBundle({ ...rec, fhir: fhirObs });
    const dataComplete = Boolean(rec.childId && Number.isFinite(rec.ageMonths) && rec.location && rec.chpId) ? 1 : 0;

    db.prepare(`
      INSERT INTO screenings (
        id, child_id, age_months, gestation_weeks, assessed_age_months, sex, county, location, chp_id,
        screened_at, tier, server_recomputed_tier, reasons_json, achieved_json, flags_json,
        risk_factors_json, joints_json, kinematics_json, fhir_observation_json, engine_version,
        consent, data_complete, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        age_months = excluded.age_months,
        gestation_weeks = excluded.gestation_weeks,
        assessed_age_months = excluded.assessed_age_months,
        sex = excluded.sex,
        county = excluded.county,
        location = excluded.location,
        chp_id = excluded.chp_id,
        screened_at = excluded.screened_at,
        tier = excluded.tier,
        server_recomputed_tier = excluded.server_recomputed_tier,
        reasons_json = excluded.reasons_json,
        achieved_json = excluded.achieved_json,
        flags_json = excluded.flags_json,
        risk_factors_json = excluded.risk_factors_json,
        joints_json = excluded.joints_json,
        kinematics_json = excluded.kinematics_json,
        fhir_observation_json = excluded.fhir_observation_json,
        engine_version = excluded.engine_version,
        data_complete = excluded.data_complete,
        updated_at = excluded.updated_at
    `).run(
      rec.id,
      rec.childId,
      rec.ageMonths,
      rec.gestationWeeks ?? null,
      assessedAge,
      rec.sex || "U",
      county,
      rec.location || "",
      rec.chpId || "",
      rec.date,
      rec.result.tier,
      recomputed.tier,
      JSON.stringify(rec.result.reasons || []),
      JSON.stringify(rec.achieved || []),
      JSON.stringify(rec.flags || []),
      JSON.stringify(rec.riskFactors || []),
      rec.joints ? JSON.stringify(rec.joints) : null,
      rec.kinematics ? JSON.stringify(rec.kinematics) : null,
      JSON.stringify(fhirObs),
      rec.result.engine || "0.4.0",
      dataComplete,
      now,
      now
    );

    if (rec.result.tier === "RED") {
      const srEntry = bundle.entry.find((e) => e.resource?.resourceType === "ServiceRequest");
      const sr = srEntry ? srEntry.resource : { resourceType: "ServiceRequest", id: `${rec.id}-ref` };
      const refPatch = rec.referral || {};
      const status = REFERRAL_STATUSES.includes(refPatch.status) ? refPatch.status : "referred";
      db.prepare(`
        INSERT INTO referrals (
          id, screening_id, child_id, age_months, assessed_age_months, sex, county, location, chp_id,
          status, priority, referred_at, attended_at, outcome_at, facility, clinician_notes,
          fhir_service_request_json, updated_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'urgent', ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(screening_id) DO UPDATE SET
          status = COALESCE(?, referrals.status),
          attended_at = COALESCE(?, referrals.attended_at),
          outcome_at = COALESCE(?, referrals.outcome_at),
          facility = CASE WHEN ? != '' THEN ? ELSE referrals.facility END,
          updated_at = excluded.updated_at
      `).run(
        `${rec.id}-ref`,
        rec.id,
        rec.childId,
        rec.ageMonths,
        assessedAge,
        rec.sex || "U",
        county,
        rec.location || "",
        rec.chpId || "",
        status,
        refPatch.referredAt || rec.date,
        refPatch.attendedAt || null,
        refPatch.outcomeAt || null,
        refPatch.facility || "",
        refPatch.notes || "",
        JSON.stringify(sr),
        actor.id,
        now,
        refPatch.status && REFERRAL_STATUSES.includes(refPatch.status) ? refPatch.status : null,
        refPatch.attendedAt || null,
        refPatch.outcomeAt || null,
        refPatch.facility || "",
        refPatch.facility || ""
      );
    }

    logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "screening.upsert",
      resourceType: "Screening",
      resourceId: rec.id,
      county,
      details: { tier: rec.result.tier, recomputedTier: recomputed.tier },
    });

    return getScreeningById(rec.id);
  }

  function hydrateScreening(row, refRow = null) {
    if (!row) return null;
    const ref =
      refRow ||
      db.prepare("SELECT * FROM referrals WHERE screening_id = ?").get(row.id) ||
      null;
    return {
      id: row.id,
      childId: row.child_id,
      ageMonths: row.age_months,
      gestationWeeks: row.gestation_weeks,
      assessedAgeMonths: row.assessed_age_months,
      sex: row.sex,
      county: row.county,
      location: row.location,
      chpId: row.chp_id,
      date: row.screened_at,
      achieved: JSON.parse(row.achieved_json),
      flags: JSON.parse(row.flags_json),
      riskFactors: JSON.parse(row.risk_factors_json),
      joints: row.joints_json ? JSON.parse(row.joints_json) : null,
      kinematics: row.kinematics_json ? JSON.parse(row.kinematics_json) : null,
      result: {
        tier: row.tier,
        serverRecomputedTier: row.server_recomputed_tier,
        reasons: JSON.parse(row.reasons_json),
        engine: row.engine_version,
        assessedAgeMonths: row.assessed_age_months,
      },
      fhir: JSON.parse(row.fhir_observation_json),
      referral: ref
        ? {
            id: ref.id,
            status: ref.status,
            priority: ref.priority,
            referredAt: ref.referred_at,
            attendedAt: ref.attended_at,
            outcomeAt: ref.outcome_at,
            facility: ref.facility,
            clinicianNotes: ref.clinician_notes,
            updatedBy: ref.updated_by,
            updatedAt: ref.updated_at,
          }
        : null,
    };
  }

  function getScreeningById(id) {
    const row = db.prepare("SELECT * FROM screenings WHERE id = ?").get(id);
    return hydrateScreening(row);
  }

  function listScreenings({ county = null, tier = null, sex = null, limit = 500 } = {}) {
    const clauses = [];
    const params = [];
    if (county && county !== "*") {
      clauses.push("LOWER(county) = LOWER(?)");
      params.push(county);
    }
    if (tier) {
      clauses.push("tier = ?");
      params.push(tier);
    }
    if (sex) {
      clauses.push("sex = ?");
      params.push(sex);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const lim = Math.min(2000, Math.max(1, Number(limit) || 500));
    const rows = db
      .prepare(`SELECT * FROM screenings ${where} ORDER BY screened_at DESC LIMIT ?`)
      .all(...params, lim);
    return rows.map((r) => hydrateScreening(r));
  }

  function listReferrals({ county = null, status = null, limit = 500 } = {}) {
    const clauses = [];
    const params = [];
    if (county && county !== "*") {
      clauses.push("LOWER(county) = LOWER(?)");
      params.push(county);
    }
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const lim = Math.min(1000, Math.max(1, Number(limit) || 500));
    return db
      .prepare(`SELECT * FROM referrals ${where} ORDER BY referred_at DESC LIMIT ?`)
      .all(...params, lim);
  }

  function updateReferral(screeningId, patch, actor = { id: "clinician", role: "clinician" }) {
    const existing = db.prepare("SELECT * FROM referrals WHERE screening_id = ?").get(screeningId);
    if (!existing) return null;
    const status = patch.status || existing.status;
    if (!REFERRAL_STATUSES.includes(status)) {
      throw new Error(`Invalid referral status: ${status}`);
    }
    const now = new Date().toISOString();
    let attendedAt = patch.attendedAt ?? existing.attended_at;
    let outcomeAt = patch.outcomeAt ?? existing.outcome_at;
    if (["attended", "confirmed", "not_confirmed"].includes(status) && !attendedAt) {
      attendedAt = now;
    }
    if (["confirmed", "not_confirmed", "lost_to_follow_up"].includes(status) && !outcomeAt) {
      outcomeAt = now;
    }
    const facility = patch.facility != null ? String(patch.facility).slice(0, 160) : existing.facility;
    const notes =
      patch.clinicianNotes != null ? String(patch.clinicianNotes).slice(0, 500) : existing.clinician_notes;

    db.prepare(`
      UPDATE referrals
      SET status = ?, attended_at = ?, outcome_at = ?, facility = ?, clinician_notes = ?, updated_by = ?, updated_at = ?
      WHERE screening_id = ?
    `).run(status, attendedAt, outcomeAt, facility, notes, actor.id, now, screeningId);

    logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "referral.status_update",
      resourceType: "Referral",
      resourceId: existing.id,
      county: existing.county,
      details: { previousStatus: existing.status, newStatus: status, facility },
    });

    return db.prepare("SELECT * FROM referrals WHERE screening_id = ?").get(screeningId);
  }

  function recordConsentEvent({ id, date, accepted, location = "", chpId = "" }) {
    const evtId = id || crypto.randomUUID();
    const county = parseCounty(location);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO consent_events (id, event_date, accepted, county, location, chp_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(evtId, date || now, accepted ? 1 : 0, county, String(location).slice(0, 120), String(chpId).slice(0, 64), now);
    return { id: evtId, accepted: !!accepted, county };
  }

  /**
   * Compute MEL Logframe KPIs (OP1–OP5, OC1–OC3, OC6, Q4, EQ2) from real DB records.
   */
  function computeMelStats({ county = null } = {}) {
    const where = county && county !== "*" ? "WHERE LOWER(county) = LOWER(?)" : "";
    const params = county && county !== "*" ? [county] : [];

    const scr = db.prepare(`SELECT * FROM screenings ${where}`).all(...params);
    const refs = db.prepare(`SELECT * FROM referrals ${where}`).all(...params);
    const consents = db.prepare(`SELECT * FROM consent_events ${where}`).all(...params);
    const trainedChps = db
      .prepare(
        `SELECT COUNT(*) AS n FROM users WHERE role = 'chp' AND training_completed = 1 ${
          county && county !== "*" ? "AND LOWER(county) = LOWER(?)" : ""
        }`
      )
      .get(...params).n;

    const uniqueChildren = new Set(scr.map((r) => r.child_id)).size;
    const activeChps = new Set(scr.map((r) => r.chp_id).filter(Boolean)).size;
    const byTier = { GREEN: 0, AMBER: 0, RED: 0, INCONCLUSIVE: 0 };
    const bySex = { F: 0, M: 0, U: 0 };
    for (const r of scr) {
      byTier[r.tier] = (byTier[r.tier] || 0) + 1;
      bySex[r.sex] = (bySex[r.sex] || 0) + 1;
    }

    // OC1: Referral completion within 30 days
    const completedWithin30d = (list) => {
      if (!list.length) return { completed: 0, total: 0, rate: null };
      let comp = 0;
      for (const r of list) {
        if (["attended", "confirmed", "not_confirmed"].includes(r.status) && r.attended_at) {
          const days = (Date.parse(r.attended_at) - Date.parse(r.referred_at)) / 864e5;
          if (days <= 30) comp++;
        }
      }
      return { completed: comp, total: list.length, rate: Math.round((comp / list.length) * 1000) / 1000 };
    };

    const oc1All = completedWithin30d(refs);
    const oc1Girls = completedWithin30d(refs.filter((r) => r.sex === "F"));
    const oc1Boys = completedWithin30d(refs.filter((r) => r.sex === "M"));

    // OC2: Median corrected age at RED referral
    const redAges = refs.map((r) => Number(r.assessed_age_months)).sort((a, b) => a - b);
    const medianAgeAtReferral = redAges.length ? redAges[Math.floor(redAges.length / 2)] : null;

    // OC3: Routine PPV among confirmed vs not_confirmed
    const confirmed = refs.filter((r) => r.status === "confirmed").length;
    const notConfirmed = refs.filter((r) => r.status === "not_confirmed").length;
    const routinePpv =
      confirmed + notConfirmed > 0
        ? Math.round((confirmed / (confirmed + notConfirmed)) * 1000) / 1000
        : null;

    // OC6: Caregiver acceptability
    const acceptedConsents = consents.filter((c) => c.accepted === 1).length;
    const acceptabilityRate =
      consents.length > 0 ? Math.round((acceptedConsents / consents.length) * 1000) / 1000 : null;

    // Q4: Data completeness & server recompute concordance
    const completeCount = scr.filter((r) => r.data_complete === 1).length;
    const completenessRate = scr.length ? Math.round((completeCount / scr.length) * 1000) / 1000 : null;
    const concordantCount = scr.filter((r) => r.tier === r.server_recomputed_tier).length;

    // EQ2: Girls vs boys referral completion parity ratio
    const parityRatio =
      oc1Girls.rate != null && oc1Boys.rate != null && oc1Boys.rate > 0
        ? Math.round((oc1Girls.rate / oc1Boys.rate) * 100) / 100
        : null;

    return {
      generatedAt: new Date().toISOString(),
      county: county || "*",
      OP1_trainedChps: trainedChps,
      OP2_activeChps: activeChps,
      OP3_uniqueChildrenScreened: uniqueChildren,
      totalScreenings: scr.length,
      OP4_tierDistribution: byTier,
      sexDistribution: bySex,
      OC1_referralCompletion30d: oc1All,
      OC2_medianAgeAtRedReferralMonths: medianAgeAtReferral,
      OC3_routineRedPpv: { confirmed, notConfirmed, ppv: routinePpv },
      OC6_caregiverAcceptability: { accepted: acceptedConsents, totalApproached: consents.length, rate: acceptabilityRate },
      Q4_dataCompletenessRate: completenessRate,
      engineAuditConcordanceRate: scr.length ? Math.round((concordantCount / scr.length) * 1000) / 1000 : null,
      EQ2_genderReferralParity: {
        girlsRate: oc1Girls.rate,
        boysRate: oc1Boys.rate,
        parityRatio,
      },
    };
  }

  /** Public de-identified statistics with <5 small-cell suppression. */
  function computePublicStats() {
    const mel = computeMelStats();
    return {
      generatedAt: mel.generatedAt,
      smallCellSuppressionThreshold: 5,
      uniqueChildrenScreened: suppressSmallCell(mel.OP3_uniqueChildrenScreened),
      activeChps: suppressSmallCell(mel.OP2_activeChps),
      tierDistribution: {
        GREEN: suppressSmallCell(mel.OP4_tierDistribution.GREEN),
        AMBER: suppressSmallCell(mel.OP4_tierDistribution.AMBER),
        RED: suppressSmallCell(mel.OP4_tierDistribution.RED),
        INCONCLUSIVE: suppressSmallCell(mel.OP4_tierDistribution.INCONCLUSIVE),
      },
    };
  }

  /** Export KHIS / DHIS2 dataValueSet JSON aggregated by Community Health Unit and month (YYYYMM). */
  function exportDhis2DataValueSet({ county = null } = {}) {
    const list = listScreenings({ county, limit: 2000 });
    const buckets = new Map();
    for (const r of list) {
      const period = r.date.slice(0, 7).replace("-", ""); // YYYYMM
      const orgUnit = (r.location || r.county || "CHU_UNSPECIFIED")
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      const key = `${orgUnit}|${period}`;
      if (!buckets.has(key)) {
        buckets.set(key, { orgUnit, period, TOTAL: 0, GREEN: 0, AMBER: 0, RED: 0, INCONCLUSIVE: 0 });
      }
      const b = buckets.get(key);
      b.TOTAL++;
      b[r.result.tier] = (b[r.result.tier] || 0) + 1;
    }

    const dataValues = [];
    for (const b of buckets.values()) {
      for (const code of ["TOTAL", "GREEN", "AMBER", "RED", "INCONCLUSIVE"]) {
        dataValues.push({
          dataElement: `HATUA_MOTOR_SCREEN_${code}`,
          period: b.period,
          orgUnit: b.orgUnit,
          value: String(b[code] || 0),
        });
      }
    }
    return {
      dataSet: "HATUA_CHILD_MOTOR_SCREENING_V1",
      completeDate: new Date().toISOString().slice(0, 10),
      dataValues,
    };
  }

  function listAuditLog(limit = 100) {
    const lim = Math.min(500, Math.max(1, Number(limit) || 100));
    return db
      .prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?")
      .all(lim)
      .map((r) => ({ ...r, details: JSON.parse(r.details_json) }));
  }

  function getMigrationVersions() {
    return db.prepare("SELECT * FROM schema_migrations ORDER BY version").all();
  }

  function close() {
    db.close();
  }

  return {
    db,
    logAudit,
    findUserByTokenHash,
    upsertScreening,
    getScreeningById,
    listScreenings,
    listReferrals,
    updateReferral,
    recordConsentEvent,
    computeMelStats,
    computePublicStats,
    exportDhis2DataValueSet,
    listAuditLog,
    getMigrationVersions,
    close,
  };
}
