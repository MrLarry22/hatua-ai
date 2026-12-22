// HatuaAI PWA controller — on-device pose estimation (MediaPipe Tasks Vision)
// + interactive 33-landmark simulator, live framing guidance, bilingual caregiver
// home-activity plans, and HL7 FHIR R4 offline sync.
// SPDX-License-Identifier: MIT

import {
  WHO_MILESTONES,
  CAREGIVER_FLAGS,
  RISK_FACTORS,
  JOINT_LABELS,
  GUIDANCE_TEXT,
  VERSION,
  correctedAgeMonths,
  framingGuidance,
  summariseSession,
  triage,
  nextAction,
  toFhirObservation,
  toFhirBundle,
} from "./screening.js";
import { extractKinematicFeatures, generateDemoFrames } from "./ml_features.js";
import { buildCaregiverPlan } from "./caregiver_plans.js";
import {
  saveRecord,
  pendingCount,
  trySync,
  logConsentEvent,
  getSyncConfig,
  setSyncConfig,
} from "./store.js";

const MP_VERSION = "0.10.14";
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

// Skeleton limb connections for fallback / simulator 2D canvas drawing
const POSE_EDGES = [
  [11, 12], [11, 23], [12, 24], [23, 24], // torso
  [11, 13], [13, 15], [12, 14], [14, 16], // arms
  [23, 25], [25, 27], [27, 31],           // left leg
  [24, 26], [26, 28], [28, 32],           // right leg
];

const $ = (s) => document.querySelector(s);
const esc = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const TIER_ICONS = {
  GREEN: "✓",
  AMBER: "▲",
  RED: "◆",
  INCONCLUSIVE: "?",
};

const TIER_LABELS = {
  en: {
    GREEN: "GREEN — On track",
    AMBER: "AMBER — Monitor & home plan",
    RED: "RED — Refer within 2 weeks",
    INCONCLUSIVE: "INCONCLUSIVE — Repeat scan",
  },
  sw: {
    GREEN: "KIJANI — Anaendelea vizuri",
    AMBER: "MANJANO — Fuatilia na mazoezi",
    RED: "NYEKUNDU — Mpe rufaa (wiki 2)",
    INCONCLUSIVE: "HAITOSHI — Rudia picha",
  },
};

function showStep(stepNum) {
  for (let i = 1; i <= 4; i++) {
    const sec = $(`#step${i}`);
    const nav = $(`#st${i}`);
    sec.classList.toggle("hidden", i !== stepNum);
    nav.classList.toggle("active", i === stepNum);
    nav.classList.toggle("done", i < stepNum);
  }
  window.scrollTo(0, 0);
}

