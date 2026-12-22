// HatuaAI Real-Time County Public-Health & Referral Dashboard Controller
// SPDX-License-Identifier: MIT
import {
  allRecords,
  updateLocalReferral,
  getSyncConfig,
} from "../app/store.js";
import {
  triage,
  toFhirObservation,
  toFhirBundle,
} from "../app/screening.js";

const $ = (s) => document.querySelector(s);
const esc = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

let rawRecords = [];
let charts = [];
let apiBase = "";
let apiConnected = false;

const TIER_ICONS = { GREEN: "✓", AMBER: "▲", RED: "◆", INCONCLUSIVE: "?" };
const REF_STATUS_LABELS = {
  referred: "Referred (pending)",
  attended: "Attended clinic",
  confirmed: "Confirmed — therapy started",
  not_confirmed: "Assessed — typical",
  lost_to_follow_up: "Lost to follow-up",
};

function fmtCell(n, suppress) {
  if (!Number.isFinite(n)) return "–";
  if (suppress && n > 0 && n < 5) return "<5";
  return String(n);
}

/** Deterministic synthetic cohort for reviewer inspection (explicitly marked synthetic=true). */
function generateSyntheticCohort(n = 240) {
  const units = ["Nyalenda B", "Manyatta A", "Obunga", "Kondele", "Bandani", "Ahero"];
  const statuses = ["confirmed", "confirmed", "attended", "not_confirmed", "referred", "lost_to_follow_up"];
  const out = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  for (let i = 0; i < n; i++) {
    const age = Math.round(rnd() * 34 * 2) / 2 + 3;
    const sex = rnd() < 0.51 ? "F" : "M";
    const achieved = ["sit", "standAssist", "walkAssist", "standAlone", "walkAlone"].filter(() => rnd() > 0.09);
    const flags = rnd() < 0.06 ? ["stiffness"] : rnd() < 0.025 ? ["regression"] : rnd() < 0.03 ? ["oneSide"] : [];
    const screenedDate = new Date(Date.now() - rnd() * 56 * 864e5);
    const dateIso = screenedDate.toISOString();
    const res = triage({ ageMonths: age, achieved, caregiverFlags: flags });
    const st = statuses[i % statuses.length];
    const attendedIso =
      res.tier === "RED" && ["attended", "confirmed", "not_confirmed"].includes(st)
        ? new Date(screenedDate.getTime() + (4 + Math.floor(rnd() * 18)) * 864e5).toISOString()
        : null;

    const rec = {
      id: `demo-${1000 + i}`,
      childId: `DEMO-${1000 + i}`,
      ageMonths: age,
      sex,
      location: `Kisumu – ${units[Math.floor(rnd() * units.length)]}`,
      chpId: `CHP-${String(1 + Math.floor(rnd() * 24)).padStart(2, "0")}`,
      date: dateIso,
      achieved,
      flags,
      result: res,
      referral:
        res.tier === "RED"
          ? {
              status: st,
              referredAt: dateIso,
              attendedAt: attendedIso,
              facility: attendedIso ? "JOOTRH Paediatric Rehab" : "",
            }
          : null,
      synthetic: true,
    };
    rec.fhir = toFhirObservation(rec);
    out.push(rec);
  }
  return out;
}

function populateUnitFilter() {
  const sel = $("#fUnit");
  const current = sel.value;
  const units = [...new Set(rawRecords.map((r) => r.location).filter(Boolean))].sort();
  sel.innerHTML =
    `<option value="">All units (${units.length})</option>` +
    units.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
  if (units.includes(current)) sel.value = current;
}

function getFilteredRecords() {
  const unit = $("#fUnit").value;
  const tier = $("#fTier").value;
  const sex = $("#fSex").value;
  const ageBand = $("#fAge").value;
  const refStatus = $("#fRefStatus").value;

  return rawRecords.filter((r) => {
    if (unit && r.location !== unit) return false;
    if (tier && r.result?.tier !== tier) return false;
    if (sex && (r.sex || "U") !== sex) return false;
    if (ageBand) {
      const [lo, hi] = ageBand.split("-").map(Number);
      if (r.ageMonths < lo || r.ageMonths >= hi) return false;
    }
    if (refStatus) {
      const st = r.referral?.status || (r.result?.tier === "RED" ? "referred" : "");
      if (st !== refStatus) return false;
    }
    return true;
  });
}

