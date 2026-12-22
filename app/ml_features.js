// HatuaAI kinematic feature extraction & demo motion generator.
// SPDX-License-Identifier: MIT
//
// Bridges today's explainable rules engine (app/screening.js) with the v1.0
// infant-tuned ML classifier and federated-learning pipeline. Extracts an
// auditable, privacy-preserving kinematic feature vector from 33-point
// MediaPipe Pose landmarks in memory — raw frames and landmarks are discarded.

import {
  LM,
  JOINTS,
  THRESHOLDS,
  normaliseFrame,
  frameAngles,
  isQualityFrame,
  percentile,
  asymmetry,
  correctedAgeMonths,
} from "./screening.js";

export const FEATURE_SCHEMA_VERSION = "1.0.0";

const round3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);
const visible = (p, t = THRESHOLDS.minVisibility) => !!p && (p.visibility ?? 1) >= t;

/**
 * Extract a standardized 28-feature kinematic summary from a landmark sequence.
 * Inspired by quantitative General Movements Assessment (GMA) kinematics:
 * measures limb excursion, bilateral symmetry, angular velocity variability
 * (complexity/fluency proxy), and postural midline balance.
 *
 * NOTE: Exploratory research features — clinical triage decisions in v0.4.0 are
 * governed strictly by the deterministic safety rules in screening.js.
 */
export function extractKinematicFeatures(
  frames,
  { aspect = 1, durationSec = null, ageMonths = null, gestationWeeks = null } = {}
) {
  const n = Array.isArray(frames) ? frames.length : 0;
  const dt = durationSec && n > 1 ? durationSec / (n - 1) : 1 / 30;
  const effAge =
    ageMonths != null ? correctedAgeMonths(ageMonths, gestationWeeks) : null;

  const angleSeries = Object.fromEntries(Object.keys(JOINTS).map((k) => [k, []]));
  const angVelSeries = Object.fromEntries(Object.keys(JOINTS).map((k) => [k, []]));
  const wristDisp = { left: [], right: [] };
  const ankleDisp = { left: [], right: [] };

  let prevLm = null;
  let prevAng = null;
  let qualityCount = 0;

  for (const raw of frames || []) {
    const lm = normaliseFrame(raw, aspect);
    if (isQualityFrame(lm)) qualityCount++;
    const ang = frameAngles(lm);

    for (const k of Object.keys(JOINTS)) {
      if (ang[k] != null) {
        angleSeries[k].push(ang[k]);
        if (prevAng && prevAng[k] != null && dt > 0) {
          angVelSeries[k].push(Math.abs(ang[k] - prevAng[k]) / dt);
        }
      }
    }

    if (prevLm) {
      if (visible(lm[LM.L_WRIST]) && visible(prevLm[LM.L_WRIST])) {
        wristDisp.left.push(
          Math.hypot(lm[LM.L_WRIST].x - prevLm[LM.L_WRIST].x, lm[LM.L_WRIST].y - prevLm[LM.L_WRIST].y)
        );
      }
      if (visible(lm[LM.R_WRIST]) && visible(prevLm[LM.R_WRIST])) {
        wristDisp.right.push(
          Math.hypot(lm[LM.R_WRIST].x - prevLm[LM.R_WRIST].x, lm[LM.R_WRIST].y - prevLm[LM.R_WRIST].y)
        );
      }
      if (visible(lm[LM.L_ANKLE]) && visible(prevLm[LM.L_ANKLE])) {
        ankleDisp.left.push(
          Math.hypot(lm[LM.L_ANKLE].x - prevLm[LM.L_ANKLE].x, lm[LM.L_ANKLE].y - prevLm[LM.L_ANKLE].y)
        );
      }
      if (visible(lm[LM.R_ANKLE]) && visible(prevLm[LM.R_ANKLE])) {
        ankleDisp.right.push(
          Math.hypot(lm[LM.R_ANKLE].x - prevLm[LM.R_ANKLE].x, lm[LM.R_ANKLE].y - prevLm[LM.R_ANKLE].y)
        );
      }
    }

    prevLm = lm;
    prevAng = ang;
  }

  const stats = (arr) => {
    if (!arr.length) return { p5: null, p50: null, p95: null, iqr: null, cv: null };
    const p5 = percentile(arr, 0.05);
    const p25 = percentile(arr, 0.25);
    const p50 = percentile(arr, 0.5);
    const p75 = percentile(arr, 0.75);
    const p95 = percentile(arr, 0.95);
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const sd = Math.sqrt(arr.reduce((s, x) => s + (x - mean) ** 2, 0) / arr.length);
    return {
      p5: round3(p5),
      p50: round3(p50),
      p95: round3(p95),
      iqr: p25 != null && p75 != null ? round3(p75 - p25) : null,
      cv: mean > 1e-6 ? round3(sd / mean) : 0,
    };
  };

  const jointKinematics = {};
  for (const k of Object.keys(JOINTS)) {
    const a = stats(angleSeries[k]);
    const v = stats(angVelSeries[k]);
    jointKinematics[k] = {
      samples: angleSeries[k].length,
      p5Deg: a.p5,
      medianDeg: a.p50,
      p95Deg: a.p95,
      romArcDeg: a.p5 != null && a.p95 != null ? round3(a.p95 - a.p5) : null,
      medianAngVelDegPerSec: v.p50,
      velocityVariabilityCv: v.cv,
    };
  }

  const upperAsym = asymmetry(
    wristDisp.left.reduce((a, b) => a + b, 0),
    wristDisp.right.reduce((a, b) => a + b, 0)
  );
  const lowerAsym = asymmetry(
    ankleDisp.left.reduce((a, b) => a + b, 0),
    ankleDisp.right.reduce((a, b) => a + b, 0)
  );

  // Movement variability / fluency proxy: mean coefficient of variation of limb angular velocities.
  // Healthy spontaneous infant movement exhibits rich variability; cramped/monotonous movement shows lower variability.
  const cvs = ["leftElbow", "rightElbow", "leftKnee", "rightKnee"]
    .map((k) => jointKinematics[k].velocityVariabilityCv)
    .filter((v) => v != null && v > 0);
  const movementVariabilityIndex = cvs.length
    ? round3(cvs.reduce((a, b) => a + b, 0) / cvs.length)
    : null;

  return {
    schemaVersion: FEATURE_SCHEMA_VERSION,
    correctedAgeMonths: effAge,
    frameCount: n,
    qualityRatio: n ? round3(qualityCount / n) : 0,
    upperLimbDisplacementAsymmetry: round3(upperAsym),
    lowerLimbDisplacementAsymmetry: round3(lowerAsym),
    elbowRomAsymmetry: round3(
      asymmetry(jointKinematics.leftElbow.romArcDeg, jointKinematics.rightElbow.romArcDeg)
    ),
    kneeRomAsymmetry: round3(
      asymmetry(jointKinematics.leftKnee.romArcDeg, jointKinematics.rightKnee.romArcDeg)
    ),
    hipRomAsymmetry: round3(
      asymmetry(jointKinematics.leftHip.romArcDeg, jointKinematics.rightHip.romArcDeg)
    ),
    movementVariabilityIndex,
    joints: jointKinematics,
  };
}

