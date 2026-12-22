# HatuaAI System Architecture (v0.4.0)

```text
 ┌─────────────────── CHP Android Smartphone (Offline-First PWA) ───────────────────┐
 │  1. Consent + Pseudonymous eCHIS ID + Preterm Gestational Age Correction (<37w)   │
 │  2. WHO MGRS 6 Gross-Motor Windows + 6 Caregiver Red Flags + 5 Birth Risk Factors │
 │  3. Camera / Video / Simulator ─► MediaPipe Pose Landmarker (WASM + GPU, 33 pts) │
 │       │  normaliseFrame(aspect) + framingGuidance() live coach                   │
 │       ▼  (raw frames & landmarks discarded from RAM immediately)                 │
 │     summariseSession() [P5–P95 ROM, bilateral asymmetry]                         │
 │     + extractKinematicFeatures() [28 GMA-inspired velocity/variability features] │
 │       ▼                                                                          │
 │  4. Deterministic Triage Engine (GREEN / AMBER / RED / INCONCLUSIVE)             │
 │     + Bilingual Non-Forcing Caregiver Home Plan + Printable Referral Slip        │
 │     + HL7 FHIR R4 Bundle (Observation + urgent 14-day ServiceRequest)            │
 │       ▼                                                                          │
 │  5. IndexedDB Offline Queue (app/store.js)                                       │
 └──────────────────────────────────────┬───────────────────────────────────────────┘
                                        │ HTTPS / TLS 1.3 (JSON / FHIR R4, <=256 KB)
                                        ▼
 ┌─────────────────── HatuaAI County & FHIR R4 Gateway (server/) ───────────────────┐
 │  • Ingestion Firewall: validateScreening() blocks names, phone, video, landmarks │
 │  • Reproducibility: server runs recompute() & logs server_recomputed_tier        │
 │  • RBAC Auth: SHA-256 API tokens & HMAC-SHA256 JWTs (chp/clinician/manager/admin)│
 │  • Persistence: Node built-in SQLite WAL + PostgreSQL 15+ DDL parity migrations  │
 │  • Tamper Protection: SQL triggers enforce append-only audit_log                 │
 │  • Privacy Output Gate: <5 small-cell suppression on /api/v1/stats/public        │
 └──────────────┬───────────────────────────────────────┬───────────────────────────┘
                │                                       │
                ▼                                       ▼
 ┌──────────────────────────────┐        ┌──────────────────────────────────────────┐
 │ County Referral Dashboard    │        │ National Interoperability Endpoints      │
 │ • RED follow-up status queue │        │ • HL7 FHIR R4 (/fhir/metadata,           │
 │ • MEL KPIs (OC1 30d, EQ2)    │        │   /fhir/Observation, /fhir/ServiceRequest│
 │ • Dual API + Offline mode    │        │ • KHIS / DHIS2 (/api/v1/exports/dhis2)   │
 └──────────────────────────────┘        └──────────────────────────────────────────┘
```

## Key Engineering Decisions

| Architectural Choice | Rationale |
|---|---|
| **100% On-device Pose Inference** | Works without rural mobile data; sensitive child video never leaves device RAM; zero cloud GPU cost per screening. |
| **Isotropic Aspect-Ratio Normalisation** | MediaPipe normalises `x` by width and `y` by height; `normaliseFrame(lm, width/height)` prevents 16:9/4:3 angular distortion before 2D goniometry. |
| **P5–P95 Percentile ROM + Quality Gate** | Eliminates single-frame landmark jitter; frames with `<60%` full-body visibility trigger `INCONCLUSIVE` rather than false `GREEN`. |
| **Zero-Dependency Node 22 Backend** | Uses native `node:http`, `node:sqlite`, `node:crypto`, and `node:test` — eliminating third-party npm supply-chain risk while maintaining full PostgreSQL 15+ SQL migration parity (`server/migrations/001_initial_schema.postgres.sql`). |
| **Deterministic Safety Floor + ML Kinematics** | Clinicians can audit every rule in `app/screening.js`, while `app/ml_features.js` extracts a standardized 28-feature vector ready for v1.0 infant-tuned ML classification. |
| **WCAG 2.2 AA & Disability-Inclusive UX** | `>=48px` touch targets, keyboard navigation, non-color icons + text tiers, high outdoor contrast, and `prefers-reduced-motion` support CHPs and users with motor impairments/contractures. |

## 12-Month Frontier AI Roadmap (Funded Phase)

1. **Infant-Calibrated Pose & Classifier Model:** Fine-tune on an ERC-approved, consented, physiotherapist-annotated Kenyan infant dataset (keeping `app/screening.js` rules as a hard safety floor).
2. **Quantitative General Movements (3–5 Months):** Temporal sequence model targeting absent/abnormal fidgety movements for earliest cerebral palsy risk identification.
3. **Federated Learning Across Counties:** Decentralized weight aggregation so models adapt across diverse devices and lighting without pooling child records.
4. **eCHIS / Community Health Toolkit (CHT) Embedded Action:** Launch HatuaAI directly from household tasks via CHT app-links and return FHIR R4 Bundles.