function computeCompletion30d(redList) {
  if (!redList.length) return null;
  let comp = 0;
  for (const r of redList) {
    const ref = r.referral;
    if (ref && ["attended", "confirmed", "not_confirmed"].includes(ref.status)) {
      const refTime = Date.parse(ref.referredAt || r.date);
      const attTime = ref.attendedAt ? Date.parse(ref.attendedAt) : refTime;
      if ((attTime - refTime) / 864e5 <= 30) comp++;
    }
  }
  return comp / redList.length;
}

function render() {
  charts.forEach((c) => c.destroy());
  charts = [];

  const suppress = $("#suppressToggle").checked;
  const records = getFilteredRecords();
  const hasSynthetic = rawRecords.some((r) => r.synthetic);
  $("#banner").style.display = hasSynthetic ? "block" : "none";
  $("#clearDemoBtn").style.display = hasSynthetic ? "inline-block" : "none";

  const countTier = (t) => records.filter((r) => r.result?.tier === t).length;
  const uniqueChildren = new Set(records.map((r) => r.childId)).size;
  const redRecords = records.filter((r) => r.result?.tier === "RED");
  const incCount = countTier("INCONCLUSIVE");

  $("#k1").textContent = fmtCell(uniqueChildren, suppress);
  $("#k1s").textContent = `${fmtCell(records.length, suppress)} screenings · INCONCLUSIVE: ${
    records.length ? ((incCount / records.length) * 100).toFixed(1) + "%" : "0%"
  }`;
  $("#k2").textContent = fmtCell(redRecords.length, suppress);
  $("#k3").textContent = fmtCell(countTier("AMBER"), suppress);

  const redAges = redRecords.map((r) => r.ageMonths).sort((a, b) => a - b);
  $("#k4").textContent = redAges.length ? `${redAges[Math.floor(redAges.length / 2)]} mo` : "–";

  const activeChps = new Set(records.map((r) => r.chpId).filter(Boolean)).size;
  $("#k5").textContent = fmtCell(activeChps, suppress);

  const oc1All = computeCompletion30d(redRecords);
  $("#k6").textContent = oc1All != null ? `${(oc1All * 100).toFixed(0)}%` : "–";

  const oc1F = computeCompletion30d(redRecords.filter((r) => r.sex === "F"));
  const oc1M = computeCompletion30d(redRecords.filter((r) => r.sex === "M"));
  const parity =
    oc1F != null && oc1M != null && oc1M > 0 ? (oc1F / oc1M).toFixed(2) : "–";
  $("#k7s").textContent = `Gender parity EQ2 (F/M): ${parity}`;

  if (typeof Chart !== "undefined") {
    charts.push(
      new Chart($("#c1"), {
        type: "doughnut",
        data: {
          labels: ["GREEN", "AMBER", "RED", "INCONCLUSIVE"],
          datasets: [
            {
              data: [countTier("GREEN"), countTier("AMBER"), redRecords.length, incCount],
              backgroundColor: ["#08873c", "#f4a259", "#c1121f", "#718096"],
            },
          ],
        },
      })
    );

    const byUnit = {};
    redRecords.forEach((r) => {
      const u = r.location || "Unspecified";
      byUnit[u] = (byUnit[u] || 0) + 1;
    });
    charts.push(
      new Chart($("#c2"), {
        type: "bar",
        data: {
          labels: Object.keys(byUnit),
          datasets: [
            {
              label: "RED referrals",
              data: Object.values(byUnit).map((v) => (suppress && v < 5 ? 0 : v)),
              backgroundColor: "#c1121f",
            },
          ],
        },
        options: { plugins: { legend: { display: false } } },
      })
    );

    const weeks = {};
    records.forEach((r) => {
      const d = new Date(r.date);
      const monday = new Date(d.getTime() - ((d.getDay() + 6) % 7) * 864e5)
        .toISOString()
        .slice(0, 10);
      weeks[monday] = (weeks[monday] || 0) + 1;
    });
    const wk = Object.keys(weeks).sort();
    charts.push(
      new Chart($("#c3"), {
        type: "line",
        data: {
          labels: wk,
          datasets: [
            {
              label: "Screenings",
              data: wk.map((k) => weeks[k]),
              borderColor: "#0b6e4f",
              backgroundColor: "rgba(11,110,79,0.12)",
              fill: true,
              tension: 0.25,
            },
          ],
        },
        options: { plugins: { legend: { display: false } } },
      })
    );
  }

  // Findings table
  const findings = {};
  records.forEach((r) =>
    (r.result?.reasons || []).forEach((x) => {
      if (x.level === "INFO") return;
      const k = (x.en || "").replace(/\(.*\)/, "").trim();
      if (k) findings[k] = (findings[k] || 0) + 1;
    })
  );
  const topFindings = Object.entries(findings)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  $("#t1").innerHTML =
    `<thead><tr><th>Finding</th><th>Count</th></tr></thead><tbody>` +
    (topFindings.length
      ? topFindings
          .map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(fmtCell(v, suppress))}</b></td></tr>`)
          .join("")
      : `<tr><td colspan="2">No flagged findings in current selection.</td></tr>`) +
    `</tbody>`;

  // Interactive Referral Follow-up Queue
  const refRows = redRecords
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 40);

  $("#t2").innerHTML =
    `<thead><tr>
      <th>Date</th><th>Child ID</th><th>Age</th><th>Sex</th><th>Unit</th><th>CHP</th><th>Tier</th><th>Follow-up Status</th><th>Receiving Facility</th>
    </tr></thead><tbody>` +
    (refRows.length
      ? refRows
          .map((r) => {
            const st = r.referral?.status || "referred";
            const fac = r.referral?.facility || "";
            const opts = Object.entries(REF_STATUS_LABELS)
              .map(
                ([val, lbl]) =>
                  `<option value="${val}" ${val === st ? "selected" : ""}>${esc(lbl)}</option>`
              )
              .join("");
            return `<tr data-id="${esc(r.id)}">
              <td>${esc(r.date.slice(0, 10))}</td>
              <td><code>${esc(suppress ? "REDACTED" : r.childId)}</code></td>
              <td>${esc(r.ageMonths)} mo</td>
              <td>${esc(r.sex || "U")}</td>
              <td>${esc(r.location || "—")}</td>
              <td>${esc(r.chpId || "—")}</td>
              <td><span class="pill RED">${TIER_ICONS.RED} RED</span></td>
              <td><select class="ref-status-sel" data-id="${esc(r.id)}" aria-label="Referral status for ${esc(
              r.childId
            )}">${opts}</select></td>
              <td><input class="ref-fac-in" data-id="${esc(r.id)}" value="${esc(
              fac
            )}" placeholder="Clinic / hospital" style="width:155px" aria-label="Facility for ${esc(
              r.childId
            )}" /></td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="9">No RED referrals match current filters. Click "Load synthetic demo data" or complete a screening in the app.</td></tr>`) +
    `</tbody>`;

  document.querySelectorAll(".ref-status-sel").forEach((sel) => {
    sel.onchange = (e) => handleReferralChange(e.target.dataset.id);
  });
  document.querySelectorAll(".ref-fac-in").forEach((inp) => {
    inp.onchange = (e) => handleReferralChange(e.target.dataset.id);
  });
}

