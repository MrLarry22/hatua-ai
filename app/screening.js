// HatuaAI screening engine — pure functions, no DOM, no I/O. Shared by the
// PWA (browser) and the API server (Node) so a result can be re-computed and
// audited anywhere. Fully unit-tested (tests/screening.test.mjs).
// SPDX-License-Identifier: MIT
//
// IMPORTANT: HatuaAI is a SCREENING AID for community health promoters (CHPs).
// It never diagnoses. Every RED/AMBER result means "refer for / arrange
// assessment by a qualified clinician (physiotherapist / paediatrician)".
// All thresholds below are PROVISIONAL and live in one place so the clinical
// lead can tune them during validation (changes require clinical sign-off —
// see docs/CLINICAL_SAFETY.md).

export const VERSION = "0.4.0";
export const SCHEMA_VERSION = 1;
export const TIERS = ["GREEN", "AMBER", "RED", "INCONCLUSIVE"];
export const MAX_AGE_MONTHS = 72;

// MediaPipe Pose landmark indices (33-point BlazePose topology)
export const LM = {
  NOSE: 0,
  L_SHOULDER: 11, R_SHOULDER: 12,
  L_ELBOW: 13, R_ELBOW: 14,
  L_WRIST: 15, R_WRIST: 16,
  L_HIP: 23, R_HIP: 24,
  L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
  L_FOOT: 31, R_FOOT: 32,
};

// Landmarks that must be visible for a frame to count as "good quality"
export const CORE_LANDMARKS = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP, LM.L_KNEE, LM.R_KNEE, LM.L_ANKLE, LM.R_ANKLE];

// Joint = [proximal, vertex, distal]
export const JOINTS = {
  leftElbow:  [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST],
  rightElbow: [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST],
  leftKnee:   [LM.L_HIP, LM.L_KNEE, LM.L_ANKLE],
  rightKnee:  [LM.R_HIP, LM.R_KNEE, LM.R_ANKLE],
  leftHip:    [LM.L_SHOULDER, LM.L_HIP, LM.L_KNEE],
  rightHip:   [LM.R_SHOULDER, LM.R_HIP, LM.R_KNEE],
  leftAnkle:  [LM.L_KNEE, LM.L_ANKLE, LM.L_FOOT],
  rightAnkle: [LM.R_KNEE, LM.R_ANKLE, LM.R_FOOT],
};

export const JOINT_LABELS = {
  leftElbow:  { en: "left elbow",  sw: "kiwiko cha kushoto" },
  rightElbow: { en: "right elbow", sw: "kiwiko cha kulia" },
  leftKnee:   { en: "left knee",   sw: "goti la kushoto" },
  rightKnee:  { en: "right knee",  sw: "goti la kulia" },
  leftHip:    { en: "left hip",    sw: "nyonga ya kushoto" },
  rightHip:   { en: "right hip",   sw: "nyonga ya kulia" },
  leftAnkle:  { en: "left ankle",  sw: "kifundo cha mguu wa kushoto" },
  rightAnkle: { en: "right ankle", sw: "kifundo cha mguu wa kulia" },
};

// Provisional thresholds (degrees / ratios). To be validated — see docs/CLINICAL_SAFETY.md
export const THRESHOLDS = {
  minVisibility: 0.5,     // ignore landmarks the model is unsure about
  minValidFrames: 30,     // ~1 s of usable video at 30 fps
  minQualityRatio: 0.6,   // ≥60 % of frames must show the whole body (core landmarks)
  elbowMaxExtension: 160, // max elbow angle below this → possible flexion limitation
  kneeMaxExtension: 160,  // max knee angle below this → possible flexion limitation
  hipMaxExtension: 150,
  minRomArc: 40,          // a joint that barely moves during free play → flag
  asymmetryAmber: 0.20,   // >20 % left/right ROM difference
  asymmetryRed: 0.35,
  lowMovementIndex: 0.002, // mean normalised displacement/frame below this → child barely moved
  pretermWeeks: 37,
  correctAgeUntilMonths: 24,
};

