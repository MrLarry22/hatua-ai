// Offline-first record store (IndexedDB) with optional sync to a FHIR/REST endpoint.
// SPDX-License-Identifier: MIT
const DB = "hatua", STORE = "screenings";
// Set this to your API (e.g. a HAPI FHIR server or the Community Health Toolkit) to enable sync.
export const SYNC_URL = localStorage.getItem("hatua.syncUrl") || "";

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out.result ?? out); t.onerror = () => rej(t.error); });
}
export const saveRecord = (rec) => tx("readwrite", (s) => s.put({ ...rec, synced: false }));
export const allRecords = () => tx("readonly", (s) => s.getAll());
export async function pendingCount() { return (await allRecords()).filter((r) => !r.synced).length; }

export async function trySync() {
  if (!SYNC_URL || !navigator.onLine) return;
  for (const r of (await allRecords()).filter((x) => !x.synced)) {
    try {
      const res = await fetch(`${SYNC_URL}/Observation/${r.id}`, { method: "PUT", headers: { "Content-Type": "application/fhir+json" }, body: JSON.stringify(r.fhir) });
      if (res.ok) await tx("readwrite", (s) => s.put({ ...r, synced: true }));
    } catch { return; }
  }
}