async function handleReferralChange(id) {
  const rec = rawRecords.find((r) => r.id === id);
  if (!rec) return;
  const sel = document.querySelector(`.ref-status-sel[data-id="${CSS.escape(id)}"]`);
  const inp = document.querySelector(`.ref-fac-in[data-id="${CSS.escape(id)}"]`);
  const status = sel ? sel.value : "referred";
  const facility = inp ? inp.value.trim() : "";
  const nowIso = new Date().toISOString();

  rec.referral = {
    ...(rec.referral || { referredAt: rec.date }),
    status,
    facility,
    attendedAt:
      ["attended", "confirmed", "not_confirmed"].includes(status)
        ? rec.referral?.attendedAt || nowIso
        : rec.referral?.attendedAt || null,
  };

  if (!rec.synthetic) {
    if (apiConnected && apiBase) {
      const cfg = getSyncConfig();
      const headers = { "Content-Type": "application/json" };
      if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
      await fetch(`${apiBase}/api/v1/referrals/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status, facility, attendedAt: rec.referral.attendedAt }),
      }).catch(() => {});
    }
    await updateLocalReferral(id, rec.referral).catch(() => {});
  }
  render();
}

// ---------- Data Loading (Live API + Offline IndexedDB) ----------
async function loadInitialData() {
  const local = await allRecords().catch(() => []);
  const cfg = getSyncConfig();
  // Try configured sync URL, or same-origin /api/v1/health if hosted on HatuaAI Node server
  const candidates = [cfg.url, window.location.origin].filter(Boolean);
  let serverRecords = [];

  for (const base of candidates) {
    try {
      const h = await fetch(`${base}/api/v1/health`);
      if (h.ok) {
        const headers = cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {};
        const sRes = await fetch(`${base}/api/v1/screenings?limit=1000`, { headers });
        if (sRes.ok) {
          const data = await sRes.json();
          serverRecords = data.screenings || [];
          apiBase = base;
          apiConnected = true;
          break;
        }
      }
    } catch {
      // Static hosting (GitHub Pages) — fall back cleanly to IndexedDB
    }
  }

  // Merge unique records by id (preferring server copy when synced)
  const merged = new Map();
  for (const r of local) merged.set(r.id, r);
  for (const r of serverRecords) merged.set(r.id, r);
  rawRecords = [...merged.values()];

  $("#dataSourceStatus").textContent = apiConnected
    ? `Connected to live County API (${apiBase}) · ${rawRecords.length} record(s)`
    : `Offline / Browser Store mode · ${rawRecords.length} local record(s)`;

  populateUnitFilter();
  render();
}

// ---------- Toolbar Actions ----------
$("#demoBtn").onclick = () => {
  rawRecords = [...rawRecords.filter((r) => !r.synthetic), ...generateSyntheticCohort(240)];
  populateUnitFilter();
  render();
};

$("#clearDemoBtn").onclick = () => {
  rawRecords = rawRecords.filter((r) => !r.synthetic);
  populateUnitFilter();
  render();
};

for (const selId of ["#fUnit", "#fTier", "#fSex", "#fAge", "#fRefStatus", "#suppressToggle"]) {
  $(selId).onchange = render;
}

function downloadBlob(content, filename, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
}

$("#expCsvBtn").onclick = () => {
  const records = getFilteredRecords();
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    ["id", "date", "childId", "ageMonths", "sex", "location", "chpId", "tier", "referralStatus", "facility", "synthetic"],
    ...records.map((r) => [
      r.id,
      r.date,
      r.childId,
      r.ageMonths,
      r.sex || "U",
      r.location || "",
      r.chpId || "",
      r.result?.tier || "",
      r.referral?.status || "",
      r.referral?.facility || "",
      !!r.synthetic,
    ]),
  ];
  downloadBlob(
    rows.map((row) => row.map(q).join(",")).join("\n"),
    "hatua_county_screenings.csv",
    "text/csv;charset=utf-8"
  );
};

$("#expFhirBtn").onclick = () => {
  const records = getFilteredRecords();
  const entries = [];
  for (const r of records) {
    const b = toFhirBundle({ ...r, fhir: r.fhir || toFhirObservation(r) });
    entries.push(...b.entry);
  }
  downloadBlob(
    JSON.stringify({ resourceType: "Bundle", type: "collection", total: entries.length, entry: entries }, null, 2),
    "hatua_fhir_r4_bundle.json",
    "application/fhir+json"
  );
};

$("#expDhisBtn").onclick = () => {
  const records = getFilteredRecords();
  const buckets = new Map();
  for (const r of records) {
    const period = r.date.slice(0, 7).replace("-", "");
    const orgUnit = (r.location || "CHU_UNSPECIFIED")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    const key = `${orgUnit}|${period}`;
    if (!buckets.has(key)) {
      buckets.set(key, { orgUnit, period, TOTAL: 0, GREEN: 0, AMBER: 0, RED: 0, INCONCLUSIVE: 0 });
    }
    const b = buckets.get(key);
    b.TOTAL++;
    const t = r.result?.tier || "INCONCLUSIVE";
    b[t] = (b[t] || 0) + 1;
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
  downloadBlob(
    JSON.stringify(
      { dataSet: "HATUA_CHILD_MOTOR_SCREENING_V1", completeDate: new Date().toISOString().slice(0, 10), dataValues },
      null,
      2
    ),
    "hatua_khis_dhis2_datavalueset.json",
    "application/json"
  );
};

loadInitialData();