// WHO Multicentre Growth Reference Study — windows of achievement (months)
// for six gross motor milestones (1st–99th percentile). WHO Acta Paediatrica 2006;Suppl 450:86–95.
export const WHO_MILESTONES = [
  { id: "sit",         label: { en: "Sitting without support",  sw: "Kuketi bila kushikiliwa" },        start: 3.8, end: 9.2 },
  { id: "crawl",       label: { en: "Hands-and-knees crawling", sw: "Kutambaa kwa mikono na magoti" }, start: 5.2, end: 13.5, optional: true },
  { id: "standAssist", label: { en: "Standing with assistance", sw: "Kusimama akishikiliwa" },         start: 4.8, end: 11.4 },
  { id: "walkAssist",  label: { en: "Walking with assistance",  sw: "Kutembea akishikiliwa" },         start: 5.9, end: 13.7 },
  { id: "standAlone",  label: { en: "Standing alone",           sw: "Kusimama peke yake" },            start: 6.9, end: 16.9 },
  { id: "walkAlone",   label: { en: "Walking alone",            sw: "Kutembea peke yake" },            start: 8.2, end: 17.6 },
];

// Caregiver-reported red flags. level 2 = RED, 1 = AMBER. minAge in months.
export const CAREGIVER_FLAGS = [
  { id: "regression", level: 2, minAge: 0,  label: { en: "Has lost skills they used to have", sw: "Amepoteza ujuzi aliokuwa nao" },
    reason: { en: "Caregiver reports loss of previously gained skills", sw: "Mlezi anaripoti mtoto amepoteza ujuzi aliokuwa nao" } },
  { id: "stiffness", level: 1, minAge: 0, label: { en: "Stiff arms or legs that are hard to straighten", sw: "Mikono au miguu migumu, ni vigumu kunyoosha" },
    reason: { en: "Caregiver reports persistent stiffness", sw: "Mlezi anaripoti ukakamavu wa viungo unaoendelea" } },
  { id: "floppy", level: 1, minAge: 0, label: { en: "Very floppy body", sw: "Mwili mlegevu sana" },
    reason: { en: "Caregiver reports floppiness / low muscle tone", sw: "Mlezi anaripoti ulegevu wa mwili" } },
  { id: "oneSide", level: 1, minAge: 0, label: { en: "Uses only one side of the body (or one hand much more)", sw: "Anatumia upande mmoja tu wa mwili (au mkono mmoja zaidi)" },
    reason: { en: "Caregiver reports the child favours one side of the body", sw: "Mlezi anaripoti mtoto anatumia upande mmoja zaidi" } },
  { id: "toeWalking", level: 1, minAge: 24, label: { en: "Walks on tiptoes most of the time", sw: "Hutembea kwa vidole vya miguu mara nyingi" },
    reason: { en: "Persistent toe-walking after 2 years of age", sw: "Kutembea kwa vidole vya miguu baada ya miaka 2" } },
  { id: "fallsOften", level: 1, minAge: 24, label: { en: "Falls much more often than other children", sw: "Huanguka mara nyingi kuliko watoto wengine" },
    reason: { en: "Caregiver reports frequent falls", sw: "Mlezi anaripoti mtoto huanguka mara kwa mara" } },
];

// Birth / medical history known to raise the risk of motor disability.
// These do NOT change the tier on their own; they shorten the re-screen interval
// and are shown to the CHP so high-risk children stay under surveillance.
export const RISK_FACTORS = [
  { id: "lowBirthWeight", label: { en: "Birth weight under 2.5 kg", sw: "Uzito wa kuzaliwa chini ya kilo 2.5" } },
  { id: "birthAsphyxia", label: { en: "Did not cry or breathe at birth / needed resuscitation", sw: "Hakulia au kupumua alipozaliwa / alisaidiwa kupumua" } },
  { id: "neonatalJaundice", label: { en: "Severe newborn jaundice needing treatment", sw: "Manjano makali ya mtoto mchanga yaliyohitaji matibabu" } },
  { id: "seizures", label: { en: "Fits / seizures", sw: "Degedege / kifafa" } },
  { id: "meningitis", label: { en: "Meningitis or severe brain infection", sw: "Homa ya uti wa mgongo au maambukizi makali ya ubongo" } },
];

const toDeg = (r) => (r * 180) / Math.PI;
const round1 = (x) => Math.round(x * 10) / 10;

/** Angle at vertex b (degrees, 0–180) using x,y (+z when present). */
export function jointAngle(a, b, c) {
  const v1 = [a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0)];
  const v2 = [c.x - b.x, c.y - b.y, (c.z ?? 0) - (b.z ?? 0)];
  const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  const n1 = Math.hypot(...v1), n2 = Math.hypot(...v2);
  if (n1 === 0 || n2 === 0) return NaN;
  const cos = Math.min(1, Math.max(-1, dot / (n1 * n2)));
  return toDeg(Math.acos(cos));
}

