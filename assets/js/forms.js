// The entry forms: advance, payment, chalan, bill and client.
(function () {
  "use strict";

  const { $, $$, esc, num, money, date, today, quantity, itemQuantity, inWords, readNumber, toast, ask, askNew } = window.UI;
  const Store = window.Store;
  const dialog = $("#form-dialog");

  let dirty = false;

  async function close() {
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

  function paidBy(payment = { cash: 0, bank: 0 }, legend = "Paid by", others = false) {
    const name = payment.bankName || "";
    const listed = Object.values(BANKS).flat().includes(name);
    const chosen = listed ? name : name ? OTHER : "";
    const option = (value, label = value) =>
      `<option value="${esc(value)}" ${value === chosen ? "selected" : ""}>${esc(label)}</option>`;
    return `<fieldset class="choice wide"><legend>${legend}</legend>
        <label><input type="checkbox" name="byCash" ${payment.cash || !payment.bank ? "checked" : ""}><span><b>Cash</b></span></label>
        <label><input type="checkbox" name="byBank" ${payment.bank ? "checked" : ""}><span><b>Bank</b></span></label>
        ${others ? `<label><input type="checkbox" name="byGoods"><span><b>Product</b></span></label>
        <label><input type="checkbox" name="byClient"><span><b>Client</b></span></label>` : ""}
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
        <fieldset class="choice wide" data-passed><legend>Has this cheque passed?</legend>
          ${[["No", "Not passed yet", "Not counted in the totals until it passes"], ["Yes", "Passed", "Counted in the totals"]].map(([value, label, about]) => `<label><input type="radio" name="chequePassed" value="${value}"
            ${(payment.chequePassed === "Yes" ? "Yes" : "No") === value ? "checked" : ""}><span><b>${label}</b>${about}</span></label>`).join("")}</fieldset>
      </div>`;
  }

  // Shows the ticked parts and returns the total typed so far.
  function livePaid(form) {
    const f = form.elements;
    $("[data-cash]", form).hidden = !f.byCash.checked;
    $("[data-bank]", form).hidden = !f.byBank.checked;
    $("[data-other-bank]", form).hidden = f.bankName.value !== OTHER;
    $("[data-passed]", form).hidden = !f.chequeNo.value.trim();
    return Store.round((f.byCash.checked && readNumber(f.cash.value) || 0) + (f.byBank.checked && readNumber(f.bank.value) || 0));
  }

  const line = (item = {}) => `<div class="line" role="group" aria-label="Product line">
      <input class="l-product" aria-label="Product" list="product-list" autocomplete="off" placeholder="Product" value="${esc(item.product || "")}">
      <input class="l-pieces" aria-label="Quantity" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(item.pieces ?? "")}">
      <select class="l-unit" aria-label="Unit">${Object.keys(Store.UNITS).map((unit) =>
        `<option ${Store.unitOf(item) === unit ? "selected" : ""}>${unit}</option>`).join("")}</select>
      <input class="l-rate" aria-label="Rate" inputmode="decimal" autocomplete="off" placeholder="Later" value="${esc(item.rate || "")}">
      <output class="l-amount">–</output>
      <button type="button" class="icon-btn" data-line="remove" aria-label="Remove this product">×</button>
      <label class="l-carton" hidden><span>Pieces in one carton</span>
        <input class="l-per" inputmode="decimal" autocomplete="off" value="${esc(item.perCarton || "")}" ${item.perCarton ? "data-typed" : ""}>
        <output class="l-pieces-total"></output></label>
    </div>`;

  // For cartons, asks how many pieces are in one. The catalog's number is filled in until another is typed.
  function showCarton(row, item) {
    const input = $(".l-per", row);
    const saved = (Store.productByLabel(item.product) || {}).perCarton || "";
    const product = Store.key(item.product);
    if (row.dataset.product !== undefined && row.dataset.product !== product && saved) delete input.dataset.typed;
    row.dataset.product = product;
    $(".l-carton", row).hidden = item.unit !== "Cartons";
    if (input.dataset.typed === undefined && input.value !== String(saved)) input.value = saved;
    const total = Store.round(item.pieces * (readNumber(input.value) || 0));
    $(".l-pieces-total", row).textContent = total ? `= ${num(total)} pieces` : "";
  }

  // Bills have no rates or amounts, only products and quantities. "names" keeps the product name only.
  const lines = (items, priced, names = false) => `<fieldset class="lines wide ${priced ? "" : "unpriced"} ${names ? "names" : ""}">
      <legend>Products</legend>
      <div class="line line-head" aria-hidden="true"><span>Product</span><span>Quantity</span><span>Unit</span><span>Rate</span><span>Amount</span><span></span></div>
      <div class="line-rows">${(items.length ? items : [{}]).map(line).join("")}</div>
      <div class="line-tools">
        <button type="button" class="btn small" data-line="add">Add product</button>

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

  const NOT_PAID = { cash: 0, bank: 0, bankName: "", accountNo: "", chequeNo: "", chequePassed: "" };

  function readPayment(form) {
    const f = form.elements;
    if (!f.byCash.checked && !f.byBank.checked) throw new Problem("Choose cash, bank or both.", f.byCash);
    const paid = { ...NOT_PAID };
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
      paid.chequePassed = paid.chequeNo ? f.chequePassed.value : "";
    }
    return paid;
  }

  function readItems(form) {
    const priced = !$(".lines", form).classList.contains("unpriced");
    const names = $(".lines", form).classList.contains("names");
    const items = [];
    for (const row of $$(".line-rows .line", form)) {
      const [product, pieces, rate, per] = $$("input", row);
      if (![product, pieces, rate].some((i) => i.value.trim())) continue;
      if (!product.value.trim()) throw new Problem("Enter the product name.", product);
      if (names) {
        items.push({ product: product.value.trim() });
        continue;
      }
      const count = amount(pieces, "Quantity");
      if (count <= 0) throw new Problem(`Enter the quantity for ${product.value.trim()}.`, pieces);
      const unit = $(".l-unit", row).value;
      const perCarton = unit === "Cartons" ? amount(per, "Pieces in one carton") : 0;
      if (unit === "Cartons" && perCarton <= 0) throw new Problem(`Enter how many pieces are in one carton of ${product.value.trim()}.`, per);
      items.push({ product: product.value.trim(), pieces: count, unit, perCarton, rate: priced ? amount(rate, "Rate") : 0 });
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
      if (seen.has(Store.itemKey(item))) throw new Problem(`${item.product} is on the bill twice. Put it on one line.`);
      seen.add(Store.itemKey(item));
    });
    return items;
  }

  // Item lines as typed so far, for the live totals.
  const draftItems = (form) => $$(".line-rows .line", form).map((row) => ({
    product: $(".l-product", row).value.trim(),
    pieces: readNumber($(".l-pieces", row).value) || 0,
    unit: $(".l-unit", row).value,
    rate: readNumber($(".l-rate", row).value) || 0
  }));

  // The total typed so far. While it is zero, it follows the units chosen on the lines.
  const draftQuantity = (form) => {
    const items = draftItems(form);
    return quantity(Store.tally(items), Store.tally(items.map((i) => ({ ...i, pieces: 1 }))));
  };

  /* ---------- New clients, companies and products ---------- */

  // Fills the product suggestions: the catalog.
  function suggestProducts() {
    const names = Store.data.catalog.map(Store.label);
    const unique = new Map(names.map((n) => [Store.key(n), n]));
    const options = [...unique.values()].map((n) => `<option value="${esc(n)}"></option>`).join("");
    const box = $("#product-list");
    if (box.dataset.shown === options) return; // rewriting it would close an open list
    box.dataset.shown = options;
    box.innerHTML = options;
  }

  // The name in Extra Payments these records belong to.
  const payeeOf = (records) => (records.payees || [])[0]
    || ((records.extras || [])[0] && Store.data.payees.find((p) => p.id === records.extras[0].payeeId));

  // The client in Party Ledger these records belong to.
  const partyOf = (records) => (records.parties || [])[0]
    || ((records.ledger || [])[0] && Store.data.parties.find((p) => p.id === records.ledger[0].partyId));

  // The client in these records who is not in the Clients section, as a record that can be saved there.
  function unsavedClient(records, ids) {
    const added = (records.clients || [])[0];
    if (added) return added;
    const paid = (records.goods || []).find((g) => g.client);
    const linked = ["bills", "payments", "chalans", "settlements", "charges"].flatMap((type) => records[type] || [])[0];
    const payee = payeeOf(records);
    const typed = paid ? { name: paid.client } : payee && payee.kind === "Client" ? payee : partyOf(records) || null;
    const known = typed ? Store.clientByName(typed.name) : linked && Store.client(linked.clientId);
    if (paid && known) paid.client = known.name;
    if (known) return known.listed === "Yes" ? null : Store.data.clients.find((c) => c.id === known.id);
    if (!typed) return null;
    ids.client = ids.client || Store.newId();
    return { id: ids.client, name: typed.name, person: "", phone: typed.phone || "", address: typed.address || "", note: "" };
  }

  // The company in these records that is not in the Company section. An older script cannot store it.
  function unsavedCompany(records) {
    if (Store.outdated) return null;
    const inside = [...(records.investments || []), ...(records.goods || [])][0];
    const payee = payeeOf(records);
    const entry = (records.companies || [])[0] || (inside && Store.data.companies.find((c) => c.id === inside.companyId))
      || (payee && payee.kind === "Company" && { owner: "", ...payee });
    return entry && !Store.firmByName(entry.name) ? entry : null;
  }

  // Asks whether to save what is not in Clients, Company or Catalog, and adds the answers to the records.
  // False means "go back". knownItems are products already on this bill or chalan. Their names must stay as they
  // are, or the bill and its chalans would no longer match. "settled" means no products were typed in this form.
  async function settleNew({ records, knownItems = [], settled }, ids) {
    const known = new Set(knownItems.map((i) => Store.key(i.product)));
    const lists = settled ? [] : [...(records.bills || []), ...(records.chalans || []), ...(records.goods || [])].map((r) => r.items);
    const fresh = new Map();
    lists.flat().forEach(({ product }) => {
      const k = Store.key(product);
      if (!Store.productByLabel(product) && !fresh.has(k)) fresh.set(k, { typed: product, fixed: known.has(k) });
    });
    // A carton size typed for a catalog product that has none yet is kept in the catalog too.
    records.catalog = [];
    const sizeOf = (k) => (lists.flat().find((i) => Store.key(i.product) === k && i.perCarton) || {}).perCarton || 0;
    lists.flat().forEach((item) => {
      const saved = Store.productByLabel(item.product);
      if (!item.perCarton || !saved || saved.perCarton || records.catalog.some((c) => c.id === saved.id)) return;
      records.catalog.push({ ...saved, perCarton: item.perCarton });
    });
    const client = unsavedClient(records, ids);
    const company = unsavedCompany(records);
    if (!client && !company && !fresh.size) return true;

    const answer = await askNew({ client: client && client.name, company: company && company.name, products: [...fresh.values()] });
    if (!answer) return false;
    if (client && (records.clients || []).includes(client)) client.listed = answer.saveClient ? "Yes" : "No";
    else if (client && answer.saveClient) records.clients = [{ ...client, listed: "Yes" }];
    if (company && answer.saveCompany) {
      ids.firm = ids.firm || Store.newId();
      const { name, owner, phone, address } = company;
      records.firms = [{ id: ids.firm, name, owner, phone, address, note: "" }];
    }
    answer.products.filter((p) => p.save).forEach((p) => {
      const written = Store.label(p);
      const added = records.catalog.some((c) => Store.key(Store.label(c)) === Store.key(written));
      if (!added && !Store.productByLabel(written)) {
        // The same ID is used again on a retry, so a lost connection cannot add it twice.
        const k = Store.key(p.typed);
        ids[k] = ids[k] || Store.newId();
        records.catalog.push({ id: ids[k], name: p.name, size: p.size, perCarton: sizeOf(k) });
      }
      lists.flat().forEach((item) => { if (Store.key(item.product) === Store.key(p.typed)) item.product = written; });
    });
    if (!settled) (records.bills || []).forEach((b) => checkUnique(b.items));
    return true;
  }

  /* ---------- The dialog ---------- */

  function open({ title, subtitle = "", body, submit = "Save", onRemove, removeText, setup, live, save }) {
    dialog.innerHTML = `<form novalidate>
      <header><div><h2 id="form-title">${esc(title)}</h2>${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</div>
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
        showCarton(row, item);
        $(".l-amount", row).textContent = item.pieces && item.rate ? money(Store.round(item.pieces * item.rate)) : "–";
      });
      $(".live", form).innerHTML = live ? live(form) : "";
    };

    // Closes the form at once. The change is saved in the background (see store.js).
    function finish(change, go) {
      try {
        change();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
        return;
      }
      dirty = false;
      dialog.close();
      window.App.render(go);
    }

    form.addEventListener("input", (event) => {
      if (event.target.matches(".l-per")) event.target.dataset.typed = "";
      dirty = true;
      error.hidden = true;
      refresh();
    });
    form.addEventListener("change", refresh);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      let job;
      try {
        job = save(form);
        if (!job.own && !(await settleNew(job, newIds))) return;
      } catch (err) {
        if (!(err instanceof Problem)) throw err;
        error.textContent = err.message;
        error.hidden = false;
        if (err.input) err.input.focus();
        return;
      }
      finish(() => Store.save(job.records, window.Saving.describe(job.own || job.records)), job.go);
    });
    form.addEventListener("click", async (event) => {
      const target = event.target.closest("button");
      if (!target) return;
      if (target.dataset.close !== undefined) close();
      if (target.dataset.remove !== undefined && await ask(removeText, "Delete")) {
        finish(() => Store.remove(onRemove.type, onRemove.id, window.Saving.describeRemoval(onRemove.type, onRemove.id)), onRemove.go);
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


  const BILL_HINT = "Fill this in to see whether the bill is fully paid";

  function billTwin(form, id) {
    const no = Store.key(form.elements.billNo.value);
    const twin = no && Store.allBills().find((b) => b.id !== id && Store.key(b.billNo) === no);
    return twin ? `<ul class="warnings"><li>Bill ${esc(twin.billNo)} is already used for ${esc(twin.client.name)}.</li></ul>` : "";
  }

  /* ---------- New advance ---------- */

  function advance({ clientId } = {}) {
    const known = clientId ? Store.client(clientId) : null;
    const ids = { client: Store.newId(), bill: Store.newId(), payment: Store.newId() };
    const type = (form) => form.elements.kind.value;
    const HINT = "Choose a saved client or type a new one";

    open({
      title: known ? `New advance from ${known.name}` : "New advance",
      subtitle: known ? known.address : "",
      submit: "Save advance",
      body: `
        ${known ? `<input type="hidden" name="client" value="${esc(known.name)}">` : `
          ${field("client", "Company name", "", { list: "client-list", required: true, wide: true,
            hint: HINT })}
          <div class="pair wide" data-new-client>
            ${field("person", "Contact name")}${field("phone", "Number")}
            ${field("address", "Address", "", { wide: true })}
          </div>`}
        <fieldset class="choice wide"><legend>What kind of advance?</legend>
          <label><input type="radio" name="kind" value="open" checked>
            <span><b>Open advance</b>They choose the products later</span></label>
          <label><input type="radio" name="kind" value="bill">
            <span><b>Against a bill</b>Products and quantities are fixed now</span></label>
        </fieldset>
        <div class="bill-part wide">
          <div class="pair">${field("billNo", "Bill no", "", { required: true })}
          ${field("billDate", "Bill date", today(), { type: "date", required: true })}
          ${field("billTotal", "Bill amount", "", { number: true, wide: true, hint: BILL_HINT })}</div>
          ${lines([], false)}
        </div>
        <div class="pair wide" data-money>
          ${field("date", "Date received", today(), { type: "date", required: true, wide: true })}
          ${paidBy()}
        </div>
        ${field("note", "Note", "", { wide: true })}`,
      live(form) {
        // A bill only says what the client wants. Money for it is added later with Receive payment.
        const bill = type(form) === "bill";
        $(".bill-part", form).hidden = !bill;
        $("[data-money]", form).hidden = bill;
        const match = known || Store.clientByName(form.elements.client.value);
        const extra = $("[data-new-client]", form);
        if (extra) {
          extra.hidden = Boolean(match);
          // Under the company name: the address of the chosen client.
          $("small", form.elements.client.parentElement).textContent = match ? match.address || "No address saved" : HINT;
        }
        const received = livePaid(form);
        const total = bill && readNumber(form.elements.billTotal.value) || 0;
        return `<dl>
          ${bill ? "" : `<div><dt>Advance received</dt><dd>${money(received)}</dd></div>`}
          ${total ? `<div><dt>Bill amount</dt><dd>${money(total)}</dd></div>` : ""}
          ${bill ? `<div><dt>On this bill</dt><dd>${draftQuantity(form)}</dd></div>` : ""}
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
            id: ids.bill, clientId: client.id, billNo, date: text(form, "billDate", "Bill date"), note,
            kind: "Fixed", total: amount(form.elements.billTotal, "Bill amount"),
            items: readBillItems(form)
          });
        } else {
          records.payments.push({
            id: ids.payment, clientId: client.id, billId: "",
            date: text(form, "date", "Date received"), ...readPayment(form), note
          });
        }
        return { records, go: `#/due-delivery/${client.id}` };
      }
    });
  }

  /* ---------- Payment ---------- */

  function payment({ clientId, billId = "", id, amount: due }) {
    const old = id ? Store.data.payments.find((p) => p.id === id) : null;
    const client = Store.client(clientId);
    const recordId = id || Store.newId();
    open({
      title: old ? "Edit payment" : `Receive payment from ${client.name}`,
      submit: "Save payment",
      body: `${accountField(client, old ? Store.accountId(old) : billId)}
        ${field("date", "Date received", old ? old.date : today(), { type: "date", required: true })}
        ${paidBy(old || (due ? { cash: Number(due), bank: 0 } : undefined))}
        ${field("note", "Note", old ? old.note : "", { wide: true })}`,
      onRemove: old && { type: "payments", id },
      removeText: old && `Delete the payment of ${money(Store.paidOf(old))} on ${date(old.date)}?`,
      live(form) {
        return `<dl><div><dt>Total received</dt><dd>${money(livePaid(form))}</dd></div></dl>
          ${!old && client.cheques ? `<p class="hint">This client already gave ${money(client.cheques)} in cheques that have not passed yet.</p>` : ""}`;
      },
      save: (form) => ({
        records: { payments: [{
          id: recordId, clientId, billId: form.elements.billId.value,
          date: text(form, "date", "Date received"), ...readPayment(form), note: text(form, "note")
        }] }
      })
    });
  }

  /* ---------- Chalan ---------- */

  function chalan({ clientId, billId = "", id } = {}) {
    const old = id ? Store.data.chalans.find((c) => c.id === id) : null;
    const fixed = clientId ? Store.client(clientId) : null;
    const recordId = id || Store.newId();
    const newClientId = Store.newId();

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

    // On a bill, only its own products are listed and just the quantities are typed.
    // When editing, the goods already on this chalan count as not delivered yet.
    const sameAsOld = (chosen) => Boolean(old && chosen && Store.accountId(old) === chosen.id);
    const onOld = (item) => Store.sum(old.items.filter((i) => Store.itemKey(i) === Store.itemKey(item)), (i) => i.pieces);
    const wanted = (chosen) => {
      const editing = sameAsOld(chosen);
      const rows = chosen.items.map((i) => {
        const now = editing ? onOld(i) : 0;
        return { product: i.product, unit: Store.unitOf(i), perCarton: Store.perCarton(i), ordered: i.pieces, now, left: Math.max(0, Store.round(i.pieces - i.done + now)) };
      });
      // Older chalans may hold a product that is not on the bill.
      const names = new Set(rows.map(Store.itemKey));
      if (editing) old.items.forEach((i) => {
        if (names.has(Store.itemKey(i))) return;
        names.add(Store.itemKey(i));
        rows.push({ product: i.product, unit: Store.unitOf(i), perCarton: Store.perCarton(i), ordered: 0, now: onOld(i), left: 0 });
      });
      return rows.filter((r) => r.left > 0 || r.now > 0);
    };
    const wantedLines = (chosen) => {
      const rows = wanted(chosen);
      if (!rows.length) return `<p class="hint">Everything on this bill is already delivered.</p>`;
      return `<fieldset class="wanted"><legend>Products on this bill</legend>
        ${rows.map((r) => `<label><span>${esc(r.product)}<small>${r.ordered
          ? `${num(r.left)} left of ${itemQuantity(r, r.ordered)}` : "Not on this bill"}${r.perCarton ? `, ${num(r.perCarton)} pieces in one` : ""}</small></span>
          <input class="b-pieces" data-product="${esc(r.product)}" data-unit="${r.unit}" data-per="${r.perCarton}" data-left="${r.left}" inputmode="decimal" autocomplete="off"
            placeholder="${r.unit}" aria-label="${r.unit} of ${esc(r.product)}" value="${r.now || ""}"></label>`).join("")}
        </fieldset>
        <button type="button" class="btn small" data-fill>Deliver all that is left</button>`;
    };
    const typedItems = (form) => form.elements.billId.value
      ? $$(".b-pieces", form).map((i) => ({ product: i.dataset.product, unit: i.dataset.unit, pieces: readNumber(i.value) || 0, rate: 0 })).filter((i) => i.pieces)
      : draftItems(form);
    const readWanted = (form) => {
      const inputs = $$(".b-pieces", form);
      const items = inputs.map((i) => ({ product: i.dataset.product, unit: i.dataset.unit, perCarton: Number(i.dataset.per), pieces: amount(i, i.dataset.unit), rate: 0 })).filter((i) => i.pieces > 0);
      if (!items.length) throw new Problem(inputs.length ? "Enter the quantity for at least one product." : "Everything on this bill is already delivered.", inputs[0]);
      return items;
    };
    let shownBill = "";

    open({
      title: old ? `Edit chalan ${old.chalanNo}` : fixed ? `Add chalan for ${fixed.name}` : "Add chalan",
      submit: "Save chalan",
      body: `
        ${fixed ? "" : field("client", "Client", "", { list: "account-list", required: true, wide: true })}
        <div class="wide" data-account>${accountField(fixed, old ? Store.accountId(old) : billId || (fixed ? pick(fixed) : ""))}</div>
        ${field("chalanNo", "Chalan no", old ? old.chalanNo : "", { required: true })}
        ${field("date", "Delivery date", old ? old.date : today(), { type: "date", required: true })}
        ${lines(old && !Store.accountId(old) ? old.items : [], true)}
        <div class="wide" data-wanted hidden></div>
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
        $("[data-wanted]", form).addEventListener("click", (event) => {
          if (!event.target.closest("[data-fill]")) return;
          $$(".b-pieces", form).forEach((i) => { if (Number(i.dataset.left)) i.value = i.dataset.left; });
          dirty = true;
          refresh();
        });
      },
      live(form) {
        const chosen = account(form);
        const onABill = Boolean(form.elements.billId.value);
        $(".lines", form).hidden = onABill;
        $("[data-wanted]", form).hidden = !onABill;
        if (onABill && chosen && shownBill !== chosen.id) {
          shownBill = chosen.id;
          $("[data-wanted]", form).innerHTML = wantedLines(chosen);
        }
        const items = typedItems(form);
        const total = Store.amountOf({ items });
        const unrated = items.filter((i) => (i.product || i.pieces) && !i.rate).length;
        const sameAccount = sameAsOld(chosen);
        const before = Store.round((chosen ? chosen.balance : 0) + (sameAccount ? Store.amountOf(old) : 0));
        const after = Store.round(before - total);

        const warnings = [];
        if (!onABill && current(form) && total > 0 && after < 0) warnings.push(`This is ${money(-after)} more than the advance left. The client can pay it later.`);
        if (chosen && chosen.bill) {
          const typed = new Map();
          items.filter((i) => i.product).forEach((i) => {
            const k = Store.itemKey(i);
            typed.set(k, { ...i, pieces: Store.round((typed.get(k)?.pieces || 0) + i.pieces) });
          });
          typed.forEach((entry, k) => {
            const onBill = chosen.items.find((i) => Store.itemKey(i) === k);
            if (!onBill) { warnings.push(`${entry.product} is not on bill ${chosen.bill.billNo}.`); return; }
            const back = sameAccount ? Store.sum(old.items.filter((i) => Store.itemKey(i) === k), (i) => i.pieces) : 0;
            const left = Store.round(onBill.pieces - onBill.done + back);
            if (entry.pieces > left) warnings.push(`${entry.product}: only ${itemQuantity(entry, Math.max(0, left))} left on the bill.`);
          });
        }
        const no = Store.key(form.elements.chalanNo.value);
        const twin = no && Store.data.chalans.find((c) => c.id !== recordId && Store.key(c.chalanNo) === no);
        if (twin) {
          const owner = Store.client(twin.clientId);
          warnings.push(`Chalan ${twin.chalanNo} is already used${owner ? ` for ${owner.name}` : ""} on ${date(twin.date)}.`);
        }
        return `${onABill ? `<dl><div><dt>On this chalan</dt><dd>${quantity(Store.tally(items), chosen ? chosen.count.ordered : undefined)}</dd></div></dl>` : `<dl>
          <div><dt>Advance left before</dt><dd>${current(form) ? money(before) : "–"}</dd></div>
          <div><dt>This chalan</dt><dd>${money(total)}</dd></div>
          <div><dt>Advance left after</dt><dd class="${after < 0 && current(form) ? "bad" : ""}">${current(form) ? money(after) : "–"}</dd></div>
        </dl>${unrated ? `<p class="hint">You can save without a rate and set it later. Until then that product is not taken from the advance.</p>` : ""}`}${warnings.length ? `<ul class="warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}`;
      },
      save(form) {
        const name = fixed ? "" : text(form, "client", "Client");
        const existing = fixed || Store.clientByName(name);
        const client = existing || { id: newClientId, name, person: "", phone: "", address: "", note: "" };
        const chosen = account(form);
        return {
          knownItems: [...(old ? old.items : []), ...(chosen ? chosen.items : [])],
          records: { clients: existing ? [] : [client], chalans: [{
            id: recordId, clientId: client.id,
            // A chalan that is already on an open advance bill stays on it.
            billId: form.elements.billId.value || (old && !Store.accountId(old) ? old.billId : ""),
            chalanNo: text(form, "chalanNo", "Chalan no"), date: text(form, "date", "Delivery date"),
            items: form.elements.billId.value ? readWanted(form) : readItems(form), note: text(form, "note")
          }] },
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
        ${field("billTotal", "Bill amount", old.total || "", { number: true, wide: true, hint: BILL_HINT })}
        ${lines(old.items, false)}
        ${field("note", "Note", old.note, { wide: true })}`,
      onRemove: { type: "bills", id },
      removeText: `Delete bill ${old.billNo}? Its payments and chalans must be deleted first.`,
      live: (form) => `<dl><div><dt>On this bill</dt><dd>${draftQuantity(form)}</dd></div></dl>`,
      save: (form) => ({
        records: { bills: [{
          id, clientId, billNo: text(form, "billNo", "Bill no"), date: text(form, "date", "Bill date"),
          kind: "Fixed", total: amount(form.elements.billTotal, "Bill amount"),
          items: readBillItems(form), note: text(form, "note")
        }] },
        knownItems: old.items
      })
    });
  }

  // A bill for chalans that were already taken from the open advance.
  function openBill({ clientId, id }) {
    const owner = Store.client(clientId);
    const account = owner.accounts.find((a) => !a.bill);
    const old = id ? account.bills.find((b) => b.id === id) : null;
    const recordId = id || Store.newId();
    const choices = account.chalans.filter((c) => account.unbilled.includes(c) || (old && c.billId === id));
    const ticked = (form) => choices.filter((c) => $(`[data-chalan="${c.id}"]`, form).checked);

    open({
      title: old ? `Edit bill ${old.billNo}` : `Write bill for ${owner.name}`,
      submit: "Save bill",
      body: `${field("billNo", "Bill no", old ? old.billNo : "", { required: true })}
        ${field("date", "Bill date", old ? old.date : today(), { type: "date", required: true })}
        <fieldset class="picks wide"><legend>Chalans on this bill</legend>
          ${choices.map((c) => {
            const unrated = Store.unratedOf(c) > 0;
            const on = old && c.billId === id;
            return `<label class="check ${unrated && !on ? "off" : ""}">
              <input type="checkbox" data-chalan="${esc(c.id)}" ${on || (!old && !unrated) ? "checked" : ""} ${unrated && !on ? "disabled" : ""}>
              <span>Chalan ${esc(c.chalanNo)}<small>${date(c.date)}</small></span>
              <b>${unrated ? '<span class="wait">Set the rate first</span>' : money(Store.amountOf(c))}</b></label>`;
          }).join("")}
        </fieldset>
        ${field("note", "Note", old ? old.note : "", { wide: true })}`,
      onRemove: old && { type: "bills", id },
      removeText: old && `Delete bill ${old.billNo}? Its chalans stay, without a bill.`,
      live(form) {
        const total = Store.sum(ticked(form), Store.amountOf);
        const others = account.bills.filter((b) => b.id !== id);
        const mine = { id: recordId, billNo: form.elements.billNo.value, date: form.elements.date.value, total };
        const { paid, toPay } = Store.payBills([...others, mine], account.paid).find((b) => b.id === recordId);
        return `<dl>
          <div><dt>Bill amount</dt><dd>${money(total)}</dd></div>
          <div><dt>Received from advance</dt><dd>${money(paid)}</dd></div>
          <div><dt>Still to get</dt><dd class="${toPay ? "bad" : ""}">${money(toPay)}</dd></div>
        </dl>${billTwin(form, recordId)}`;
      },
      save(form) {
        const chosen = ticked(form);
        const record = {
          id: recordId, clientId, billNo: text(form, "billNo", "Bill no"), date: text(form, "date", "Bill date"),
          kind: Store.OPEN_BILL, total: 0, items: [], note: text(form, "note")
        };
        if (!chosen.length) throw new Problem("Choose at least one chalan.");
        const moved = choices.filter((c) => chosen.includes(c) !== (c.billId === recordId));
        return {
          settled: true,
          records: { bills: [record], chalans: moved.map((c) => ({ ...c, billId: chosen.includes(c) ? recordId : "" })) }
        };
      }
    });
  }

  /* ---------- Completing a deal ---------- */

  // Settles what is left on an open advance or a bill, then closes it with all its entries.
  function settle({ clientId, billId = "" }) {
    const owner = Store.client(clientId);
    const account = owner.accounts.find((a) => a.id === billId);
    const { bill: onBill, balance } = account;
    const recordId = Store.newId();
    const newBillId = Store.newId();
    const { unbilled } = account;
    const needsBillNo = !onBill && balance > 0 && account.chalans.length > 0;
    // Once every chalan is on a bill, the last bill is most likely the one meant.
    const lastBill = !onBill && !unbilled.length && account.bills[account.bills.length - 1];
    const typedBill = (form) => account.bills.find((b) => Store.key(b.billNo) === Store.key(form.elements.billNo.value));
    // A bill is counted in goods, so only its bill amount can suggest what is left in money.
    const left = onBill ? Math.max(0, onBill.total ? Store.round(account.paid - onBill.total) : 0) : balance;
    const way = (form) => (form.elements.way ? form.elements.way.value : "None");
    const option = (value, title, line, on) => `<label><input type="radio" name="way" value="${value}" ${on ? "checked" : ""}>
      <span><b>${title}</b>${line}</span></label>`;
    const choose = onBill || balance > 0;
    const nothing = onBill && !left && !account.piecesLeft;

    open({
      title: onBill ? `Complete bill ${onBill.billNo}` : `Complete the deal with ${owner.name}`,
      submit: "Complete deal",
      body: `${choose ? `<fieldset class="choice wide"><legend>How is the leftover settled?</legend>
          ${option("Cashback", "Cashback", "Give the money back to the client", !nothing)}
          ${option(Store.IN_BILL, "Settle in bill", "Adjust the amount in the bill")}
          ${option(Store.NEW_ADVANCE, "Move to new advance", "Give products for it later")}
          ${onBill ? option("None", "Nothing to settle", "Only complete the deal", nothing) : ""}
        </fieldset>` : ""}
        ${field("date", "Date", today(), { type: "date", required: true, wide: Boolean(onBill) })}
        ${onBill ? "" : field("billNo", "Bill no", lastBill ? lastBill.billNo : "", { required: needsBillNo })}
        ${choose ? `<div class="pair wide" data-cashback>${paidBy(left ? { cash: left, bank: 0 } : undefined)}</div>` : ""}
        ${onBill ? `<div class="wide" data-move>${field("moved", "Amount to settle", left || "", { number: true, required: true })}</div>` : ""}
        <div class="wide" data-note>${field("note", "Note")}</div>`,
      live(form) {
        const chosen = way(form);
        const noMoney = chosen === Store.NEW_ADVANCE || chosen === Store.IN_BILL;
        $("[data-note]", form).hidden = noMoney;
        const back = choose ? livePaid(form) : 0;
        if (choose) $("[data-cashback]", form).hidden = chosen !== "Cashback";
        if (onBill) $("[data-move]", form).hidden = !noMoney;
        const warnings = [];
        const same = onBill ? null : typedBill(form);
        const numbers = unbilled.map((c) => c.chalanNo).join(", ");
        const billNo = onBill ? "" : form.elements.billNo.value.trim();
        if (account.piecesLeft) warnings.push(`${quantity(account.count.left)} left on this bill will not be delivered.`);
        if (unbilled.length && !billNo && !needsBillNo) warnings.push(`Not on a bill yet: chalan ${numbers}. Enter a bill no to put it on one.`);
        const hints = [
          unbilled.length && billNo ? `Chalan ${numbers} will be put on bill ${billNo}.` : "",
          chosen === Store.NEW_ADVANCE ? `The amount is added to the client's ${onBill ? "" : "next "}open advance.` : "",
          chosen === Store.IN_BILL ? "No money is given back. The amount pays extra charges on this bill, such as delivery." : ""
        ].filter(Boolean);
        return `<dl>
          ${onBill ? "" : `<div><dt>Left to settle</dt><dd>${money(left)}</dd></div>`}
          ${chosen === "Cashback" ? `<div><dt>Cashback</dt><dd>${money(back)}</dd></div>` : ""}
        </dl>${hints.map((h) => `<p class="hint">${esc(h)}</p>`).join("")}
        ${warnings.length ? `<ul class="warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
        ${onBill || same ? "" : billTwin(form, newBillId)}`;
      },
      save(form) {
        const chosen = way(form);
        const noMoney = chosen === Store.NEW_ADVANCE || chosen === Store.IN_BILL;
        const day = text(form, "date", "Date");
        const billNo = onBill ? onBill.billNo : text(form, "billNo", needsBillNo ? "Bill no" : "");
        const paid = chosen === "Cashback" ? readPayment(form) : NOT_PAID;
        let settledAmount = 0;
        if (chosen === "Cashback") settledAmount = Store.paidOf(paid);
        if (noMoney) settledAmount = onBill ? amount(form.elements.moved, "Amount to settle") : left;
        if (noMoney && settledAmount <= 0) throw new Problem("Enter the amount to settle.", form.elements.moved);
        if (!onBill && settledAmount !== left) {
          throw new Problem(`The cashback must be ${money(left)}, the amount left.`, form.elements.byCash.checked ? form.elements.cash : form.elements.bank);
        }
        // Chalans without a bill go on the bill named here. A new number writes a new bill.
        const records = { bills: [], chalans: [], settlements: [] };
        const entries = [...account.entries];
        if (!onBill && billNo && unbilled.length) {
          const same = typedBill(form);
          if (!same) {
            records.bills.push({ id: newBillId, clientId, billNo, date: day, kind: Store.OPEN_BILL, total: 0, items: [], note: "" });
            entries.push(newBillId);
          }
          records.chalans = unbilled.map((c) => ({ ...c, billId: same ? same.id : newBillId }));
        }
        records.settlements.push({
          id: recordId, clientId, billId, billNo, date: day, way: chosen, amount: settledAmount,
          ...paid, note: noMoney ? "" : text(form, "note"), entries: entries.join(" ")
        });
        return {
          settled: true,
          records
        };
      }
    });
  }

  async function undoSettle({ clientId, id }) {
    const { settled } = Store.client(clientId).closed.find((a) => a.settled.id === id);
    const back = settled.billId ? "The bill opens again" : "Its entries go back to the open advance, together with any newer ones";
    if (!(await ask(`Undo this completed deal? ${back}.`, "Undo"))) return;
    try {
      Store.remove("settlements", id, window.Saving.describeRemoval("settlements", id));
    } catch (err) {
      toast(err.message);
    }
    window.App.render();
  }

  // An extra cost on a bill, such as delivery. Without an id this adds a new one.
  function charge({ clientId, billId, id }) {
    const old = id ? Store.data.charges.find((c) => c.id === id) : null;
    const onBill = Store.bill(billId);
    const recordId = id || Store.newId();
    const names = new Map(["Delivery charge", "Labour cost", "Packing cost", ...Store.data.charges.map((c) => c.name)]
      .map((n) => [Store.key(n), n]));
    open({
      title: old ? "Edit charge" : `Add charge to bill ${onBill.billNo}`,
      submit: "Save charge",
      body: `${field("name", "Charge", old ? old.name : "", { list: "charge-list", required: true,
          hint: old ? "" : "For example, delivery charge" })}
        ${field("amount", "Amount", old ? old.amount : "", { number: true, required: true })}
        <label class="check wide"><input type="checkbox" name="paid" ${old && old.paid === "Yes" ? "checked" : ""}>
          The client has paid this charge</label>
        <p class="hint wide">This is only on the bill. It does not change the advance in Due delivery.</p>
        <datalist id="charge-list">${[...names.values()].map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`,
      onRemove: old && { type: "charges", id },
      removeText: old && `Delete ${old.name} of ${money(old.amount)} from this bill?`,
      save(form) {
        const name = text(form, "name", "Charge");
        const value = amount(form.elements.amount, "Amount");
        if (value <= 0) throw new Problem("Enter the amount.", form.elements.amount);
        return {
          settled: true,
          records: { charges: [{
            id: recordId, clientId, billId, name, amount: value, paid: form.elements.paid.checked ? "Yes" : "No"
          }] }
        };
      }
    });
  }

  // Names in Extra Payments that are this saved client or company, with its changed name and details.
  function matchingPayees(kind, oldName, { name, phone, address }) {
    return Store.data.payees.filter((p) => p.kind === kind && Store.key(p.name) === Store.key(oldName))
      .map((p) => ({ ...p, name, phone, address }));
  }

  // The same client in Party Ledger, with its changed name and details.
  const matchingParties = (oldName, { name, phone, address }) => Store.data.parties
    .filter((p) => Store.key(p.name) === Store.key(oldName)).map((p) => ({ ...p, name, phone, address }));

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
        const clients = [{
          id: recordId, name, person: text(form, "person"), phone: text(form, "phone"),
          address: text(form, "address"), note: text(form, "note"),
          listed: !old || form.elements.listed.checked ? "Yes" : "No"
        }];
        // Payments this client made directly to a company carry the name, so they get the new one.
        const goods = !old || old.name === name ? [] : Store.data.goods
          .filter((g) => g.client && Store.key(g.client) === Store.key(old.name)).map((g) => ({ ...g, client: name }));
        return { own: { clients }, records: {
          clients, goods, payees: old ? matchingPayees("Client", old.name, clients[0]) : [], parties: old ? matchingParties(old.name, clients[0]) : []
        } };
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
        ${field("perCarton", "Pieces in one carton", old && old.perCarton || "", { number: true, wide: true, hint: "Fill this in if the product is also sold by the carton" })}
        ${old ? `<p class="hint wide">Bills and chalans you already saved keep the old name and carton size.</p>` : ""}`,
      onRemove: old && { type: "catalog", id },
      removeText: old && `Delete ${Store.label(old)} from the catalog? Saved bills and chalans are not changed.`,
      save(form) {
        const record = { id: recordId, name: text(form, "name", "Product name"), size: text(form, "size"), perCarton: amount(form.elements.perCarton, "Pieces in one carton") };
        const twin = Store.productByLabel(Store.label(record));
        if (twin && twin.id !== recordId) throw new Problem("This product and size is already in the catalog.", form.elements.name);
        return { own: { catalog: [record] }, records: { catalog: [record] } };
      }
    });
  }

  // A company in the Company section. Without an id this adds a new one.
  function firm({ id } = {}) {
    const old = id ? Store.firm(id) : null;
    const recordId = id || Store.newId();
    const value = old || { name: "", owner: "", phone: "", address: "", note: "" };
    open({
      title: old ? "Edit company" : "New company",
      submit: "Save company",
      body: `${field("name", "Company name", value.name, { required: true, wide: true })}
        ${field("owner", "Owner name", value.owner)}${field("phone", "Number", value.phone)}
        ${field("address", "Address", value.address, { wide: true })}
        ${field("note", "Note", value.note, { wide: true })}
        ${old ? `<p class="hint wide">The name and details also change in Investment and Extra Payments.</p>` : ""}`,
      onRemove: old && { type: "firms", id, go: "#/company" },
      removeText: old && `Delete ${old.name} from Company? Its investments are not deleted.`,
      save(form) {
        const name = text(form, "name", "Company name");
        const twin = Store.firmByName(name);
        if (twin && twin.id !== recordId) throw new Problem("Another company already has this name.", form.elements.name);
        const about = { name, owner: text(form, "owner"), phone: text(form, "phone"), address: text(form, "address") };
        const firms = [{ id: recordId, ...about, note: text(form, "note") }];
        const all = Store.data.companies;
        const named = (n) => all.filter((c) => Store.key(c.name) === Store.key(n));
        if (old && Store.key(old.name) !== Store.key(name) && named(old.name).length && named(name).length) {
          throw new Problem(`Investment already has another company called ${name}.`, form.elements.name);
        }
        // Investment shows the same details, for every year and contract.
        const companies = named(old ? old.name : name)
          .map((c) => (old ? { ...c, ...about } : { ...c, name, owner: about.owner || c.owner, phone: about.phone || c.phone, address: about.address || c.address }))
          .filter((c) => { const was = all.find((o) => o.id === c.id); return Object.keys(about).some((k) => c[k] !== was[k]); });
        return { own: { firms }, records: { firms, companies, payees: old ? matchingPayees("Company", old.name, about) : [] } };
      }
    });
  }

  /* ---------- Investment ---------- */

  // With "company", the ID of an entry, this adds another contract to it for the same year.
  function company({ id, year = "", company: from }) {
    const all = Store.data.companies;
    const old = id ? all.find((c) => c.id === id) : null;
    const base = from ? all.find((c) => c.id === from) : null;
    const value = old || { name: "", owner: "", phone: "", address: "", ...base, note: "", contract: "" };
    const recordId = id || Store.newId();
    const { nextYear, linkTo, show } = window.Investment;
    const forYear = old ? old.year : year || nextYear();
    // From two years ago to five years ahead, and any year already used.
    const near = Array.from({ length: 8 }, (_, i) => String(Number(today().slice(0, 4)) - 2 + i));
    const choices = [...new Set([...near, forYear, ...all.map((c) => c.year)])].sort();
    const names = new Map([...all, ...Store.data.firms].map((c) => [Store.key(c.name), c.name]));
    const HINT = "Choose a saved company or type a new one";
    const used = old && [...Store.data.investments, ...Store.data.goods].some((i) => i.companyId === id);

    open({
      title: old ? "Edit company" : base ? `Add contract with ${base.name}` : "New company",
      submit: "Save company",
      body: `
        ${field("name", "Company name", value.name, { list: "company-list", required: true, wide: true, hint: HINT })}
        <label class="field wide"><span>Investment for year</span><select name="year">
          ${choices.map((y) => `<option ${y === forYear ? "selected" : ""}>${esc(y)}</option>`).join("")}</select></label>
        ${field("contract", "Contract", value.contract, { wide: true, required: Boolean(base),
          hint: base ? "A name or number for this contract" : "Leave empty if one agreement covers the whole year" })}
        <div class="pair wide" data-new-company>
          ${field("owner", "Owner name", value.owner)}
          ${field("phone", "Number", value.phone)}
          ${field("address", "Address", value.address, { wide: true })}
        </div>
        ${field("note", "Note", value.note, { wide: true, hint: "Only for this year and contract" })}
        ${used ? `<p class="hint wide">To delete this ${old.contract ? "contract" : "company"}, delete its investments and products first.</p>` : ""}
        <datalist id="company-list">${[...names.values()].map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`,
      onRemove: old && !used && { type: "companies", id, go: "#/investment" },
      removeText: old && `Delete ${old.name}${old.contract ? `, contract ${old.contract},` : ""} for ${old.year}?`,
      setup(form) {
        // A company used in another year brings its details along.
        form.elements.name.addEventListener("change", () => {
          const known = !old && all.filter((c) => Store.key(c.name) === Store.key(form.elements.name.value)).pop();
          if (known) ["owner", "phone", "address"].forEach((k) => { form.elements[k].value = form.elements[k].value || known[k]; });
        });
      },
      // A saved company brings its details from the Company section, where they are changed.
      live(form) {
        const input = form.elements.name;
        const saved = Store.firmByName(input.value);
        $("[data-new-company]", form).hidden = Boolean(saved);
        $("small", input.parentElement).textContent = !saved ? HINT
          : [saved.owner, saved.phone, saved.address].filter(Boolean).join(" · ") || "No details saved. Add them in Company.";
        return "";
      },
      save(form) {
        const typed = text(form, "name", "Company name");
        const known = Store.firmByName(typed);
        const name = known ? known.name : typed;
        const chosen = form.elements.year.value;
        const contract = text(form, "contract", base ? "Contract" : "");
        const detail = (k) => (known ? known[k] : text(form, k));
        const about = { name, owner: detail("owner"), phone: detail("phone"), address: detail("address") };
        // The other contracts of this company in the same year keep the same name and details.
        const others = !old ? [] : all.filter((c) => c.id !== id && c.year === old.year && Store.key(c.name) === Store.key(old.name));
        const saved = [{ id: recordId, year: chosen, ...about, contract, note: text(form, "note"), closed: old ? old.closed : "" }, ...others.map((c) => ({ ...c, ...about }))];
        const slot = (c) => [c.year, Store.key(c.name), Store.key(c.contract)].join("|");
        const taken = new Set(all.filter((c) => !saved.some((s) => s.id === c.id)).map(slot));
        saved.forEach((c) => {
          if (taken.has(slot(c))) {
            throw new Problem(c.contract ? `Contract ${c.contract} with ${name} is already there for ${c.year}.`
              : `${name} is already there for ${c.year}. Open it to add an investment, or enter a contract here.`, form.elements.contract);
          }
          taken.add(slot(c));
        });
        show(chosen);
        return { settled: true, records: { companies: saved }, go: linkTo(recordId) };
      }
    });
  }

  // A closed contract, or a closed year without one, can be read but not changed until it is opened again.
  function closeCompany({ id }) {
    const old = Store.data.companies.find((c) => c.id === id);
    open({
      title: old.contract ? `Close contract ${old.contract}` : `Close ${old.year} for ${old.name}`,
      subtitle: old.contract ? `${old.name}, ${old.year}` : "",
      submit: "Mark as closed",
      body: `${field("closed", "Closing date", today(), { type: "date", required: true, wide: true })}
        <p class="hint wide">Its note and investments stay. You can open it again later.</p>`,
      save: (form) => ({ settled: true, records: { companies: [{ ...old, closed: text(form, "closed", "Closing date") }] } })
    });
  }

  async function reopenCompany({ id }) {
    const old = Store.data.companies.find((c) => c.id === id);
    if (!(await ask(`Open ${old.contract ? `contract ${old.contract}` : old.year} with ${old.name} again?`, "Open again", false))) return;
    const records = { companies: [{ ...old, closed: "" }] };
    try {
      Store.save(records, window.Saving.describe(records));
    } catch (err) {
      toast(err.message);
    }
    window.App.render();
  }

  /* Products given to a company, or a client's payment made directly to it. Both have a bill no.
     A new entry is made in the investment form. */

  const PAYER = "Choose a saved client or type a new one";
  const goodsFields = (old) => `<div class="pair wide" data-goods>
      <div class="wide">${field("billNo", "Bill no", old ? old.billNo : "", { required: true })}</div>
      ${old && old.client ? "" : `<div class="wide" data-products>${lines(old ? old.items : [], false, true)}</div>`}
      ${old && !old.client ? "" : `<div class="wide" data-payer>${field("payer", "Client name", old ? old.client : "",
        { list: "client-list", required: true, hint: PAYER })}</div>`}
    </div>`;

  const WORDS = "The amount in words shows here";
  const amountField = (value) => field("total", "Amount", value, { number: true, required: true, wide: true, hint: WORDS });

  function showWords(form) {
    const input = form.elements.total;
    const total = readNumber(input.value);
    $("small", input.parentElement).textContent = inWords(total || 0) || (Number.isNaN(total) ? "Type the amount in numbers" : WORDS);
  }

  function readTotal(form) {
    const total = amount(form.elements.total, "Amount");
    if (total <= 0) throw new Problem("Enter the amount.", form.elements.total);
    return total;
  }

  // One amount paid by cash, bank or both. The separate amounts are only needed when both are ticked.
  const both = (form) => form.elements.byCash.checked && form.elements.byBank.checked;

  function liveSplit(form) {
    const paid = livePaid(form);
    $("[data-cash]", form).hidden = !both(form);
    form.elements.bank.parentElement.hidden = !both(form);
    if (!both(form)) return "";
    const left = Store.round((readNumber(form.elements.total.value) || 0) - paid);
    return `<dl><div><dt>Cash and bank together</dt><dd class="${left ? "bad" : ""}">${money(paid)}</dd></div>
      ${left ? `<div><dt>${left > 0 ? "Still to enter" : "Too much"}</dt><dd class="bad">${money(Math.abs(left))}</dd></div>` : ""}</dl>`;
  }

  function readSplit(form) {
    const f = form.elements;
    const total = readTotal(form);
    if (!both(form)) [f.cash, f.bank].forEach((input) => { input.value = total; });
    const paid = readPayment(form);
    if (Store.round(paid.cash + paid.bank) !== total) {
      throw new Problem(`Cash and bank together must be ${money(total)}.`, f.cash);
    }
    return { amount: total, words: inWords(total), ...paid };
  }

  function liveGoods(form, companyId, id) {
    const { payer } = form.elements;
    const client = payer && Store.clientByName(payer.value);
    if (payer) $("small", payer.parentElement).textContent = client ? client.address || "No address saved" : PAYER;
    const typed = form.elements.billNo.value.trim();
    const twin = typed && Store.data.goods.some((g) => g.id !== id && g.companyId === companyId && Store.key(g.billNo) === Store.key(typed));
    return twin ? `<ul class="warnings"><li>Bill ${esc(typed)} is already here for this company.</li></ul>` : "";
  }

  function saveGoods(form, companyId, id, old, byClient = false) {
    const day = text(form, "date", "Date");
    const total = readTotal(form);
    const billNo = text(form, "billNo", "Bill no");
    const client = byClient ? text(form, "payer", "Client name") : "";
    const items = byClient ? [] : readItems(form);
    return {
      records: { goods: [{ id, companyId, date: day, billNo, amount: total, words: inWords(total), client, items }] },
      knownItems: old ? old.items : [], go: window.Investment.linkTo(companyId)
    };
  }

  const forWhom = (owner) => `For ${owner.year}${owner.contract ? `, contract ${owner.contract}` : ""}`;

  function goods({ id, company: companyId }) {
    const old = Store.data.goods.find((g) => g.id === id);
    const owner = window.Investment.company(companyId);
    open({
      title: old.client ? "Edit client payment" : "Edit products",
      subtitle: `${owner.name}. ${forWhom(owner)}`,
      submit: "Save investment",
      body: `
        ${field("date", "Date", old.date, { type: "date", required: true, wide: true })}
        ${amountField(old.amount || "")}
        ${goodsFields(old)}`,
      onRemove: { type: "goods", id },
      removeText: old.client ? `Delete the ${money(old.amount)} ${old.client} paid to ${owner.name} on bill ${old.billNo}?`
        : `Delete the products given to ${owner.name} on bill ${old.billNo}?`,
      live(form) {
        showWords(form);
        return liveGoods(form, companyId, id);
      },
      save: (form) => saveGoods(form, companyId, id, old, Boolean(old.client))
    });
  }

  // Money that came back from a company uses the same form as an investment, with a type to choose.
  const moneyBack = (data) => investment({ ...data, back: true });

  function investment({ id, company: companyId, back = false }) {
    const old = id ? Store.data.investments.find((i) => i.id === id) : null;
    const kind = (value, label, about) => `<label><input type="radio" name="kind" value="${value}" ${(old ? old.kind : "Returned") === value ? "checked" : ""}>
      <span><b>${label}</b>${about}</span></label>`;
    const recordId = id || Store.newId();
    const { linkTo } = window.Investment;
    const owner = window.Investment.company(companyId);
    const withGoods = !old && !back; // a saved entry stays money, products or a client's payment
    const isGoods = (f) => withGoods && (f.byGoods.checked || f.byClient.checked);

    open({
      title: back ? (old ? "Edit money back" : `Money back from ${owner.name}`) : old ? "Edit investment" : `Add investment in ${owner.name}`,
      subtitle: forWhom(owner),
      submit: back ? "Save money back" : "Save investment",
      body: `
        ${back ? `<fieldset class="choice wide"><legend>Type</legend>
          ${kind("Returned", "Money returned", "Some of the investment came back")}
          ${kind("Cashback", "Cashback", "Given after paying the full amount")}</fieldset>` : ""}
        ${field("date", "Date", old ? old.date : today(), { type: "date", required: true, wide: true })}
        ${amountField(old ? old.amount : "")}
        ${paidBy(old || undefined, back ? "Received by" : "Paid by", withGoods)}
        ${withGoods ? goodsFields() : ""}`,
      onRemove: old && { type: "investments", id },
      removeText: old && `Delete the ${money(old.amount)} ${back ? "that came back from" : "investment in"} ${owner.name} on ${date(old.date)}?`,
      setup(form) {
        if (!withGoods) return;
        // Products and a client's payment are entries of their own. Only cash and bank go together.
        const { byCash, byBank, byGoods, byClient } = form.elements;
        const clears = (box, others) => box.addEventListener("input", () => { if (box.checked) others.forEach((o) => { o.checked = false; }); });
        clears(byGoods, [byCash, byBank, byClient]);
        clears(byClient, [byCash, byBank, byGoods]);
        [byCash, byBank].forEach((box) => clears(box, [byGoods, byClient]));
      },
      live(form) {
        const f = form.elements;
        const total = readNumber(f.total.value);
        const split = liveSplit(form);
        showWords(form);
        if (withGoods) {
          $("[data-goods]", form).hidden = !isGoods(f);
          $("[data-products]", form).hidden = !f.byGoods.checked;
          $("[data-payer]", form).hidden = !f.byClient.checked;
        }
        if (isGoods(f)) return liveGoods(form, companyId);

        const net = Store.round(owner.net + (old ? Store.counted(old).amount : 0) - (total || 0));
        const after = back ? `<dl><div><dt>Invested</dt><dd>${money(owner.amount)}</dd></div>
          <div><dt>Net after this</dt><dd class="${net < 0 ? "bad" : ""}">${money(net)}</dd></div></dl>
          ${net < 0 ? `<ul class="warnings"><li>More money comes back than was invested. You can still save it.</li></ul>` : ""}` : "";
        return after + split;
      },
      save(form) {
        const f = form.elements;
        if (isGoods(f)) return saveGoods(form, companyId, recordId, null, f.byClient.checked);
        if (withGoods && !f.byCash.checked && !f.byBank.checked) throw new Problem("Choose cash, bank, product or client.", f.byCash);
        const day = text(form, "date", "Date");
        return {
          settled: true,
          records: { investments: [{
            id: recordId, companyId, date: day, kind: back ? f.kind.value : "Invested",
            ...readSplit(form),
            note: old ? old.note : "" // from before the note moved to the company
          }] }, go: linkTo(companyId)
        };
      }
    });
  }

  /* ---------- Extra payments ---------- */

  // Someone who gets extra payments. Without an id this adds a new name.
  function payee({ id } = {}) {
    const old = id ? window.Extra.payee(id) : null;
    const recordId = id || Store.newId();
    const value = old || { name: "", kind: "Other", phone: "", address: "" };
    const { saved, linkTo, KINDS } = window.Extra;
    const HINT = "Choose a saved company or client, or type any name";

    open({
      title: old ? "Edit name" : "New name",
      submit: "Save name",
      body: `${field("name", "Name", value.name, { list: "payee-list", required: true, wide: true, hint: HINT })}
        <fieldset class="choice three wide"><legend>Who is it?</legend>${Object.entries(KINDS).map(([kind, label]) =>
          `<label><input type="radio" name="kind" value="${kind}" ${kind === value.kind ? "checked" : ""}><span><b>${label}</b></span></label>`).join("")}</fieldset>
        <div class="pair wide" data-details>${field("phone", "Number", value.phone)}${field("address", "Address", value.address)}</div>
        ${old && old.payments.length ? `<p class="hint wide">To delete this name, delete its payments first.</p>` : ""}`,
      onRemove: old && !old.payments.length && { type: "payees", id, go: "#/extra-payments" },
      removeText: old && `Delete ${old.name} from Extra Payments?`,
      setup(form) {
        // A saved name ticks its own type.
        form.elements.name.addEventListener("input", () => {
          const { name, kind } = form.elements;
          if (saved(kind.value, name.value)) return;
          const found = ["Company", "Client"].find((k) => saved(k, name.value));
          if (found) kind.value = found;
        });
      },
      live(form) {
        const { name, kind } = form.elements;
        const known = saved(kind.value, name.value);
        $("[data-details]", form).hidden = Boolean(known);
        $("small", name.parentElement).textContent = !known ? HINT
          : [known.phone, known.address].filter(Boolean).join(" · ") || `No number or address saved. Add them in ${kind.value === "Client" ? "Clients" : "Company"}.`;
        return "";
      },
      save(form) {
        const typed = text(form, "name", "Name");
        const kind = form.elements.kind.value;
        const known = saved(kind, typed);
        const name = known ? known.name : typed;
        const twin = Store.data.payees.find((p) => p.id !== recordId && p.kind === kind && Store.key(p.name) === Store.key(name));
        if (twin) throw new Problem(`${twin.name} is already there. Open it to add a payment.`, form.elements.name);
        const detail = (k) => (known ? known[k] || "" : text(form, k));
        return {
          settled: true, go: linkTo(recordId),
          records: { payees: [{ id: recordId, name, kind, phone: detail("phone"), address: detail("address") }] }
        };
      }
    });
  }

  function extra({ id, payee: payeeId }) {
    const old = id ? Store.data.extras.find((p) => p.id === id) : null;
    const owner = window.Extra.payee(payeeId);
    const recordId = id || Store.newId();
    open({
      title: old ? "Edit payment" : `Add payment to ${owner.name}`,
      subtitle: old ? owner.name : "",
      submit: "Save payment",
      body: `
        ${field("date", "Date", old ? old.date : today(), { type: "date", required: true, wide: true })}
        ${amountField(old ? old.amount : "")}
        ${paidBy(old || undefined)}
        ${field("note", "Note", old ? old.note : "", { wide: true, hint: "For example, what the payment was for" })}`,
      onRemove: old && { type: "extras", id },
      removeText: old && `Delete the ${money(old.amount)} paid to ${owner.name} on ${date(old.date)}?`,
      live(form) {
        showWords(form);
        return liveSplit(form);
      },
      save: (form) => ({
        settled: true, go: window.Extra.linkTo(payeeId),
        records: { extras: [{ id: recordId, payeeId, date: text(form, "date", "Date"), ...readSplit(form), note: text(form, "note") }] }
      })
    });
  }

  /* ---------- Party Ledger ---------- */

  // A client in Party Ledger. Without an id this adds a new one.
  function party({ id } = {}) {
    const old = id ? window.Party.party(id) : null;
    const recordId = id || Store.newId();
    const HINT = "Choose a saved client or type a new one";
    open({
      title: old ? "Edit client" : "New client",
      subtitle: "Party Ledger",
      submit: "Save client",
      body: `${field("name", "Client name", old ? old.name : "", { list: "client-list", required: true, wide: true, hint: HINT })}
        <div class="pair wide" data-details>${field("phone", "Number", old ? old.phone : "")}${field("address", "Address", old ? old.address : "")}</div>
        ${old && old.entries.length ? `<p class="hint wide">To delete this client, delete its bills and payments first.</p>` : ""}`,
      onRemove: old && !old.entries.length && { type: "parties", id, go: "#/party-ledger" },
      removeText: old && `Delete ${old.name} from Party Ledger? The client stays in Clients.`,
      live(form) {
        const { name } = form.elements;
        const known = Store.clientByName(name.value);
        $("[data-details]", form).hidden = Boolean(known);
        $("small", name.parentElement).textContent = !known ? HINT
          : [known.phone, known.address].filter(Boolean).join(" · ") || "No number or address saved. Add them in Clients.";
        return "";
      },
      save(form) {
        const typed = text(form, "name", "Client name");
        const known = Store.clientByName(typed);
        const name = known ? known.name : typed;
        const twin = Store.data.parties.find((p) => p.id !== recordId && Store.key(p.name) === Store.key(name));
        if (twin) throw new Problem(`${twin.name} is already in Party Ledger. Open it to add a bill or payment.`, form.elements.name);
        const detail = (k) => (known ? known[k] || "" : text(form, k));
        return {
          settled: true, go: window.Party.linkTo(recordId),
          records: { parties: [{ id: recordId, name, phone: detail("phone"), address: detail("address"), opening: old ? old.opening : 0 }] }
        };
      }
    });
  }

  // What the client has to pay before and after the entry being typed.
  const dueFigure = (label, due) => `<div><dt>${label}</dt><dd class="${due < 0 ? "bad" : ""}">${window.Party.amountText(due)}</dd></div>`;
  const liveDue = (before, after) => `<dl>${dueFigure("Still to get before", before)}${dueFigure("Still to get after", after)}</dl>`;

  // "Still to get before" in both forms. The first entry of a client asks for it. After that it is filled in
  // from the entries before, and a note is needed when it is changed by hand.
  function beforePart(owner, old, recordId, bill) {
    const opens = !owner.entries.some((e) => !old || e.id !== old.id) || Boolean(old) && owner.entries[0].id === old.id;
    let change = old ? old.adjust : 0; // what was changed by hand earlier
    const isTyped = (form) => form.elements.before.dataset.typed !== undefined;
    const auto = (form) => window.Party.dueBefore(owner, { id: recordId, date: form.elements.date.value, bill });
    const now = (form) => (opens || isTyped(form) ? readNumber(form.elements.before.value) || 0 : Store.round(auto(form) + change));
    const isEdited = (form) => !opens && now(form) !== auto(form);
    return {
      now,
      fields: `<div class="wide">${field("before", opens ? "How much will you still get from this client from before?" : "Still to get before",
        opens && old ? old.before : "", { number: true, required: true, hint: " " })}</div>
        <div class="wide" data-reason>${field("reason", "Why is it changed?", old ? old.reason : "", { required: true })}</div>`,
      setup(form) {
        const input = form.elements.before;
        input.addEventListener("input", () => { input.dataset.typed = ""; });
        // Leaving it empty brings back the calculated amount.
        input.addEventListener("change", () => {
          if (opens || input.value.trim()) return;
          delete input.dataset.typed;
          change = 0;
        });
      },
      live(form) {
        const input = form.elements.before;
        if (!opens && !isTyped(form)) input.value = now(form);
        $("small", input.parentElement).textContent = opens ? "Before this first entry. Type 0 if there is nothing"
          : `${window.Party.amountText(auto(form))} from the entries before this one`;
        $("[data-reason]", form).hidden = !isEdited(form);
      },
      // Returns what to add to the entry, and the client when the starting amount is new.
      read(form) {
        const input = form.elements.before;
        if (opens && !input.value.trim()) throw new Problem("Enter how much you will still get from before. Type 0 if nothing.", input);
        if (opens || isTyped(form)) amount(input, "Still to get before");
        const edited = isEdited(form);
        const entry = { adjust: edited ? Store.round(now(form) - auto(form)) : 0, reason: edited ? text(form, "reason", "A note about the change") : "" };
        const parties = opens && now(form) !== owner.opening ? [{ ...Store.data.parties.find((p) => p.id === owner.id), opening: now(form) }] : [];
        return { entry, parties };
      }
    };
  }

  // A bill for products the client took. Only the bill no and its total are kept.
  function partyBill({ id, party: partyId }) {
    const owner = window.Party.party(partyId);
    const old = id ? owner.entries.find((e) => e.id === id) : null;
    const recordId = id || Store.newId();
    const before = beforePart(owner, old, recordId, 1);
    open({
      title: old ? "Edit bill" : `Add bill for ${owner.name}`,
      subtitle: old ? owner.name : "",
      submit: "Save bill",
      body: `${field("date", "Date the client took the products", old ? old.date : today(), { type: "date", required: true })}
        ${field("billNo", "Bill no", old ? old.billNo : "", { required: true })}
        ${before.fields}
        ${field("total", "Total amount of the bill", old ? old.bill : "", { number: true, required: true, wide: true, hint: WORDS })}`,
      onRemove: old && { type: "ledger", id },
      removeText: old && `Delete bill ${old.billNo} of ${money(old.bill)}?`,
      setup: before.setup,
      live(form) {
        showWords(form);
        before.live(form);
        const typed = Store.key(form.elements.billNo.value);
        const twin = typed && owner.entries.find((e) => e.id !== id && e.bill && Store.key(e.billNo) === typed);
        return `${liveDue(before.now(form), Store.round(before.now(form) + (readNumber(form.elements.total.value) || 0)))}
          ${twin ? `<ul class="warnings"><li>Bill ${esc(twin.billNo)} is already here for this client.</li></ul>` : ""}`;
      },
      save(form) {
        const day = text(form, "date", "Date");
        const billNo = text(form, "billNo", "Bill no");
        const { entry, parties } = before.read(form);
        const bill = readTotal(form);
        window.Party.show(day);
        return {
          settled: true, go: window.Party.linkTo(partyId),
          records: { parties, ledger: [{ ...NOT_PAID, id: recordId, partyId, date: day, billNo, bill, amount: 0, words: inWords(bill), note: "", ...entry }] }
        };
      }
    });
  }

  // An amount the client no longer has to pay. No money moves.
  function partyLess({ id, party: partyId }) {
    const owner = window.Party.party(partyId);
    const old = id ? owner.entries.find((e) => e.id === id) : null;
    const recordId = id || Store.newId();
    const before = beforePart(owner, old, recordId, 0);
    const after = (form) => Store.round(before.now(form) - (readNumber(form.elements.total.value) || 0));
    open({
      title: old ? "Edit less amount" : `Less amount for ${owner.name}`,
      subtitle: old ? owner.name : "You will not get this amount from the client",
      submit: "Save less amount",
      body: `${field("date", "Date", old ? old.date : today(), { type: "date", required: true, wide: true })}
        ${before.fields}
        ${field("total", "How much less", old ? old.less : "", { number: true, required: true, wide: true, hint: WORDS })}
        ${field("note", "Note", old ? old.note : "", { wide: true })}`,
      setup: before.setup,
      onRemove: old && { type: "ledger", id },
      removeText: old && `Delete the less amount of ${money(old.less)} on ${date(old.date)}? You will then get it from the client again.`,
      live(form) {
        showWords(form);
        before.live(form);
        return liveDue(before.now(form), after(form));
      },
      save(form) {
        const day = text(form, "date", "Date");
        const { entry, parties } = before.read(form);
        const less = readTotal(form);
        if (after(form) < 0) throw new Problem("This is more than you will still get from the client.", form.elements.total);
        window.Party.show(day);
        return {
          settled: true, go: window.Party.linkTo(partyId),
          records: { parties, ledger: [{ ...NOT_PAID, id: recordId, partyId, date: day, billNo: "", bill: 0, less, amount: 0, words: inWords(less), note: text(form, "note"), ...entry }] }
        };
      }
    });
  }

  // Money from the client, by cash, bank or both.
  function partyPayment({ id, party: partyId }) {
    const owner = window.Party.party(partyId);
    const old = id ? owner.entries.find((e) => e.id === id) : null;
    const recordId = id || Store.newId();
    const before = beforePart(owner, old, recordId, 0);
    open({
      title: old ? "Edit payment" : `Receive payment from ${owner.name}`,
      subtitle: old ? owner.name : "",
      submit: "Save payment",
      body: `${field("date", "Date", old ? old.date : today(), { type: "date", required: true, wide: true })}
        ${before.fields}
        ${amountField(old ? old.amount : "")}
        ${paidBy(old || undefined)}
        ${field("note", "Note", old ? old.note : "", { wide: true })}`,
      setup: before.setup,
      onRemove: old && { type: "ledger", id },
      removeText: old && `Delete the payment of ${money(old.amount)} on ${date(old.date)}?`,
      live(form) {
        showWords(form);
        before.live(form);
        const split = liveSplit(form);
        const f = form.elements;
        const waits = f.byBank.checked && f.chequeNo.value.trim() && f.chequePassed.value !== "Yes";
        const now = !waits ? readNumber(f.total.value) || 0 : both(form) ? readNumber(f.cash.value) || 0 : 0;
        return split + liveDue(before.now(form), Store.round(before.now(form) - now));
      },
      save(form) {
        const day = text(form, "date", "Date");
        const { entry, parties } = before.read(form);
        const paid = readSplit(form);
        window.Party.show(day);
        return {
          settled: true, go: window.Party.linkTo(partyId),
          records: { parties, ledger: [{ id: recordId, partyId, date: day, billNo: "", bill: 0, ...paid, note: text(form, "note"), ...entry }] }
        };
      }
    });
  }

  /* ---------- Stock ---------- */

  // One line of a stock entry: how many, and on which chalan.
  const move = (kind, product, item = {}) => `<div class="move" data-kind="${kind}" role="group" aria-label="${kind}">
      <label><span>Quantity</span><input class="m-quantity" inputmode="decimal" autocomplete="off" value="${esc(item.quantity || "")}"></label>
      <label data-unit><span>Unit</span><select class="m-unit">${["Pieces", "Cartons"].map((u) =>
        `<option ${item.unit === u ? "selected" : ""}>${u}</option>`).join("")}</select></label>
      <label><span>Chalan no</span><input class="m-chalan" autocomplete="off" value="${esc(item.chalanNo || "")}"></label>
      <button type="button" class="icon-btn" data-move="remove" aria-label="Remove this line">×</button>
      <label class="l-carton" hidden><span>Pieces in one carton</span>
        <input class="m-per" inputmode="decimal" autocomplete="off" value="${esc(item.perCarton || product.perCarton || "")}">
        <output></output></label>
    </div>`;

  const moves = (kind, legend, product, items) => {
    const own = items.filter((i) => i.kind === kind);
    return `<fieldset class="moves wide"><legend>${legend}</legend>
      <div data-moves="${kind}">${(own.length ? own : [{}]).map((i) => move(kind, product, i)).join("")}</div>
      <button type="button" class="btn small" data-move="${kind}">Add another chalan</button></fieldset>`;
  };

  // The lines as typed so far.
  const draftMoves = (form, sets) => $$(".move", form).map((row) => {
    const unit = sets ? "Sets" : $(".m-unit", row).value;
    return {
      row, kind: row.dataset.kind, unit, chalanNo: $(".m-chalan", row).value.trim(),
      quantity: readNumber($(".m-quantity", row).value) || 0, perCarton: unit === "Cartons" ? readNumber($(".m-per", row).value) || 0 : 0
    };
  });

  function readMoves(form, sets) {
    return draftMoves(form, sets).filter(({ row, chalanNo }) => chalanNo || $(".m-quantity", row).value.trim()).map(({ row, kind, unit, chalanNo }) => {
      const quantity = amount($(".m-quantity", row), "Quantity");
      if (quantity <= 0) throw new Problem(`Enter how many were ${kind.toLowerCase()}.`, $(".m-quantity", row));
      if (!chalanNo) throw new Problem(`Enter the chalan no for what was ${kind.toLowerCase()}.`, $(".m-chalan", row));
      const perCarton = unit === "Cartons" ? amount($(".m-per", row), "Pieces in one carton") : 0;
      if (unit === "Cartons" && perCarton <= 0) throw new Problem("Enter how many pieces are in one carton.", $(".m-per", row));
      return { kind, quantity, unit, perCarton, chalanNo };
    });
  }

  // One day of one product. A new entry on a day that already has one is added to it.
  function stock({ id, product: productId }) {
    const { one, before, sumOf, count, linkTo, show } = window.Stock;
    const product = one(productId);
    const old = id ? product.days.find((d) => d.id === id) : null;
    const recordId = id || Store.newId();
    const others = product.days.filter((d) => d.id !== id);
    const sameDay = (form) => others.find((d) => d.date === form.elements.date.value);
    const earlier = (form) => before(productId, form.elements.date.value, id);
    const counted = (form) => (form.elements.counted ? form.elements.counted.value : product.unit);
    const isTyped = (form) => form.elements.before.dataset.typed !== undefined && form.elements.before.value.trim() !== "";
    // Changed by hand, so a note is needed.
    const isEdited = (form) => { const e = earlier(form); return Boolean(e) && isTyped(form) && readNumber(form.elements.before.value) !== e.amount; };

    open({
      title: old ? "Edit stock entry" : "Add stock entry",
      subtitle: product.label,
      submit: "Save entry",
      body: `
        ${field("date", "Date", old ? old.date : today(), { type: "date", required: true, wide: true })}
        ${others.length ? "" : `<fieldset class="choice wide"><legend>Count this product in</legend>
          ${["Pieces", "Sets"].map((u) => `<label><input type="radio" name="counted" value="${u}" ${u === product.unit ? "checked" : ""}><span><b>${u}</b></span></label>`).join("")}</fieldset>`}
        <div class="wide" data-before>${field("before", "Stock before", old && old.how !== "Auto" ? old.before : "", { number: true, required: true, hint: " " })}</div>
        <div class="wide" data-reason>${field("reason", "Why is it changed?", old ? old.reason : "", { required: true })}</div>
        ${moves("Added", "Added", product, old ? old.items : [])}
        ${moves("Sold", "Sold", product, old ? old.items : [])}`,
      onRemove: old && { type: "stock", id, go: linkTo(productId) },
      removeText: old && `Delete the stock entry of ${date(old.date)} for ${product.label}? The days after it are counted again.`,
      setup(form, refresh) {
        const input = form.elements.before;
        if (old && old.how !== "Auto") input.dataset.typed = "";
        input.addEventListener("input", () => { input.dataset.typed = ""; });
        // Leaving it empty brings back the calculated number.
        input.addEventListener("change", () => { if (!input.value.trim()) delete input.dataset.typed; });
        form.addEventListener("click", (event) => {
          const target = event.target.closest("[data-move]");
          if (!target) return;
          const act = target.dataset.move;
          if (act === "remove") {
            const row = target.closest(".move");
            if (row.parentElement.children.length > 1) row.remove();
            else row.outerHTML = move(row.dataset.kind, product);
          } else {
            const box = $(`[data-moves="${act}"]`, form);
            box.insertAdjacentHTML("beforeend", move(act, product));
            $(".m-quantity", box.lastElementChild).focus();
          }
          dirty = true;
          refresh();
        });
      },
      live(form) {
        const input = form.elements.before;
        const unit = counted(form);
        const from = earlier(form);
        const there = old ? null : sameDay(form);
        if (input.dataset.typed === undefined) input.value = from ? from.amount : "";
        $("small", input.parentElement).textContent = from ? `${count(from.amount, unit)} left on ${date(from.date)}` : "How many you had before anything was added or sold on this day";
        $("[data-before]", form).hidden = Boolean(there);
        $("[data-reason]", form).hidden = Boolean(there) || !isEdited(form);

        const items = draftMoves(form, unit === "Sets");
        items.forEach(({ row, quantity, perCarton }) => {
          const carton = unit !== "Sets" && $(".m-unit", row).value === "Cartons";
          $("[data-unit]", row).hidden = unit === "Sets";
          $(".l-carton", row).hidden = !carton;
          $("output", row).textContent = quantity && perCarton ? `= ${num(Store.round(quantity * perCarton))} pieces` : "";
        });
        const start = there ? there.closing : readNumber(input.value) || (from && !isTyped(form) ? from.amount : 0);
        const [added, sold] = ["Added", "Sold"].map((kind) => sumOf(items, kind));
        const left = Store.round(start + added - sold);
        const used = items.filter((i) => i.chalanNo && others.some((d) => d.items.some((o) => o.kind === i.kind && Store.key(o.chalanNo) === Store.key(i.chalanNo))));
        const warnings = [
          there && `${date(there.date)} already has an entry. This is added to it.`,
          ...used.map((i) => `Chalan ${i.chalanNo} is already entered as ${i.kind.toLowerCase()} for this product.`),
          left < 0 && "More is sold than there was in stock. You can still save it."
        ].filter(Boolean);
        return `<dl><div><dt>${there ? "In stock so far" : "Before"}</dt><dd>${num(start)}</dd></div><div><dt>Added</dt><dd>${num(added)}</dd></div>
          <div><dt>Sold</dt><dd>${num(sold)}</dd></div>
          <div><dt>In stock after this</dt><dd class="${left < 0 ? "bad" : ""}">${count(left, unit)}</dd></div></dl>
          ${warnings.length ? `<ul class="warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}`;
      },
      save(form) {
        const day = text(form, "date", "Date");
        const unit = counted(form);
        const there = sameDay(form);
        const input = form.elements.before;
        if (there && old) throw new Problem(`${date(day)} already has an entry. Edit that one instead.`, form.elements.date);
        const from = earlier(form);
        const typed = there || (from && !isTyped(form)) ? 0 : amount(input, "Stock before");
        if (!there && !from && !input.value.trim()) throw new Problem("Enter how many you had before. Type 0 if there were none.", input);
        const edited = !there && isEdited(form);
        const reason = edited ? text(form, "reason", "A note about the change") : "";
        const items = readMoves(form, unit === "Sets");
        const how = !from ? "Start" : edited ? "Edited" : "Auto";
        if (!items.length && (there || how === "Auto")) throw new Problem("Enter what was added or sold.", $(".m-quantity", form));
        const plain = ({ id: entry, before: was, how: type, reason: why, counted: c }) => ({ id: entry, productId, date: day, before: was, how: type, reason: why, counted: c });
        const record = there ? { ...plain(there), items: [...there.items, ...items] }
          : { id: recordId, productId, date: day, before: how === "Auto" ? from.amount : typed, how, reason, counted: unit, items };
        // The first carton size typed for a product is kept in the catalog.
        const size = (items.find((i) => i.perCarton) || {}).perCarton;
        const catalog = size && !product.perCarton ? [{ ...Store.product(productId), perCarton: size }] : [];
        show(day);
        return { own: { stock: [record] }, records: { stock: [record], catalog }, go: linkTo(productId) };
      }
    });
  }

  window.Forms = { party, partyBill, partyLess, partyPayment, stock, payee, extra, company, closeCompany, reopenCompany, investment, moneyBack, goods, advance, payment, chalan, bill, openBill, settle, undoSettle, charge, client, product, firm };
})();
