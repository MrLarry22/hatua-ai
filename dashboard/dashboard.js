// SPDX-License-Identifier: MIT
import { allRecords } from "../app/store.js";
import { triage } from "../app/screening.js";

const $ = (s) => document.querySelector(s);
let records = [], charts = [];

function synthetic(n = 240) {
  // Clearly-labelled synthetic data so reviewers can see the dashboard working.
  const units = ["Nyalenda B", "Manyatta", "Obunga", "Kondele", "Bandani"];
  const out = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const age = Math.round(rnd() * 30 * 2) / 2 + 3;
    const achieved = ["sit", "standAssist", "walkAssist", "standAlone", "walkAlone"].filter(() => rnd() > 0.08);
    const flags = rnd() < 0.06 ? ["stiffness"] : rnd() < 0.02 ? ["regression"] : [];
    const date = new Date(Date.now() - rnd() * 56 * 864e5).toISOString();
    out.push({ id: "demo-" + i, childId: "DEMO-" + i, ageMonths: age, location: "Kisumu – " + units[Math.floor(rnd() * units.length)],
      chpId: "CHP-" + (1 + Math.floor(rnd() * 25)), date, result: triage({ ageMonths: age, achieved, caregiverFlags: flags }), synthetic: true });
  }
  return out;
}

function render() {
  charts.forEach((c) => c.destroy()); charts = [];
  const count = (t) => records.filter((r) => r.result.tier === t).length;
  $("#k1").textContent = records.length; $("#k2").textContent = count("RED"); $("#k3").textContent = count("AMBER");
  const ages = records.map((r) => r.ageMonths).sort((a, b) => a - b); $("#k4").textContent = ages.length ? ages[Math.floor(ages.length / 2)] : "–";
  $("#k5").textContent = new Set(records.map((r) => r.chpId)).size;
  $("#banner").style.display = records.some((r) => r.synthetic) ? "block" : "none";

  charts.push(new Chart($("#c1"), { type: "doughnut", data: { labels: ["GREEN", "AMBER", "RED"], datasets: [{ data: [count("GREEN"), count("AMBER"), count("RED")], backgroundColor: ["#08a045", "#f4a259", "#d62828"] }] } }));
  const byUnit = {}; records.filter((r) => r.result.tier === "RED").forEach((r) => (byUnit[r.location] = (byUnit[r.location] || 0) + 1));
  charts.push(new Chart($("#c2"), { type: "bar", data: { labels: Object.keys(byUnit), datasets: [{ label: "RED referrals", data: Object.values(byUnit), backgroundColor: "#d62828" }] }, options: { plugins: { legend: { display: false } } } }));
  const weeks = {}; records.forEach((r) => { const d = new Date(r.date); const k = new Date(d - ((d.getDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); weeks[k] = (weeks[k] || 0) + 1; });
  const wk = Object.keys(weeks).sort();
  charts.push(new Chart($("#c3"), { type: "line", data: { labels: wk, datasets: [{ label: "Screenings", data: wk.map((k) => weeks[k]), borderColor: "#0b6e4f" }] }, options: { plugins: { legend: { display: false } } } }));
  const f = {}; records.forEach((r) => r.result.reasons.forEach((x) => { const k = x.en.replace(/\(.*\)/, "").trim(); f[k] = (f[k] || 0) + 1; }));
  $("#t1").innerHTML = "<tr><th>Finding</th><th>n</th></tr>" + Object.entries(f).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  $("#t2").innerHTML = "<tr><th>Date</th><th>Child</th><th>Age</th><th>Unit</th><th>CHP</th><th>Tier</th></tr>" +
    records.filter((r) => r.result.tier === "RED").sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25)
      .map((r) => `<tr><td>${r.date.slice(0, 10)}</td><td>${r.childId}</td><td>${r.ageMonths}</td><td>${r.location}</td><td>${r.chpId}</td><td class="RED">RED</td></tr>`).join("");
}

$("#demo").onclick = () => { records = [...records.filter((r) => !r.synthetic), ...synthetic()]; render(); };
$("#exp").onclick = () => {
  const rows = [["id", "date", "childId", "ageMonths", "location", "chpId", "tier", "synthetic"], ...records.map((r) => [r.id, r.date, r.childId, r.ageMonths, r.location, r.chpId, r.result.tier, !!r.synthetic])];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" })); a.download = "hatua_screenings.csv"; a.click();
};
allRecords().then((r) => { records = r; render(); }).catch(() => render());