/**
 * MediaPipe normalised landmarks have x scaled by image WIDTH and y by image
 * HEIGHT, so on a 4:3 or 16:9 video the two axes are in different units and
 * raw angles are distorted. Convert to an isotropic 2-D frame (x × aspect).
 * Depth (z) from a monocular phone camera is unreliable on infants, so the
 * angle is the 2-D projected angle — the same view a goniometer reading from a
 * photo would give. (aspect = videoWidth / videoHeight)
 */
export function normaliseFrame(landmarks, aspect = 1) {
  return landmarks.map((p) => (p ? { x: p.x * aspect, y: p.y, z: 0, visibility: p.visibility } : p));
}

const visible = (p, t = THRESHOLDS.minVisibility) => !!p && (p.visibility ?? 1) >= t;

/** Compute all joint angles for one frame of 33 landmarks. Missing → null. */
export function frameAngles(landmarks) {
  const out = {};
  for (const [name, [i, j, k]] of Object.entries(JOINTS)) {
    const a = landmarks[i], b = landmarks[j], c = landmarks[k];
    out[name] = visible(a) && visible(b) && visible(c) ? jointAngle(a, b, c) : null;
  }
  return out;
}

/** True when every core landmark is visible (whole body in frame). */
export function isQualityFrame(landmarks) {
  return CORE_LANDMARKS.every((i) => visible(landmarks?.[i]));
}

/**
 * Real-time framing guidance for the CHP, from RAW normalised landmarks.
 * Returns one of: "noPerson" | "partial" | "tooFar" | "tooClose" | "ok".
 */
export function framingGuidance(landmarks) {
  if (!landmarks || !landmarks.length) return "noPerson";
  const pts = CORE_LANDMARKS.map((i) => landmarks[i]).filter((p) => visible(p));
  if (pts.length === 0) return "noPerson";
  const outside = pts.some((p) => p.x < 0.02 || p.x > 0.98 || p.y < 0.02 || p.y > 0.98);
  if (pts.length < CORE_LANDMARKS.length || outside) return "partial";
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (span < 0.25) return "tooFar";
  if (span > 0.95) return "tooClose";
  return "ok";
}

export const GUIDANCE_TEXT = {
  noPerson: { en: "No child detected — point the camera at the child", sw: "Mtoto haonekani — elekeza kamera kwa mtoto" },
  partial:  { en: "Whole body not visible — move back so head to feet are in view", sw: "Mwili wote hauonekani — rudi nyuma ili kichwa hadi miguu ionekane" },
  tooFar:   { en: "Too far — move closer", sw: "Uko mbali sana — sogea karibu" },
  tooClose: { en: "Too close — move back a little", sw: "Uko karibu sana — rudi nyuma kidogo" },
  ok:       { en: "Good — keep the child in view", sw: "Vizuri — endelea kumwonyesha mtoto" },
};

/** Robust percentile (ignores nulls/NaN). p in [0,1]. */
export function percentile(values, p) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const idx = (v.length - 1) * p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return v[lo] + (v[hi] - v[lo]) * (idx - lo);
}

/**
 * Summarise a session of frames (array of raw MediaPipe landmark arrays).
 * Uses 5th/95th percentiles instead of min/max so single noisy frames cannot
 * create a false contracture or a false normal result.
 * @param {Array<Array<{x,y,z,visibility}>>} frames
 * @param {{aspect?: number, durationSec?: number}} [opts]
 */
