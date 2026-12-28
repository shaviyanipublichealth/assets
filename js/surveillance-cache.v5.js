window.SurveillanceCache = (function () {
  const DB_NAME = "shaviyani_surveillance_v2";
  const DB_VERSION = 1;
  const DEFAULT_TTL_MS = 15 * 60 * 1000;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("snapshots")) {
          db.createObjectStore("snapshots", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("outbox")) {
          const outbox = db.createObjectStore("outbox", { keyPath: "submission_id" });
          outbox.createIndex("facility_code", "facility_code", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function makeKey(facilityCode, monthKey) {
    return `${facilityCode || "0000"}::${monthKey || ""}`;
  }

  async function saveMonthSnapshot(facilityCode, monthKey, rows = [], serverMeta = {}, ttlMs = DEFAULT_TTL_MS) {
    const db = await openDb();
    const key = makeKey(facilityCode, monthKey);
    const now = Date.now();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["snapshots", "meta"], "readwrite");
      tx.objectStore("snapshots").put({
        key,
        facility_code: facilityCode || "0000",
        month: monthKey,
        rows: Array.isArray(rows) ? rows : [],
        saved_at: now
      });
      tx.objectStore("meta").put({
        key,
        facility_code: facilityCode || "0000",
        month: monthKey,
        server_meta: serverMeta || {},
        saved_at: now,
        expires_at: now + ttlMs
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getMonthRows(facilityCode, monthKey) {
    try {
      const db = await openDb();
      const key = makeKey(facilityCode, monthKey);
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("snapshots", "readonly");
        const req = tx.objectStore("snapshots").get(key);
        req.onsuccess = () => resolve((req.result && req.result.rows) || []);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return [];
    }
  }

  async function getMeta(facilityCode, monthKey) {
    try {
      const db = await openDb();
      const key = makeKey(facilityCode, monthKey);
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("meta", "readonly");
        const req = tx.objectStore("meta").get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return null;
    }
  }

  async function getAllMonthKeys(facilityCode) {
    try {
      const db = await openDb();
      const prefix = `${facilityCode || "0000"}::`;
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("snapshots", "readonly");
        const req = tx.objectStore("snapshots").getAllKeys();
        req.onsuccess = () => {
          const months = (req.result || [])
            .map(String)
            .filter(k => k.startsWith(prefix))
            .map(k => k.slice(prefix.length))
            .filter(m => /^\d{4}-\d{2}$/.test(m))
            .sort();
          resolve(months);
        };
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return [];
    }
  }

  async function enqueueOutbox(facilityCode, submissionId, fields = {}) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("outbox", "readwrite");
      tx.objectStore("outbox").put({
        submission_id: submissionId,
        facility_code: facilityCode || "0000",
        fields,
        queued_at: Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function flushOutbox(facilityCode, sendFn) {
    const db = await openDb();
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction("outbox", "readonly");
      const idx = tx.objectStore("outbox").index("facility_code");
      const req = idx.getAll(facilityCode || "0000");
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });

    for (const item of items) {
      try {
        const ok = await sendFn(item);
        if (ok) {
          const tx = db.transaction("outbox", "readwrite");
          tx.objectStore("outbox").delete(item.submission_id);
        }
      } catch (_) {}
    }
  }

  return {
    saveMonthSnapshot,
    getMonthRows,
    getMeta,
    getAllMonthKeys,
    enqueueOutbox,
    flushOutbox
  };
})();
