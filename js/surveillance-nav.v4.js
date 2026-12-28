window.SurveillanceNav = (() => {
  const ROUTES = { entry: "/p/data-entry.html", report: "/p/daily-report.html" };
  let state = { activePage: "entry", facilityKey: "", facilityName: "Facility Locked", facilityCode: "0000", homeUrl: "/", verified: false, editDate: "" };

  function buildUrl(basePath, params) {
    const u = new URL(basePath, window.location.origin);
    Object.entries(params || {}).forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
    return u.pathname + u.search;
  }

  function render() {
    const nameEl = document.getElementById("navFacilityName");
    const codeEl = document.getElementById("navFacilityCodeBadge");
    const pillEl = document.getElementById("navSessionPill");
    const dotEl = document.getElementById("navStatusDot");
    const statusTextEl = document.getElementById("navSessionText");
    const mobileStatusEl = document.getElementById("navMobileSessionText");
    const logoutBtn = document.getElementById("navLogoutBtn");
    const mobileLogoutBtn = document.getElementById("navMobileLogoutBtn");

    if (nameEl) nameEl.textContent = state.facilityName || "Unknown Facility";
    if (codeEl) {
      if (state.facilityCode && state.facilityCode !== "0000") {
        codeEl.textContent = `Code ${state.facilityCode}`;
        codeEl.classList.remove("hidden");
      } else codeEl.classList.add("hidden");
    }

    const entryHref = buildUrl(ROUTES.entry, { facility: state.facilityKey, edit_date: state.activePage === "entry" ? state.editDate : "" });
    const reportHref = buildUrl(ROUTES.report, { facility: state.facilityKey });

    document.querySelectorAll(".sds-nav-link").forEach(link => {
      const target = link.getAttribute("data-nav");
      if (target === "entry") link.setAttribute("href", entryHref);
      if (target === "report") link.setAttribute("href", reportHref);
      if (target === "home") link.setAttribute("href", state.homeUrl || "/");

      const active = target === state.activePage;
      link.className = active
        ? "sds-nav-link flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold bg-teal-800 text-white shadow-sm"
        : "sds-nav-link flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100";
    });

    if (pillEl && dotEl && statusTextEl) {
      pillEl.className = state.verified
        ? "hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200"
        : "hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200";
      dotEl.className = state.verified ? "h-2 w-2 rounded-full bg-emerald-500" : "h-2 w-2 rounded-full bg-amber-500";
      statusTextEl.textContent = state.verified ? "Unlocked • UTC+5" : "PIN Required";
    }
    if (mobileStatusEl) mobileStatusEl.textContent = state.verified ? `${state.facilityName} • UTC+5` : "PIN Required • UTC+5";
    [logoutBtn, mobileLogoutBtn].forEach(btn => { if (btn) btn.classList.toggle("hidden", !state.verified); });
    if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }

  function bindEvents(onLogout) {
    const toggleBtn = document.getElementById("navMobileToggle");
    const drawer = document.getElementById("navMobileDrawer");
    if (toggleBtn && drawer) {
      toggleBtn.addEventListener("click", () => {
        const open = !drawer.classList.contains("hidden");
        drawer.classList.toggle("hidden", open);
        toggleBtn.setAttribute("aria-expanded", String(!open));
      });
    }
    [document.getElementById("navLogoutBtn"), document.getElementById("navMobileLogoutBtn")].forEach(btn => {
      if (btn) btn.addEventListener("click", () => { if (typeof onLogout === "function") onLogout(); });
    });
  }

  return {
    init(opts = {}) { state = { ...state, ...opts }; bindEvents(opts.onLogout); render(); },
    update(patch = {}) { state = { ...state, ...patch }; render(); }
  };
})();