export function summariseSession(frames, { aspect = 1, durationSec = null } = {}) {
  const series = Object.fromEntries(Object.keys(JOINTS).map((k) => [k, []]));
  let movement = 0, prev = null, validFrames = 0, qualityFrames = 0, moveSteps = 0;
  for (const raw of frames) {
    const lm = normaliseFrame(raw, aspect);
    const ang = frameAngles(lm);
    let any = false;
    for (const k of Object.keys(JOINTS)) if (ang[k] != null) { series[k].push(ang[k]); any = true; }
    if (any) validFrames++;
    if (isQualityFrame(lm)) qualityFrames++;
    if (prev) {
      let d = 0, n = 0;
      for (const idx of Object.values(LM)) {
        if (visible(lm[idx]) && visible(prev[idx])) { d += Math.hypot(lm[idx].x - prev[idx].x, lm[idx].y - prev[idx].y); n++; }
      }
      if (n) { movement += d / n; moveSteps++; }
    }
    prev = lm;
  }
  const joints = {};
  for (const [k, s] of Object.entries(series)) {
    const lo = percentile(s, 0.05), hi = percentile(s, 0.95);
    joints[k] = { samples: s.length, min: lo == null ? null : round1(lo), max: hi == null ? null : round1(hi), arc: lo != null && hi != null ? round1(hi - lo) : null };
  }
  const totalFrames = frames.length;
  return {
    validFrames, qualityFrames, totalFrames,
    quality: totalFrames ? round1((qualityFrames / totalFrames) * 100) / 100 : 0,
    movementIndex: moveSteps ? movement / moveSteps : 0,
    fps: durationSec ? round1(totalFrames / durationSec) : null,
    joints,
  };
}

export function asymmetry(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.max(a, b) === 0) return null;
  return Math.abs(a - b) / Math.max(a, b);
}

/**
 * Corrected ("adjusted") age for children born preterm, used for milestone
 * expectations until 24 months — standard paediatric practice.
 */
export function correctedAgeMonths(ageMonths, gestationWeeks, T = THRESHOLDS) {
  if (!Number.isFinite(gestationWeeks) || gestationWeeks >= T.pretermWeeks || gestationWeeks < 22) return ageMonths;
  if (ageMonths >= T.correctAgeUntilMonths) return ageMonths;
  const weeksEarly = 40 - gestationWeeks;
  return Math.max(0, round1(ageMonths - weeksEarly / 4.345));
}

/** Milestones expected (past the WHO 99th-percentile window) but not achieved. */
export function overdueMilestones(ageMonths, achievedIds = []) {
  return WHO_MILESTONES.filter((m) => !m.optional && ageMonths > m.end && !achievedIds.includes(m.id));
}

/**
 * Combine motion summary + milestone checklist + caregiver red flags into a
 * triage tier.
 * Returns { tier, reasons:[{code, level, en, sw}], engine, assessedAgeMonths, rescreenWeeks }.
 *
 * Safety rules:
 *  - Any overdue milestone (past WHO 99th centile) or regression → RED.
 *  - Video of insufficient quality NEVER yields GREEN: → INCONCLUSIVE unless a
 *    RED/AMBER finding already exists from other evidence.
 */