// ---------- i18n (English / Kiswahili) ----------
const SW = {
  step1Nav: "1. Mtoto na Idhini",
  step2Nav: "2. Hatua",
  step3Nav: "3. AI Mwendo",
  step4Nav: "4. Matokeo",
  title: "Pima ukuaji wa mwendo wa mtoto",
  intro:
    "Kwa wahudumu wa afya ya jamii (CHP). Dakika ~3. Inafanya kazi bila mtandao. Huu ni uchunguzi wa awali — si utambuzi wa daktari.",
  childId: "Namba ya mtoto (eCHIS / kaya)",
  childIdHint: "Tumia namba ya siri pekee — USIANDIKE jina halisi la mtoto",
  chpId: "Namba ya CHP",
  chpIdHint: "Namba yako ya Mhudumu wa Afya ya Jamii",
  age: "Umri kwa miezi (0–72)",
  gestation: "Wiki za mimba alipozaliwa (si lazima)",
  gestationHint: "Hurekebisha umri wa hatua kama alizaliwa kabla ya wiki 37",
  sex: "Jinsia",
  sexF: "Ke (F)",
  sexM: "Me (M)",
  sexU: "Haijatajwa (U)",
  location: "Kaunti na Kitengo cha Afya ya Jamii (CHU)",
  consentScriptTitle: "Soma kwa sauti maelezo ya idhini kwa mlezi",
  consentScriptBody:
    '"Ningependa kuangalia jinsi mtoto wako anavyokua na kusogea kwa kutumia HatuaAI kwenye simu hii. Nitauliza maswali machache na kurekodi sekunde 20 za mtoto akicheza. Video inachambuliwa kwenye simu hii pekee na haihifadhiwi wala kutumwa mtandaoni. Jina la mtoto haliandikwi. Kushiriki ni hiari yako, na kukataa hakutaathiri huduma zako za afya."',
  consent:
    "Mlezi ametoa idhini kwa hiari. Video inachambuliwa kwenye simu hii pekee na haipakiwi mtandaoni.",
  next: "Endelea: Hatua za ukuaji →",
  decline: "Mlezi amekataa (hifadhi idadi bila jina)",
  milestones: "Mtoto anaweza kufanya nini sasa?",
  flags: "Wasiwasi wa mlezi (dalili za hatari)",
  riskTitle: "Historia ya kuzaliwa na afya (ufuatiliaji wa karibu)",
  riskHint: "Historia ya hatari hufupisha muda wa kufuatilia mtoto.",
  back: "← Rudi",
  nextVideo: "Endelea: Uchambuzi wa AI →",
  record: "Rekodi sekunde 20–30 za mtoto akicheza kwa uhuru",
  recordTip:
    "Mlaze au mketishe mtoto kwenye mkeka/kitambaa safi kwenye mwanga mzuri. Mwili wote (kichwa hadi miguu) uonekane.",
  camera: "Tumia kamera",
  upload: "Pakia video",
  start: "Anza uchambuzi wa AI",
  simLabel: "Jaribio la mafunzo / tathmini (bila kamera ya mtoto):",
  runSim: "Endesha jaribio",
  skip: "Ruka video (tumia hatua na maswali pekee)",
  reasonsHeading: "Sababu na matokeo ya uchunguzi",
  joints: "Maelezo ya viungo na mwendo (ROM)",
  fhirPreviewTitle: "Data ya HL7 FHIR R4 (Observation + ServiceRequest)",
  dlFhir: "Pakua FHIR Bundle (.json)",
  save: "Hifadhi na sawazisha",
  refer: "Chapisha rufaa na mpango wa nyumbani",
  new: "Pima mtoto mwingine",
  disc:
    "HatuaAI inasaidia — haichukui nafasi ya — daktari. Matokeo NYEKUNDU lazima yathibitishwe na mtaalamu wa fiziotherapia au daktari wa watoto.",
  syncConfigTitle: "Mipangilio ya seva na usawazishaji (eCHIS / Kaunti)",
  dashboard: "Dashibodi",
};

let lang = localStorage.getItem("hatua.lang") || "en";
const EN = {};
document.querySelectorAll("[data-i18n]").forEach((el) => {
  EN[el.dataset.i18n] = el.textContent;
});

function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const val = (lang === "sw" ? SW : EN)[el.dataset.i18n];
    if (val) el.textContent = val;
  });
  $("#langBtn").textContent = lang === "sw" ? "EN" : "SW";
  if (state.child) {
    renderStep2Lists();
  }
  if (state.result) {
    renderResultView();
  }
}

$("#langBtn").onclick = () => {
  lang = lang === "en" ? "sw" : "en";
  localStorage.setItem("hatua.lang", lang);
  applyLang();
};

// ---------- Application state ----------
const state = {
  child: null,
  achieved: [],
  flags: [],
  riskFactors: [],
  frames: [],
  aspect: 1,
  durationSec: null,
  summary: null,
  kinematics: null,
  result: null,
  plan: null,
  lastSavedRecord: null,
};

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._/\-]{0,63}$/;

