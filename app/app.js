// HatuaAI PWA controller — on-device pose estimation with MediaPipe Tasks Vision.
// SPDX-License-Identifier: MIT
import { WHO_MILESTONES, VERSION, summariseSession, triage, nextAction, toFhirObservation } from "./screening.js";
import { saveRecord, pendingCount, trySync } from "./store.js";

const MP_VERSION = "0.10.14";
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

const $ = (s) => document.querySelector(s);
const show = (id) => { for (const s of document.querySelectorAll("main > section")) s.classList.add("hidden"); $(id).classList.remove("hidden"); window.scrollTo(0, 0); };

// ---------- i18n (English / Kiswahili) ----------
const SW = {
  title: "Pima mtoto", intro: "Kwa wahudumu wa afya ya jamii. Dakika 3. Inafanya kazi bila mtandao. Huu ni uchunguzi wa awali — si utambuzi.",
  childId: "Namba ya mtoto (eCHIS)", age: "Umri kwa miezi", sex: "Jinsia", location: "Kitengo cha Afya ya Jamii / Wadi", chpId: "Namba ya CHP",
  consent: "Mlezi ametoa idhini. Video inachambuliwa kwenye simu hii na haipakiwi mtandaoni.", next: "Endelea",
  milestones: "Mtoto anaweza kufanya nini sasa?", flags: "Wasiwasi wa mlezi", f_stiff: "Mikono au miguu migumu kunyooka", f_floppy: "Mwili mlegevu sana",
  f_side: "Anatumia upande mmoja tu", f_reg: "Amepoteza ujuzi aliokuwa nao", record: "Rekodi sekunde 20–30 za mtoto akicheza",
  recordTip: "Mlaze au mketishe mtoto kwenye kitambaa, mwanga mzuri, mwili wote uonekane.", camera: "Tumia kamera", upload: "Pakia video",
  start: "Anza uchambuzi", skip: "Ruka video", joints: "Maelezo ya viungo", save: "Hifadhi", refer: "Chapisha rufaa", new: "Pima mtoto mwingine",
  disc: "HatuaAI inasaidia — haichukui nafasi ya — daktari. Matokeo NYEKUNDU lazima yathibitishwe na mtaalamu.", dashboard: "Dashibodi",
};
let lang = localStorage.getItem("hatua.lang") || "en";
const EN = {};
document.querySelectorAll("[data-i18n]").forEach((el) => (EN[el.dataset.i18n] = el.textContent));
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = (lang === "sw" ? SW : EN)[el.dataset.i18n] ?? el.textContent));
  $("#langBtn").textContent = lang === "sw" ? "EN" : "SW";
  renderMilestones();
}
$("#langBtn").onclick = () => { lang = lang === "en" ? "sw" : "en"; localStorage.setItem("hatua.lang", lang); applyLang(); };

// ---------- state ----------
const state = { child: null, achieved: [], flags: [], frames: [], summary: null, result: null };

function renderMilestones() {
  $("#milestoneList").innerHTML = WHO_MILESTONES.map((m) =>
    `<label><input type="checkbox" class="ms" value="${m.id}" ${state.achieved.includes(m.id) ? "checked" : ""}/> ${m.label[lang]} <small class="muted">(${m.start}–${m.end} mo)</small></label>`).join("");
}

$("#childForm").onsubmit = (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  state.child = { ...f, ageMonths: Number(f.ageMonths) };
  show("#step2");
};
$("#toVideo").onclick = () => {
  state.achieved = [...document.querySelectorAll(".ms:checked")].map((x) => x.value);
  state.flags = [...document.querySelectorAll(".flag:checked")].map((x) => x.value);
  show("#step3");
  loadModel();
};
$("#skipVideo").onclick = () => finish(null);

// ---------- AI model (runs 100% on device) ----------
let landmarker = null, DrawingUtils = null, PoseLandmarker = null;
async function loadModel() {
  if (landmarker) return;
  const status = $("#modelStatus");
  try {
    const vision = await import(/* @vite-ignore */ `${MP_URL}`);
    PoseLandmarker = vision.PoseLandmarker; DrawingUtils = vision.DrawingUtils;
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
    landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO", numPoses: 1,
    });
    status.textContent = "AI ready ✓ (on-device)";
    $("#recBtn").disabled = false;
  } catch (err) {
    console.error(err);
    status.textContent = "AI model unavailable offline on first run — connect once to cache it, or skip video.";
  }
}