export function triage({ ageMonths, gestationWeeks = null, achieved = [], summary = null, caregiverFlags = [], riskFactors = [] }, T = THRESHOLDS) {
  const reasons = [];
  let score = 0;
  const add = (pts, code, en, sw) => { score = Math.max(score, pts); reasons.push({ code, level: pts === 2 ? "RED" : "AMBER", en, sw }); };
  const info = (code, en, sw, level = "INFO") => reasons.push({ code, level, en, sw });

  const age = correctedAgeMonths(ageMonths, gestationWeeks, T);
  if (age !== ageMonths) info("corrected_age", `Born preterm (${gestationWeeks} weeks): milestones judged at corrected age ${age} months`, `Alizaliwa kabla ya wakati (wiki ${gestationWeeks}): umri uliorekebishwa ni miezi ${age}`);

  // 1. Milestones
  for (const m of overdueMilestones(age, achieved)) {
    add(2, `milestone_overdue:${m.id}`, `Milestone overdue: ${m.label.en} (expected by ${m.end} months)`, `Hatua imechelewa: ${m.label.sw} (inatarajiwa kufikia miezi ${m.end})`);
  }
  for (const m of WHO_MILESTONES) {
    if (m.optional || achieved.includes(m.id)) continue;
    const mid = (m.start + m.end) / 2;
    if (age > mid && age <= m.end) add(1, `milestone_monitor:${m.id}`, `Monitor: ${m.label.en} not yet achieved`, `Fuatilia: ${m.label.sw} bado haijafikiwa`);
  }

  // 2. Caregiver-reported red flags
  for (const id of caregiverFlags) {
    const f = CAREGIVER_FLAGS.find((x) => x.id === id);
    if (!f || ageMonths < f.minAge) continue;
    add(f.level, `flag:${f.id}`, f.reason.en, f.reason.sw);
  }

  // 3. Risk history (surveillance, no tier change)
  const risks = [...riskFactors];
  if (Number.isFinite(gestationWeeks) && gestationWeeks < T.pretermWeeks && !risks.includes("preterm")) risks.push("preterm");
  for (const id of risks) {
    const r = RISK_FACTORS.find((x) => x.id === id);
    const label = id === "preterm" ? { en: "Born preterm", sw: "Alizaliwa kabla ya wakati" } : r?.label;
    if (label) info(`risk:${id}`, `Higher-risk history: ${label.en} — keep under close follow-up`, `Historia ya hatari: ${label.sw} — fuatilia kwa karibu`, "RISK");
  }

  // 4. Motion analysis
  let videoInconclusive = false;
  if (summary) {
    const quality = summary.quality ?? (summary.totalFrames ? (summary.qualityFrames ?? summary.validFrames) / summary.totalFrames : 0);
    if (summary.validFrames < T.minValidFrames || quality < T.minQualityRatio) {
      videoInconclusive = true;
      info("video_quality", "Video quality too low for motion analysis — re-record in good light with the whole body in view", "Video haitoshi kwa uchambuzi — rekodi tena kwenye mwanga mzuri, mwili wote uonekane");
    } else {
      const J = summary.joints;
      const checkExt = (k, lim) => {
        if (J[k]?.max != null && J[k].samples >= T.minValidFrames && J[k].max < lim) {
          const L = JOINT_LABELS[k];
          add(1, `limited_extension:${k}`, `Possible ${L.en} flexion limitation: max extension ${J[k].max.toFixed(0)}° (< ${lim}°)`, `Huenda ${L.sw} haliwezi kunyooka kikamilifu: ${J[k].max.toFixed(0)}° (< ${lim}°)`);
        }
      };
      checkExt("leftElbow", T.elbowMaxExtension); checkExt("rightElbow", T.elbowMaxExtension);
      checkExt("leftKnee", T.kneeMaxExtension);   checkExt("rightKnee", T.kneeMaxExtension);
      checkExt("leftHip", T.hipMaxExtension);     checkExt("rightHip", T.hipMaxExtension);
      for (const [l, r, en, sw] of [["leftElbow", "rightElbow", "elbows", "viwiko"], ["leftKnee", "rightKnee", "knees", "magoti"], ["leftHip", "rightHip", "hips", "nyonga"]]) {
        const a = asymmetry(J[l]?.arc, J[r]?.arc);
        if (a == null || J[l].samples < T.minValidFrames || J[r].samples < T.minValidFrames) continue;
        const pct = (a * 100).toFixed(0);
        if (a >= T.asymmetryRed) add(2, `asymmetry_marked:${en}`, `Marked left/right asymmetry in ${en} (${pct}%)`, `Tofauti kubwa kati ya ${sw} vya kushoto na kulia (${pct}%)`);
        else if (a >= T.asymmetryAmber) add(1, `asymmetry:${en}`, `Left/right asymmetry in ${en} (${pct}%)`, `Tofauti kati ya ${sw} vya kushoto na kulia (${pct}%)`);
      }
      // Ankle/foot landmarks are the least reliable on infants → excluded from the low-movement rule.
      for (const k of ["leftElbow", "rightElbow", "leftKnee", "rightKnee", "leftHip", "rightHip"]) {
        if (J[k].samples >= T.minValidFrames && J[k].arc != null && J[k].arc < T.minRomArc) {
          const L = JOINT_LABELS[k];
          add(1, `low_rom:${k}`, `Very little movement at the ${L.en} (${J[k].arc.toFixed(0)}° arc)`, `Mwendo mdogo sana kwenye ${L.sw} (${J[k].arc.toFixed(0)}°)`);
        }
      }
      if (summary.movementIndex < T.lowMovementIndex) info("low_movement", "Child moved very little during recording — encourage play with a toy and consider re-recording", "Mtoto alisogea kidogo sana — mchezeshe kwa kitu cha kuchezea na urekodi tena");
    }
  }

  const tier = score === 2 ? "RED" : score === 1 ? "AMBER" : videoInconclusive ? "INCONCLUSIVE" : "GREEN";
  return { tier, reasons, engine: VERSION, assessedAgeMonths: age, rescreenWeeks: rescreenWeeks(tier, risks.length > 0) };
}

/** Weeks until the next screening / follow-up contact. */
export function rescreenWeeks(tier, highRisk = false) {
  return { RED: 2, AMBER: 4, INCONCLUSIVE: 0, GREEN: highRisk ? 4 : 12 }[tier];
}

