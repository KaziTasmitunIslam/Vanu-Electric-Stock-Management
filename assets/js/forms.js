// The entry forms: advance, payment, chalan, bill and client.
(function () {
  "use strict";

  const { $, $$, esc, num, money, date, today, readNumber, toast, ask, askNew } = window.UI;
  const Store = window.Store;
  const dialog = $("#form-dialog");

  let dirty = false;
  let busy = false;

  async function close() {
    if (busy) return;
    if (dirty && !(await ask("Close without saving what you typed?", "Close without saving"))) return;
    dirty = false;
    dialog.close();
  }

  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  // Some browsers close on a second Escape press even when cancel is prevented.
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); close(); }
  });

  /* ---------- Building blocks ---------- */

  function field(name, label, value = "", options = {}) {
    const { type = "text", hint = "", list = "", required = false, wide = false, number = false, max = "" } = options;
    return `<label class="field ${wide ? "wide" : ""}">
      <span>${esc(label)}${required ? "" : ' <i>optional</i>'}</span>
      <input name="${name}" type="${type}" value="${esc(value)}" autocomplete="off"
        ${list ? `list="${list}"` : ""} ${number ? 'inputmode="decimal"' : ""} ${max ? `max="${max}"` : ""}>
      ${hint ? `<small>${esc(hint)}</small>` : ""}
    </label>`;
  }

  /* Paid by cash, bank or both. Only the ticked parts are shown and saved. */
  const BANKS = window.VANU_BANKS;
  const OTHER = "Other bank";

  function paidBy(payment = { cash: 0, bank: 0 }) {
    const name = payment.bankName || "";
    const listed = Object.values(BANKS).flat().includes(name);
    const chosen = listed ? name : name ? OTHER : "";
    const option = (value, label = value) =>
      `<option value="${esc(value)}" ${value === chosen ? "selected" : ""}>${esc(label)}</option>`;
    return `<fieldset class="choice wide"><legend>Paid by</legend>
        <label><input type="checkbox" name="byCash" ${payment.cash || !payment.bank ? "checked" : ""}><span><b>Cash</b></span></label>
        <label><input type="checkbox" name="byBank" ${payment.bank ? "checked" : ""}><span><b>Bank</b></span></label>
      </fieldset>
      <div class="wide" data-cash>${field("cash", "Cash amount", payment.cash || "", { number: true, required: true })}</div>
      <div class="pair wide" data-bank>
        ${field("bank", "Bank amount", payment.bank || "", { number: true, required: true })}
        <label class="field"><span>Bank</span><select name="bankName">
          ${option("", "Choose a bank")}
          ${Object.entries(BANKS).map(([group, names]) =>
            `<optgroup label="${esc(group)}">${names.map((n) => option(n)).join("")}</optgroup>`).join("")}
          ${option(OTHER)}
        </select></label>
        <div class="wide" data-other-bank>${field("otherBank", "Name of the bank", listed ? "" : name, { required: true })}</div>
        ${field("accountNo", "Account no", payment.accountNo || "")}
        ${field("chequeNo", "Cheque no", payment.chequeNo || "")}
      </div>`;
  }

  // Shows the ticked parts and returns the total typed so far.
  function livePaid(form) {
    const f = form.elements;
    $("[data-cash]", form).hidden = !f.byCash.checked;
    $("[data-bank]", form).hidden = !f.byBank.checked;
    $("[data-other-bank]", form).hidden = f.bankName.value !== OTHER;
    return Store.round((f.byCash.checked && readNumber(f.cash.value) || 0) + (f.byBank.checked && readNumber(f.bank.value) || 0));
  }

  const line = (item = {}) => `<div class="line" role="group" aria-label="Product line">
      <input class="l-product" aria-label="Product" list="product-list" autocomplete="off" placeholder="Product" value="${esc(item.product || "")}">
      <input class="l-pieces" aria-label="Pieces" inputmode="decimal" autocomplete="off" placeholder="Pieces" value="${esc(item.pieces ?? "")}">
      <input class="l-rate" aria-label="Rate per piece" inputmode="decimal" autocomplete="off" placeholder="Later" value="${esc(item.rate || "")}">
      <output class="l-amount">–</output>
      <button type="button" class="icon-btn" data-line="remove" aria-label="Remove this product">×</button>
    </div>`;

  // Bills have no rates or amounts, only products and pieces.
  const lines = (items, priced) => `<fieldset class="lines wide ${priced ? "" : "unpriced"}">
      <legend>Products</legend>
      <div class="line line-head" aria-hidden="true"><span>Product</span><span>Pieces</span><span>Rate</span><span>Amount</span><span></span></div>
      <div class="line-rows">${(items.length ? items : [{}]).map(line).join("")}</div>
      <div class="line-tools">
        <button type="button" class="btn small" data-line="add">Add product</button>
        <button type="button" class="btn small" data-line="fill" hidden>Fill what is left on the bill</button>
      </div>
    </fieldset>`;

  const accountName = (account) => account.bill
    ? `Bill ${account.bill.billNo}, ${date(account.bill.date)}`
    : "Open advance (no bill)";

  function accountField(client, billId) {
    const options = [{ id: "", bill: null }, ...(client ? client.accounts.filter((a) => a.bill) : [])];
    return `<label class="field"><span>Against</span><select name="billId">
      ${options.map((a) => `<option value="${esc(a.id)}" ${a.id === (billId || "") ? "selected" : ""}>${esc(accountName(a))}</option>`).join("")}
    </select></label>`;
  }

  /* ---------- Reading and checking ---------- */

  class Problem extends Error {
    constructor(message, input) { super(message); this.input = input; }
  }

  function text(form, name, label) {
    const input = form.elements[name];
    const value = input.value.trim();
    if (label && !value) throw new Problem(`${label} is required.`, input);
    return value;
  }

  function amount(input, label) {
    const value = readNumber(input.value);
    if (Number.isNaN(value)) throw new Problem(`${label} must be a number.`, input);
    return Store.round(value || 0);
  }

  function readPayment(form) {
    const f = form.elements;
    if (!f.byCash.checked && !f.byBank.checked) throw new Problem("Choose cash, bank or both.", f.byCash);
    const paid = { cash: 0, bank: 0, bankName: "", accountNo: "", chequeNo: "" };
    if (f.byCash.checked) {
      paid.cash = amount(f.cash, "Cash amount");
      if (paid.cash <= 0) throw new Problem("Enter the cash amount.", f.cash);
    }
    if (f.byBank.checked) {
      paid.bank = amount(f.bank, "Bank amount");
      if (paid.bank <= 0) throw new Problem("Enter the bank amount.", f.bank);
      if (!f.bankName.value) throw new Problem("Choose the bank.", f.bankName);
      paid.bankName = f.bankName.value === OTHER ? text(form, "otherBank", "Name of the bank") : f.bankName.value;
      paid.accountNo = text(form, "accountNo");
      paid.chequeNo = text(form, "chequeNo");
    }
    return paid;
  }

  function readItems(form) {
    const priced = !$(".lines", form).classList.contains("unpriced");
    const items = [];
    for (const row of $$(".line-rows .line", form)) {
      const [product, pieces, rate] = $$("input", row);
      if (![product, pieces, rate].some((i) => i.value.trim())) continue;
      if (!product.value.trim()) throw new Problem("Enter the product name.", product);
      const count = amount(pieces, "Pieces");
      if (count <= 0) throw new Problem(`Enter the pieces for ${product.value.trim()}.`, pieces);
      items.push({ product: product.value.trim(), pieces: count, rate: priced ? amount(rate, "Rate") : 0 });
    }
    if (!items.length) throw new Problem("Add at least one product.", $(".l-product", form));
    return items;
  }

  function readBillItems(form) {
    return checkUnique(readItems(form));
  }

  function checkUnique(items) {
    const seen = new Set();
    items.forEach((item) => {
      if (seen.has(Store.key(item.product))) throw new Problem(`${item.product} is on the bill twice. Put it on one line.`);
      seen.add(Store.key(item.product));
    });
    return items;
  }

  // Item lines as typed so far, for the live totals.
  const draftItems = (form) => $$(".line-rows .line", form).map((row) => ({
    product: $(".l-product", row).value.trim(),
    pieces: readNumber($(".l-pieces", row).value) || 0,
    rate: readNumber($(".l-rate", row).value) || 0
  }));

  /* ---------- New clients and products ---------- */

  // Fills the product suggestions: the catalog, plus the products of the bill being delivered.
  function suggestProducts(billItems = []) {
    const names = [...billItems.map((i) => i.product), ...Store.data.catalog.map(Store.label)];
    const unique = new Map(names.map((n) => [Store.key(n), n]));
    const options = [...unique.values()].map((n) => `<option value="${esc(n)}"></option>`).join("");
    const box = $("#product-list");
    if (box.dataset.shown === options) return; // rewriting it would close an open list
    box.dataset.shown = options;
    box.innerHTML = options;
  }

  // Asks whether to save what is new, and adds the answers to the records. False means "go back".
  // knownItems are products already on this bill or chalan, which are not asked about again.
  async function settleNew(records, knownItems, ids) {
    const known = new Set(knownItems.map((i) => Store.key(i.product)));
    const lists = [...(records.bills || []), ...(records.chalans || [])].map((r) => r.items);
    const fresh = new Map();
    lists.flat().forEach(({ product }) => {
      const k = Store.key(product);
      if (!known.has(k) && !Store.productByLabel(product) && !fresh.has(k)) fresh.set(k, product);
    });
    const client = (records.clients || [])[0];
    if (!client && !fresh.size) return true;

    const answer = await askNew(client && client.name, [...fresh.values()]);
    if (!answer) return false;
    if (client) client.listed = answer.saveClient ? "Yes" : "No";
    records.catalog = [];
    answer.products.filter((p) => p.save).forEach((p) => {
      const written = Store.label(p);
      const added = records.catalog.some((c) => Store.key(Store.label(c)) === Store.key(written));
      if (!added && !Store.productByLabel(written)) {
        // The same ID is used again on a retry, so a lost connection cannot add it twice.
        const k = Store.key(p.typed);
        ids[k] = ids[k] || Store.newId();
        records.catalog.push({ id: ids[k], name: p.name, size: p.size });
      }
      lists.flat().forEach((item) => { if (Store.key(item.product) === Store.key(p.typed)) item.product = written; });
    });
    (records.bills || []).forEach((b) => checkUnique(b.items));
    return true;
  }

  /* ---------- The dialog ---------- */

  function open({ title, body, submit = "Save", onRemove, removeText, setup, live, save }) {
    dialog.innerHTML = `<form novalidate>
      <header><h2 id="form-title">${esc(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">×</button></header>
      <div class="form-body">${body}</div>
      <div class="live" aria-live="polite"></div>
      <p class="error" role="alert" hidden></p>
      <footer>
        ${onRemove ? `<button type="button" class="btn text-danger" data-remove>Delete</button>` : ""}
        <span class="grow"></span>
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="submit" class="btn primary">${esc(submit)}</button>
      </footer></form>`;
    const form = $("form", dialog);
    const error = $(".error", form);
    const newIds = {};
    dirty = false;
    suggestProducts();

    const refresh = () => {
      $$(".line-rows .line", form).forEach((row, i) => {
        const item = draftItems(form)[i];
        $(".l-amount", row).textContent = item.pieces && item.rate ? money(Store.round(item.pieces * item.rate)) : "–";
      });
      $(".live", form).innerHTML = live ? live(form) : "";
    };

    async function run(work, message) {
      busy = true;
      error.hidden = true;
      const buttons = $$("button", form);
      const main = $("[type=submit]", form);
      buttons.forEach((b) => { b.disabled = true; });
      main.textContent = "Saving…";
      try {
        const next = await work();
        dirty = false;
        dialog.close();
        toast(message);
        window.App.render(next);
      } catch (err) {
        if (err.code === "AUTH") {
          dialog.close();
          window.App.render();
          toast("Your sign-in has expired. Please sign in and enter it again.");
          return;
        }
        error.textContent = err.message;
        error.hidden = false;
      } finally {
        busy = false;
        buttons.forEach((b) => { b.disabled = false; });
        main.textContent = submit;
      }
    }

    form.addEventListener("input", () => { dirty = true; error.hidden = true; refresh(); });
    form.addEventListener("change", refresh);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      let job;
      try {
        job = save(form);
        if (!job.settled && !(await settleNew(job.records, job.knownItems || [], newIds))) return;
      } catch (err) {
        if (!(err instanceof Problem)) throw err;
        error.textContent = err.message;
        error.hidden = false;
        if (err.input) err.input.focus();
        return;
      }
      run(async () => { await Store.save(job.records); return job.go; }, job.message);
    });
    form.addEventListener("click", async (event) => {
      const target = event.target.closest("button");
      if (!target) return;
      if (target.dataset.close !== undefined) close();
      if (target.dataset.remove !== undefined && await ask(removeText, "Delete")) {
        run(async () => { await Store.remove(onRemove.type, onRemove.id); return onRemove.go; }, "Deleted");
      }
      if (target.dataset.line === "add") {
        $(".line-rows", form).insertAdjacentHTML("beforeend", line());
        $(".line-rows .line:last-child .l-product", form).focus();
      }
      if (target.dataset.line === "remove") {
        const rows = $$(".line-rows .line", form);
        if (rows.length > 1) target.closest(".line").remove();
        else $$("input", rows[0]).forEach((i) => { i.value = ""; });
        dirty = true;
        refresh();
      }
    });

    if (setup) setup(form, refresh);
    refresh();
    dialog.showModal();
    const first = $$("input:not([type=radio]), select", form).find((i) => !i.value && i.offsetParent);
    if (first) first.focus();
  }


  function requireClient(form) {
    const name = text(form, "client", "Client");
    const client = Store.clientByName(name);
    if (!client) throw new Problem(`No client is called "${name}". Choose one from the list, or use New advance.`, form.elements.client);
    return client;
  }

  /* ---------- New advance ---------- */

  function advance({ clientId } = {}) {
    const known = clientId ? Store.client(clientId) : null;
    const ids = { client: Store.newId(), bill: Store.newId(), payment: Store.newId() };
    const type = (form) => form.elements.kind.value;

    open({
      title: known ? `New advance from ${known.name}` : "New advance",
      submit: "Save advance",
      body: `
        ${known ? `<input type="hidden" name="client" value="${esc(known.name)}">` : `
          ${field("client", "Company name", "", { list: "client-list", required: true, wide: true,
            hint: "Choose a saved client or type a new one" })}
          <div class="pair wide" data-new-client>
            ${field("person", "Contact name")}${field("phone", "Number")}
            ${field("address", "Address", "", { wide: true })}
          </div>`}
        <fieldset class="choice wide"><legend>What did they pay for?</legend>
          <label><input type="radio" name="kind" value="open" checked>
            <span><b>Open advance</b>They choose the products later</span></label>
          <label><input type="radio" name="kind" value="bill">
            <span><b>Against a bill</b>Products and pieces are fixed now</span></label>
        </fieldset>
        <div class="bill-part wide">
          <div class="pair">${field("billNo", "Bill no", "", { required: true })}
          ${field("billDate", "Bill date", today(), { type: "date", required: true })}</div>
          ${lines([], false)}
        </div>
        ${field("date", "Date received", today(), { type: "date", required: true })}
        ${paidBy()}
        ${field("note", "Note", "", { wide: true })}`,
      live(form) {
        const bill = type(form) === "bill";
        $(".bill-part", form).hidden = !bill;
        const match = known || Store.clientByName(form.elements.client.value);
        const extra = $("[data-new-client]", form);
        if (extra) extra.hidden = Boolean(match);
        const received = livePaid(form);
        return `<dl>
          <div><dt>Advance received</dt><dd>${money(received)}</dd></div>
          ${bill ? `<div><dt>Pieces on this bill</dt><dd>${num(Store.piecesOf({ items: draftItems(form) }))}</dd></div>` : ""}
        </dl>${!known && match ? `<p class="hint">${esc(match.name)} is already a client. This will be added to their account.</p>` : ""}`;
      },
      save(form) {
        const name = text(form, "client", "Company name");
        const existing = known || Store.clientByName(name);
        const client = existing || {
          id: ids.client, name, person: text(form, "person"), phone: text(form, "phone"),
          address: text(form, "address"), note: ""
        };
        const records = { clients: existing ? [] : [client], bills: [], payments: [] };
        const note = text(form, "note");
        if (type(form) === "bill") {
          const billNo = text(form, "billNo", "Bill no");
          records.bills.push({
            id: ids.bill, clientId: client.id, billNo, date: text(form, "billDate", "Bill date"), note: "",
            items: readBillItems(form)
          });
        }
        records.payments.push({
          id: ids.payment, clientId: client.id, billId: records.bills.length ? ids.bill : "",
          date: text(form, "date", "Date received"), ...readPayment(form), note
        });
        return { records, message: "Advance saved", go: `#/due-delivery/${client.id}` };
      }
    });
  }

  /* ---------- Payment ---------- */

  function payment({ clientId, billId = "", id }) {
    const old = id ? Store.data.payments.find((p) => p.id === id) : null;
    const client = Store.client(clientId);
    const recordId = id || Store.newId();
    open({
      title: old ? "Edit payment" : `Add payment from ${client.name}`,
      submit: "Save payment",
      body: `${accountField(client, old ? old.billId : billId)}
        ${field("date", "Date received", old ? old.date : today(), { type: "date", required: true })}
        ${paidBy(old || undefined)}
        ${field("note", "Note", old ? old.note : "", { wide: true })}`,
      onRemove: old && { type: "payments", id },
      removeText: old && `Delete the payment of ${money(Store.paidOf(old))} on ${date(old.date)}?`,
      live(form) {
        return `<dl><div><dt>Total received</dt><dd>${money(livePaid(form))}</dd></div></dl>`;
      },
      save: (form) => ({
        records: { payments: [{
          id: recordId, clientId, billId: form.elements.billId.value,
          date: text(form, "date", "Date received"), ...readPayment(form), note: text(form, "note")
        }] },
        message: "Payment saved"
      })
    });
  }

  /* ---------- Chalan ---------- */

  function chalan({ clientId, billId = "", id } = {}) {
    const old = id ? Store.data.chalans.find((c) => c.id === id) : null;
    const fixed = clientId ? Store.client(clientId) : null;
    const recordId = id || Store.newId();

    // With no bill named, start on the account that still has something to deliver.
    const pick = (client) => {
      const waiting = client.accounts.filter((a) => a.open);
      return waiting.length === 1 ? waiting[0].id : "";
    };
    const current = (form) => fixed || Store.clientByName(form.elements.client.value);
    const account = (form) => {
      const client = current(form);
      return client && client.accounts.find((a) => a.id === form.elements.billId.value);
    };

    open({
      title: old ? `Edit chalan ${old.chalanNo}` : fixed ? `Add chalan for ${fixed.name}` : "Add chalan",
      submit: "Save chalan",
      body: `
        ${fixed ? "" : field("client", "Client", "", { list: "account-list", required: true, wide: true })}
        <div class="wide" data-account>${accountField(fixed, old ? old.billId : billId || (fixed ? pick(fixed) : ""))}</div>
        ${field("chalanNo", "Chalan no", old ? old.chalanNo : "", { required: true })}
        ${field("date", "Delivery date", old ? old.date : today(), { type: "date", required: true })}
        ${lines(old ? old.items : [], true)}
        ${field("note", "Note", old ? old.note : "", { wide: true })}`,
      onRemove: old && { type: "chalans", id },
      removeText: old && `Delete chalan ${old.chalanNo} of ${date(old.date)}?`,
      setup(form, refresh) {
        if (!fixed) {
          let shown = null;
          form.elements.client.addEventListener("input", () => {
            const client = current(form) || null;
            if (client === shown) return;
            shown = client;
            $("[data-account]", form).innerHTML = accountField(client, client ? pick(client) : "");
          });
        }
        $("[data-line=fill]", form).addEventListener("click", () => {
          const left = account(form).items.filter((i) => i.left > 0);
          $(".line-rows", form).innerHTML = left.map((i) => line({ product: i.product, pieces: i.left })).join("");
          dirty = true;
          refresh();
        });
      },
      live(form) {
        const chosen = account(form);
        const onABill = Boolean(form.elements.billId.value);
        $(".lines", form).classList.toggle("unpriced", onABill);
        suggestProducts(chosen ? chosen.items : []);
        const items = draftItems(form);
        const total = Store.amountOf({ items });
        const unrated = items.filter((i) => (i.product || i.pieces) && !i.rate).length;
        const sameAccount = old && chosen && old.billId === chosen.id;
        const before = Store.round((chosen ? chosen.balance : 0) + (sameAccount ? Store.amountOf(old) : 0));
        const after = Store.round(before - total);
        $("[data-line=fill]", form).hidden = !(chosen && chosen.items.some((i) => i.left > 0));

        const warnings = [];
        if (!onABill && current(form) && total > 0 && after < 0) warnings.push(`This is ${money(-after)} more than the advance left.`);
        if (chosen && chosen.bill) {
          const typed = new Map();
          items.filter((i) => i.product).forEach((i) => {
            const k = Store.key(i.product);
            typed.set(k, { product: i.product, pieces: Store.round((typed.get(k)?.pieces || 0) + i.pieces) });
          });
          typed.forEach((entry, k) => {
            const onBill = chosen.items.find((i) => Store.key(i.product) === k);
            if (!onBill) { warnings.push(`${entry.product} is not on bill ${chosen.bill.billNo}.`); return; }
            const back = sameAccount ? Store.sum(old.items.filter((i) => Store.key(i.product) === k), (i) => i.pieces) : 0;
            const left = Store.round(onBill.pieces - onBill.done + back);
            if (entry.pieces > left) warnings.push(`${entry.product}: only ${num(Math.max(0, left))} left on the bill.`);
          });
        }
        const no = Store.key(form.elements.chalanNo.value);
        const twin = no && Store.data.chalans.find((c) => c.id !== recordId && Store.key(c.chalanNo) === no);
        if (twin) {
          const owner = Store.client(twin.clientId);
          warnings.push(`Chalan ${twin.chalanNo} is already used${owner ? ` for ${owner.name}` : ""} on ${date(twin.date)}.`);
        }
        return `${onABill ? `<dl><div><dt>Pieces on this chalan</dt><dd>${num(Store.piecesOf({ items }))}</dd></div></dl>` : `<dl>
          <div><dt>Advance left before</dt><dd>${current(form) ? money(before) : "–"}</dd></div>
          <div><dt>This chalan</dt><dd>${money(total)}</dd></div>
          <div><dt>Advance left after</dt><dd class="${after < 0 && current(form) ? "bad" : ""}">${current(form) ? money(after) : "–"}</dd></div>
        </dl>${unrated ? `<p class="hint">You can save without a rate and set it later. Until then that product is not taken from the advance.</p>` : ""}`}${warnings.length ? `<ul class="warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}`;
      },
      save(form) {
        const client = fixed || requireClient(form);
        const chosen = account(form);
        return {
          knownItems: [...(old ? old.items : []), ...(chosen ? chosen.items : [])],
          records: { chalans: [{
            id: recordId, clientId: client.id, billId: form.elements.billId.value,
            chalanNo: text(form, "chalanNo", "Chalan no"), date: text(form, "date", "Delivery date"),
            items: readItems(form), note: text(form, "note")
          }] },
          message: "Chalan saved",
          go: `#/due-delivery/${client.id}`
        };
      }
    });
  }

  /* ---------- Bill and client ---------- */

  function bill({ clientId, id }) {
    const old = Store.data.bills.find((b) => b.id === id);
    open({
      title: `Edit bill ${old.billNo}`,
      submit: "Save bill",
      body: `${field("billNo", "Bill no", old.billNo, { required: true })}
        ${field("date", "Bill date", old.date, { type: "date", required: true })}
        ${lines(old.items, false)}
        ${field("note", "Note", old.note, { wide: true })}`,
      onRemove: { type: "bills", id },
      removeText: `Delete bill ${old.billNo}? Its payments and chalans must be deleted first.`,
      live: (form) => `<dl><div><dt>Pieces on this bill</dt><dd>${num(Store.piecesOf({ items: draftItems(form) }))}</dd></div></dl>`,
      save: (form) => ({
        records: { bills: [{
          id, clientId, billNo: text(form, "billNo", "Bill no"), date: text(form, "date", "Bill date"),
          items: readBillItems(form), note: text(form, "note")
        }] },
        knownItems: old.items,
        message: "Bill saved"
      })
    });
  }

  // Without a clientId this adds a new client.
  function client({ clientId } = {}) {
    const old = clientId ? Store.client(clientId) : null;
    const recordId = clientId || Store.newId();
    const value = old || { name: "", person: "", phone: "", address: "", note: "", listed: "Yes" };
    open({
      title: old ? "Edit client" : "New client",
      submit: "Save client",
      body: `${field("name", "Company name", value.name, { required: true, wide: true })}
        ${field("person", "Contact name", value.person)}${field("phone", "Number", value.phone)}
        ${field("address", "Address", value.address, { wide: true })}
        ${field("note", "Note", value.note, { wide: true })}
        ${old ? `<label class="check wide"><input type="checkbox" name="listed" ${value.listed === "Yes" ? "checked" : ""}>
          Show in the Clients section</label>` : ""}`,
      onRemove: old && { type: "clients", id: clientId, go: "#/clients" },
      removeText: old && old.entries
        ? `${old.name} still has ${old.entries} entries. Delete those first, then delete the client.`
        : `Delete ${value.name}?`,
      save(form) {
        const name = text(form, "name", "Company name");
        const twin = Store.clientByName(name);
        if (twin && twin.id !== recordId) throw new Problem("Another client already has this name.", form.elements.name);
        return {
          settled: true,
          records: { clients: [{
            id: recordId, name, person: text(form, "person"), phone: text(form, "phone"),
            address: text(form, "address"), note: text(form, "note"),
            listed: !old || form.elements.listed.checked ? "Yes" : "No"
          }] },
          message: "Client saved"
        };
      }
    });
  }

  // Without an id this adds a new product.
  function product({ id } = {}) {
    const old = id ? Store.product(id) : null;
    const recordId = id || Store.newId();
    open({
      title: old ? "Edit product" : "New product",
      submit: "Save product",
      body: `${field("name", "Product name", old ? old.name : "", { required: true })}
        ${field("size", "Size", old ? old.size : "")}
        ${old ? `<p class="hint wide">Bills and chalans you already saved keep the old name.</p>` : ""}`,
      onRemove: old && { type: "catalog", id },
      removeText: old && `Delete ${Store.label(old)} from the catalog? Saved bills and chalans are not changed.`,
      save(form) {
        const record = { id: recordId, name: text(form, "name", "Product name"), size: text(form, "size") };
        const twin = Store.productByLabel(Store.label(record));
        if (twin && twin.id !== recordId) throw new Problem("This product and size is already in the catalog.", form.elements.name);
        return { settled: true, records: { catalog: [record] }, message: "Product saved" };
      }
    });
  }

  window.Forms = { advance, payment, chalan, bill, client, product };
})();
