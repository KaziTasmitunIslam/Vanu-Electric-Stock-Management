// Small shared helpers: formatting, dialogs and messages.
(function () {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Lakh style grouping: 1,50,000
  const num = (n) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const money = (n) => {
    const digits = Number.isInteger(n) ? 0 : 2;
    const text = Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
    return (n < 0 ? "−" : "") + window.VANU_CONFIG.CURRENCY + text;
  };

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const date = (iso) => {
    const [y, m, d] = String(iso).split("-").map(Number);
    return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : esc(iso) || "–";
  };
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  };

  // Reads "1,50,000", "৳500" or Bangla digits. Empty is null, anything unreadable is NaN.
  function readNumber(text) {
    const plain = String(text).replace(/[০-৯]/g, (c) => "০১২৩৪৫৬৭৮৯".indexOf(c)).replace(/[,\s৳]/g, "");
    if (!plain) return null;
    return /^\d*\.?\d+$|^\d+\.$/.test(plain) ? Number(plain) : NaN;
  }

  const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;

  let toastTimer;
  function toast(message) {
    const box = $("#toast");
    box.textContent = message;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), 3500);
  }

  // Asks a yes or no question. Resolves to true only when the action button is pressed.
  function ask(text, action, danger = true) {
    const dialog = $("#ask-dialog");
    dialog.innerHTML = `<form>
      <p id="ask-text">${esc(text)}</p>
      <div class="actions">
        <button class="btn" value="no" autofocus>Cancel</button>
        <button class="btn ${danger ? "danger" : "primary"}" value="yes">${esc(action)}</button>
      </div></form>`;
    dialog.showModal();
    return new Promise((resolve) => {
      const answer = (yes) => { dialog.close(); resolve(yes); };
      $("form", dialog).onsubmit = (event) => { event.preventDefault(); answer(event.submitter?.value === "yes"); };
      dialog.oncancel = (event) => { event.preventDefault(); answer(false); };
    });
  }

  window.UI = { $, $$, esc, num, money, date, today, readNumber, plural, toast, ask };
})();
