/* M&H Boutique Hotel — visitor analytics
 * Paste the IDs below once the accounts exist; leave one empty to switch it off.
 *   GA4_ID      Google Analytics 4 → Admin → Data streams → Web → "Measurement ID" (G-XXXXXXXXXX)
 *   CLARITY_ID  Microsoft Clarity → Settings → Overview → "Project ID" (about 10 letters/numbers)
 * Tracking only runs on the real domain, so local testing and the old
 * vercel.app address don't pollute the numbers.
 */
(function () {
  "use strict";
  var GA4_ID = "G-M68KKVGNR7";
  var CLARITY_ID = "zla5dx4qth";

  if (!/(^|\.)mandhboutiquehotel\.com$/.test(location.hostname)) return;

  function load(src) {
    var s = document.createElement("script");
    s.async = true; s.src = src;
    document.head.appendChild(s);
  }

  if (GA4_ID) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", GA4_ID);
    load("https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA4_ID));
  }

  /* Key actions, sent to GA4 as named events (mark them as Key events in GA4 Admin):
     book_click      any Book Now / Book button
     contact_click   phone, email or WhatsApp link (method = phone | email | whatsapp)
     directions_click  Google Maps directions link
     js/booking.js sends the booking funnel: booking_start (form opened) → booking_details_done →
     booking_payment_done → booking_request (reached the hotel's inbox). Parameters: room, nights,
     payment_method, heard ("How did you hear about us?"), value + currency on booking_request. */
  if (GA4_ID) {
    document.addEventListener("click", function (e) {
      var el = e.target.closest ? e.target.closest("a, button") : null;
      if (!el || !window.gtag) return;
      var href = el.getAttribute("href") || "";
      var label = (el.textContent || "").trim().slice(0, 60);
      if (/^tel:/i.test(href)) window.gtag("event", "contact_click", { method: "phone", link_text: label });
      else if (/^mailto:/i.test(href)) window.gtag("event", "contact_click", { method: "email", link_text: label });
      else if (/wa\.me|whatsapp\.com/i.test(href)) window.gtag("event", "contact_click", { method: "whatsapp", link_text: label });
      else if (/google\.[a-z.]+\/maps/i.test(href)) window.gtag("event", "directions_click", { link_text: label });
      else if (el.hasAttribute("data-book") || /book now/i.test(label) || /accommodation(\.html)?$/i.test(href) && /book/i.test(label))
        window.gtag("event", "book_click", { link_text: label, page: location.pathname });
    }, true);
  }

  if (CLARITY_ID) {
    window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    load("https://www.clarity.ms/tag/" + encodeURIComponent(CLARITY_ID));
  }
})();