const video = $("#video"), canvas = $("#overlay"), ctx = canvas.getContext("2d");
$("#camBtn").onclick = async () => {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: 640, height: 480 }, audio: false });
  video.srcObject = stream; await video.play();
};
$("#fileIn").onchange = (e) => {
  const file = e.target.files[0]; if (!file) return;
  video.srcObject = null; video.src = URL.createObjectURL(file); video.loop = false;
};

let running = false;
$("#recBtn").onclick = async () => {
  if (!landmarker) return;
  if (running) { running = false; return; }
  state.frames = []; running = true; $("#recBtn").textContent = "Stop";
  if (video.src && !video.srcObject) { video.currentTime = 0; await video.play(); }
  const draw = new DrawingUtils(ctx);
  const t0 = performance.now();
  let last = -1;
  const loop = () => {
    if (!running || (video.ended)) return stop();
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    if (video.currentTime !== last) {
      last = video.currentTime;
      const res = landmarker.detectForVideo(video, performance.now());
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (res.landmarks?.[0]) {
        state.frames.push(res.landmarks[0]);
        draw.drawLandmarks(res.landmarks[0], { radius: 3, color: "#ffd166" });
        draw.drawConnectors(res.landmarks[0], PoseLandmarker.POSE_CONNECTIONS, { color: "#06d6a0", lineWidth: 3 });
      }
      $("#live").textContent = `${state.frames.length} frames · ${((performance.now() - t0) / 1000).toFixed(0)} s`;
    }
    if (performance.now() - t0 > 30000) return stop();
    requestAnimationFrame(loop);
  };
  const stop = () => { running = false; $("#recBtn").textContent = "Start analysis"; video.pause(); finish(summariseSession(state.frames)); };
  requestAnimationFrame(loop);
};

// ---------- result ----------
function finish(summary) {
  state.summary = summary;
  state.result = triage({ ageMonths: state.child.ageMonths, achieved: state.achieved, summary, caregiverFlags: state.flags });
  const { tier, reasons } = state.result;
  const b = $("#tierBadge"); b.className = `tier ${tier}`; b.textContent = tier;
  $("#action").textContent = nextAction(tier)[lang];
  $("#reasons").innerHTML = reasons.map((r) => `<li class="${r.level}">${r[lang] || r.en}</li>`).join("") || `<li>${lang === "sw" ? "Hakuna dalili za hatari" : "No warning signs found"}</li>`;
  $("#jointTable").innerHTML = summary ? `<tr><th>Joint</th><th>Min°</th><th>Max°</th><th>Arc°</th><th>n</th></tr>` +
    Object.entries(summary.joints).map(([k, j]) => `<tr><td>${k}</td><td>${fmt(j.min)}</td><td>${fmt(j.max)}</td><td>${fmt(j.arc)}</td><td>${j.samples}</td></tr>`).join("") : "<tr><td>No video analysed</td></tr>";
  show("#step4");
}
const fmt = (x) => (x == null ? "–" : x.toFixed(0));

$("#saveBtn").onclick = async () => {
  const rec = {
    id: crypto.randomUUID(), date: new Date().toISOString(), ...state.child, consent: true,
    achieved: state.achieved, flags: state.flags, result: state.result,
    joints: state.summary?.joints ?? null, // landmarks/video are NEVER stored — only derived angles
  };
  delete rec.consent;
  rec.fhir = toFhirObservation(rec);
  await saveRecord(rec);
  $("#saveBtn").textContent = "Saved ✓";
  updateQueue(); trySync().then(updateQueue);
};
$("#referBtn").onclick = () => {
  const w = window.open("", "_blank");
  w.document.write(`<h2>HatuaAI referral slip</h2><p>Child: ${state.child.childId} · Age ${state.child.ageMonths} mo · ${state.child.location}</p>
  <p><b>Screening result: ${state.result.tier}</b></p><ul>${state.result.reasons.map((r) => `<li>${r.en}</li>`).join("")}</ul>
  <p>CHP: ${state.child.chpId} · Date: ${new Date().toLocaleDateString()}</p><p><i>Screening aid only — please assess clinically.</i></p>`);
  w.print();
};
$("#newBtn").onclick = () => { location.reload(); };

async function updateQueue() { const n = await pendingCount(); $("#queue").textContent = n ? `${n} awaiting sync` : "All synced"; }

// ---------- boot ----------
$("#ver").textContent = VERSION;
applyLang(); updateQueue();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
window.addEventListener("online", () => trySync().then(updateQueue));
