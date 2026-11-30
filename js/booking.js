/* M&H Boutique Hotel — room status & booking engine (accommodation page)
 *
 * HOW THIS IS ORGANISED
 *  1. CONFIG   — prices, VAT, payment methods, the units themselves.
 *  2. STORE    — a copy of requests kept in the visitor's own browser (localStorage),
 *                used only to warn them about overlapping dates. The hotel receives
 *                every request by email through Formspree (CONFIG.formEndpoint).
 *  3. STATUS   — works out "Occupied / Vacant" for each unit from the reservations.
 *  4. BOOKING  — the 3-step modal: Details → Payment → Reserve.
 *
 * PRIVACY: ID/passport numbers are NOT collected online; the hotel takes them at check-in.
 * Customer search only shows names and phones saved earlier in this same browser. Once this is
 * backed by a real database, put it behind a staff login — never expose it publicly.
 */
(function () {
  "use strict";

  /* ======================= 1. CONFIG ======================= */
  var CONFIG = {
    currency: "$",
    vatRate: 0.16,        // Kenya VAT 16%
    vatInclusive: false,  // false = VAT is added on top of the nightly rate
    paymentModes: ["M-Pesa", "Cash", "Card", "Bank transfer"],
    // Every booking request is emailed to the hotel through this Formspree form.
    formEndpoint: "https://formspree.io/f/xkjreznv",
    hotelPhone: "+254 110 766 432",
    hotelEmail: "mandhboutiquehotel@gmail.com"
  };

  // One entry per bookable unit. `id` is what gets saved with each reservation.
  var UNITS = {
    "studio-1": { name: "Studio 1", type: "Studio", rate: 80, maxGuests: 2 },
    "studio-2": { name: "Studio 2", type: "Studio", rate: 80, maxGuests: 2 },
    "studio-3": { name: "Studio 3", type: "Studio", rate: 80, maxGuests: 2 },
    "studio-4": { name: "Studio 4", type: "Studio", rate: 80, maxGuests: 2 },
    "one-bedroom":   { name: "1 Bedroom house", type: "1 Bedroom", rate: 95,  maxGuests: 2 },
    "two-bedroom":   { name: "2 Bedroom house", type: "2 Bedroom", rate: 125, maxGuests: 4 },
    "three-bedroom": { name: "3 Bedroom house", type: "3 Bedroom", rate: 155, maxGuests: 6 }
  };

  /* ======================= 2. STORE ======================= */
  var KEYS = { reservations: "mh_reservations", customers: "mh_customers" };
  function readList(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); return true; } catch (e) { return false; }
  }
  var STORE = {
    getReservations: function () { return readList(KEYS.reservations); },
    addReservation: function (r) { var l = readList(KEYS.reservations); l.push(r); return writeList(KEYS.reservations, l); },
    getCustomers: function () { return readList(KEYS.customers); },
    saveCustomer: function (c) {
      var l = readList(KEYS.customers);
      var key = (c.phone || "").replace(/[\s-]/g, "");
      var i = l.findIndex(function (x) { return (x.phone || "").replace(/[\s-]/g, "") === key; });
      if (i >= 0) l[i] = c; else l.push(c);
      return writeList(KEYS.customers, l);
    }
  };

  /* ======================= helpers ======================= */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function todayISO() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function addDaysISO(iso, n) {
    var p = iso.split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function nightsBetween(a, b) {
    if (!a || !b) return 0;
    var pa = a.split("-"), pb = b.split("-");
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 864e5);
  }
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function niceDate(iso) { var p = iso.split("-"); return +p[2] + " " + MONTHS[+p[1] - 1] + " " + p[0]; }
  function shortDate(iso) { var p = iso.split("-"); return +p[2] + " " + MONTHS[+p[1] - 1]; }
  function money(n) {
    var v = Math.round(n * 100) / 100;
    return CONFIG.currency + v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function overlaps(aStart, aEnd, bStart, bEnd) { return aStart < bEnd && aEnd > bStart; }
  function newRef() {
    var t = todayISO().replace(/-/g, "").slice(2);
    var r = Math.random().toString(36).slice(2, 6).toUpperCase();
    return "MH-" + t + "-" + r;
  }
  function priceFor(rate, nights) {
    var base = rate * nights, vat, total, subtotal;
    if (CONFIG.vatInclusive) { total = base; vat = total - total / (1 + CONFIG.vatRate); subtotal = total - vat; }
    else { subtotal = base; vat = base * CONFIG.vatRate; total = subtotal + vat; }
    return { subtotal: subtotal, vat: vat, total: total };
  }

  /* ======================= 3. STATUS ======================= */
  function currentStay(unitId, today) {
    return STORE.getReservations().filter(function (r) {
      return r.unitId === unitId && r.checkIn <= today && today < r.checkOut;
    })[0] || null;
  }

  var board = document.querySelector("[data-unit-board]");
  if (!board) return;

  /* ======================= 4. BOOKING MODAL ======================= */
  var dlg = document.getElementById("booking-modal");
  var form = document.getElementById("booking-steps");
  var steps = dlg.querySelectorAll(".bk-step");
  var stepTabs = dlg.querySelectorAll(".bk-progress li");
  var backBtn = dlg.querySelector(".bk-back");
  var nextBtn = dlg.querySelector(".bk-next");
  var reserveBtn = dlg.querySelector(".bk-reserve");
  var f = form.elements;
  var unit = null, unitId = null, step = 0, lastTrigger = null;

  var paySelect = f.payment;
  CONFIG.paymentModes.forEach(function (m) {
    var o = document.createElement("option"); o.value = m; o.textContent = m; paySelect.appendChild(o);
  });
  dlg.querySelector("[data-vat-label]").textContent =
    "VAT (" + Math.round(CONFIG.vatRate * 100) + "%" + (CONFIG.vatInclusive ? ", included" : "") + ")";

  function setError(name, msg) {
    var input = f[name], err = dlg.querySelector('[data-error-for="' + name + '"]');
    if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
    if (err) err.textContent = msg || "";
  }
  function clearErrors() {
    dlg.querySelectorAll("[data-error-for]").forEach(function (e) { e.textContent = ""; });
    dlg.querySelectorAll("[aria-invalid]").forEach(function (e) { e.setAttribute("aria-invalid", "false"); });
  }

  function clash(checkIn, checkOut) {
    return STORE.getReservations().filter(function (r) {
      return r.unitId === unitId && overlaps(checkIn, checkOut, r.checkIn, r.checkOut);
    })[0] || null;
  }

  function updateNights() {
    var n = nightsBetween(f.checkIn.value, f.checkOut.value);
    var out = dlg.querySelector("[data-nights]");
    out.textContent = n > 0 ? n + (n === 1 ? " night" : " nights") : "Choose your dates";
    out.classList.toggle("ready", n > 0);
    if (f.checkIn.value) f.checkOut.min = addDaysISO(f.checkIn.value, 1);
    updatePrice();
  }
  function updatePrice() {
    var n = Math.max(0, nightsBetween(f.checkIn.value, f.checkOut.value));
    var p = priceFor(unit ? unit.rate : 0, n);
    dlg.querySelector("[data-line-rate]").textContent = unit ? money(unit.rate) + " × " + n + (n === 1 ? " night" : " nights") : "";
    dlg.querySelector("[data-subtotal]").textContent = money((unit ? unit.rate : 0) * n);
    dlg.querySelector("[data-vat]").textContent = money(p.vat);
    dlg.querySelector("[data-total]").textContent = money(p.total);
    f.vat.value = p.vat.toFixed(2);
    f.total.value = p.total.toFixed(2);
  }
  f.checkIn.addEventListener("change", function () {
    if (f.checkOut.value && f.checkOut.value <= f.checkIn.value) f.checkOut.value = addDaysISO(f.checkIn.value, 1);
    updateNights();
  });
  f.checkOut.addEventListener("change", updateNights);

  function validate(s) {
    var ok = true;
    function need(name, msg) { if (!f[name].value.trim()) { setError(name, msg); ok = false; } else setError(name, ""); }
    if (s === 0) {
      var name = f.clientName.value.trim();
      if (name.length < 2) { setError("clientName", "Please enter your full name."); ok = false; } else setError("clientName", "");
      var phone = f.phone.value.replace(/[\s-]/g, "");
      if (!/^\+?\d{9,15}$/.test(phone)) { setError("phone", "Enter a valid phone number, e.g. +254 712 345 678."); ok = false; } else setError("phone", "");
      var em = f.email.value.trim();
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { setError("email", "Enter a valid email, or leave it empty."); ok = false; } else setError("email", "");
      var g = +f.guests.value;
      if (!g || g < 1 || g > unit.maxGuests) { setError("guests", "This unit sleeps up to " + unit.maxGuests + "."); ok = false; } else setError("guests", "");
      var today = todayISO();
      if (!f.checkIn.value) { setError("checkIn", "Choose a check-in date."); ok = false; }
      else if (f.checkIn.value < today) { setError("checkIn", "Check-in can't be in the past."); ok = false; }
      else setError("checkIn", "");
      if (!f.checkOut.value) { setError("checkOut", "Choose a check-out date."); ok = false; }
      else if (nightsBetween(f.checkIn.value, f.checkOut.value) < 1) { setError("checkOut", "Check-out must be after check-in."); ok = false; }
      else setError("checkOut", "");
      if (ok) {
        var c = clash(f.checkIn.value, f.checkOut.value);
        if (c) {
          setError("checkOut", unit.name + " is already booked " + shortDate(c.checkIn) + " – " + shortDate(c.checkOut) + ". Please choose other dates.");
          ok = false;
        }
      }
    }
    if (s === 1) need("payment", "Select a payment method.");
    if (!ok) { var first = dlg.querySelector('.bk-step.active [aria-invalid="true"]'); if (first) first.focus(); }
    return ok;
  }

  function fillReview() {
    var n = nightsBetween(f.checkIn.value, f.checkOut.value), p = priceFor(unit.rate, n);
    var rows = [
      ["Room", unit.name],
      ["Name", f.clientName.value.trim()],
      ["Phone", f.phone.value.trim()],
      ["Email", f.email.value.trim() || "—"],
      ["Guests", f.guests.value],
      ["Check-in", niceDate(f.checkIn.value)],
      ["Check-out", niceDate(f.checkOut.value)],
      ["Nights", n],
      ["Heard about us", f.heard.value || "—"],
      ["Payment", f.payment.value + (f.reference.value.trim() ? " · " + f.reference.value.trim() : "")],
      ["Room charges", money(unit.rate) + " × " + n + " = " + money(unit.rate * n)],
      [dlg.querySelector("[data-vat-label]").textContent, money(p.vat)]
    ];
    var dl = dlg.querySelector(".bk-review");
    dl.innerHTML = "";
    rows.forEach(function (r) {
      var dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = r[0]; dd.textContent = r[1]; dl.appendChild(dt); dl.appendChild(dd);
    });
    dlg.querySelector("[data-review-total]").textContent = money(p.total);
  }

  function showStep(s) {
    step = s;
    steps.forEach(function (el, i) { el.classList.toggle("active", i === s); el.hidden = i !== s; });
    stepTabs.forEach(function (li, i) {
      li.classList.toggle("done", i < s); li.classList.toggle("current", i === s);
      if (i === s) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    backBtn.hidden = s === 0 || s === 3;
    nextBtn.hidden = s >= 2;
    reserveBtn.hidden = s !== 2;
    dlg.querySelector(".bk-progress").hidden = s === 3;
    dlg.querySelector(".bk-foot").hidden = s === 3;
    if (s === 2) fillReview();
    var focusable = steps[s].querySelector("input, select, button, [tabindex]");
    if (focusable && s < 3) focusable.focus();
    dlg.querySelector(".bk-body").scrollTop = 0;
  }
  // Funnel events for GA4: where do guests stop?
  function track(name, params) {
    if (window.gtag) window.gtag("event", name, Object.assign({ room: unit ? unit.name : "" }, params || {}));
  }
  function advance() {
    if (!validate(step)) return;
    if (step === 0) track("booking_details_done", { nights: nightsBetween(f.checkIn.value, f.checkOut.value), heard: f.heard.value || "(not set)" });
    if (step === 1) track("booking_payment_done", { payment_method: f.payment.value });
    showStep(step + 1);
  }
  nextBtn.addEventListener("click", advance);
  backBtn.addEventListener("click", function () { showStep(step - 1); });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (step < 2) { advance(); return; }
    if (!validate(0) || !validate(1)) { showStep(!validate(0) ? 0 : 1); return; }
    var c = clash(f.checkIn.value, f.checkOut.value);
    if (c) { showStep(0); validate(0); return; }
    var n = nightsBetween(f.checkIn.value, f.checkOut.value), p = priceFor(unit.rate, n);
    var res = {
      ref: newRef(), unitId: unitId, unitName: unit.name,
      clientName: f.clientName.value.trim(), phone: f.phone.value.trim(),
      email: f.email.value.trim(),
      guests: +f.guests.value, checkIn: f.checkIn.value, checkOut: f.checkOut.value, nights: n,
      rate: unit.rate, subtotal: +p.subtotal.toFixed(2), vat: +p.vat.toFixed(2), total: +p.total.toFixed(2),
      vatRate: CONFIG.vatRate, vatInclusive: CONFIG.vatInclusive,
      payment: f.payment.value, reference: f.reference.value.trim(), heard: f.heard.value,
      createdAt: new Date().toISOString()
    };

    var errEl = dlg.querySelector("[data-send-error]");
    errEl.textContent = "";
    reserveBtn.disabled = true;
    var label = reserveBtn.textContent;
    reserveBtn.textContent = "Sending…";

    var mail = {
      _subject: "Booking request " + res.ref + ": " + res.unitName + ", " + niceDate(res.checkIn) + " to " + niceDate(res.checkOut),
      "Reference": res.ref,
      "Room": res.unitName,
      "Check-in": niceDate(res.checkIn),
      "Check-out": niceDate(res.checkOut),
      "Nights": n,
      "Guests": res.guests,
      "Guest name": res.clientName,
      "Phone": res.phone,
      "Email": res.email || "(not given)",
      "Payment method": res.payment,
      "Transaction reference": res.reference || "(none)",
      "Heard about us": res.heard || "(not given)",
      "Room charges": money(res.rate) + " x " + n + " = " + money(res.rate * n),
      "VAT": money(res.vat),
      "Total": money(res.total),
      "Sent from": location.href
    };
    if (res.email) mail._replyto = res.email;
    if (f._gotcha && f._gotcha.value) mail._gotcha = f._gotcha.value;

    fetch(CONFIG.formEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(mail)
    }).then(function (r) {
      if (!r.ok) throw new Error("status " + r.status);
      STORE.addReservation(res);
      STORE.saveCustomer({ name: res.clientName, phone: res.phone, email: res.email });
      dlg.querySelector("[data-done-ref]").textContent = res.ref;
      dlg.querySelector("[data-done-text]").textContent =
        "We've received your request for the " + res.unitName + ", " + niceDate(res.checkIn) + " to " + niceDate(res.checkOut) +
        " (" + n + (n === 1 ? " night" : " nights") + "), total " + money(res.total) + " by " + res.payment +
        ". We'll contact you on " + res.phone + " shortly to confirm your stay.";
      dlg.querySelector("[data-done-warning]").hidden = false;
      track("booking_request", { nights: n, value: res.total, currency: "USD", payment_method: res.payment, heard: res.heard || "(not set)" });
      showStep(3);
      dlg.querySelector(".bk-done-close").focus();
    }).catch(function () {
      errEl.textContent = "Sorry, your request couldn't be sent. Please try again, or call or WhatsApp us on " +
        CONFIG.hotelPhone + " or email " + CONFIG.hotelEmail + ".";
    }).then(function () {
      reserveBtn.disabled = false;
      reserveBtn.textContent = label;
    });
  });

  function openBooking(id, trigger) {
    unitId = id; unit = UNITS[id]; lastTrigger = trigger;
    form.reset(); clearErrors(); hideSuggest();
    dlg.querySelector("[data-unit-name]").textContent = unit.name;
    dlg.querySelector("[data-unit-rate]").textContent = money(unit.rate);
    f.guests.max = unit.maxGuests;
    f.guests.value = Math.min(2, unit.maxGuests);
    dlg.querySelector("[data-guest-hint]").textContent = "Sleeps up to " + unit.maxGuests;
    var today = todayISO();
    var stay = currentStay(id, today);
    var start = stay ? stay.checkOut : today;
    f.checkIn.min = today;
    f.checkIn.value = start;
    f.checkOut.min = addDaysISO(start, 1);
    f.checkOut.value = addDaysISO(start, 1);
    updateNights();
    dlg.showModal();
    track("booking_start", { page: location.pathname });
    document.documentElement.style.overflow = "hidden";
    showStep(0);
  }
  function closeBooking() { dlg.close(); }
  dlg.addEventListener("close", function () {
    document.documentElement.style.overflow = "";
    if (lastTrigger) lastTrigger.focus();
  });
  dlg.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", closeBooking); });
  dlg.addEventListener("click", function (e) { if (e.target === dlg) closeBooking(); });

  board.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-book]");
    if (!btn) return;
    e.preventDefault();
    openBooking(btn.closest(".unit-card").getAttribute("data-unit"), btn);
  });

  /* ---- client name search (existing customers, min. 2 characters) ---- */
  var nameInput = f.clientName;
  var list = document.getElementById("bk-suggest");
  var matches = [], activeIdx = -1;
  function hideSuggest() { list.hidden = true; list.innerHTML = ""; nameInput.setAttribute("aria-expanded", "false"); activeIdx = -1; }
  function pick(c) {
    nameInput.value = c.name; f.phone.value = c.phone; if (c.email) f.email.value = c.email;
    setError("clientName", ""); setError("phone", "");
    hideSuggest();
    dlg.querySelector("[data-customer-note]").textContent = "Welcome back! We've filled in your details.";
  }
  nameInput.addEventListener("input", function () {
    dlg.querySelector("[data-customer-note]").textContent = "";
    var q = nameInput.value.trim().toLowerCase();
    if (q.length < 2) { hideSuggest(); return; }
    matches = STORE.getCustomers().filter(function (c) { return c.name.toLowerCase().indexOf(q) !== -1; }).slice(0, 6);
    list.innerHTML = "";
    if (!matches.length) { hideSuggest(); return; }
    matches.forEach(function (c, i) {
      var li = document.createElement("li");
      li.id = "bk-opt-" + i; li.setAttribute("role", "option");
      var strong = document.createElement("strong"); strong.textContent = c.name;
      var small = document.createElement("span"); small.textContent = c.phone;
      li.appendChild(strong); li.appendChild(small);
      li.addEventListener("mousedown", function (ev) { ev.preventDefault(); pick(c); });
      list.appendChild(li);
    });
    list.hidden = false; nameInput.setAttribute("aria-expanded", "true"); activeIdx = -1;
  });
  nameInput.addEventListener("keydown", function (e) {
    if (list.hidden || !matches.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      list.querySelectorAll("[role=option]").forEach(function (o, i) { o.classList.toggle("active", i === activeIdx); });
      nameInput.setAttribute("aria-activedescendant", "bk-opt-" + activeIdx);
    } else if (e.key === "Enter" && activeIdx >= 0) { e.preventDefault(); pick(matches[activeIdx]); }
    else if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); hideSuggest(); }
  });
  nameInput.addEventListener("blur", function () { setTimeout(hideSuggest, 120); });

  /* ---- start ---- */

  // Deep link from the home page: accommodation.html?room=studio|one|two|three
  var want = new URLSearchParams(location.search).get("room");
  var map = { studio: "studio-1", one: "one-bedroom", two: "two-bedroom", three: "three-bedroom" };
  if (want && map[want]) {
    var target = document.querySelector('[data-unit="' + map[want] + '"]');
    if (target) {
      target.scrollIntoView({ block: "center" });
      target.classList.add("highlight");
      // came from a "Book now" button for this room: go straight to the booking form
      openBooking(target.getAttribute("data-unit"), target.querySelector("[data-book]"));
    }
  }
})();