/** Plain-language next action for the CHP. */
export function nextAction(tier) {
  return {
    RED: { en: "Refer within 2 weeks to the nearest physiotherapy or paediatric clinic. Give the caregiver the referral slip and follow up in 2 weeks.", sw: "Mpe rufaa ndani ya wiki 2 kwa kliniki ya fiziotherapia au ya watoto iliyo karibu. Mpe mlezi barua ya rufaa na ufuatilie baada ya wiki 2." },
    AMBER: { en: "Show the caregiver the home activity plan and re-screen in 4 weeks. Refer sooner if the caregiver is worried.", sw: "Mwonyeshe mlezi mpango wa mazoezi ya nyumbani na upime tena baada ya wiki 4. Toa rufaa mapema kama mlezi ana wasiwasi." },
    GREEN: { en: "On track today. Encourage play and re-screen at the next routine visit.", sw: "Anaendelea vizuri leo. Himiza michezo na upime tena kwenye ziara ijayo." },
    INCONCLUSIVE: { en: "Re-record the video now (good light, whole body visible, 20–30 seconds) or complete the milestones-only screening.", sw: "Rekodi video tena sasa (mwanga mzuri, mwili wote uonekane, sekunde 20–30) au maliza uchunguzi wa hatua pekee." },
  }[tier];
}

// ---------------------------------------------------------------- validation
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,63}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const MILESTONE_IDS = WHO_MILESTONES.map((m) => m.id);
const FLAG_IDS = CAREGIVER_FLAGS.map((f) => f.id);
const RISK_IDS = RISK_FACTORS.map((r) => r.id);

/**
 * Validate a screening record (shared by PWA and API). Child names must never
 * be sent — IDs are restricted to pseudonymous code characters.
 */
export function validateScreening(r) {
  const e = [];
  const isStr = (v, max) => typeof v === "string" && v.length <= max;
  if (!r || typeof r !== "object") return { ok: false, errors: ["record must be an object"] };
  if (!isStr(r.id, 64) || !/^[A-Za-z0-9-]{8,64}$/.test(r.id)) e.push("id: required uuid-like string");
  if (!isStr(r.childId, 64) || !ID_RE.test(r.childId)) e.push("childId: pseudonymous code only (letters, digits, - _ . /), no spaces or names");
  if (!Number.isFinite(r.ageMonths) || r.ageMonths < 0 || r.ageMonths > MAX_AGE_MONTHS) e.push(`ageMonths: number 0–${MAX_AGE_MONTHS}`);
  if (r.gestationWeeks != null && (!Number.isFinite(r.gestationWeeks) || r.gestationWeeks < 22 || r.gestationWeeks > 44)) e.push("gestationWeeks: 22–44 or null");
  if (r.sex != null && !["F", "M", "U"].includes(r.sex)) e.push("sex: F | M | U");
  if (!isStr(r.date, 40) || !ISO_RE.test(r.date) || Number.isNaN(Date.parse(r.date))) e.push("date: ISO-8601");
  if (r.location != null && !isStr(r.location, 120)) e.push("location: ≤120 chars");
  if (r.chpId != null && r.chpId !== "" && (!isStr(r.chpId, 64) || !ID_RE.test(r.chpId))) e.push("chpId: code only");
  const subset = (arr, allowed, name) => { if (arr != null && (!Array.isArray(arr) || arr.some((x) => !allowed.includes(x)))) e.push(`${name}: unknown value`); };
  subset(r.achieved, MILESTONE_IDS, "achieved"); subset(r.flags, FLAG_IDS, "flags"); subset(r.riskFactors, RISK_IDS, "riskFactors");
  if (!r.result || !TIERS.includes(r.result.tier)) e.push("result.tier: GREEN | AMBER | RED | INCONCLUSIVE");
  if (r.result && !Array.isArray(r.result.reasons)) e.push("result.reasons: array");
  if (r.joints != null) {
    if (typeof r.joints !== "object") e.push("joints: object or null");
    else for (const [k, j] of Object.entries(r.joints)) {
      if (!(k in JOINTS)) { e.push(`joints.${k}: unknown joint`); continue; }
      for (const f of ["min", "max", "arc"]) if (j?.[f] != null && !Number.isFinite(j[f])) e.push(`joints.${k}.${f}: number`);
    }
  }
  if (r.consent !== true) e.push("consent: caregiver consent must be recorded (true)");
  for (const banned of ["name", "childName", "caregiverName", "phone", "video", "landmarks", "frames"]) if (banned in r) e.push(`${banned}: must not be sent (privacy)`);
  return { ok: e.length === 0, errors: e };
}

