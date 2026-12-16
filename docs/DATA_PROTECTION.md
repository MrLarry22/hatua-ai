# Data protection & child safeguarding

Aligned with Kenya's **Data Protection Act, 2019**, UNICEF's Policy on Personal Data Protection, and the Principles for Digital Development.

| Principle | How HatuaAI implements it |
|---|---|
| Data minimisation | Video and raw landmarks are processed in memory and discarded. Only age, sex, unit, milestone answers, joint-angle summaries and triage are stored. |
| Consent | Caregiver consent checkbox is mandatory before screening; consent script available in English & Kiswahili. |
| Pseudonymisation | Child is identified by eCHIS/household ID, never by name, in HatuaAI records. |
| Security | HTTPS only; IndexedDB on device; server side FHIR with role-based access; annual penetration test. |
| Regulatory | Register with the ODPC as data controller/processor; complete a Data Protection Impact Assessment before pilot. |
| Safeguarding | All staff and CHP trainers sign a child-safeguarding code of conduct; incident reporting route to {safeguarding focal person}. |
| Open data | Only aggregated, de-identified statistics and the trained model weights are published openly. |
