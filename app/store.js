// Offline-first record store (IndexedDB) with sync to HatuaAI API or external HL7 FHIR R4 server.
// SPDX-License-Identifier: MIT
import { validateScreening, toFhirBundle } from "./screening.js";

const DB = "hatua";
const DB_VERSION = 2;
const STORE = "screenings";
const CONSENT_STORE = "consent_events";

export function getSyncConfig() {
  if (typeof localStorage === "undefined") return { url: "", token: "", mode: "hatua" };
  return {
    url: (localStorage.getItem("hatua.syncUrl") || "").replace(/\/+$/, ""),
    token: localStorage.getItem("hatua.syncToken") || "",
    mode: localStorage.getItem("hatua.syncMode") || "hatua", // "hatua" (/api/v1/screenings) or "fhir" (/Observation/:id)
  };
}

export function setSyncConfig({ url = "", token = "", mode = "hatua" }) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem("hatua.syncUrl", url.trim().replace(/\/+$/, ""));
  localStorage.setItem("hatua.syncToken", token.trim());
  localStorage.setItem("hatua.syncMode", mode);
}

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(CONSENT_STORE)) {
        db.createObjectStore(CONSENT_STORE, { keyPath: "id" });
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx(storeName, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(storeName, mode);
    const out = fn(t.objectStore(storeName));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
}

export async function saveRecord(rec) {
  const check = validateScreening({ ...rec, consent: true });
  if (!check.ok) {
    throw new Error(`Invalid screening record: ${check.errors.join("; ")}`);
  }
  const referral =
    rec.referral ||
    (rec.result?.tier === "RED"
      ? {
          status: "referred",
          referredAt: rec.date,
          attendedAt: null,
          outcomeAt: null,
          facility: "",
          notes: "",
        }
      : null);
  const stored = {
    ...rec,
    consent: true,
    fhirBundle: rec.fhirBundle || toFhirBundle(rec),
    referral,
    synced: false,
  };
  await tx(STORE, "readwrite", (s) => s.put(stored));
  return stored;
}

export const allRecords = () => tx(STORE, "readonly", (s) => s.getAll());

export async function updateLocalReferral(id, patch) {
  const list = await allRecords();
  const found = list.find((r) => r.id === id);
  if (!found) return null;
  const updated = {
    ...found,
    referral: { ...(found.referral || { referredAt: found.date }), ...patch, updatedAt: new Date().toISOString() },
    synced: false,
  };
  await tx(STORE, "readwrite", (s) => s.put(updated));
  return updated;
}

/**
 * Anonymous consent-event counter for MEL indicator OC6 (caregiver acceptability).
 * Never stores child identifiers when consent is declined.
 */
export async function logConsentEvent({ accepted, location = "", chpId = "" }) {
  const evt = {
    id: crypto.randomUUID(),
    date: new Date().toISOString(),
    accepted: !!accepted,
    location: String(location || "").slice(0, 120),
    chpId: String(chpId || "").slice(0, 64),
  };
  await tx(CONSENT_STORE, "readwrite", (s) => s.put(evt));
  return evt;
}

export const allConsentEvents = () => tx(CONSENT_STORE, "readonly", (s) => s.getAll());

export async function pendingCount() {
  return (await allRecords()).filter((r) => !r.synced).length;
}

export async function trySync() {
  const { url, token, mode } = getSyncConfig();
  if (!url || (typeof navigator !== "undefined" && !navigator.onLine)) return { synced: 0, pending: await pendingCount() };
  let syncedCount = 0;
  const headers = { "Content-Type": mode === "fhir" ? "application/fhir+json" : "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  for (const r of (await allRecords()).filter((x) => !x.synced)) {
    try {
      const endpoint =
        mode === "fhir" ? `${url}/Observation/${encodeURIComponent(r.id)}` : `${url}/api/v1/screenings/${encodeURIComponent(r.id)}`;
      const payload = mode === "fhir" ? r.fhir : r;
      const res = await fetch(endpoint, {
        method: "PUT",
        headers,
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        await tx(STORE, "readwrite", (s) => s.put({ ...r, synced: true, syncedAt: new Date().toISOString() }));
        syncedCount++;
      }
    } catch {
      break;
    }
  }
  return { synced: syncedCount, pending: await pendingCount() };
}