/**
 * Deterministic synthetic 33-landmark pose sequences for live browser simulation,
 * training workshops with CHPs, and automated end-to-end testing without any real
 * child video.
 *
 * @param {"typical"|"rightKneeContracture"|"leftHemiparesis"|"lowQuality"} profile
 * @param {number} [totalFrames=90]
 */
export function generateDemoFrames(profile = "typical", totalFrames = 90) {
  const frames = [];
  const pt = (x, y, v = 0.96) => ({
    x: Math.min(0.96, Math.max(0.04, x)),
    y: Math.min(0.96, Math.max(0.04, y)),
    z: 0,
    visibility: v,
  });

  for (let i = 0; i < totalFrames; i++) {
    const vis = profile === "lowQuality" ? (i % 4 === 0 ? 0.9 : 0.2) : 0.96;
    const lm = Array.from({ length: 33 }, () => pt(0.5, 0.5, 0.1));

    // Phase-varied oscillations to mimic spontaneous playful movement
    const tL = (Math.sin(i / 5.5) + 1) / 2;
    const tR = (Math.sin(i / 5.2 + 0.7) + 1) / 2;
    const tArmL = (Math.cos(i / 4.8) + 1) / 2;
    const tArmR = (Math.sin(i / 4.5 + 0.4) + 1) / 2;

    // Head & torso in supine/play view
    lm[LM.NOSE] = pt(0.5, 0.18, vis);
    lm[LM.L_SHOULDER] = pt(0.41, 0.28, vis);
    lm[LM.R_SHOULDER] = pt(0.59, 0.28, vis);
    lm[LM.L_HIP] = pt(0.43, 0.54, vis);
    lm[LM.R_HIP] = pt(0.57, 0.54, vis);

    // Elbows
    lm[LM.L_ELBOW] = pt(0.32, 0.38, vis);
    lm[LM.R_ELBOW] = pt(0.68, 0.38, vis);

    // Upper-limb excursion (Shoulder -> Elbow -> Wrist angle)
    const leftArmSpan = profile === "leftHemiparesis" ? 12 : 76;
    const leftArmBase = profile === "leftHemiparesis" ? 95 : 98;
    const lElbowDeg = leftArmBase + leftArmSpan * tArmL;
    const rElbowDeg = 98 + 76 * tArmR;

    // Vector from elbow to shoulder is (+0.09, -0.10) on left, (-0.09, -0.10) on right
    const lShAngle = Math.atan2(-0.10, 0.09);
    const rShAngle = Math.atan2(-0.10, -0.09);
    const lWrAngle = lShAngle + (lElbowDeg * Math.PI) / 180;
    const rWrAngle = rShAngle - (rElbowDeg * Math.PI) / 180;

    lm[LM.L_WRIST] = pt(0.32 + 0.12 * Math.cos(lWrAngle), 0.38 + 0.12 * Math.sin(lWrAngle), vis);
    lm[LM.R_WRIST] = pt(0.68 + 0.12 * Math.cos(rWrAngle), 0.38 + 0.12 * Math.sin(rWrAngle), vis);

    // Hips & Knees: vary knee position slightly to create natural hip ROM (105°–168°)
    const lHipFlex = ((profile === "leftHemiparesis" ? 135 + 10 * tL : 108 + 58 * tL) * Math.PI) / 180;
    const rHipFlex = ((108 + 58 * tR) * Math.PI) / 180;
    const lUpAngle = Math.atan2(0.28 - 0.54, 0.41 - 0.43); // hip -> shoulder
    const rUpAngle = Math.atan2(0.28 - 0.54, 0.59 - 0.57);

    const lThighAngle = lUpAngle + lHipFlex;
    const rThighAngle = rUpAngle - rHipFlex;
    const kxL = 0.43 + 0.17 * Math.cos(lThighAngle);
    const kyL = 0.54 + 0.17 * Math.sin(lThighAngle);
    const kxR = 0.57 + 0.17 * Math.cos(rThighAngle);
    const kyR = 0.54 + 0.17 * Math.sin(rThighAngle);

    lm[LM.L_KNEE] = pt(kxL, kyL, vis);
    lm[LM.R_KNEE] = pt(kxR, kyR, vis);

    // Knee angles (Hip -> Knee -> Ankle)
    const lKneeDeg =
      profile === "leftHemiparesis" ? 115 + 14 * tL : 98 + 76 * tL;
    const rKneeDeg =
      profile === "rightKneeContracture" ? 96 + 14 * tR : 98 + 76 * tR;

    const lKneeToHip = Math.atan2(0.54 - kyL, 0.43 - kxL);
    const rKneeToHip = Math.atan2(0.54 - kyR, 0.57 - kxR);
    const lShankAngle = lKneeToHip - (lKneeDeg * Math.PI) / 180;
    const rShankAngle = rKneeToHip + (rKneeDeg * Math.PI) / 180;

    const axL = kxL + 0.16 * Math.cos(lShankAngle);
    const ayL = kyL + 0.16 * Math.sin(lShankAngle);
    const axR = kxR + 0.16 * Math.cos(rShankAngle);
    const ayR = kyR + 0.16 * Math.sin(rShankAngle);

    lm[LM.L_ANKLE] = pt(axL, ayL, vis);
    lm[LM.R_ANKLE] = pt(axR, ayR, vis);
    lm[LM.L_FOOT] = pt(axL - 0.04, ayL + 0.03, vis);
    lm[LM.R_FOOT] = pt(axR + 0.04, ayR + 0.03, vis);

    if (profile === "lowQuality") {
      // Crop lower legs out of view in most frames
      lm[LM.L_ANKLE] = pt(0.4, 0.995, 0.15);
      lm[LM.R_ANKLE] = pt(0.6, 0.995, 0.15);
    }

    frames.push(lm);
  }
  return frames;
}
