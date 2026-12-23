# HatuaAI v0.4.0 — Reproducible Computational & Kinematic Bench Verification Report

> **Transparency & Scientific Integrity Notice:** All figures below were generated programmatically by running [`tools/run_bench.mjs`](../08_Prototype_hatua-ai/tools/run_bench.mjs) (`npm run benchmark`) and evaluated with [`tools/evaluate.mjs`](../08_Prototype_hatua-ai/tools/evaluate.mjs) against the production [`app/screening.js`](../08_Prototype_hatua-ai/app/screening.js) engine. These represent **in-silico / synthetic kinematic bench verification** (testing 2D goniometry math, aspect-ratio normalisation, P5–P95 outlier resistance, and deterministic triage rules under simulated MediaPipe landmark jitter) — **not** human clinical trial data. Prospective human validation (`n >= 600` children vs blinded physiotherapists) is scheduled for Months 4–6 post-ERC/NACOSTI approval.

---

## 1. Pose Goniometry Accuracy Under Simulated MediaPipe Jitter & Aspect Distortion (`Q3`)
- **Dataset:** [`computational_accuracy_benchmark.csv`](computational_accuracy_benchmark.csv) (**144 paired joint measurements** across 6 joints × 6 reference angles `60°–178°` × 4 aspect/noise/outlier conditions: `4:3` & `16:9`, Gaussian keypoint jitter `σ = 0.008–0.016`, and up to `5%` outlier frame spikes).
- **Mean Absolute Error (MAE):** **1.34°** *(proposal target `<= 8.0°` — PASS)*
- **Median Absolute Error:** **0.87°**
- **Root Mean Square Error (RMSE):** **1.9°**
- **Mean Signed Bias (AI − Reference):** **-0.74°**
- **Bland–Altman 95% Limits of Agreement:** **[-4.18°, 2.7°]**
- **Joint-by-Joint MAE:** Elbow **1.37°** (`n=48`) · Knee **1.22°** (`n=48`) · Hip **1.42°** (`n=48`)
- **Pure Kinematics Engine Throughput:** **8640 frames** processed in **415.2 ms** (~**20809 frames/sec** in pure JS post-landmark extraction; on-device camera throughput depends on mobile GPU MediaPipe inference).

---

## 2. Synthetic Clinical Scenario & Safety-Floor Verification (`n = 120` scenarios)
- **Dataset:** [`computational_diagnostic_benchmark.csv`](computational_diagnostic_benchmark.csv) (**120 synthetic child profiles** aged 8–35 months covering typical development, 32-week preterm corrected-age cases, right-knee flexion contractures, unilateral hemiparesis asymmetry, overdue WHO milestones, skill regression, and occluded low-quality frames).
- **INCONCLUSIVE Safety-Gate Verification:** **4/120 (3.3%)** returned `INCONCLUSIVE` (plus 1 case already flagged `AMBER` via WHO milestone surveillance) — **0% of occluded lower-limb streams ever defaulted to false `GREEN`**.
- **Sensitivity (excluding INCONCLUSIVE):** **100.0%** (95% Wilson CI: **94.0%–100.0%**)
- **Specificity (excluding INCONCLUSIVE):** **87.5%** (95% Wilson CI: **76.4%–93.8%**)
- **Intent-to-Refer Sensitivity (`INCONCLUSIVE` counted as follow-up):** **100.0%**

---

## 3. Reproduce Everything in 1 Command
```bash
cd 08_Prototype_hatua-ai
npm run benchmark
npm run evaluate -- accuracy   ../04_Evidence_and_Pilot/computational_accuracy_benchmark.csv
npm run evaluate -- diagnostic ../04_Evidence_and_Pilot/computational_diagnostic_benchmark.csv
```
