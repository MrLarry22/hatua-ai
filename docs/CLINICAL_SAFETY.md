# Clinical safety & validation plan

HatuaAI is a **community screening and referral aid**. It does not diagnose, prescribe or replace a clinician.

## Safety rules built into the software
- Any **loss of skills (regression)** or any **milestone past the WHO 99th-percentile window** → RED (refer).
- Uncertain video → INCONCLUSIVE, never GREEN-by-default from bad data.
- Every result shows the reasons behind it (explainable AI).
- All thresholds live in one file (`app/screening.js → THRESHOLDS`) and change only through a reviewed pull request signed off by the clinical lead.

## Validation study (months 1–6)
| Item | Plan |
|---|---|
| Design | Prospective diagnostic-accuracy study (STARD 2015 reporting) |
| Reference standard | Assessment by a registered physiotherapist blinded to the HatuaAI result (Hammersmith Infant Neurological Examination for < 24 months, goniometry for ROM) |
| Sample | ≥ 600 children aged 0–5 in {County 1} and {County 2}, enriched with referrals from {partner clinic} |
| Primary outcome | Sensitivity and specificity for "needs specialist assessment"; target sensitivity ≥ 85 %, specificity ≥ 75 % |
| Technical outcome | Mean absolute error of AI joint angle vs manual goniometer; target ≤ 8° |
| Approvals | Accredited Ethics Review Committee (e.g. {KEMRI SERU / AMREF ESRC / Moi University IREC}) + NACOSTI research licence + county health department authorisation |
| Data protection | Registration with Kenya's Office of the Data Protection Commissioner (ODPC); DPIA completed before data collection |

## Known limitations (stated openly)
- Generic pose models are trained mostly on adults; accuracy on infants is lower. Mitigation: infant fine-tuning (roadmap item 1) and conservative thresholds.
- Phone camera angle affects measured angles. Mitigation: guided recording overlay; ROM computed over many frames.
