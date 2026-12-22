# Data Protection, Privacy & Child Safeguarding Architecture

Aligned with **Kenya's Data Protection Act, 2019**, **Kenya's Children Act, 2022**, **UNICEF's Policy on Personal Data Protection**, and the **Digital Public Goods Standard**.

| Safeguard | Technical & Operational Implementation in HatuaAI v0.4.0 |
|---|---|
| **Zero Video Storage/Upload** | MediaPipe WASM/GPU runs in volatile browser RAM on the CHP's phone; `state.frames` is wiped immediately after computing joint ROM percentiles; server enforces a hard `256 KB` payload ceiling. |
| **PII Ingestion Firewall** | `validateScreening()` on both client and server blocks spaces/names in `childId` and rejects forbidden keys (`name`, `childName`, `caregiverName`, `phone`, `video`, `landmarks`, `frames`) with HTTP `422` + audit alert. |
| **Informed Consent & Refusal Rights** | Bilingual read-aloud consent script + mandatory checkbox; declining logs only an anonymous event (`consent_events`) with zero child fields. |
| **Role-Based Access Control (RBAC)** | SHA-256 hashed Bearer tokens and HMAC-SHA256 JWTs scope access across `chp`, `supervisor`, `clinician`, `county_manager`, and `admin` roles by county. |
| **Immutable Audit Trail** | Database triggers (`trg_audit_no_update`, `trg_audit_no_delete`) prevent modification or deletion of `audit_log` entries. |
| **Small-Cell Suppression (`<5`)** | Public aggregate endpoint (`/api/v1/stats/public`) and dashboard Public Mode suppress non-zero counts `<5` to prevent re-identification in rural wards. |
| **Child Safeguarding Policy** | Mandatory Code of Conduct, parent-present rule, zero child media sharing, and 24-hour statutory escalation (see `../11_Governance_and_MEL/Child_Safeguarding_Policy.md` and `DPIA_Template_Kenya_DPA2019.md`). |
