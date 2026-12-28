window.SurveillanceNav = (function () {
  const UTC_PLUS_5_MS = 5 * 60 * 60 * 1000;

  let state = {
    activePage: "report",
    facilityKey: "",
    facilityName: "Unknown Facility",
    facilityCode: "0000",
    verified: false,
    onLogout: null,
    onAuditClick: null
  };

  function auditKey(code) {
    return `sds_lifetime_audit_${code || "0000"}`;
  }

  function loadLedger(code) {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(auditKey(code)) || '{"months":{}}');
      return parsed && typeof parsed === "object" ? { months: parsed.months || {} } : { months: {} };
    } catch (_) {
      return { months: {} };
    }
  }

  function saveLedger(code, ledger) {
    try {
      sessionStorage.setItem(auditKey(code), JSON.stringify({ months: ledger.months || {} }));
    } catch (_) {}
  }

  function readAuditSummary(code) {
    const ledger = loadLedger(code);
    const entries = Object.entries(ledger.months).sort(([a], [b]) => a.localeCompare(b));
    let totalMissing = 0;
    let totalDupDates = 0;
    let firstMonth = "";
    let firstDupMonth = "";
    const affectedMonths = [];

    for (const [monthKey, info] of entries) {
      const missingCount = Array.isArray(info.missing) ? info.missing.length : 0;
      const dupCount = Object.keys(info.duplicates || {}).length;
      if (missingCount > 0 || dupCount > 0) {
        if (!firstMonth) firstMonth = monthKey;
        if (dupCount > 0 && !firstDupMonth) firstDupMonth = monthKey;
        totalMissing += missingCount;
        totalDupDates += dupCount;
        affectedMonths.push({ monthKey, missingCount, dupCount });
      }
    }

    return {
      hasIssues: totalMissing > 0 || totalDupDates > 0,
      hasMissing: totalMissing > 0,
      hasDuplicates: totalDupDates > 0,
      totalMissing,
      totalDupDates,
      firstMonth,
      firstDupMonth,
      affectedMonths
    };
  }

  function hasAnyDuplicates(code) {
    return readAuditSummary(code || state.facilityCode).hasDuplicates;
  }

  function renderNavLinks() {
    const entryHref = state.facilityKey
      ? `/p/data-entry.html?facility=${encodeURIComponent(state.facilityKey)}`
      : "/p/data-entry.html";
    const reportHref = state.facilityKey
      ? `/p/daily-report.html?facility=${encodeURIComponent(state.facilityKey)}`
      : "/p/daily-report.html";

    document.querySelectorAll("a[data-nav='entry']").forEach(a => {
      a.setAttribute("href", entryHref);
      a.className = state.activePage === "entry"
        ? "flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold bg-teal-800 text-white shadow-sm"
        : "flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100";
    });

    document.querySelectorAll("a[data-nav='report']").forEach(a => {
      a.setAttribute("href", reportHref);
      a.className = state.activePage === "report"
        ? "flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold bg-teal-800 text-white shadow-sm"
        : "flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100";
    });

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setText("navFacilityName", state.facilityName);
    setText("navMobileFacilityName", state.facilityName);

    const codeBadge = document.getElementById("navFacilityCodeBadge");
    if (codeBadge && state.facilityCode && state.facilityCode !== "0000") {
      codeBadge.textContent = `Code ${state.facilityCode}`;
      codeBadge.classList.remove("hidden");
    }

    const pill = document.getElementById("navSessionPill");
    const dot = document.getElementById("navStatusDot");
    const txt = document.getElementById("navSessionText");
    if (pill && dot && txt) {
      pill.className = state.verified
        ? "hidden lg:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200"
        : "hidden lg:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200";
      dot.className = state.verified ? "h-2 w-2 rounded-full bg-emerald-500" : "h-2 w-2 rounded-full bg-amber-500";
      txt.textContent = state.verified ? "Active • 5m Idle" : "PIN Required";
    }

    setText("navMobileSessionText", state.verified ? `${state.facilityName} • Active` : "PIN Required • UTC+5");
    ["navLogoutBtn", "navMobileLogoutBtn"].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.classList.toggle("hidden", !state.verified);
    });
  }

  function renderAuditButtons() {
    const s = readAuditSummary(state.facilityCode);
    const parts = [];
    if (s.totalMissing > 0) parts.push(`${s.totalMissing}M`);
    if (s.totalDupDates > 0) parts.push(`${s.totalDupDates}D`);
    const badgeText = parts.join(" · ");
    const labelText =
      s.totalMissing > 0 && s.totalDupDates === 0
        ? "Missing (All)"
        : s.totalDupDates > 0 && s.totalMissing === 0
        ? "Duplicates (All)"
        : "Audit (All)";

    const reportUrl = state.facilityKey
      ? `/p/daily-report.html?facility=${encodeURIComponent(state.facilityKey)}${s.firstMonth ? `&month=${encodeURIComponent(s.firstMonth)}` : ""}`
      : "/p/daily-report.html";

    ["navAuditBtn", "navMobileAuditBtn"].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.classList.toggle("hidden", !s.hasIssues);
      btn.classList.toggle("flex", s.hasIssues);
      btn.dataset.targetMonth = s.firstMonth;
      btn.dataset.reportUrl = reportUrl;
      btn.title = s.hasIssues
        ? `${s.affectedMonths.length} month(s) pending resolution`
        : "All checked months clean";
    });

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setText("navAuditLabel", labelText);
    setText("navMobileAuditLabel", labelText);
    setText("navAuditBadge", badgeText);
    setText("navMobileAuditBadge", badgeText);
  }

  function recordMonthAudit(facilityCode, monthKey, missingDates = [], dupCountByDate = {}) {
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return;
    const code = facilityCode || state.facilityCode;
    const ledger = loadLedger(code);
    const cleanDups = {};

    Object.entries(dupCountByDate || {}).forEach(([d, c]) => {
      if (Number(c) > 1) cleanDups[d] = Number(c);
    });

    const cleanMissing = Array.from(new Set((missingDates || []).filter(Boolean))).sort();

    if (!cleanMissing.length && !Object.keys(cleanDups).length) {
      delete ledger.months[monthKey];
    } else {
      ledger.months[monthKey] = {
        missing: cleanMissing,
        duplicates: cleanDups,
        updatedAt: Date.now() + UTC_PLUS_5_MS
      };
    }

    saveLedger(code, ledger);
    renderAuditButtons();
  }

  function getMonthAudit(facilityCode, monthKey) {
    const ledger = loadLedger(facilityCode || state.facilityCode);
    const entry = ledger.months[monthKey] || {};
    return {
      missing: Array.isArray(entry.missing) ? entry.missing : [],
      duplicates: entry.duplicates && typeof entry.duplicates === "object" ? entry.duplicates : {}
    };
  }

  function bindEvents() {
    ["navAuditBtn", "navMobileAuditBtn"].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn || btn.dataset.auditBound) return;
      btn.dataset.auditBound = "1";
      btn.addEventListener("click", () => {
        document.getElementById("navMobileDrawer")?.classList.add("hidden");
        if (typeof state.onAuditClick === "function") {
          state.onAuditClick(btn.dataset.targetMonth || "");
          return;
        }
        window.location.href = btn.dataset.reportUrl || "/p/daily-report.html";
      });
    });

    ["navLogoutBtn", "navMobileLogoutBtn"].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn || btn.dataset.logoutBound) return;
      btn.dataset.logoutBound = "1";
      btn.addEventListener("click", () => {
        if (typeof state.onLogout === "function") state.onLogout();
      });
    });

    const toggleBtn = document.getElementById("navMobileToggle");
    const drawer = document.getElementById("navMobileDrawer");
    if (toggleBtn && drawer && !toggleBtn.dataset.bound) {
      toggleBtn.dataset.bound = "1";
      toggleBtn.addEventListener("click", () => {
        const open = !drawer.classList.contains("hidden");
        drawer.classList.toggle("hidden", open);
        toggleBtn.setAttribute("aria-expanded", String(!open));
      });
    }
  }

  function init(opts = {}) {
    state = Object.assign({}, state, opts);
    bindEvents();
    renderNavLinks();
    renderAuditButtons();
  }

  function update(opts = {}) {
    state = Object.assign({}, state, opts);
    renderNavLinks();
    renderAuditButtons();
  }

  return {
    init,
    update,
    recordMonthAudit,
    getMonthAudit,
    readAuditSummary,
    hasAnyDuplicates,
    renderAuditButtons
  };
})();
