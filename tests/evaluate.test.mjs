// HatuaAI Biostatistical & Usability Evaluation CLI Unit Tests
// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseCsv,
  wilson95,
  evaluateAccuracy,
  evaluateDiagnostic,
  evaluateSus,
  evaluateTiming,
} from "../tools/evaluate.mjs";
import { runComputationalBenchmarks } from "../tools/run_bench.mjs";

test("runComputationalBenchmarks reproducibly verifies 144 angle pairs and 120 triage scenarios", () => {
  const { accuracyReport, diagnosticReport } = runComputationalBenchmarks({ writeFiles: false });
  assert.equal(accuracyReport.n, 144);
  assert.ok(accuracyReport.maeDeg <= 2.0, `expected MAE <= 2.0 deg, got ${accuracyReport.maeDeg}`);
  assert.equal(accuracyReport.meetsTargetLeq8Deg, true);
  assert.equal(diagnosticReport.totalEnrolled, 120);
  assert.equal(diagnosticReport.excludingInconclusive.sensitivity.proportion, 1);
  assert.ok(diagnosticReport.excludingInconclusive.specificity.proportion >= 0.85);
});

test("evaluateAccuracy computes MAE, bias, and Bland-Altman 95% limits", () => {
  const csv = `participant_code,joint,goniometer_deg,ai_deg,fps
V01,knee,175,172,24
V01,knee,90,94,24
V02,elbow,180,176,22
V02,elbow,135,138,22`;
  const r = evaluateAccuracy(parseCsv(csv));
  assert.equal(r.n, 4);
  assert.equal(r.participants, 2);
  assert.equal(r.maeDeg, 3.5);
  assert.equal(r.meetsTargetLeq8Deg, true);
  assert.equal(r.medianFps, 23);
  assert.equal(r.blandAltman95LimitsDeg.length, 2);
});

test("evaluateDiagnostic computes sensitivity, specificity, Wilson 95% CIs, and INCONCLUSIVE handling", () => {
  const csv = `study_child_code,hatua_tier,physio_reference
C1,RED,positive
C2,AMBER,positive
C3,RED,positive
C4,GREEN,positive
C5,GREEN,negative
C6,GREEN,negative
C7,GREEN,negative
C8,AMBER,negative
C9,INCONCLUSIVE,positive`;
  const r = evaluateDiagnostic(parseCsv(csv));
  assert.equal(r.totalEnrolled, 9);
  assert.equal(r.inconclusiveCount, 1);
  // Conclusive only: 3 TP, 1 FN -> sensitivity 0.75; 3 TN, 1 FP -> specificity 0.75
  assert.equal(r.excludingInconclusive.sensitivity.proportion, 0.75);
  assert.equal(r.excludingInconclusive.specificity.proportion, 0.75);
  // Intent-to-refer (INCONCLUSIVE treated as positive): 4 TP, 1 FN -> sensitivity 0.80
  assert.equal(r.intentToReferInconclusivePositive.sensitivity.proportion, 0.8);
});

test("evaluateSus computes Brooke 1996 0-100 System Usability Scale score", () => {
  // All best answers (odd=5, even=1) -> 100; neutral (all 3) -> 50
  const csv = `chp_code,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10
CHP1,5,1,5,1,5,1,5,1,5,1
CHP2,3,3,3,3,3,3,3,3,3,3`;
  const r = evaluateSus(parseCsv(csv));
  assert.equal(r.n, 2);
  assert.equal(r.meanSus, 75);
  assert.equal(r.meetsTargetGeq70, true);
});

test("evaluateTiming computes median seconds and target <= 300s", () => {
  const csv = `session_code,duration_seconds
T1,165
T2,180
T3,210`;
  const r = evaluateTiming(parseCsv(csv));
  assert.equal(r.n, 3);
  assert.equal(r.medianSeconds, 180);
  assert.equal(r.medianMinutes, 3);
  assert.equal(r.meetsTargetLeq300Sec, true);
});

test("wilson95 produces bounded [0,1] confidence intervals", () => {
  const ci = wilson95(85, 100);
  assert.equal(ci.proportion, 0.85);
  assert.ok(ci.ci95Low > 0.76 && ci.ci95Low < 0.85);
  assert.ok(ci.ci95High > 0.85 && ci.ci95High < 0.91);
});
