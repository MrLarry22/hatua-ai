# Clinical Safety, Governance & Hazard Log

HatuaAI is a **community screening and referral decision-support aid**. It does not diagnose medical conditions, prescribe invasive therapy, or replace a qualified clinician.

## 1. Hard-Coded Clinical Safety Rules (`app/screening.js`)
1. **Skill Regression Floor:** Any caregiver report of lost previously-achieved motor skills immediately triggers `RED` urgent referral, regardless of age or video metrics.
2. **WHO 99th-Percentile Floor:** Any non-optional WHO gross-motor milestone unachieved past the 99th-percentile window (using preterm-corrected age `<37 weeks` up to 24 months) triggers `RED`.
3. **Fail-Safe Video Quality Gate:** Videos with `<30` valid frames or `<60%` full-body landmark visibility never default to `GREEN` — they return `INCONCLUSIVE` and instruct re-recording unless an `AMBER`/`RED` finding is already present from milestones/flags.
4. **Non-Forcing Home Guidance (`app/caregiver_plans.js`):** Caregiver home-activity plans only recommend active, playful, pain-free movement and explicitly warn in English and Kiswahili **NEVER to force a stiff arm or leg straight**.
5. **Server Reproducibility Audit:** On sync, the backend re-executes `recompute(record)` and logs `server_recomputed_tier` to detect client tampering or version drift.
6. **Clinical Sign-Off Governance:** Changes to `THRESHOLDS`, `WHO_MILESTONES`, or `CAREGIVER_FLAGS` require code review plus written sign-off by the registered physiotherapy clinical lead.

## 2. Preliminary Clinical Hazard Log (ISO 14971-inspired)

| ID | Hazard | Potential Harm | Built-in Mitigation |
|---|---|---|---|
| H1 | False negative (`GREEN` on a child with mild hemiparesis/spasticity) | Delayed referral | Conservative P95 extension thresholds (160° elbow/knee), caregiver red-flag questions, high-risk birth history 4-week re-screening, and clear advice to seek care anytime worried. |
| H2 | False positive (`RED`/`AMBER` on a typically developing child) | Caregiver anxiety; clinic load | Neutral non-diagnostic wording ("refer for check-up", never "your child has CP"); physiotherapist confirmation required; STARD-2015 specificity target `>=75%`. |
| H3 | Caregiver forcefully stretches a spastic joint at home | Pain, soft-tissue injury, micro-fracture | Prominent bilingual warning box on screen and printed slip prohibiting passive forced stretching prior to physiotherapist instruction. |
| H4 | Preterm infant over-referred for chronological milestone gap | Unnecessary anxiety/referral | Built-in `correctedAgeMonths()` adjusts milestones for `<37w` births up to 24 months while retaining 4-week surveillance. |
| H5 | Monocular camera obliquity distorts 2D joint angle | Inaccurate ROM reading | Isotropic aspect normalisation (`normaliseFrame`), live framing coach (`framingGuidance`), P5–P95 percentile smoothing across 20–30s free movement. |

## 3. STARD-2015 Validation Study Plan (Months 1–6)
- **Design:** Prospective cross-sectional diagnostic accuracy study (`n >= 600` children aged 0–60 months, enriched with `>=60` clinic-confirmed cases).
- **Blinded Reference Standard:** Registered paediatric physiotherapist within 14 days (Hammersmith Infant Neurological Examination `<24m`, manual goniometry, clinical motor assessment) blinded to HatuaAI tier.
- **Pre-Specified Analysis (`tools/evaluate.mjs`):** Sensitivity (target `>=85%`), specificity (target `>=75%`) with Wilson 95% CIs (reported both excluding `INCONCLUSIVE` and intent-to-refer), and joint-angle MAE vs goniometer (target `<=8°`) with Bland–Altman 95% limits.
- **Mandatory Pre-Study Approvals:** Accredited Kenyan ERC + NACOSTI licence + County Director of Health authorisation + ODPC registration.
