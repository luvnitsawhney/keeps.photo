// Live price and currency switch (landing pages and start.html), and checkout (start.html only):
// Razorpay, with PayPal as an optional second button once its keys are set.
(function () {
  const DEFAULT = {
    tier: "founding", founding_left: null, founding_total: 10,
    prices: { founding: { USD: 99, GBP: 79, EUR: 89 }, standard: { USD: 129, GBP: 99, EUR: 119 } },
  };
  let cfg = DEFAULT;
  let picked = null;   // the currency they chose, carried from the landing page to the pay step
  try { picked = sessionStorage.getItem("keeps-cur"); } catch {}
  if (!DEFAULT.prices.founding[picked]) picked = null;
  let currency = picked || K.guessCurrency();
  let email = () => "", draft = async () => null;   // set by the pay step: fills in checkout, and ties the payment to their details
  const say = (t, err) => { const s = K.$("#pay-status"); if (!s) return; s.textContent = t || ""; s.className = err ? "msg-err" : "help"; };

  function render() {
    const now = cfg.prices[cfg.tier][currency];
    const was = cfg.prices.standard[currency];
    const founding = cfg.tier === "founding";
    K.$$("[data-price]").forEach((e) => (e.textContent = K.money(currency, now)));
    K.$$("[data-was]").forEach((e) => { e.textContent = K.money(currency, was); e.hidden = !founding; });
    K.$$("[data-was-plain]").forEach((e) => (e.textContent = K.money(currency, was)));
    K.$$("[data-cur]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cur === currency)));
    K.$$("[data-founding]").forEach((e) => (e.hidden = !founding));
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cur]");
    if (!b || b.dataset.cur === currency) return;
    currency = picked = b.dataset.cur;
    try { sessionStorage.setItem("keeps-cur", currency); } catch {}
    K.track("currency_changed", { currency });
    render();
    if (ppOpen && K.$("#pp-box")) mountPayPal();   // PayPal's script is tied to one currency
  });

  const load = (src, attr) => new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    if (attr) s.dataset[attr] = "1";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Couldn't load checkout. Please refresh."));
    document.head.appendChild(s);
  });
  const goToOrder = (t) => location.replace(`order.html?t=${encodeURIComponent(t)}&new=1`);   // Back must not return to a paid checkout
  const cancelled = "Checkout closed. Your spot isn't reserved until payment goes through.";

  // ---- Razorpay (main) ----
  async function payCard(btn) {
    if (K.demo) return location.replace("order.html?demo=1&new=1");   // localhost preview: skip real checkout
    K.track("checkout_started", { provider: "razorpay", currency, tier: cfg.tier });
    try { K.ads && K.ads.begin({ value: cfg.prices[cfg.tier][currency], currency }); } catch {}   // Google Ads: begin checkout
    btn.disabled = true;
    say("");
    try {
      if (!window.Razorpay) await load("https://checkout.razorpay.com/v1/checkout.js");
      const o = await K.api("/checkout/create", { currency, ph: K.phId && K.phId(), draft: await draft() }, 25000);   // joins this visit to the order
      // The button can show before the live price loads. Never open checkout at a price the buyer didn't see.
      if (o.amount !== cfg.prices[cfg.tier][o.currency] * 100) {
        const t = Object.keys(cfg.prices).find((k) => cfg.prices[k][o.currency] * 100 === o.amount);
        if (t) { cfg = { ...cfg, tier: t }; render(); btn.disabled = false; return say(`The price is now ${K.money(o.currency, o.amount / 100)}.`, true); }
      }
      const rzp = new window.Razorpay({
        key: o.key, order_id: o.order_id, amount: o.amount, currency: o.currency,
        name: "Keeps", description: "Your celebration film",
        image: new URL("assets/brand/keeps-checkout.png", location.href).href,   // otherwise Razorpay shows the account's logo
        theme: { color: "#004EF7" },
        prefill: { email: email() },
        // Card security checks (3-D Secure) open a popup, which in-app browsers like WhatsApp's block.
        // Redirect mode sends the result to our server instead, which forwards the buyer to their order page.
        redirect: true, callback_url: K.apiUrl ? K.apiUrl("/checkout/return") : K.cfg.api + "/checkout/return",
        handler: async (resp) => {
          say("Confirming your payment…");
          try { goToOrder((await K.api("/checkout/verify", resp)).owner_token); }
          catch (e) { say(`${e.message} If you were charged, email ${K.cfg.contactEmail} and we'll sort it out.`, true); }
        },
        modal: { ondismiss: () => { K.track("checkout_dismissed", { currency }); btn.disabled = false; if (!K.$("#pay-status")?.textContent) say(cancelled); } },
      });
      // Never show Razorpay's raw gateway text (it can be internal jargon). Say what happened and what to do.
      rzp.on("payment.failed", (r) => {
        const e = r?.error || {};
        K.track("checkout_failed", { reason: e.reason || null, source: e.source || null, step: e.step || null, code: e.code || null });
        say(e.source === "customer" || e.reason === "payment_cancelled"
          ? "Payment cancelled. You haven't been charged."
          : "That card didn't go through, and you haven't been charged. Please try a different card.", true);
      });
      rzp.open();
      K.track("checkout_opened", { currency, tier: cfg.tier });
    } catch (e) {
      say(e.message, true);
      btn.disabled = false;
    }
  }

  // ---- PayPal (optional fallback, loaded only if the buyer asks for it) ----
  let ppOpen = false, sdkCurrency = null;
  async function mountPayPal() {
    const box = K.$("#pp-box");
    box.hidden = false;
    box.innerHTML = "";
    try {
      if (!window.paypal || sdkCurrency !== currency) {
        K.$$("script[data-pp]").forEach((s) => s.remove());
        delete window.paypal;
        await load(`https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(cfg.paypal_client_id)}&currency=${currency}&intent=capture&components=buttons&disable-funding=card,paylater,venmo`, "pp");
        sdkCurrency = currency;
      }
      await window.paypal.Buttons({
        style: { layout: "vertical", shape: "rect", color: "gold", label: "paypal", height: 48 },
        createOrder: async () => (await K.api("/paypal/create", { currency })).id,
        onApprove: async (data) => {
          say("Confirming your payment…");
          goToOrder((await K.api("/paypal/capture", { paypal_order_id: data.orderID })).owner_token);
        },
        onCancel: () => say(cancelled),
        onError: (e) => say(e?.message || "Payment didn't go through. Please try again.", true),
      }).render(box);
    } catch (e) {
      say(e.message, true);
    }
  }

  let mounted = false, ready = false;
  function mountPay() {
    const box = K.$("#pay"); if (!box || !mounted) return;
    ppOpen = false;
    if (!cfg.razorpay_key_id && !cfg.paypal_client_id) {
      box.innerHTML = `<button class="btn block" type="button" disabled>Checkout opens soon</button>`;
      return;
    }
    box.innerHTML = (cfg.razorpay_key_id
      ? `<button class="btn block" type="button" id="pay-card"><span>Pay <span data-price>${K.money(currency, cfg.prices[cfg.tier][currency])}</span> by card</span></button>`
      : "") +
      (cfg.paypal_client_id
        ? (cfg.razorpay_key_id ? `<button class="btn tertiary md block" type="button" id="pp-open">Pay with PayPal</button>` : "") + `<div id="pp-box" hidden></div>`
        : "");
    K.$("#pay-card")?.addEventListener("click", (e) => payCard(e.currentTarget));
    const open = () => { ppOpen = true; K.$("#pp-open")?.remove(); mountPayPal(); };
    K.$("#pp-open")?.addEventListener("click", open);
    if (cfg.paypal_client_id && !cfg.razorpay_key_id) open();
  }

  K.checkout = {
    say,
    // Put the pay button in #pay. getEmail fills it in at checkout.
    mount(getEmail, getDraft) {
      email = getEmail; if (getDraft) draft = getDraft; mounted = true; render();
      const box = K.$("#pay");
      if (ready) mountPay(); else if (box) box.innerHTML = `<button class="btn block is-loading" type="button" disabled>Loading</button>`;
    },
  };

  (async () => {
    if (K.demo) cfg = { ...cfg, razorpay_key_id: "demo" };
    else if (K.cfg.api) {
      const live = async (ms) => { cfg = await K.api("/config", undefined, ms); };
      try { await live(6000); if (cfg.suggested_currency && !picked) currency = cfg.suggested_currency; } catch {
        // Slow or unreachable: show the pay button now (checkout itself asks the server), and keep trying for the live price.
        cfg = { ...cfg, razorpay_key_id: "pending" };
        (async () => { for (let i = 0; i < 3; i++) { try { await live(15000); render(); return; } catch { await new Promise((r) => setTimeout(r, 4000)); } } })();
      }
    }
    ready = true;
    render();
    mountPay();
  })();
})();
