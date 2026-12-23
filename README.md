# HatuaAI 🦶 — *Early detection for every child's next step*

**Open-source, offline-first AI progressive web application + HL7 FHIR R4 backend & county referral dashboard that turns a Community Health Promoter's smartphone into a 3-minute screening tool for motor delay, cerebral palsy risk, and joint contractures in children aged 0–5.**

> *Hatua* means **"step"** in Kiswahili.

[![CI & Pages](https://github.com/MrLarry22/hatua-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/MrLarry22/hatua-ai/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/License-MIT-0b6e4f.svg)
![Version: 0.4.0](https://img.shields.io/badge/version-0.4.0-ffd166.svg)
![Tests: 27 passing](https://img.shields.io/badge/tests-27%20passing-08873c.svg)

- **Official Website:** [https://hatua-ai.org](https://hatua-ai.org)
- **Live Screening PWA:** [https://app.hatua-ai.org/app/index.html](https://app.hatua-ai.org/app/index.html) *(includes 4-profile interactive 33-landmark pose simulator — works without a camera!)*
- **Live County Referral Dashboard:** [https://app.hatua-ai.org/dashboard/index.html](https://app.hatua-ai.org/dashboard/index.html)

---

## Why HatuaAI Exists

- Cerebral palsy affects roughly **3.3 per 1,000 children in Africa** (*PLOS Global Public Health* meta-analysis, 2024), yet many Kenyan families learn their child has a motor disability years too late — after treatable muscle stiffness has progressed into lifelong joint contractures.
- In the first 1,000 days, simple positioning, guided active play, and physiotherapy prevent avoidable deformity, yet paediatric rehabilitation specialists are concentrated in major cities.
- Kenya already has **~107,000 Community Health Promoters (CHPs)** visiting households with smartphones under the national **eCHIS** programme — with **zero** objective tools to screen child movement.

HatuaAI puts an offline, privacy-preserving screening aid in every CHP's pocket.

---

## End-to-End Capabilities (v0.4.0)

| Layer | What is built and verified | Technology |
|---|---|---|
| **1. Safeguarding & Corrected Age** | Bilingual read-aloud consent script (English & Kiswahili), pseudonymous eCHIS code validation (blocks child names), preterm gestational age adjustment (<37 weeks up to 24 months), anonymous declined-consent counter | WCAG 2.2 AA PWA (`>=48px` touch targets), IndexedDB |
| **2. WHO Milestones & Red Flags** | Six WHO Multicentre Growth Reference Study gross-motor windows + 6 caregiver red flags (regression, stiffness, floppiness, asymmetry, toe-walking, frequent falls) + 5 birth risk surveillance factors | `app/screening.js` |
| **3. On-Device Computer Vision & ML Kinematics** | 20–30 s video analysed 100% locally in RAM (33 BlazePose landmarks/frame, isotropic aspect-ratio normalisation, P5–P95 range-of-motion, bilateral asymmetry, live framing coach, 28-feature GMA-inspired kinematic extractor, 4-profile interactive simulator) | MediaPipe Pose Landmarker (`WASM + GPU`), `app/ml_features.js` |
| **4. Explainable Triage & Home Plans** | Non-colour-dependent `GREEN ✓` / `AMBER ▲` / `RED ◆` / `INCONCLUSIVE ?` result, bilingual non-forcing caregiver play & positioning plan, printable referral slip | `app/caregiver_plans.js` |
| **5. Full-Stack FHIR R4 & County API** | Zero-dependency Node 22 HTTP server, SQLite WAL + PostgreSQL 15+ migrations, RBAC (`chp`, `clinician`, `county_manager`, `admin`), PII/video firewall (256 KB cap), server-side `recompute()` audit, immutable `audit_log`, `<5` small-cell suppression | `server/` (`node:sqlite`, `node:http`, `node:crypto`) |
| **6. County Dashboard & KHIS/DHIS2** | Real-time KPIs (`OP2`–`OP4`, `OC1` 30-day referral completion, `OC2` median referral age, `EQ2` gender parity), interactive clinic follow-up workflow, CSV, HL7 FHIR R4 `Bundle`, and KHIS/DHIS2 `dataValueSet` exports | `dashboard/`, Chart.js |
| **7. STARD-2015 Evaluation CLI** | Reproducible CLI computing Bland–Altman 95% limits, sensitivity/specificity with Wilson 95% CIs, System Usability Scale (SUS 0–100), and median timing | `tools/evaluate.mjs` |

**Privacy by design:** Raw child video and 33-point landmark streams are processed in device RAM and immediately discarded. They are never saved to disk or uploaded.

---

## Quickstart (60 seconds — Zero External Dependencies)

Requires **Node.js 22.5+** (uses native `node:test`, `node:sqlite`, and `node:http` — no `npm install` bloat or native build errors).

```bash
git clone https://github.com/MrLarry22/hatua-ai.git
cd hatua-ai

# 1. Run all 26 unit, biostatistical, and full-stack API integration tests
npm test

# 2. Apply SQLite database migrations
npm run db:migrate

# 3. Start the full-stack server (PWA + County Dashboard + FHIR R4 API on port 8787)
npm start
```

Then open:
- **Screening PWA:** `http://localhost:8787/app/index.html`
- **County Dashboard:** `http://localhost:8787/dashboard/index.html`
- **API Health & FHIR R4 CapabilityStatement:** `http://localhost:8787/api/v1/health` · `http://localhost:8787/fhir/metadata`

### Docker Deployment
```bash
cp .env.example .env
docker compose up --build -d
```

### STARD-2015 Clinical & Usability Evaluation CLI + Reproducible Kinematic Benchmark
```bash
# Regenerate all 144 pose-jitter goniometry pairs & 120 synthetic clinical triage scenarios:
npm run benchmark

# Compute Bland-Altman 95% limits & Wilson 95% confidence intervals on the open benchmark CSVs:
npm run evaluate -- accuracy   benchmarks/computational_accuracy_benchmark.csv
npm run evaluate -- diagnostic benchmarks/computational_diagnostic_benchmark.csv
```

| Open Computational Benchmark (`benchmarks/`) | Sample Size | Measured Result |
|---|---|---|
| **Pose-Jitter Goniometry Accuracy (`Q3`)** | `144` paired trials (6 joints × 6 angles `60°–178°`, `4:3` & `16:9`, jitter `σ=0.008–0.016`, 5% spikes) | **MAE = 1.34°** (Median `0.87°`; Bland–Altman 95% LoA `-4.18°` to `+2.70°`) |
| **Synthetic Triage Sensitivity (`Q1`)** | `120` synthetic profiles (contractures, hemiparesis, regression, overdue milestones, 32w preterm) | **100.0% sensitivity** (95% Wilson CI: `94.0%–100.0%`) |
| **Synthetic Triage Specificity (`Q2`)** | `120` synthetic profiles (including preterm corrected-age & occluded streams) | **87.5% specificity** (`76.4%–93.8%`) · **0% false-GREEN** on occluded frames |

*(Full report: [benchmarks/Computational_Bench_Report.md](benchmarks/Computational_Bench_Report.md) — in-silico verification; prospective 600-child human clinical validation scheduled post-ERC/NACOSTI approval.)*

---

## Repository Structure

```text
app/          Offline-first PWA, clinical screening engine, ML feature extractor, caregiver plans, service worker
dashboard/    Real-time county referral queue, MEL & equity analytics, FHIR/DHIS2/CSV exporters
server/       Node 22 REST & HL7 FHIR R4 server, RBAC auth, SQLite + PostgreSQL schema migrations
tools/        Reproducible STARD-2015 biostatistical & SUS evaluation CLI
tests/        26 automated unit & integration tests (screening, API/RBAC/privacy, biostatistics)
docs/         Architecture, clinical safety & hazard log, data protection & child safeguarding
```

---

## Clinical Safety Disclaimer

HatuaAI is a **community screening and referral aid**, not a diagnostic medical device. All thresholds in `app/screening.js` are provisional until validated against blinded assessment by registered physiotherapists (STARD-2015 protocol). Every `RED` finding requires clinical confirmation. See [docs/CLINICAL_SAFETY.md](docs/CLINICAL_SAFETY.md) and [docs/DATA_PROTECTION.md](docs/DATA_PROTECTION.md).

---

## Contributing & Digital Public Good Governance

We welcome paediatric physiotherapists, occupational therapists, Community Health Promoters, machine-learning engineers, and Kiswahili / local-language translators. See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Founder

Founded by **Paul Lawrence**, a Kenyan software engineer living with joint contractures — and the first person from his family and village to attend university — building the early-detection tool he needed as a child.

## License

Code & models: [MIT License](LICENSE). Caregiver & training content: CC BY 4.0.
