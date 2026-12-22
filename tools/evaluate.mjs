#!/usr/bin/env node
// HatuaAI Clinical & Usability Evaluation Toolkit (STARD-2015 & MEL Indicators Q1–Q3, OC4–OC5)
// SPDX-License-Identifier: MIT
//
// Usage:
//   npm run evaluate -- accuracy   ../04_Evidence_and_Pilot/accuracy_template.csv
//   npm run evaluate -- diagnostic ../04_Evidence_and_Pilot/diagnostic_template.csv
//   npm run evaluate -- sus        ../04_Evidence_and_Pilot/sus_template.csv
//   npm run evaluate -- timing     ../04_Evidence_and_Pilot/timing_template.csv

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { percentile } from "../app/screening.js";

const round2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const round3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

/** Parse RFC-4180 CSV into array of row objects keyed by header names. */
export function parseCsv(text) {
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  if (lines.length < 2) return [];

  const splitRow = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = splitRow(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? "";
    });
    return obj;
  });
}

/** Wilson score 95% confidence interval for binomial proportion k / n. */
export function wilson95(k, n) {
  if (!n || n <= 0) return { proportion: null, ci95Low: null, ci95High: null };
  const z = 1.959964;
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    proportion: round3(p),
    ci95Low: round3(Math.max(0, center - half)),
    ci95High: round3(Math.min(1, center + half)),
  };
}

/**
 * Q3: Goniometer vs AI Pose Joint-Angle Technical Accuracy
 * Computes Mean Absolute Error (MAE), RMSE, mean signed bias (AI - goniometer),
 * and Bland-Altman 95% limits of agreement (bias ± 1.96 * SD).
 */
export function evaluateAccuracy(rows) {
  const valid = rows
    .map((r) => ({
      ...r,
      gonio: r.goniometer_deg !== "" ? Number(r.goniometer_deg) : NaN,
      ai: r.ai_deg !== "" ? Number(r.ai_deg) : NaN,
      fps: r.fps !== "" ? Number(r.fps) : NaN,
    }))
    .filter((r) => Number.isFinite(r.gonio) && Number.isFinite(r.ai));

  if (!valid.length) {
    return { n: 0, message: "No completed paired measurements found in CSV yet." };
  }

  const diffs = valid.map((r) => r.ai - r.gonio);
  const absDiffs = diffs.map((d) => Math.abs(d));
  const n = valid.length;
  const mae = absDiffs.reduce((a, b) => a + b, 0) / n;
  const rmse = Math.sqrt(diffs.reduce((s, d) => s + d * d, 0) / n);
  const bias = diffs.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(diffs.reduce((s, d) => s + (d - bias) ** 2, 0) / (n - 1)) : 0;

  const byJoint = {};
  for (const r of valid) {
    const j = r.joint || "unspecified";
    if (!byJoint[j]) byJoint[j] = [];
    byJoint[j].push(Math.abs(r.ai - r.gonio));
  }
  const jointMae = Object.fromEntries(
    Object.entries(byJoint).map(([j, arr]) => [
      j,
      { n: arr.length, maeDeg: round2(arr.reduce((a, b) => a + b, 0) / arr.length) },
    ])
  );

  const fpsVals = valid.map((r) => r.fps).filter(Number.isFinite);

  return {
    indicator: "Q3_joint_angle_accuracy",
    n,
    participants: new Set(valid.map((r) => r.participant_code).filter(Boolean)).size,
    maeDeg: round2(mae),
    medianAbsErrorDeg: round2(percentile(absDiffs, 0.5)),
    rmseDeg: round2(rmse),
    biasDeg: round2(bias),
    blandAltman95LimitsDeg: [round2(bias - 1.96 * sd), round2(bias + 1.96 * sd)],
    meetsTargetLeq8Deg: mae <= 8.0,
    medianFps: fpsVals.length ? round2(percentile(fpsVals, 0.5)) : null,
    byJoint: jointMae,
  };
}

/**
 * Q1 & Q2: Diagnostic Accuracy vs Blinded Physiotherapist Reference Standard (STARD 2015)
 * Positive index test = RED or AMBER. Reference positive = "positive" | "1" | "yes" | "refer".
 * Pre-specified INCONCLUSIVE handling: reports both excluding INCONCLUSIVE and
 * counting INCONCLUSIVE as screen-positive (intent-to-refer).
 */
