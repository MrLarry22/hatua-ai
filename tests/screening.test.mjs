// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";

import {
  jointAngle,
  normaliseFrame,
  framingGuidance,
  correctedAgeMonths,
  summariseSession,
  triage,
  overdueMilestones,
  asymmetry,
  validateScreening,
  recompute,
  toFhirObservation,
  toFhirBundle,
  LM,
} from "../app/screening.js";
import { extractKinematicFeatures, generateDemoFrames } from "../app/ml_features.js";
import { buildCaregiverPlan } from "../app/caregiver_plans.js";

const P = (x, y, v = 0.99) => ({
  x,
  y,
  z: 0,
  visibility: v,
});

// --------------------------------------------------
// Joint-angle & aspect-normalisation tests
// --------------------------------------------------

test("right angle is 90°", () => {
  assert.equal(Math.round(jointAngle(P(0, 1), P(0, 0), P(1, 0))), 90);
});

test("straight limb is 180°", () => {
  assert.equal(Math.round(jointAngle(P(0, 0), P(0, 1), P(0, 2))), 180);
});

test("degenerate input gives NaN", () => {
  assert.ok(Number.isNaN(jointAngle(P(0, 0), P(0, 0), P(1, 1))));
});

test("normaliseFrame corrects 16:9 aspect distortion on 2D angles", () => {
  const raw = [P(0.5, 0.5), P(0.5 + 0.2 / (16 / 9), 0.5), P(0.5, 0.5 + 0.2)];
  const norm = normaliseFrame(raw, 16 / 9);
  assert.equal(Math.round(jointAngle(norm[1], norm[0], norm[2])), 90);
});

// --------------------------------------------------
// Preterm age correction & milestone triage tests
// --------------------------------------------------

test("preterm birth (<37 weeks) adjusts milestone expectations until 24 months", () => {
  // 10-month-old born at 31 weeks (~2.1 months early) -> corrected age ~7.9 months
  const corr = correctedAgeMonths(10, 31);
  assert.ok(corr < 8.2 && corr > 7.5, `expected ~7.9, got ${corr}`);
  // Sitting (WHO 99th centile = 9.2 mo): overdue at 10 mo chronological, NOT overdue at 7.9 mo corrected
  const unadjusted = triage({ ageMonths: 10, achieved: [] });
  const adjusted = triage({ ageMonths: 10, gestationWeeks: 31, achieved: [] });
  assert.equal(unadjusted.tier, "RED");
  assert.equal(adjusted.tier, "AMBER"); // monitored + higher-risk surveillance
  assert.equal(adjusted.rescreenWeeks, 4);
});

test("walking alone overdue at 20 months triggers RED", () => {
  const r = triage({
    ageMonths: 20,
    achieved: ["sit", "standAssist", "walkAssist", "standAlone"],
  });
  assert.equal(r.tier, "RED");
  assert.equal(
    overdueMilestones(20, ["sit", "standAssist", "walkAssist", "standAlone"])[0].id,
    "walkAlone"
  );
});

test("typical 10-month-old is GREEN", () => {
  assert.equal(
    triage({
      ageMonths: 10,
      achieved: ["sit", "standAssist", "walkAssist"],
    }).tier,
    "GREEN"
  );
});

test("regression is always RED", () => {
  assert.equal(
    triage({
      ageMonths: 4,
      achieved: [],
      caregiverFlags: ["regression"],
    }).tier,
    "RED"
  );
});

test("asymmetry ratio", () => {
  assert.equal(asymmetry(100, 50), 0.5);
});

// --------------------------------------------------
// Motion-analysis & framing safety tests
// --------------------------------------------------

test("simulated right-knee contracture is flagged", () => {
  const s = summariseSession(generateDemoFrames("rightKneeContracture", 90));
  assert.ok(s.joints.leftKnee.max > 165, `left max ${s.joints.leftKnee.max}`);
  assert.ok(s.joints.rightKnee.max < 120, `right max ${s.joints.rightKnee.max}`);

  const r = triage({
    ageMonths: 8,
    achieved: ["sit", "standAssist", "walkAssist"],
    summary: s,
  });

  assert.notEqual(r.tier, "GREEN");
  assert.ok(
    r.reasons.some((x) => /right knee/i.test(x.en)),
    "Expected an English reason mentioning right knee"
  );
});

