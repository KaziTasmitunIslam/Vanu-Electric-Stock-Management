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

  // 11050 becomes "Eleven Thousand Fifty Taka", counted in lakh and crore.
  const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
    "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const GROUPS = [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]];
  function spell(n) {
    const parts = [];
    GROUPS.forEach(([size, name]) => {
      if (n >= size) parts.push(spell(Math.floor(n / size)), name);
      n %= size;
    });
    parts.push(...(n < 20 ? [ONES[n]] : [TENS[Math.floor(n / 10)], ONES[n % 10]]));
    return parts.filter(Boolean).join(" ");
  }
  function inWords(amount) {
    const paisa = Math.round(amount * 100);
    if (!(paisa > 0) || !Number.isSafeInteger(paisa)) return "";
    const taka = Math.floor(paisa / 100);
    return [taka ? `${spell(taka)} Taka` : "", paisa % 100 ? `${spell(paisa % 100)} Paisa` : ""].filter(Boolean).join(" and ");
  }

  // How a payment was made: ["Cash + City Bank", "A/C 12 · Cheque 34"]
  const paidWith = (p) => [
    p.bank ? `${p.cash ? "Cash + " : ""}${p.bankName || "Bank (name not set)"}` : "Cash",
    [p.accountNo && `A/C ${p.accountNo}`, p.chequeNo && `Cheque ${p.chequeNo}`].filter(Boolean).join(" · ")
  ];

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

  // "12 pieces + 4 cartons" from Store.tally(). When the count is zero, the units come from
  // "like", for example what was ordered, so a bill in cartons says "0 cartons".
  const quantity = (count, like = count) => {
    const { UNITS } = window.Store;
    const used = (counts) => Object.keys(UNITS).filter((unit) => counts[unit]);
    const units = [used(count), used(like), ["Pieces"]].find((list) => list.length);
    return units.map((unit) => plural(count[unit], UNITS[unit]).replace(" ", "\u00a0")).join("\u00a0+ "); // breaks only after the plus
  };

  // One product line: "0 cartons" keeps its own unit even when nothing is left.
  const itemQuantity = (item, n = item.pieces) => plural(n, window.Store.UNITS[window.Store.unitOf(item)]);

  // The same for a table cell: "4 cartons" with "120 pieces" under it.
  const quantityCell = (item, n = item.pieces) => {
    const size = window.Store.perCarton(item);
    return itemQuantity(item, n) + (size ? `<small>${plural(window.Store.round(n * size), "piece")}</small>` : "");
  };

  // A button that opens a form or does what "act" says (see the click handler in app.js).
  const button = (label, act, data = {}, style = "") =>
    `<button type="button" class="btn ${style}" data-act="${act}" ${Object.entries(data)
      .map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")}>${label}</button>`;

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

  // Asks what to do with a new client and new products typed in a form.
  // Resolves to null for "Back", else to { saveClient, products: [{ typed, save, name, size }] }.
  // "products" are { typed, fixed }. A fixed name is already on a saved bill or chalan, so it cannot be changed here.
  function askNew({ client, company, products }) {
    const dialog = $("#ask-dialog");
    dialog.classList.add("ask-new");
    dialog.innerHTML = `<form novalidate>
      <h2 id="ask-text">Save the new details?</h2>
      ${company ? `<section><p>Company not saved yet: <b>${esc(company)}</b></p>
        <label class="check"><input type="checkbox" name="saveCompany" checked> Save to Company</label></section>` : ""}
      ${client ? `<section><p>Client not saved yet: <b>${esc(client)}</b></p>
        <label class="check"><input type="checkbox" name="saveClient" checked> Save to Clients</label></section>` : ""}
      ${products.map(({ typed, fixed }, i) => `<section data-new="${i}"><p>Product not saved yet: <b>${esc(typed)}</b></p>
        <label class="check"><input type="checkbox" class="n-save" checked> Save to Catalog</label>
        <div class="pair" ${fixed ? "hidden" : ""}>
          <label class="field"><span>Product name</span><input class="n-name" autocomplete="off" value="${esc(typed)}"></label>
          <label class="field"><span>Size <i>optional</i></span><input class="n-size" autocomplete="off"></label>
        </div></section>`).join("")}
      <p class="hint">Untick anything you only need this one time.</p>
      <p class="error" role="alert" hidden></p>
      <div class="actions">
        <button type="button" class="btn" data-back>Back</button>
        <button type="submit" class="btn primary">Continue</button>
      </div></form>`;
    const form = $("form", dialog);
    form.addEventListener("change", () => $$("[data-new]", form).forEach((row) => {
      $(".pair", row).hidden = products[row.dataset.new].fixed || !$(".n-save", row).checked;
    }));
    dialog.showModal();
    return new Promise((resolve) => {
      const answer = (value) => { dialog.close(); dialog.classList.remove("ask-new"); resolve(value); };
      $("[data-back]", form).onclick = () => answer(null);
      dialog.oncancel = (event) => { event.preventDefault(); answer(null); };
      form.onsubmit = (event) => {
        event.preventDefault();
        const rows = $$("[data-new]", form).map((row, i) => ({
          typed: products[i].typed, save: $(".n-save", row).checked,
          name: $(".n-name", row).value.trim(), size: $(".n-size", row).value.trim()
        }));
        const blank = rows.findIndex((r) => r.save && !r.name);
        if (blank >= 0) {
          $(".error", form).textContent = "Product name is required.";
          $(".error", form).hidden = false;
          $(".n-name", $(`[data-new="${blank}"]`, form)).focus();
          return;
        }
        const ticked = (name) => Boolean(form.elements[name] && form.elements[name].checked);
        answer({ saveClient: ticked("saveClient"), saveCompany: ticked("saveCompany"), products: rows });
      };
    });
  }

  window.UI = { inWords, paidWith, askNew, $, $$, esc, num, money, date, today, readNumber, plural, quantity, itemQuantity, quantityCell, button, toast, ask };
})();