export function evaluateDiagnostic(rows) {
  const normRef = (v) => {
    const s = String(v || "").trim().toLowerCase();
    if (["1", "positive", "pos", "yes", "true", "refer"].includes(s)) return true;
    if (["0", "negative", "neg", "no", "false", "normal", "typical"].includes(s)) return false;
    return null;
  };
  const valid = rows
    .map((r) => ({
      tier: String(r.hatua_tier || "").trim().toUpperCase(),
      refPos: normRef(r.physio_reference),
    }))
    .filter((r) => ["GREEN", "AMBER", "RED", "INCONCLUSIVE"].includes(r.tier) && r.refPos !== null);

  if (!valid.length) {
    return { n: 0, message: "No completed blinded diagnostic pairs found in CSV yet." };
  }

  const calcMetrics = (subset, inconclusiveAsPositive) => {
    let tp = 0, fp = 0, tn = 0, fn = 0;
    for (const r of subset) {
      const testPos =
        r.tier === "RED" || r.tier === "AMBER" || (inconclusiveAsPositive && r.tier === "INCONCLUSIVE");
      if (testPos && r.refPos) tp++;
      else if (testPos && !r.refPos) fp++;
      else if (!testPos && !r.refPos) tn++;
      else fn++;
    }
    return {
      n: subset.length,
      confusionMatrix: { tp, fp, tn, fn },
      sensitivity: wilson95(tp, tp + fn),
      specificity: wilson95(tn, tn + fp),
      ppv: wilson95(tp, tp + fp),
      npv: wilson95(tn, tn + fn),
    };
  };

  const incCount = valid.filter((r) => r.tier === "INCONCLUSIVE").length;
  const conclusiveOnly = valid.filter((r) => r.tier !== "INCONCLUSIVE");

  return {
    indicator: "Q1_Q2_diagnostic_accuracy",
    totalEnrolled: valid.length,
    inconclusiveCount: incCount,
    inconclusiveRate: round3(incCount / valid.length),
    excludingInconclusive: calcMetrics(conclusiveOnly, false),
    intentToReferInconclusivePositive: calcMetrics(valid, true),
  };
}

/**
 * OC4: System Usability Scale (SUS 0–100, Brooke 1996)
 * Expects columns q1..q10 scored 1..5.
 */
export function evaluateSus(rows) {
  const scores = [];
  for (const r of rows) {
    const qs = [];
    for (let i = 1; i <= 10; i++) {
      const v = Number(r[`q${i}`]);
      if (Number.isFinite(v) && v >= 1 && v <= 5) qs.push(v);
    }
    if (qs.length === 10) {
      let sum = 0;
      for (let i = 0; i < 10; i++) {
        sum += i % 2 === 0 ? qs[i] - 1 : 5 - qs[i];
      }
      scores.push(sum * 2.5);
    }
  }
  if (!scores.length) {
    return { n: 0, message: "No completed 10-item SUS responses found in CSV yet." };
  }
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return {
    indicator: "OC4_system_usability_scale",
    n: scores.length,
    meanSus: round2(mean),
    medianSus: round2(percentile(scores, 0.5)),
    iqrSus: [round2(percentile(scores, 0.25)), round2(percentile(scores, 0.75))],
    minSus: round2(Math.min(...scores)),
    maxSus: round2(Math.max(...scores)),
    meetsTargetGeq70: mean >= 70,
  };
}

/**
 * OC5: CHP Screening Duration (seconds from start to triage result)
 */
export function evaluateTiming(rows) {
  const secs = rows
    .map((r) =>
      r.duration_seconds !== "" && r.duration_seconds != null
        ? Number(r.duration_seconds)
        : r.duration_minutes !== "" && r.duration_minutes != null
        ? Number(r.duration_minutes) * 60
        : NaN
    )
    .filter((v) => Number.isFinite(v) && v > 0);

  if (!secs.length) {
    return { n: 0, message: "No completed timing rows found in CSV yet." };
  }
  const med = percentile(secs, 0.5);
  return {
    indicator: "OC5_screening_duration",
    n: secs.length,
    medianSeconds: round2(med),
    medianMinutes: round2(med / 60),
    iqrSeconds: [round2(percentile(secs, 0.25)), round2(percentile(secs, 0.75))],
    meetsTargetLeq300Sec: med <= 300,
  };
}

// ---------------- CLI Runner ----------------
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const [, , mode, csvPath] = process.argv;
  const handlers = {
    accuracy: evaluateAccuracy,
    diagnostic: evaluateDiagnostic,
    sus: evaluateSus,
    timing: evaluateTiming,
  };
  if (!mode || !handlers[mode] || !csvPath) {
    console.error(
      "Usage: npm run evaluate -- <accuracy|diagnostic|sus|timing> <path-to-csv>"
    );
    process.exit(1);
  }
  const text = fs.readFileSync(csvPath, "utf8");
  const rows = parseCsv(text);
  const report = handlers[mode](rows);
  console.log(JSON.stringify(report, null, 2));
}