/** Re-run the engine on a stored record's inputs (audit / reproducibility). */
export function recompute(record) {
  const summary = record.joints ? { validFrames: Infinity, quality: 1, movementIndex: Infinity, joints: Object.fromEntries(Object.entries(record.joints).map(([k, j]) => [k, { ...j, samples: j.samples ?? THRESHOLDS.minValidFrames }])) } : null;
  return triage({ ageMonths: record.ageMonths, gestationWeeks: record.gestationWeeks ?? null, achieved: record.achieved ?? [], caregiverFlags: record.flags ?? [], riskFactors: record.riskFactors ?? [], summary: record.videoQualityOk === false ? null : summary });
}

// ---------------------------------------------------------------- FHIR R4
export const FHIR_SYSTEM = "urn:hatua";

/** Map a screening to an HL7 FHIR R4 Observation (for eCHIS / DHIS2 / KHIS interoperability). */
export function toFhirObservation(record) {
  const components = [];
  for (const [k, j] of Object.entries(record.joints || {})) {
    if (j?.max != null) components.push({ code: { text: `${k} maximum angle` }, valueQuantity: { value: j.max, unit: "deg", system: "http://unitsofmeasure.org", code: "deg" } });
    if (j?.arc != null) components.push({ code: { text: `${k} range of motion arc` }, valueQuantity: { value: j.arc, unit: "deg", system: "http://unitsofmeasure.org", code: "deg" } });
  }
  return {
    resourceType: "Observation",
    id: record.id,
    meta: { profile: [`${FHIR_SYSTEM}:StructureDefinition:motor-screening:v${SCHEMA_VERSION}`] },
    status: "preliminary",
    category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "survey", display: "Survey" }] }],
    code: { coding: [{ system: `${FHIR_SYSTEM}:CodeSystem:screening`, code: "motor-screening", display: "HatuaAI early motor development & contracture screening" }], text: "HatuaAI early motor development & contracture screening" },
    subject: { identifier: { system: `${FHIR_SYSTEM}:child`, value: record.childId } },
    effectiveDateTime: record.date,
    performer: record.chpId ? [{ identifier: { system: `${FHIR_SYSTEM}:chp`, value: record.chpId } }] : [],
    valueCodeableConcept: { coding: [{ system: `${FHIR_SYSTEM}:CodeSystem:triage-tier`, code: record.result.tier }], text: record.result.tier },
    interpretation: [{ text: record.result.tier === "RED" ? "Refer for clinical assessment" : record.result.tier === "AMBER" ? "Monitor / home activities" : record.result.tier === "GREEN" ? "On track" : "Repeat screening" }],
    note: record.result.reasons.map((r) => ({ text: r.en })),
    component: components,
    extension: [
      { url: `${FHIR_SYSTEM}:ageMonths`, valueDecimal: record.ageMonths },
      { url: `${FHIR_SYSTEM}:engineVersion`, valueString: record.result.engine },
      { url: `${FHIR_SYSTEM}:location`, valueString: record.location || "" },
    ],
  };
}

/** FHIR transaction Bundle: Observation (+ ServiceRequest when RED). */
export function toFhirBundle(record) {
  const obs = toFhirObservation(record);
  const entry = [{ fullUrl: `urn:uuid:${record.id}`, resource: obs, request: { method: "PUT", url: `Observation/${record.id}` } }];
  if (record.result.tier === "RED") {
    const srId = `${record.id}-ref`;
    entry.push({
      fullUrl: `urn:uuid:${srId}`,
      request: { method: "PUT", url: `ServiceRequest/${srId}` },
      resource: {
        resourceType: "ServiceRequest", id: srId, status: "active", intent: "proposal", priority: "urgent",
        code: { text: "Physiotherapy / paediatric motor assessment" },
        subject: obs.subject, authoredOn: record.date, requester: obs.performer[0],
        reasonReference: [{ reference: `urn:uuid:${record.id}` }],
        occurrencePeriod: { start: record.date, end: new Date(Date.parse(record.date) + 14 * 864e5).toISOString() },
        note: [{ text: "Screening aid result — please assess clinically." }],
      },
    });
  }
  return { resourceType: "Bundle", type: "transaction", entry };
}