test("symmetric healthy movement stays GREEN", () => {
  const s = summariseSession(generateDemoFrames("typical", 90));
  const r = triage({
    ageMonths: 8,
    achieved: ["sit", "standAssist", "walkAssist"],
    summary: s,
  });
  assert.equal(r.tier, "GREEN");
});

test("marked left hemiparesis pattern triggers RED asymmetry", () => {
  const s = summariseSession(generateDemoFrames("leftHemiparesis", 90));
  const r = triage({
    ageMonths: 11,
    achieved: ["sit", "standAssist", "walkAssist"],
    summary: s,
  });
  assert.equal(r.tier, "RED");
  assert.ok(r.reasons.some((x) => x.code?.startsWith("asymmetry_marked")));
});

test("low-quality video never defaults to GREEN — triggers INCONCLUSIVE safety gate", () => {
  const s = summariseSession(generateDemoFrames("lowQuality", 90));
  const r = triage({
    ageMonths: 8,
    achieved: ["sit", "standAssist", "walkAssist"],
    summary: s,
  });
  assert.equal(r.tier, "INCONCLUSIVE");
});

test("framingGuidance detects full-body vs missing person", () => {
  const good = generateDemoFrames("typical", 1)[0];
  assert.equal(framingGuidance(good), "ok");
  assert.equal(framingGuidance([]), "noPerson");
});

// --------------------------------------------------
// Kinematic ML features & Caregiver plans
// --------------------------------------------------

test("extractKinematicFeatures computes bilateral ROM and movement variability without raw video", () => {
  const feat = extractKinematicFeatures(generateDemoFrames("leftHemiparesis", 90), {
    aspect: 1,
    durationSec: 3,
    ageMonths: 12,
  });
  assert.equal(feat.frameCount, 90);
  assert.ok(feat.elbowRomAsymmetry > 0.35);
  assert.ok(feat.movementVariabilityIndex > 0);
});

test("buildCaregiverPlan provides bilingual age-banded play guidance with non-forcing safety notice", () => {
  const plan = buildCaregiverPlan({
    ageMonths: 14,
    tier: "AMBER",
    reasons: [{ code: "limited_extension:rightKnee" }, { code: "asymmetry:knees" }],
  });
  assert.ok(plan.safetyNotice.en.includes("NEVER force"));
  assert.ok(plan.safetyNotice.sw.includes("USILAZIMISHE"));
  assert.ok(plan.activities.length >= 4);
});

// --------------------------------------------------
// Privacy validation, audit recompute & FHIR R4 tests
// --------------------------------------------------

test("validateScreening blocks PII and raw video/landmarks while accepting valid pseudonymous records", () => {
  const validRec = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    childId: "HH-0231-C2",
    ageMonths: 14,
    sex: "F",
    date: "2026-12-18T10:00:00.000Z",
    location: "Kisumu - Nyalenda B",
    chpId: "CHP-001",
    consent: true,
    achieved: ["sit", "standAssist", "walkAssist"],
    flags: ["stiffness"],
    riskFactors: [],
    result: { tier: "AMBER", reasons: [], engine: "0.4.0" },
    joints: null,
  };
  assert.equal(validateScreening(validRec).ok, true);

  const piiLeak = { ...validRec, childName: "Baby Jane", video: "blob:..." };
  const check = validateScreening(piiLeak);
  assert.equal(check.ok, false);
  assert.ok(check.errors.some((e) => e.includes("childName")));
  assert.ok(check.errors.some((e) => e.includes("video")));

  const audited = recompute(validRec);
  assert.equal(audited.tier, "AMBER");
});

test("FHIR Observation and RED ServiceRequest Bundle shapes", () => {
  const rec = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    childId: "HH-0102-C1",
    chpId: "CHP-07",
    date: "2026-12-18T09:00:00.000Z",
    ageMonths: 20,
    joints: { rightKnee: { min: 95, max: 112, arc: 17, samples: 60 } },
    result: {
      tier: "RED",
      reasons: [{ en: "Milestone overdue: Walking alone" }],
      engine: "0.4.0",
    },
  };
  const o = toFhirObservation(rec);
  assert.equal(o.resourceType, "Observation");
  assert.equal(o.valueCodeableConcept.text, "RED");
  assert.ok(o.component.length >= 2);

  const bundle = toFhirBundle(rec);
  assert.equal(bundle.resourceType, "Bundle");
  assert.equal(bundle.entry.length, 2);
  assert.equal(bundle.entry[1].resource.resourceType, "ServiceRequest");
  assert.equal(bundle.entry[1].resource.priority, "urgent");
});
