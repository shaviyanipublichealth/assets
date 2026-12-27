const SurveillanceCache = (() => {
  const DB_NAME = "shaviyani_surveillance_db";
  const DB_VERSION = 1;
  const DEFAULT_TTL_MS = 5 * 60 * 1000;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("rows")) {
          const rows = db.createObjectStore("rows", { keyPath: "pk" });
          rows.createIndex("by_facility", "facility_code", { unique: false });
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "scope_key" });
        }
        if (!db.objectStoreNames.contains("outbox")) {
          const outbox = db.createObjectStore("outbox", { keyPath: "submission_id" });
          outbox.createIndex("by_facility", "facility_code", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txPromise(storeName, mode, fn) {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;
      Promise.resolve(fn(store, res => { result = res; }))
        .then(() => { tx.oncomplete = () => resolve(result); tx.onerror = () => reject(tx.error); })
        .catch(reject);
    }));
  }

  function extractDate(row) {
    const key = Object.keys(row || {}).find(k => k.toLowerCase() === "report_date" || /report\s*date/i.test(k));
    return String((key && row[key]) || "").slice(0, 10);
  }

  return {
    async saveMonthSnapshot(facilityCode, monthKey, rows, meta = {}, ttlMs = DEFAULT_TTL_MS) {
      const code = String(facilityCode);
      const mKey = String(monthKey || "all");
      const now = Date.now();

      await txPromise("rows", "readwrite", store => {
        const idx = store.index("by_facility");
        return new Promise((resolve, reject) => {
          const req = idx.openCursor(IDBKeyRange.only(code));
          req.onsuccess = () => {
            const c = req.result;
            if (c) {
              if (c.value.month === mKey) c.delete();
              c.continue();
            } else { resolve(); }
          };
          req.onerror = () => reject(req.error);
        }).then(() => {
          (rows || []).forEach((row, i) => {
            const d = extractDate(row) || `row_${i}`;
            store.put({
              pk: `${code}::${mKey}::${d}`,
              facility_code: code,
              month: mKey,
              report_date: d,
              data: row,
              updated_at: now
            });
          });
        });
      });

      await txPromise("meta", "readwrite", store => {
        store.put({
          scope_key: `${code}::${mKey}`,
          facility_code: code,
          month: mKey,
          cached_at: now,
          expires_at: now + ttlMs,
          sheetName: meta.sheetName || "Data",
          totalRows: meta.totalRows ?? (rows ? rows.length : 0)
        });
      });
    },

    async getMonthRows(facilityCode, monthKey) {
      const code = String(facilityCode);
      const mKey = String(monthKey || "all");
      const recs = await txPromise("rows", "readonly", (store, done) => {
        const req = store.index("by_facility").getAll(IDBKeyRange.only(code));
        req.onsuccess = () => done(req.result || []);
      });
      return recs
        .filter(r => r.month === mKey)
        .map(r => r.data)
        .sort((a, b) => extractDate(b).localeCompare(extractDate(a)));
    },

    async getRowByDate(facilityCode, reportDate) {
      const code = String(facilityCode);
      const target = String(reportDate || "").slice(0, 10);
      const recs = await txPromise("rows", "readonly", (store, done) => {
        const req = store.index("by_facility").getAll(IDBKeyRange.only(code));
        req.onsuccess = () => done(req.result || []);
      });
      const hit = recs.find(r => r.report_date === target);
      return hit ? hit.data : null;
    },

    async getMeta(facilityCode, monthKey) {
      return txPromise("meta", "readonly", (store, done) => {
        const req = store.get(`${String(facilityCode)}::${String(monthKey || "all")}`);
        req.onsuccess = () => done(req.result || null);
      });
    },

    async upsertRowNonDestructive(facilityCode, reportDate, patchFields, pendingSync = false) {
      const code = String(facilityCode);
      const dateKey = String(reportDate || "").slice(0, 10);
      const monthKey = dateKey.slice(0, 7) || "all";
      const pk = `${code}::${monthKey}::${dateKey}`;

      await txPromise("rows", "readwrite", store => new Promise((resolve, reject) => {
        const getReq = store.get(pk);
        getReq.onsuccess = () => {
          const existing = getReq.result ? { ...getReq.result.data } : { report_date: dateKey };
          Object.entries(patchFields || {}).forEach(([k, v]) => {
            if (v !== "" && v !== null && v !== undefined) existing[k] = v;
          });
          store.put({ pk, facility_code: code, month: monthKey, report_date: dateKey, data: existing, pending_sync: pendingSync, updated_at: Date.now() });
          resolve();
        };
        getReq.onerror = () => reject(getReq.error);
      }));
    },

    async enqueueOutbox(facilityCode, submissionId, fields) {
      await txPromise("outbox", "readwrite", store => {
        store.put({ submission_id: submissionId, facility_code: String(facilityCode), fields, queued_at: Date.now() });
      });
    },

    async flushOutbox(facilityCode, postFn) {
      const code = String(facilityCode);
      const items = await txPromise("outbox", "readonly", (store, done) => {
        const req = store.index("by_facility").getAll(IDBKeyRange.only(code));
        req.onsuccess = () => done(req.result || []);
      });
      let synced = 0;
      for (const item of items) {
        if (await postFn(item)) {
          await txPromise("outbox", "readwrite", store => store.delete(item.submission_id));
          synced++;
        }
      }
      return synced;
    }
  };
})();
