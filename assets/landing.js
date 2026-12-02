// Landing pages: funnel tracking and the top nav. Prices and checkout live in checkout.js.
// Checkout used to run on this page, so an old payment link can still come back here: carry on at the pay step.
(function () {
  const back = new URLSearchParams(location.search).get("pay");
  if (back) location.replace("start.html?pay=" + encodeURIComponent(back));
})();

// Funnel step: the pricing card actually came into view (not just the page loaded).
(function () {
  const el = document.getElementById("pricing"); if (!el || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { K.track("pricing_viewed", {}); io.disconnect(); } }, { threshold: 0.4 });
  io.observe(el);
})();

// Occasion links (hero pills, "Who it's for" cards): which use cases people want to read more about.
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-occ]");
  if (a) K.track("occasion_clicked", { occasion: a.dataset.occ, from: a.dataset.from || null });
});

// Occasions dropdown in the top nav (homepage and occasion pages).
(function () {
  // Occasions dropdown (same nav on every page): tap or keyboard to open, Escape or a click outside to close.
  const dd = document.querySelector(".occ-dd"), ddBtn = dd && dd.querySelector(".occ-btn");
  if (dd && ddBtn) {
    const items = [...dd.querySelectorAll(".occ-menu a")];
    const setDd = (open, focus) => {
      dd.classList.toggle("open", open); ddBtn.setAttribute("aria-expanded", String(open));
      if (open && focus) items[0].focus();
    };
    ddBtn.addEventListener("click", () => setDd(!dd.classList.contains("open")));
    ddBtn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); setDd(true, true); } });
    dd.addEventListener("keydown", (e) => {
      const i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { setDd(false); ddBtn.focus(); }
      else if (e.key === "ArrowDown" && i > -1) { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp" && i > -1) { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    dd.addEventListener("focusout", (e) => { if (!dd.contains(e.relatedTarget)) setDd(false); });
    document.addEventListener("click", (e) => { if (!dd.contains(e.target)) setDd(false); });
  }
})();
