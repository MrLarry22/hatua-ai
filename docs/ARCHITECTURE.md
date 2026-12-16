# HatuaAI architecture

```
 ┌──────────────── CHP Android phone (offline-first PWA) ─────────────────┐
 │  Camera/video ─► MediaPipe Pose Landmarker (WASM + GPU, ~5 MB model)    │
 │                     │ 33 landmarks/frame (never stored)                 │
 │                     ▼                                                   │
 │  screening.js ─ joint angles ─ ROM (P5–P95) ─ asymmetry ─ movement idx  │
 │       + WHO milestone windows + caregiver red flags                     │
 │                     ▼                                                   │
 │  Explainable triage GREEN/AMBER/RED  ─►  FHIR R4 Observation            │
 │                     ▼                                                   │
 │  IndexedDB queue ──(online)──► Sync API                                 │
 └─────────────────────────────────────────────────────────────────────────┘
                                   │ HTTPS, FHIR JSON
                                   ▼
        HAPI FHIR server / Community Health Toolkit (eCHIS)  ──►  KHIS / DHIS2
                                   │
                                   ▼
               County real-time dashboard  ·  physio referral queue
```

## Design decisions

| Decision | Why |
|---|---|
| **On-device inference** | No connectivity needed; video (highly sensitive child data) never leaves the phone; zero per-screening cloud cost. |
| **PWA, not native** | Installs from a link, < 1 MB app shell, updates instantly, runs on the low-end Android phones CHPs carry. React Native/Expo wrapper planned for eCHIS embedding. |
| **Percentile ROM (P5–P95)** | Robust to single bad frames — prevents false contracture flags. |
| **Rules engine first, ML second** | Explainable and auditable for clinicians at pilot stage. v1 adds a gradient-boosted / temporal CNN classifier trained on the consented, physio-labelled pilot dataset; the rules remain as a safety floor. |
| **FHIR R4** | Kenya's digital health policy direction and eCHIS interoperability. |
| **MIT licence** | Accepted by the UNICEF Venture Fund; maximises reuse by governments and NGOs. |

## Frontier-tech roadmap

1. **Infant-specific pose model** — fine-tune on a consented, de-identified Kenyan infant dataset (adult models lose accuracy on infants; this is our core research contribution, released openly).
2. **General Movements-inspired AI** for 3–5-month-olds (fidgety-movement detection) — the strongest early CP predictor in the literature.
3. **Federated learning** across counties so models improve without centralising child data.
4. **AI home-therapy coach** — caregiver does prescribed stretches on camera, app counts reps and checks range of motion; Kiswahili voice guidance.
5. **Predictive referral analytics** on the county dashboard.