function renderStep2Lists() {
  const age = state.child?.ageMonths ?? 12;
  const gest = state.child?.gestationWeeks ?? null;
  const effAge = correctedAgeMonths(age, gest);

  $("#ageContext").textContent =
    effAge !== age
      ? lang === "sw"
        ? `Umri: miezi ${age} (umri uliorekebishwa kwa kuzaliwa mapema: miezi ${effAge})`
        : `Chronological age: ${age} mo (preterm-corrected age for milestones: ${effAge} mo)`
      : lang === "sw"
      ? `Umri wa mtoto: miezi ${age} (madirisha ya WHO ya asilimia 1–99)`
      : `Child age: ${age} months (compared against WHO 1st–99th percentile windows)`;

  $("#milestoneList").innerHTML = WHO_MILESTONES.map((m) => {
    let badge = "";
    if (!m.optional && effAge > m.end) {
      badge = `<span class="ms-badge ms-overdue">${lang === "sw" ? "Inatarajiwa tayari" : "Expected by now"}</span>`;
    } else if (effAge >= m.start && effAge <= m.end) {
      badge = `<span class="ms-badge ms-window">${lang === "sw" ? "Dirisha la sasa" : "Active window"}</span>`;
    } else if (effAge < m.start) {
      badge = `<span class="ms-badge ms-future">${lang === "sw" ? "Baadaye" : "Later milestone"}</span>`;
    }
    const checked = state.achieved.includes(m.id) ? "checked" : "";
    return `<label><input type="checkbox" class="ms" value="${m.id}" ${checked}/> <span>${esc(m.label[lang])} <small class="muted">(${m.start}–${m.end} mo)</small>${badge}</span></label>`;
  }).join("");

  $("#flagList").innerHTML = CAREGIVER_FLAGS.filter((f) => age >= f.minAge)
    .map((f) => {
      const checked = state.flags.includes(f.id) ? "checked" : "";
      return `<label><input type="checkbox" class="flag" value="${f.id}" ${checked}/> <span>${esc(f.label[lang])}</span></label>`;
    })
    .join("");

  $("#riskList").innerHTML = RISK_FACTORS.map((r) => {
    const checked = state.riskFactors.includes(r.id) ? "checked" : "";
    return `<label><input type="checkbox" class="risk" value="${r.id}" ${checked}/> <span>${esc(r.label[lang])}</span></label>`;
  }).join("");
}

// ---------- Step 1 handlers ----------
$("#childForm").onsubmit = async (e) => {
  e.preventDefault();
  const errBox = $("#formErr");
  errBox.classList.add("hidden");
  const f = Object.fromEntries(new FormData(e.target));
  const errs = [];

  const childId = (f.childId || "").trim();
  const chpId = (f.chpId || "").trim();
  const ageMonths = Number(f.ageMonths);
  const gestationWeeks = f.gestationWeeks ? Number(f.gestationWeeks) : null;

  if (!ID_RE.test(childId)) {
    errs.push(
      lang === "sw"
        ? "Namba ya mtoto lazima iwe msimbo bila nafasi (mfano HH-0231-C2) — usiandike jina."
        : "Child ID must be a pseudonymous code with no spaces (e.g. HH-0231-C2) — never enter a real name."
    );
  }
  if (chpId && !ID_RE.test(chpId)) {
    errs.push(
      lang === "sw"
        ? "Namba ya CHP lazima iwe msimbo bila nafasi (mfano CHP-001)."
        : "CHP ID must be a code without spaces (e.g. CHP-001)."
    );
  }
  if (!Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths > 72) {
    errs.push(
      lang === "sw" ? "Weka umri sahihi kati ya miezi 0 na 72." : "Enter a valid age between 0 and 72 months."
    );
  }
  if (gestationWeeks != null && (!Number.isFinite(gestationWeeks) || gestationWeeks < 22 || gestationWeeks > 44)) {
    errs.push(
      lang === "sw" ? "Wiki za mimba lazima ziwe kati ya 22 na 44." : "Gestation weeks must be between 22 and 44."
    );
  }
  if (!$("#consentChk").checked) {
    errs.push(
      lang === "sw"
        ? "Idhini ya mlezi ni lazima kabla ya kuendelea."
        : "Caregiver informed consent is required before screening."
    );
  }

  if (errs.length) {
    errBox.innerHTML = errs.map((msg) => `<li class="RED" style="list-style:none">${esc(msg)}</li>`).join("");
    errBox.classList.remove("hidden");
    return;
  }

  state.child = {
    childId,
    chpId: chpId || "CHP-LOCAL",
    ageMonths,
    gestationWeeks,
    sex: f.sex || "U",
    location: (f.location || "").trim(),
  };

  await logConsentEvent({ accepted: true, location: state.child.location, chpId: state.child.chpId }).catch(() => {});
  renderStep2Lists();
  showStep(2);
};

