// HatuaAI Full-Stack Backend API, RBAC, FHIR R4, MEL & Privacy Integration Tests
// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import { createHatuaServer } from "../server/app.mjs";
import { signJwt } from "../server/auth.mjs";

async function startTestServer(opts = {}) {
  const { server, store } = createHatuaServer({
    dbPath: ":memory:",
    seedDemoUsers: true,
    requireAuth: true,
    authSecret: "test-unicef-secret-2026",
    ...opts,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const close = () =>
    new Promise((resolve) => {
      server.close(() => {
        store.close();
        resolve();
      });
    });
  return { baseUrl, store, close };
}

test("API health & FHIR R4 CapabilityStatement return version and applied migrations", async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const h = await fetch(`${baseUrl}/api/v1/health`).then((r) => r.json());
    assert.equal(h.status, "ok");
    assert.equal(h.migrations[0].version, "001_initial_schema");

    const cap = await fetch(`${baseUrl}/fhir/metadata`).then((r) => r.json());
    assert.equal(cap.resourceType, "CapabilityStatement");
    assert.equal(cap.fhirVersion, "4.0.1");
  } finally {
    await close();
  }
});

test("RBAC blocks unauthenticated requests & enforces PII/video privacy firewall", async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const unauth = await fetch(`${baseUrl}/api/v1/screenings`);
    assert.equal(unauth.status, 401);

    // CHP attempts to upload forbidden PII (childName) -> must be rejected with 422
    const badRes = await fetch(`${baseUrl}/api/v1/screenings/123e4567-e89b-12d3-a456-426614174001`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer chp-demo-token",
      },
      body: JSON.stringify({
        id: "123e4567-e89b-12d3-a456-426614174001",
        childId: "HH-101-C1",
        childName: "Real Child Name",
        ageMonths: 12,
        date: "2026-12-18T10:00:00.000Z",
        consent: true,
        result: { tier: "GREEN", reasons: [], engine: "0.4.0" },
      }),
    });
    assert.equal(badRes.status, 422);
    const errBody = await badRes.json();
    assert.ok(errBody.details.some((d) => d.includes("childName")));
  } finally {
    await close();
  }
});

test("End-to-end screening sync, RED referral workflow, MEL KPIs, small-cell suppression, and DHIS2 export", async () => {
  const { baseUrl, store, close } = await startTestServer();
  try {
    // 1. CHP syncs a RED screening
    const recId = "123e4567-e89b-12d3-a456-426614174099";
    const putRes = await fetch(`${baseUrl}/api/v1/screenings/${recId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer chp-demo-token",
      },
      body: JSON.stringify({
        id: recId,
        childId: "HH-044-C1",
        ageMonths: 20,
        sex: "F",
        date: "2026-12-01T08:00:00.000Z",
        location: "Kisumu – Nyalenda B",
        chpId: "CHP-001",
        consent: true,
        achieved: ["sit", "standAssist", "walkAssist", "standAlone"],
        flags: [],
        riskFactors: [],
        result: {
          tier: "RED",
          reasons: [{ code: "milestone_overdue:walkAlone", level: "RED", en: "Milestone overdue: Walking alone" }],
          engine: "0.4.0",
        },
        joints: null,
      }),
    });
    assert.equal(putRes.status, 200);
    const saved = await putRes.json();
    assert.equal(saved.result.serverRecomputedTier, "RED");
    assert.equal(saved.referral.status, "referred");

    // 2. Public stats endpoint suppresses cell count 1 as "<5"
    const pub = await fetch(`${baseUrl}/api/v1/stats/public`).then((r) => r.json());
    assert.equal(pub.uniqueChildrenScreened, "<5");
    assert.equal(pub.tierDistribution.RED, "<5");

    // 3. CHP cannot update clinician referral outcome (403 Forbidden)
    const chpPatch = await fetch(`${baseUrl}/api/v1/referrals/${recId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer chp-demo-token",
      },
      body: JSON.stringify({ status: "confirmed" }),
    });
    assert.equal(chpPatch.status, 403);

    // 4. Clinician updates referral to "confirmed" within 10 days
    const clinPatch = await fetch(`${baseUrl}/api/v1/referrals/${recId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer clinician-demo-token",
      },
      body: JSON.stringify({
        status: "confirmed",
        attendedAt: "2026-12-11T10:00:00.000Z",
        facility: "JOOTRH Paediatric Physiotherapy",
        clinicianNotes: "Spastic diplegia pattern; started weekly physiotherapy",
      }),
    });
    assert.equal(clinPatch.status, 200);
    const updatedRef = await clinPatch.json();
    assert.equal(updatedRef.status, "confirmed");

    // 5. Signed JWT for County Manager fetches MEL KPIs and DHIS2 dataValueSet
    const mgrJwt = signJwt(
      { sub: "MGR-JWT", role: "county_manager", county: "Kisumu", exp: Math.floor(Date.now() / 1000) + 600 },
      "test-unicef-secret-2026"
    );
    const mel = await fetch(`${baseUrl}/api/v1/stats/mel`, {
      headers: { Authorization: `Bearer ${mgrJwt}` },
    }).then((r) => r.json());
    assert.equal(mel.OP3_uniqueChildrenScreened, 1);
    assert.equal(mel.OC1_referralCompletion30d.rate, 1);
    assert.equal(mel.OC3_routineRedPpv.ppv, 1);
    assert.equal(mel.engineAuditConcordanceRate, 1);

    const dhis = await fetch(`${baseUrl}/api/v1/exports/dhis2`, {
      headers: { Authorization: `Bearer ${mgrJwt}` },
    }).then((r) => r.json());
    assert.equal(dhis.dataSet, "HATUA_CHILD_MOTOR_SCREENING_V1");
    assert.ok(dhis.dataValues.some((v) => v.dataElement === "HATUA_MOTOR_SCREEN_RED" && v.value === "1"));

    // 6. FHIR ServiceRequest search Bundle works
    const srBundle = await fetch(`${baseUrl}/fhir/ServiceRequest`, {
      headers: { Authorization: `Bearer ${mgrJwt}` },
    }).then((r) => r.json());
    assert.equal(srBundle.resourceType, "Bundle");
    assert.equal(srBundle.total, 1);

    // 7. Append-only audit_log trigger blocks tampering
    assert.throws(() => {
      store.db.exec("DELETE FROM audit_log");
    }, /append-only/);
  } finally {
    await close();
  }
});
