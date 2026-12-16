
// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";

import {
  jointAngle,
  summariseSession,
  triage,
  overdueMilestones,
  asymmetry,
  toFhirObservation,
  LM
} from "../app/screening.js";

const P = (x, y, v = 0.99) => ({
  x,
  y,
  z: 0,
  visibility: v
});

// --------------------------------------------------
// Joint-angle tests
// --------------------------------------------------

test("right angle is 90°", () => {
  assert.equal(
    Math.round(jointAngle(P(0, 1), P(0, 0), P(1, 0))),
    90
  );
});

test("straight limb is 180°", () => {
  assert.equal(
    Math.round(jointAngle(P(0, 0), P(0, 1), P(0, 2))),
    180
  );
});

test("degenerate input gives NaN", () => {
  assert.ok(
    Number.isNaN(jointAngle(P(0, 0), P(0, 0), P(1, 1)))
  );
});

// --------------------------------------------------
// Milestone and triage tests
// --------------------------------------------------

test("walking alone overdue at 20 months triggers RED", () => {
  const r = triage({
    ageMonths: 20,
    achieved: ["sit", "standAssist", "walkAssist", "standAlone"]
  });

  assert.equal(r.tier, "RED");

  assert.equal(
    overdueMilestones(
      20,
      ["sit", "standAssist", "walkAssist", "standAlone"]
    )[0].id,
    "walkAlone"
  );
});

test("typical 10-month-old is GREEN", () => {
  assert.equal(
    triage({
      ageMonths: 10,
      achieved: ["sit", "standAssist", "walkAssist"]
    }).tier,
    "GREEN"
  );
});

test("regression is always RED", () => {
  assert.equal(
    triage({
      ageMonths: 4,
      achieved: [],
      caregiverFlags: ["regression"]
    }).tier,
    "RED"
  );
});

test("asymmetry ratio", () => {
  assert.equal(asymmetry(100, 50), 0.5);
});

// --------------------------------------------------
// Synthetic movement data
// --------------------------------------------------

function synthFrames(kneeBentRight) {
  const frames = [];

  for (let i = 0; i < 60; i++) {
    const lm = Array.from(
      { length: 33 },
      () => P(0.5, 0.5, 0.0)
    );

    const t = (Math.sin(i / 6) + 1) / 2;

    // Simulate symmetric hip movement.
    // Hip angles range from approximately 100° to 160°.
    const hipAngle = (100 + 60 * t) * Math.PI / 180;

    // Keep shoulders anatomically above the hips.
    const shoulderAngle = Math.PI - hipAngle;

    // Left side
    lm[LM.L_HIP] = P(0.4, 0.5);

    lm[LM.L_SHOULDER] = P(
      0.4 - 0.2 * Math.sin(shoulderAngle),
      0.5 - 0.2 * Math.cos(shoulderAngle)
    );

    const leftA = (100 + 78 * t) * Math.PI / 180;

    lm[LM.L_KNEE] = P(0.4, 0.7);

    lm[LM.L_ANKLE] = P(
      0.4 + 0.2 * Math.sin(leftA),
      0.7 - 0.2 * Math.cos(leftA)
    );

    // Right side
    lm[LM.R_HIP] = P(0.6, 0.5);

    lm[LM.R_SHOULDER] = P(
      0.6 + 0.2 * Math.sin(shoulderAngle),
      0.5 - 0.2 * Math.cos(shoulderAngle)
    );

    const rightA = (
      kneeBentRight ? 95 + 10 * t : 100 + 78 * t
    ) * Math.PI / 180;

    lm[LM.R_KNEE] = P(0.6, 0.7);

    lm[LM.R_ANKLE] = P(
      0.6 + 0.2 * Math.sin(rightA),
      0.7 - 0.2 * Math.cos(rightA)
    );

    frames.push(lm);
  }

  return frames;
}

// --------------------------------------------------
// Motion-analysis tests
// --------------------------------------------------

test("simulated right-knee contracture is flagged", () => {
  const s = summariseSession(synthFrames(true));

  assert.ok(
    s.joints.leftKnee.max > 170,
    `left max ${s.joints.leftKnee.max}`
  );

  assert.ok(
    s.joints.rightKnee.max < 120,
    `right max ${s.joints.rightKnee.max}`
  );

  const r = triage({
    ageMonths: 8,
    achieved: ["sit", "standAssist", "walkAssist"],
    summary: s
  });

  assert.notEqual(r.tier, "GREEN");

  assert.ok(
    r.reasons.some((x) => /right knee/i.test(x.en)),
    "Expected an English reason mentioning right knee"
  );
});

test("symmetric healthy movement stays GREEN", () => {
  const s = summariseSession(synthFrames(false));

  const r = triage({
    ageMonths: 8,
    achieved: ["sit", "standAssist", "walkAssist"],
    summary: s
  });

  assert.equal(r.tier, "GREEN");
});

// --------------------------------------------------
// FHIR test
// --------------------------------------------------

test("FHIR Observation shape", () => {
  const o = toFhirObservation({
    id: "x",
    childId: "c",
    chpId: "p",
    date: "2026-01-01",
    ageMonths: 9,
    result: {
      tier: "AMBER",
      reasons: [{ en: "r" }],
      engine: "0"
    }
  });

  assert.equal(o.resourceType, "Observation");
  assert.equal(o.valueCodeableConcept.text, "AMBER");
});