$("#declineBtn").onclick = async () => {
  const f = Object.fromEntries(new FormData($("#childForm")));
  await logConsentEvent({ accepted: false, location: f.location || "", chpId: f.chpId || "" }).catch(() => {});
  alert(
    lang === "sw"
      ? "Imerekodiwa bila jina kuwa mlezi amekataa idhini. Hakuna taarifa za mtoto zilizohifadhiwa."
      : "Anonymous declined-consent count logged for MEL reporting. No child data was collected or stored."
  );
  $("#childForm").reset();
};

// ---------- Step 2 handlers ----------
$("#backTo1").onclick = () => showStep(1);

$("#toVideo").onclick = () => {
  state.achieved = [...document.querySelectorAll(".ms:checked")].map((x) => x.value);
  state.flags = [...document.querySelectorAll(".flag:checked")].map((x) => x.value);
  state.riskFactors = [...document.querySelectorAll(".risk:checked")].map((x) => x.value);
  showStep(3);
  loadModel();
};

$("#backTo2").onclick = () => {
  stopMediaStream();
  showStep(2);
};

$("#skipVideo").onclick = () => {
  stopMediaStream();
  finish(null, null);
};

// ---------- Step 3: On-device MediaPipe AI + Simulator ----------
let landmarker = null;
let DrawingUtils = null;
let PoseLandmarker = null;

async function loadModel() {
  if (landmarker) return;
  const status = $("#modelStatus");
  try {
    const vision = await import(/* @vite-ignore */ `${MP_URL}`);
    PoseLandmarker = vision.PoseLandmarker;
    DrawingUtils = vision.DrawingUtils;
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
    landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numPoses: 1,
    });
    status.textContent = lang === "sw" ? "AI iko tayari ✓ (kwenye simu)" : "On-device AI ready ✓";
    if (video.srcObject || video.src) $("#recBtn").disabled = false;
  } catch (err) {
    console.warn("MediaPipe model offline or unavailable, simulator & milestone modes remain active:", err);
    status.textContent =
      lang === "sw"
        ? "AI ya kamera inahitaji kuunganishwa mara ya kwanza — tumia Jaribio au Ruka video."
        : "Camera AI model not cached yet — connect once, use Simulator below, or Skip video.";
  }
}

const video = $("#video");
const canvas = $("#overlay");
const ctx = canvas.getContext("2d");

function stopMediaStream() {
  running = false;
  if (video.srcObject) {
    for (const track of video.srcObject.getTracks()) track.stop();
    video.srcObject = null;
  }
}

function updateGuidanceBanner(lm) {
  const pill = $("#guidancePill");
  const code = framingGuidance(lm);
  pill.classList.remove("hidden", "ok", "warn");
  pill.classList.add(code === "ok" ? "ok" : "warn");
  pill.textContent = GUIDANCE_TEXT[code]?.[lang] || GUIDANCE_TEXT[code]?.en || "";
}

function drawSkeleton2D(lm, w, h) {
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#06d6a0";
  for (const [a, b] of POSE_EDGES) {
    const pa = lm[a], pb = lm[b];
    if (pa && pb && (pa.visibility ?? 1) >= 0.4 && (pb.visibility ?? 1) >= 0.4) {
      ctx.beginPath();
      ctx.moveTo(pa.x * w, pa.y * h);
      ctx.lineTo(pb.x * w, pb.y * h);
      ctx.stroke();
    }
  }
  for (const p of lm) {
    if (!p || (p.visibility ?? 1) < 0.4) continue;
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

$("#camBtn").onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: 640, height: 480 },
      audio: false,
    });
    video.src = "";
    video.srcObject = stream;
    await video.play();
    if (landmarker) $("#recBtn").disabled = false;
  } catch (err) {
    alert(
      lang === "sw"
        ? "Kamera haikupatikana. Unaweza kupakia video au kuendesha Jaribio hapo chini."
        : `Camera unavailable (${err.message}). You can upload a video file or run the Reviewer Simulator below.`
    );
  }
};

