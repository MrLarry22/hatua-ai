# HatuaAI 🦶 — *every child's next step*

**Open-source, offline-first AI that turns any Android phone into an early-detection tool for motor delay, cerebral palsy risk and joint contractures in children aged 0–5 — built for Kenya's community health promoters (CHPs).**

> *Hatua* means "step" in Kiswahili.

[![CI](https://github.com/{your-github-org}/hatua-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/{your-github-org}/hatua-ai/actions)
License: MIT · Status: working prototype (v0.3.0) · Languages: English, Kiswahili

**Live demo:** `https://{your-github-org}.github.io/hatua-ai/`

---

## Why

- Cerebral palsy alone affects roughly **3.3 per 1,000 children in Africa** (PLOS Global Public Health meta-analysis, 2024), and many Kenyan families only learn their child has a motor disability years later, after stiffness and missed milestones have become contractures.
- Contractures are largely **preventable** with early stretching, positioning and physiotherapy — but specialists are concentrated in cities.
- Kenya already has **~107,000 Community Health Promoters** visiting households with smartphones on the national eCHIS. They have no tool for child motor screening.

HatuaAI gives every CHP that tool.

## What it does

| Step | What happens | Technology |
|---|---|---|
| 1 | CHP enters child ID + age (or pulls from eCHIS) and records caregiver consent | PWA, IndexedDB |
| 2 | Checklist of the six **WHO gross-motor milestones** with age windows + caregiver red flags | WHO MGRS windows |
| 3 | 20–30 s video of the child moving freely → **on-device pose estimation** (33 landmarks) → joint angles, range of motion, left/right asymmetry, movement quantity | MediaPipe Pose Landmarker (TFLite/WASM, GPU) |
| 4 | Explainable triage: **GREEN / AMBER / RED** with plain-language reasons in English & Kiswahili, next action, printable referral slip | Rules engine (→ ML model in v1) |
| 5 | Record saved offline as an **HL7 FHIR R4 Observation**, synced when online | FHIR, service worker |
| 6 | County dashboard: referrals by Community Health Unit, weekly trends, follow-up list — in real time | Chart.js; DHIS2/KHIS connector on roadmap |

**Privacy by design:** video never leaves the phone. Only derived joint angles and the triage result are stored.

## Run it locally (2 minutes)

```bash
git clone https://github.com/{your-github-org}/hatua-ai.git
cd hatua-ai
npm test          # 10 unit tests for the screening engine
npm start         # serves on http://localhost:8080 → open /app/
```
Camera access needs `localhost` or HTTPS. Open the dashboard at `/dashboard/` and click **Load synthetic demo data** to see it populated.

## Repository layout

```
app/          PWA: screening flow, on-device AI, offline store, service worker
dashboard/    real-time county dashboard
tests/        unit tests (node --test)
docs/         architecture, clinical safety, data protection, roadmap
```

## Important — clinical safety

HatuaAI is a **screening aid**, not a diagnostic device. Thresholds are provisional and are being validated against assessment by physiotherapists. See [docs/CLINICAL_SAFETY.md](docs/CLINICAL_SAFETY.md).

## Contributing

We welcome physiotherapists, paediatricians, ML engineers, translators and CHPs. See [CONTRIBUTING.md](CONTRIBUTING.md). We aim to register HatuaAI as a **Digital Public Good**.

## Founder

Built by **Paul Lawrence**, a Kenyan engineer living with contractures — and the first person from his village to go to university — who knows first-hand what late detection costs a child.

## License

[MIT](LICENSE) © 2026 {Hatua Health Technologies Limited}