$("#fileIn").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  stopMediaStream();
  video.src = URL.createObjectURL(file);
  video.loop = false;
  if (landmarker) $("#recBtn").disabled = false;
};

let running = false;
$("#recBtn").onclick = async () => {
  if (!landmarker) return;
  if (running) {
    running = false;
    return;
  }
  state.frames = [];
  running = true;
  $("#recBtn").textContent = lang === "sw" ? "Simamisha" : "Stop & score";
  if (video.src && !video.srcObject) {
    video.currentTime = 0;
    await video.play();
  }
  const draw = DrawingUtils ? new DrawingUtils(ctx) : null;
  const t0 = performance.now();
  let last = -1;

  const stop = () => {
    running = false;
    $("#recBtn").textContent = lang === "sw" ? "Anza uchambuzi wa AI" : "Start AI analysis";
    video.pause();
    const durationSec = Math.max(0.5, (performance.now() - t0) / 1000);
    const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3;
    stopMediaStream();
    const summary = summariseSession(state.frames, { aspect, durationSec });
    const kinematics = extractKinematicFeatures(state.frames, {
      aspect,
      durationSec,
      ageMonths: state.child.ageMonths,
      gestationWeeks: state.child.gestationWeeks,
    });
    state.frames = []; // Immediately discard raw landmarks from memory (privacy by design)
    finish(summary, kinematics);
  };

  const loop = () => {
    if (!running || video.ended) return stop();
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    if (video.currentTime !== last) {
      last = video.currentTime;
      const res = landmarker.detectForVideo(video, performance.now());
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const lm = res.landmarks?.[0];
      if (lm) {
        state.frames.push(lm);
        updateGuidanceBanner(lm);
        if (draw && PoseLandmarker) {
          draw.drawLandmarks(lm, { radius: 3, color: "#ffd166" });
          draw.drawConnectors(lm, PoseLandmarker.POSE_CONNECTIONS, { color: "#06d6a0", lineWidth: 3 });
        } else {
          drawSkeleton2D(lm, canvas.width, canvas.height);
        }
      } else {
        updateGuidanceBanner(null);
      }
      const elapsed = (performance.now() - t0) / 1000;
      const fps = elapsed > 0 ? (state.frames.length / elapsed).toFixed(1) : "0";
      $("#live").textContent = `${state.frames.length} frames · ${elapsed.toFixed(1)} s · ${fps} fps`;
    }
    if (performance.now() - t0 > 30000) return stop();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};

// Interactive 33-point Pose Simulator (works offline & without camera/baby)
$("#simBtn").onclick = () => {
  if (running) return;
  stopMediaStream();
  const profile = $("#simProfile").value;
  const demoFrames = generateDemoFrames(profile, 90);
  canvas.width = 640;
  canvas.height = 480;
  running = true;
  $("#simBtn").disabled = true;
  $("#modelStatus").textContent =
    lang === "sw" ? "Inaendesha uchambuzi wa viungo 33…" : "Simulating 33-landmark pose stream…";

  let idx = 0;
  const t0 = performance.now();
  const stepSim = () => {
    if (!running || idx >= demoFrames.length) {
      running = false;
      $("#simBtn").disabled = false;
      const durationSec = 3.0;
      const summary = summariseSession(demoFrames, { aspect: 1, durationSec });
      const kinematics = extractKinematicFeatures(demoFrames, {
        aspect: 1,
        durationSec,
        ageMonths: state.child.ageMonths,
        gestationWeeks: state.child.gestationWeeks,
      });
      finish(summary, kinematics);
      return;
    }
    const lm = demoFrames[idx++];
    // Subtle dark mat grid background for simulation clarity
    ctx.fillStyle = "#10231b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawSkeleton2D(lm, canvas.width, canvas.height);
    updateGuidanceBanner(lm);
    $("#live").textContent = `Simulated frame ${idx}/${demoFrames.length} · 30.0 fps · profile: ${profile}`;
    setTimeout(() => requestAnimationFrame(stepSim), 18);
  };
  requestAnimationFrame(stepSim);
};

// ---------- Step 4: Result, Caregiver Plan, FHIR & Referral ----------
function finish(summary, kinematics) {
  state.summary = summary;
  state.kinematics = kinematics;
  state.result = triage({
    ageMonths: state.child.ageMonths,
    gestationWeeks: state.child.gestationWeeks,
    achieved: state.achieved,
    summary,
    caregiverFlags: state.flags,
    riskFactors: state.riskFactors,
  });
  state.plan = buildCaregiverPlan({
    ageMonths: state.child.ageMonths,
    gestationWeeks: state.child.gestationWeeks,
    tier: state.result.tier,
    reasons: state.result.reasons,
  });
  state.lastSavedRecord = buildRecordPreview();
  $("#saveBtn").disabled = false;
  $("#saveBtn").textContent = lang === "sw" ? SW.save : EN.save;
  renderResultView();
  showStep(4);
}

function buildRecordPreview() {
  const rec = {
    id: state.lastSavedRecord?.id || crypto.randomUUID(),
    date: new Date().toISOString(),
    childId: state.child.childId,
    ageMonths: state.child.ageMonths,
    gestationWeeks: state.child.gestationWeeks,
    sex: state.child.sex,
    location: state.child.location,
    chpId: state.child.chpId,
    consent: true,
    achieved: state.achieved,
    flags: state.flags,
    riskFactors: state.riskFactors,
    result: state.result,
    joints: state.summary?.joints ?? null,
    kinematics: state.kinematics
      ? {
          schemaVersion: state.kinematics.schemaVersion,
          qualityRatio: state.kinematics.qualityRatio,
          movementVariabilityIndex: state.kinematics.movementVariabilityIndex,
          elbowRomAsymmetry: state.kinematics.elbowRomAsymmetry,
          kneeRomAsymmetry: state.kinematics.kneeRomAsymmetry,
          hipRomAsymmetry: state.kinematics.hipRomAsymmetry,
        }
      : null,
  };
  rec.fhir = toFhirObservation(rec);
  rec.fhirBundle = toFhirBundle(rec);
  return rec;
}

const fmt = (x) => (x == null ? "–" : Number(x).toFixed(0));

function renderResultView() {
  const { tier, reasons, rescreenWeeks, assessedAgeMonths } = state.result;
  const b = $("#tierBadge");
  b.className = `tier ${tier}`;
  b.innerHTML = `<span aria-hidden="true">${TIER_ICONS[tier]}</span> <span>${esc(TIER_LABELS[lang][tier])}</span>`;

  $("#action").textContent = nextAction(tier)[lang];
  $("#rescreenNote").textContent =
    rescreenWeeks === 0
      ? lang === "sw"
        ? "Hatua inayofuata: Rekodi video tena sasa."
        : "Follow-up schedule: Repeat video capture immediately."
      : lang === "sw"
      ? `Umri uliopimwa: miezi ${assessedAgeMonths} · Fuatilia tena baada ya wiki ${rescreenWeeks}.`
      : `Assessed age: ${assessedAgeMonths} mo · Scheduled follow-up / re-screen in ${rescreenWeeks} weeks.`;

  $("#reasons").innerHTML =
    reasons
      .map((r) => `<li class="${esc(r.level)}">[${esc(r.level)}] ${esc(r[lang] || r.en)}</li>`)
      .join("") ||
    `<li class="INFO">${
      lang === "sw"
        ? "Hakuna dalili za hatari zilizopatikana leo."
        : "No motor delay or contracture warning signs found today."
    }</li>`;

  // Render Caregiver Home Activity Plan
  const plan = state.plan;
  if (plan) {
    $("#caregiverPlanBox").innerHTML = `
      <h3 style="margin-top:0">${
        lang === "sw"
          ? `Mpango wa michezo na mkao nyumbani (${esc(plan.ageBand.sw)})`
          : `Guided caregiver home-activity plan (${esc(plan.ageBand.en)})`
      }</h3>
      <div class="safety-alert">${esc(plan.safetyNotice[lang])}</div>
      <p style="margin:0 0 8px;font-weight:600">${esc(plan.followUpMessage[lang])}</p>
      <ul class="plan-items">
        ${plan.activities
          .map(
            (a) =>
              `<li><b>${esc(a.title[lang])}:</b> ${esc(a.detail[lang])}</li>`
          )
          .join("")}
      </ul>
    `;
  }

  // Render Joint ROM & Kinematics Table
  if (state.summary) {
    $("#jointTable").innerHTML =
      `<thead><tr><th>${lang === "sw" ? "Kiungo" : "Joint"}</th><th>P5 Min°</th><th>P95 Max°</th><th>ROM Arc°</th><th>n</th></tr></thead><tbody>` +
      Object.entries(state.summary.joints)
        .map(
          ([k, j]) =>
            `<tr><td>${esc(JOINT_LABELS[k]?.[lang] || k)}</td><td>${fmt(j.min)}</td><td>${fmt(j.max)}</td><td>${fmt(
              j.arc
            )}</td><td>${j.samples}</td></tr>`
        )
        .join("") +
      `</tbody>`;

    const kin = state.kinematics;
    $("#kinematicMeta").textContent = kin
      ? `Valid frames: ${state.summary.validFrames}/${state.summary.totalFrames} (full-body quality ${(
          state.summary.quality * 100
        ).toFixed(0)}%) · FPS: ${state.summary.fps ?? "–"} · Movement variability index (exploratory ML feature): ${
          kin.movementVariabilityIndex ?? "–"
        } · Knee ROM asymmetry: ${kin.kneeRomAsymmetry != null ? (kin.kneeRomAsymmetry * 100).toFixed(0) + "%" : "–"}`
      : "";
  } else {
    $("#jointTable").innerHTML = `<tr><td>${
      lang === "sw" ? "Video haikuchambuliwa (hatua na maswali pekee)" : "No video analysed (milestones & flags mode)"
    }</td></tr>`;
    $("#kinematicMeta").textContent = "";
  }

  if (state.lastSavedRecord) {
    $("#fhirPre").textContent = JSON.stringify(state.lastSavedRecord.fhirBundle, null, 2);
  }
}

$("#dlFhirBtn").onclick = () => {
  if (!state.lastSavedRecord) return;
  const blob = new Blob([JSON.stringify(state.lastSavedRecord.fhirBundle, null, 2)], {
    type: "application/fhir+json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `hatua-fhir-bundle-${state.child.childId}.json`;
  a.click();
};

$("#saveBtn").onclick = async () => {
  try {
    const rec = buildRecordPreview();
    await saveRecord(rec);
    state.lastSavedRecord = rec;
    $("#saveBtn").textContent = lang === "sw" ? "Imehifadhiwa ✓" : "Saved ✓";
    $("#saveBtn").disabled = true;
    await updateQueue();
    trySync().then(updateQueue);
  } catch (err) {
    alert(err.message);
  }
};

$("#referBtn").onclick = () => {
  const plan = state.plan;
  const w = window.open("", "_blank");
  if (!w) {
    window.print();
    return;
  }
  w.document.write(`<!DOCTYPE html><html lang="${esc(lang)}"><head><meta charset="utf-8"/>
    <title>HatuaAI Referral &amp; Home Plan — ${esc(state.child.childId)}</title>
    <style>
      body{font-family:system-ui,Segoe UI,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#111;line-height:1.5}
      .hdr{border-bottom:3px solid #0b6e4f;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between}
      .badge{display:inline-block;padding:6px 14px;border:2px solid #000;border-radius:8px;font-weight:800;font-size:1.1rem}
      .box{border:1px solid #888;border-radius:10px;padding:12px 14px;margin:14px 0}
      .warn{background:#fff8e1;border-left:4px solid #c96a00;padding:8px 12px;font-weight:600}
      small{color:#444}
    </style></head><body>
    <div class="hdr">
      <div><b style="font-size:1.3rem">HatuaAI</b> — Community Child Motor Screening Slip</div>
      <div>Date: ${esc(new Date().toLocaleDateString())}</div>
    </div>
    <p><b>Child ID (eCHIS):</b> ${esc(state.child.childId)} &nbsp;·&nbsp; <b>Age:</b> ${esc(
    state.child.ageMonths
  )} mo (assessed: ${esc(state.result.assessedAgeMonths)} mo) &nbsp;·&nbsp; <b>Sex:</b> ${esc(
    state.child.sex
  )}</p>
    <p><b>Community Health Unit:</b> ${esc(state.child.location || "—")} &nbsp;·&nbsp; <b>CHP ID:</b> ${esc(
    state.child.chpId
  )}</p>
    <p><span class="badge">${esc(TIER_ICONS[state.result.tier])} ${esc(
    TIER_LABELS[lang][state.result.tier]
  )}</span></p>
    <p><b>Next action:</b> ${esc(nextAction(state.result.tier)[lang])}</p>
    <div class="box">
      <b>Findings (${esc(lang.toUpperCase())}):</b>
      <ul>${
        state.result.reasons.map((r) => `<li>[${esc(r.level)}] ${esc(r[lang] || r.en)}</li>`).join("") ||
        "<li>No warning signs noted today.</li>"
      }</ul>
    </div>
    ${
      plan
        ? `<div class="box">
            <b>Caregiver Home-Activity &amp; Safe Positioning Plan (${esc(plan.ageBand[lang])})</b>
            <p class="warn">${esc(plan.safetyNotice[lang])}</p>
            <ul>${plan.activities
              .map((a) => `<li><b>${esc(a.title[lang])}:</b> ${esc(a.detail[lang])}</li>`)
              .join("")}</ul>
          </div>`
        : ""
    }
    <div class="box">
      <b>Receiving Clinician / Physiotherapist Feedback (tear-off / return to CHP):</b><br/>
      Facility: _______________________ &nbsp; Date seen: ______________ &nbsp; Clinician: _______________________<br/>
      Outcome: [ ] Motor concern confirmed — therapy started &nbsp; [ ] Reassured / typical &nbsp; [ ] Further referral
    </div>
    <p><small><i>Clinical disclaimer: HatuaAI (v${esc(
      VERSION
    )}) is a community screening aid, NOT a diagnostic device. Video was analysed on-device and never stored.</i></small></p>
  </body></html>`);
  w.document.close();
  w.focus();
  w.print();
};

$("#newBtn").onclick = () => {
  state.lastSavedRecord = null;
  state.summary = null;
  state.kinematics = null;
  state.result = null;
  state.achieved = [];
  state.flags = [];
  state.riskFactors = [];
  $("#childForm").reset();
  showStep(1);
};

// ---------- Sync Drawer & Queue ----------
async function updateQueue() {
  try {
    const n = await pendingCount();
    const cfg = getSyncConfig();
    $("#queue").textContent = n
      ? `${n} record${n > 1 ? "s" : ""} saved offline${cfg.url ? " (pending sync)" : ""}`
      : "Offline store ready ✓";
  } catch {
    $("#queue").textContent = "Offline-ready";
  }
}

function initSyncSettings() {
  const cfg = getSyncConfig();
  $("#syncUrlIn").value = cfg.url;
  $("#syncTokenIn").value = cfg.token;
  $("#syncModeIn").value = cfg.mode;

  $("#saveSyncCfgBtn").onclick = () => {
    setSyncConfig({
      url: $("#syncUrlIn").value,
      token: $("#syncTokenIn").value,
      mode: $("#syncModeIn").value,
    });
    $("#syncMsg").textContent = "Saved ✓";
    updateQueue();
  };

  $("#syncNowBtn").onclick = async () => {
    setSyncConfig({
      url: $("#syncUrlIn").value,
      token: $("#syncTokenIn").value,
      mode: $("#syncModeIn").value,
    });
    if (!$("#syncUrlIn").value.trim()) {
      $("#syncMsg").textContent = "Enter an API URL first (e.g. http://localhost:8787)";
      return;
    }
    $("#syncMsg").textContent = "Syncing…";
    const res = await trySync();
    $("#syncMsg").textContent = `Synced ${res.synced} · Pending ${res.pending}`;
    updateQueue();
  };
}

// ---------- Boot ----------
$("#ver").textContent = VERSION;
initSyncSettings();
applyLang();
updateQueue();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
window.addEventListener("online", () => trySync().then(updateQueue));
