// Screens: sign in, Home (see home.js), Due delivery (the list and one client's account), Bills, Clients and Catalog.
(function () {
  "use strict";

  const { $, esc, num, money, date, today, plural, quantity, itemQuantity, quantityCell, paidWith, button, toast } = window.UI;
  const Store = window.Store;
  const view = $("#view");

  const list = { kind: "advance", filter: "due", bills: "open" };
  const search = { "due-delivery": "", bills: "", stock: "", investment: "", "extra-payments": "", "party-ledger": "", cheques: "", company: "", clients: "", catalog: "" };
  let state = "loading"; // loading, ready or failed
  let failure = "";
  let updating = false; // a newer copy is on its way
  let copyFrom = 0; // when the shown copy was made, if it is not the newest

  // A deal is complete only after it is settled. Until then it waits in Complete pending.
  const FILTERS = {
    due: ["To deliver", (a) => !a.settled && a.open],
    rates: ["Rate not set", (a) => !a.settled && a.unrated > 0],
    pay: ["Still to get", (a) => !a.settled && a.toPay > 0],
    over: ["Over bill", (a) => !a.settled && a.piecesOver > 0],
    cheques: ["Cheque not passed", (a) => a.cheques > 0],
    pending: ["Complete pending", (a) => !a.settled && !a.open && !a.cheques],
    done: ["Complete", (a) => Boolean(a.settled)],
    all: ["All", () => true]
  };
  // These are only shown when something is in them.
  const OCCASIONAL = ["rates", "over", "cheques"];

  // A completed deal can be read but not changed, so its buttons are left out.
  const buttonsFor = (account) => (account.settled ? () => "" : button);

  /* ---------- The delivery bar: each chalan takes its share of the advance or the bill ---------- */

  function deliveryBar(account) {
    const { bill } = account;

    const whole = bill ? account.pieces : account.paid;
    const taken = bill ? account.piecesDone : account.delivered;
    const scale = Math.max(whole, taken);
    if (!scale) return "";
    let used = 0;
    const parts = account.chalans.map((c) => {
      const value = bill ? Store.piecesOf(c) : Store.amountOf(c);
      const inside = Math.max(0, Math.min(value, whole - used));
      used += value;
      const tip = esc(`Chalan ${c.chalanNo}, ${date(c.date)}: ${bill ? quantity(Store.tally(c.items)) : money(value)}`);
      const part = (amount, style) => amount > 0
        ? `<i class="${style}" style="width:${(amount / scale) * 100}%" title="${tip}"></i>` : "";
      return part(inside, "") + part(value - inside, "beyond");
    }).join("");
    const label = bill ? `${quantity(account.count.done, account.count.ordered)} delivered from a bill of ${quantity(account.count.ordered)}`
      : `${money(taken)} delivered from an advance of ${money(whole)}`;
    return `<div class="advance-bar" role="img" aria-label="${esc(label)}">${parts}</div>`;
  }

  /* ---------- List ---------- */

  const KINDS = { advance: "Open advance", bill: "Bills" };

  // Each row is one deal: a client's open advance, one bill, or a completed deal.
  const deals = (kind) => Store.clients.flatMap((client) => [...client.accounts, ...client.closed]
    .filter((a) => a.entries.length && Boolean(a.bill) === (kind === "bill")).map((a) => ({ ...a, client })));

  // Shown for a deal on the client's page and in the list.
  function dealMarks(a) {
    const marks = [];
    if (a.settled) marks.push(["done", "Complete"]);
    else if (a.unrated && a.balance <= 0) marks.push(["part", "Rate not set"]);
    else if (a.open) marks.push(["due", "To deliver"]);
    else if (a.entries.length && !a.cheques) marks.push(["part", "Complete pending"]);
    if (a.cheques) marks.push(["part", "Cheque not passed"]);
    if (!a.settled && a.over) marks.push(["over", "Still to get"]);
    if (!a.settled && a.piecesOver) marks.push(["over", "Over bill"]);
    return marks.map(([style, text]) => `<span class="status ${style}">${text}</span>`).join(" ");
  }

  function listRows() {
    const words = Store.key(search["due-delivery"]);
    const onBill = list.kind === "bill";
    const all = deals(list.kind);
    const found = all.filter(FILTERS[list.filter][1]).filter((a) => !words || [
      a.client.name, a.client.person, a.client.phone, a.client.address, a.bill ? a.bill.billNo : "",
      a.settled ? a.settled.billNo : "", ...a.bills.map((b) => b.billNo), ...a.chalans.map((x) => x.chalanNo)
    ].some((value) => Store.key(value).includes(words)));

    if (!found.length) {
      const message = !all.length
        ? `${onBill ? "No bills with fixed products" : "No open advances"} yet. Use New advance to add one.`
        : words ? "No client, phone, bill or chalan matches your search in this list."
          : list.filter === "pending" ? "Nothing is waiting to be completed." : "Nothing in this list.";
      return `<p class="empty">${message}</p>`;
    }
    const newest = (a) => (a.settled ? a.settled.date : "");
    found.sort((a, b) => Boolean(a.settled) - Boolean(b.settled) || newest(b).localeCompare(newest(a)) || b.due - a.due || b.piecesLeft - a.piecesLeft);
    return `<table class="clients">
      <thead><tr><th>Client</th><th>Last delivery</th><th class="n">${onBill ? "Ordered" : "Advance"}</th><th class="n">Delivered</th>
        <th class="n">Still to deliver</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((a) => {
        const { client: c, settled: s, count } = a;
        const last = a.chalans[a.chalans.length - 1];
        const about = onBill ? `Bill ${a.bill.billNo} · ${date(a.bill.date)}`
          : a.bills.length ? `Bill ${a.bills.map((b) => b.billNo).join(", ")}` : "";
        const left = s ? (WAYS[s.way] ? `<small>${WAYS[s.way]}</small>${money(s.amount)}` : "–")
          : onBill ? quantity(count.left, count.ordered) : money(a.due);
        const action = s ? "" : a.open || a.cheques ? button("Add chalan", "chalan", { client: c.id, bill: a.id }, "small") : settling(a, c.id).action;
        return `<tr>
          <td class="who"><a href="#/due-delivery/${esc(c.id)}">${esc(c.name)}</a>
            ${about ? `<small>${esc(about)}</small>` : ""}
            <div class="marks">${dealMarks(a)}${s ? ` <small>${date(s.date)}</small>` : ""}</div></td>
          <td class="last" data-label="Last delivery">${last ? date(last.date) : "–"}</td>
          <td class="n" data-label="${onBill ? "Ordered" : "Advance"}">${onBill ? quantity(count.ordered) : money(a.paid)}</td>
          <td class="n" data-label="Delivered">${onBill ? quantity(count.done, count.ordered) : money(a.delivered)}</td>
          <td class="n key">${left}
            ${s ? "" : a.items.filter((i) => i.left > 0).map((i) =>
              `<small class="left-item">${esc(i.product)} <span>${itemQuantity(i, i.left)}</span></small>`).join("")}
            ${!s && a.unrated ? `<small class="wait">${plural(a.unrated, "chalan")} without rate</small>` : ""}
            ${a.cheques ? `<small class="wait">${money(a.cheques)} in cheques not passed</small>` : ""}
            ${!s && a.toPay ? `<small class="bad">${money(a.toPay)} still to get</small>` : ""}
            ${!s && a.piecesOver ? `<small class="bad">${quantity(count.over)} over bill</small>` : ""}</td>
          <td class="act">${action}</td>
        </tr>`;
      }).join("")}</tbody></table>`;
  }

  function listView() {
    const total = (pick) => Store.sum(Store.clients, pick);
    const waiting = Store.clients.filter((c) => c.open).length;
    const toPay = total((c) => c.toPay);
    const onBills = Store.addCounts(Store.clients.map((c) => c.count));
    const unrated = total((c) => c.unrated);
    return `
      <div class="title-row">
        <div><h1>Due delivery</h1>
          <p>${waiting ? `${plural(waiting, "client")} waiting for goods` : "Nothing is waiting to be delivered"}</p></div>
        <div class="actions">${button("Add chalan", "chalan")}${button("New advance", "advance", {}, "primary")}</div>
      </div>
      <dl class="figures">
        <div class="lead"><dt>Open advance left</dt><dd>${money(total((c) => c.due))}</dd></div>
        <div><dt>Left on bills</dt><dd>${quantity(onBills.left, onBills.ordered)}</dd></div>
        <div><dt>Chalans without a rate</dt><dd class="${unrated ? "wait" : ""}">${num(unrated)}</dd></div>
        <div><dt>Still to get from clients</dt><dd class="${toPay ? "bad" : ""}">${money(toPay)}</dd></div>
      </dl>
      <div class="tabs kinds" role="group" aria-label="Kind">${Object.entries(KINDS).map(([id, label]) =>
        `<button type="button" data-kind="${id}" aria-pressed="${id === list.kind}">${label} <span>${deals(id).filter((a) => !a.settled).length}</span></button>`).join("")}</div>
      <section class="panel">
        <div class="toolbar">
          <div class="tabs" role="group" aria-label="Show">${Object.entries(FILTERS).filter(([id, [, test]]) =>
            !OCCASIONAL.includes(id) || id === list.filter || deals(list.kind).some(test)).map(([id, [label, test]]) =>
            `<button type="button" data-filter="${id}" aria-pressed="${id === list.filter}">${label}
              <span>${deals(list.kind).filter(test).length}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search client, phone, bill or chalan"
            placeholder="Search client, phone, bill or chalan" value="${esc(search["due-delivery"])}">
        </div>
        <div id="rows">${listRows()}</div>
      </section>`;
  }

  /* ---------- Company, Clients and Catalog sections ---------- */

  const matches = (section, values) => {
    const words = Store.key(search[section]);
    return !words || values.some((v) => Store.key(v).includes(words));
  };

  function clientRows() {
    const all = Store.clients.filter((c) => c.listed === "Yes");
    const found = all.filter((c) => matches("clients", [c.name, c.person, c.phone, c.address]));
    if (!found.length) return `<p class="empty">${all.length ? "No client matches your search." : "No clients saved yet. Add one with New client."}</p>`;
    return `<table class="directory">
      <thead><tr><th>Company name</th><th>Contact name</th><th>Number</th><th>Address</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((c) => `<tr>
        <td class="who">${c.entries ? `<a href="#/due-delivery/${esc(c.id)}">${esc(c.name)}</a>` : `<b>${esc(c.name)}</b>`}</td>
        <td data-label="Contact">${esc(c.person) || "–"}</td><td data-label="Number">${esc(c.phone) || "–"}</td>
        <td data-label="Address">${esc(c.address) || "–"}</td>
        <td class="act">${button("New advance", "advance", { client: c.id }, "small")}
          ${button("Edit", "client", { client: c.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  function firmRows() {
    const all = Store.data.firms;
    const found = all.filter((f) => matches("company", [f.name, f.owner, f.phone, f.address, f.note]));
    if (!found.length) return `<p class="empty">${all.length ? "No company matches your search." : "No companies saved yet. Add one with New company."}</p>`;
    // The years and contracts of a company in Investment, the newest first.
    const years = (f) => Store.data.companies.filter((c) => Store.key(c.name) === Store.key(f.name))
      .sort((a, b) => b.year.localeCompare(a.year) || a.contract.localeCompare(b.contract, undefined, { numeric: true }))
      .map((c) => `<a href="${window.Investment.linkTo(c.id)}">${esc(c.year)}${c.contract ? ` (${esc(c.contract)})` : ""}</a>`).join(", ");
    return `<table class="directory">
      <thead><tr><th>Company name</th><th>Owner name</th><th>Number</th><th>Address</th><th>Investment</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((f) => `<tr>
        <td class="who"><b>${esc(f.name)}</b>${f.note ? `<small>${esc(f.note)}</small>` : ""}</td>
        <td data-label="Owner">${esc(f.owner) || "–"}</td><td data-label="Number">${esc(f.phone) || "–"}</td>
        <td data-label="Address">${esc(f.address) || "–"}</td><td data-label="Investment">${years(f) || "–"}</td>
        <td class="act">${button("Edit", "firm", { id: f.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  function catalogRows() {
    const all = Store.data.catalog;
    const found = all.filter((p) => matches("catalog", [Store.label(p)]));
    if (!found.length) return `<p class="empty">${all.length ? "No product matches your search." : "No products saved yet. Add one with New product."}</p>`;
    return `<table class="directory">
      <thead><tr><th>Product name</th><th>Size</th><th>Pieces in one carton</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((p) => `<tr><td class="who"><b>${esc(p.name)}</b></td>
        <td data-label="Size">${esc(p.size) || "–"}</td>
        <td data-label="Pieces in one carton">${p.perCarton ? num(p.perCarton) : "–"}</td>
        <td class="act">${button("Edit", "product", { id: p.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  /* ---------- Bills section ---------- */

  const STATES = { paid: ["done", "Paid"], part: ["part", "Part paid"], unpaid: ["over", "Not paid"], unset: ["done", "No amount"] };
  const stateMark = (state) => `<span class="status ${STATES[state][0]}">${STATES[state][1]}</span>`;
  const BILL_FILTERS = {
    open: ["Still to get", (b) => b.toPay > 0],
    paid: ["Paid", (b) => b.state === "paid"],
    all: ["All bills", () => true]
  };

  const invoiceLink = (b, style = "btn small") => `<a class="${style}" href="#/bills/${esc(b.id)}">Invoice</a>`;

  // For the bills on a client's own page.
  const billActions = (b, clientId) => `
    ${invoiceLink(b)}
    ${b.toPay ? button("Receive payment", "payment", { client: clientId, bill: b.accountId || "", amount: b.toPay }, "small") : ""}
    ${button("Edit", b.kind === Store.OPEN_BILL ? "openBill" : "bill", { client: clientId, id: b.id }, "small")}`;

  function billRows() {
    const all = Store.allBills();
    const found = all.filter(BILL_FILTERS[list.bills][1]).filter((b) => matches("bills", [b.billNo, b.client.name]));
    if (!found.length) {
      return `<p class="empty">${!all.length ? "No bills yet. Open a client and press Write bill, or use New advance against a bill."
        : search.bills ? "No bill matches your search in this list." : "No bills in this list."}</p>`;
    }
    return `<table class="directory bills">
      <thead><tr><th>Bill no</th><th>Client</th><th>Bill date</th><th class="n">Bill amount</th><th class="n">Received</th>
        <th class="n">Still to get</th><th>Status</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.sort((a, b) => b.date.localeCompare(a.date)).map((b) => `<tr>
        <td class="who"><a href="#/bills/${esc(b.id)}">${esc(b.billNo)}</a></td>
        <td data-label="Client"><a href="#/due-delivery/${esc(b.client.id)}">${esc(b.client.name)}</a></td>
        <td data-label="Bill date">${date(b.date)}</td>
        <td class="n" data-label="Bill amount">${b.noAmount ? "–" : money(b.grand)}</td>
        <td class="n" data-label="Received">${money(Store.round(b.paid + b.adjusted))}</td>
        <td class="n key ${b.toPay ? "bad" : ""}" data-label="Still to get">${b.noAmount && !b.toPay ? "–" : money(b.toPay)}</td>
        <td>${stateMark(b.state)}</td>
        <td class="act">${receive(b)} ${invoiceLink(b)}</td></tr>`).join("")}</tbody></table>`;
  }

  // Money for the products goes to the client's account. Charges are ticked as paid on the invoice.
  const receive = (b, style = "small") => (b.productsToPay && !b.settled
    ? button("Receive payment", "payment", { client: b.client.id, bill: b.accountId, amount: b.productsToPay }, style) : "");

  function invoiceView(b) {
    const { client } = b;
    const { SHOP_ADDRESS = "", SHOP_PHONE = "" } = window.VANU_CONFIG;
    const small = (text) => (text ? `<p>${esc(text)}</p>` : "");
    const row = (label, value, style = "") => `<div class="${style}"><dt>${label}</dt><dd>${value}</dd></div>`;
    const open = b.kind === Store.OPEN_BILL;
    const products = open
      ? `<table class="invoice-lines"><thead><tr><th>Chalan no</th><th>Product</th><th class="n">Quantity</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead>
        <tbody>${b.chalans.flatMap((c) => c.items.map((item, i) => `<tr>
          <td>${i ? "" : `${esc(c.chalanNo)}<small>${date(c.date)}</small>`}</td><td>${esc(item.product)}</td>
          <td class="n">${quantityCell(item)}</td><td class="n">${item.rate ? money(item.rate) : '<span class="wait">Not set</span>'}</td>
          <td class="n">${item.rate ? money(Store.round(item.pieces * item.rate)) : "–"}</td></tr>`)).join("")}</tbody></table>`
      : `<table class="invoice-lines"><thead><tr><th>Product</th><th class="n">Quantity</th></tr></thead>
        <tbody>${b.items.map((i) => `<tr><td>${esc(i.product)}</td><td class="n">${quantityCell(i)}</td></tr>`).join("")}</tbody></table>`;
    // Charges can also be covered by a leftover that was settled in this bill.
    const unpaidCharges = Store.sum(b.charges.filter((c) => c.paid !== "Yes"), (c) => c.amount);
    const chargeState = (c) => (c.paid === "Yes" || b.adjusted >= unpaidCharges ? "paid" : b.adjusted ? "part" : "unpaid");
    const add = button("Add charge", "charge", { client: client.id, bill: b.id }, "small");
    const charges = b.charges.length
      ? `<table class="invoice-lines charges"><thead class="sr"><tr><th>Charge</th><th>Paid</th><th>Amount</th><th>Action</th></tr></thead>
        <tbody>${b.charges.map((c) => `<tr><td>${esc(c.name)}</td><td>${stateMark(chargeState(c))}</td>
          <td class="n">${money(c.amount)}</td>
          <td class="act">${button("Edit", "charge", { client: client.id, bill: b.id, id: c.id }, "link")}</td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">No extra charges. Add one for delivery or any other cost.</p>`;
    return `
      <a class="back" href="#/bills">All bills</a>
      <div class="title-row no-print"><div><h1>Bill ${esc(b.billNo)}</h1>
          <p>To change its products, open <a href="#/due-delivery/${esc(client.id)}">${esc(client.name)}</a> in Due delivery</p></div>
        <div class="actions">${receive(b, "")}${button("Print invoice", "print", {}, "primary")}</div></div>
      <article class="panel invoice">
        <header>
          <div><h2>Vanu Electric</h2>${small(SHOP_ADDRESS)}${small(SHOP_PHONE)}</div>
          <div class="invoice-no"><h2>Invoice</h2><p>Bill no <b>${esc(b.billNo)}</b></p><p>${date(b.date)}</p></div>
        </header>
        <div class="invoice-to"><p>Bill to</p><b>${esc(client.name)}</b>${small(client.person)}${small(client.phone)}${small(client.address)}</div>
        ${sectionHead("Products")}
        <div class="scroll" tabindex="0" role="region" aria-label="Products">${products}</div>
        <div class="${b.charges.length ? "" : "no-print"}">${sectionHead("Extra charges", add)}${charges}</div>
        <div class="invoice-end">
          <div>${b.note ? `<p>${esc(b.note)}</p>` : ""}<p>${stateMark(b.state)}</p></div>
          <dl>
            ${row("Products", b.noAmount ? '<span class="wait">Not set</span>' : money(b.total))}
            ${b.extra ? row("Extra charges", money(b.extra)) : ""}
            ${row("Total", b.noAmount ? "–" : money(b.grand), "sum")}
            ${row("Paid", money(b.paid))}
            ${b.adjusted ? row("Settled from advance", money(b.adjusted)) : ""}
            ${row("Still to pay", b.noAmount && !b.toPay ? "–" : money(b.toPay), `sum ${b.toPay ? "bad" : ""}`)}
          </dl>
        </div>
      </article>`;
  }

  function billsView() {
    const all = Store.allBills();
    const unpaid = all.filter(BILL_FILTERS.open[1]);
    return `<div class="title-row"><div><h1>Bills</h1>
        <p>${unpaid.length ? `${money(Store.sum(unpaid, (b) => b.toPay))} still to get on ${plural(unpaid.length, "bill")}` : "Nothing is left to get on any bill"}</p></div></div>
      <section class="panel">
        <div class="toolbar">
          <div class="tabs" role="group" aria-label="Show">${Object.entries(BILL_FILTERS).map(([id, [label, test]]) =>
            `<button type="button" data-bills="${id}" aria-pressed="${id === list.bills}">${label}
              <span>${all.filter(test).length}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search bill no or client" placeholder="Search bill no or client"
            value="${esc(search.bills)}">
        </div>
        <div id="rows">${billRows()}</div>
      </section>`;
  }

  // The bills written for one client's open advance.
  function openBills(account) {
    const button = buttonsFor(account);
    const ready = account.unbilled.filter((c) => !Store.unratedOf(c));
    const head = sectionHead("Bills", ready.length ? button("Write bill", "openBill", {}, "small") : "");
    const reached = !account.settled && ready.length && account.balance <= 0
      ? `<p class="callout">The advance is used up. You can write the bill now.</p>` : "";
    if (!account.bills.length && account.settled) return "";
    if (!account.bills.length) {
      return `${head}${reached || `<p class="empty">No bill written yet. Write one when the advance is used up, or any time before.</p>`}`;
    }
    return `${head}${reached}<div class="scroll" tabindex="0" role="region" aria-label="Bills"><table class="written">
      <thead><tr><th>Bill no</th><th>Bill date</th><th>Chalans</th><th class="n">Bill amount</th><th class="n">Received</th>
        <th class="n">Still to get</th><th>Status</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${account.bills.map((b) => `<tr><td><b>${esc(b.billNo)}</b></td><td>${date(b.date)}</td>
        <td class="details">${esc(b.chalans.map((c) => c.chalanNo).join(", ")) || "–"}${b.note ? `<small>${esc(b.note)}</small>` : ""}
          ${b.unrated ? `<small class="wait">Rate not set on ${plural(b.unrated, "chalan")}</small>` : ""}</td>
        <td class="n">${money(b.total)}</td><td class="n">${money(b.paid)}</td>
        <td class="n key ${b.toPay ? "bad" : ""}">${money(b.toPay)}</td><td>${stateMark(b.state)}</td>
        <td class="act">${account.settled ? invoiceLink(b) : billActions(b, b.clientId)}</td></tr>`).join("")}</tbody></table></div>`;
  }

  const directoryView = (section, title, summary, action, placeholder, rows) => `
    <div class="title-row"><div><h1>${title}</h1><p>${summary}</p></div><div class="actions">${action}</div></div>
    <section class="panel">
      <div class="toolbar"><input type="search" id="search" aria-label="${placeholder}" placeholder="${placeholder}"
        value="${esc(search[section])}"></div>
      <div id="rows">${rows}</div>
    </section>`;

  const clientsView = () => directoryView("clients", "Clients",
    plural(Store.clients.filter((c) => c.listed === "Yes").length, "saved client"),
    button("New client", "client", {}, "primary"), "Search name, number or address", clientRows());

  const firmsView = () => directoryView("company", "Company",
    `${num(Store.data.firms.length)} saved ${Store.data.firms.length === 1 ? "company" : "companies"}`,
    button("New company", "firm", {}, "primary"), "Search name, number or address", firmRows());

  const catalogView = () => directoryView("catalog", "Catalog", plural(Store.data.catalog.length, "product"),
    button("New product", "product", {}, "primary"), "Search product or size", catalogRows());

  /* ---------- One client ---------- */

  const sectionHead = (title, action = "") => `<div class="section-head"><h3>${title}</h3>${action}</div>`;

  function advances(account) {
    const button = buttonsFor(account);
    const { payments } = account;
    const head = sectionHead("Advances", button("Receive payment", "payment", { bill: account.id }, "small"));
    if (!payments.length) return `${head}<p class="empty">No advance received yet.</p>`;
    const details = (p) => {
      if (p.carried) return "Moved from a completed deal";
      const [main, numbers] = paidWith(p);
      return `${esc(main)}${[numbers, p.note].filter(Boolean).map((t) => `<small>${esc(t)}</small>`).join("")}${window.Cheques.mark("payments", p)}`;
    };
    const cell = (n) => `<td class="n">${n ? money(n) : "–"}</td>`;
    return `${head}<div class="scroll" tabindex="0" role="region" aria-label="Advances"><table class="advances">
      <thead><tr><th>Date</th><th>Paid by</th><th class="n">Cash</th><th class="n">Bank</th><th class="n">Amount</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${payments.map((p) => `<tr><td>${date(p.date)}</td><td class="details">${details(p)}</td>
        ${cell(p.cash)}${cell(p.bank)}<td class="n key">${money(Store.paidOf(p))}${!account.settled && Store.waitingCheque(p) ? "<small>Not counted yet</small>" : ""}</td>
        <td class="act">${p.carried ? "" : button("Edit", "payment", { id: p.id }, "link")}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row" colspan="2">Total advance</th>
        ${cell(Store.sum(payments, (p) => p.cash))}${cell(Store.sum(payments, (p) => (account.settled ? p : Store.counted(p)).bank))}
        <td class="n">${money(account.paid)}</td><td class="act"></td></tr></tfoot>
    </table></div>`;
  }

  function deliveries(account) {
    const button = buttonsFor(account);
    const { bill } = account;
    const head = sectionHead("Deliveries", button("Add chalan", "chalan", { bill: account.id }, "small"));
    if (!account.deliveries.length) return `${head}<p class="empty">No chalans yet.</p>`;
    const billNo = (chalan) => (account.bills.find((b) => b.id === chalan.billId) || { billNo: "" }).billNo;
    const rows = account.deliveries.map(({ chalan, left: remaining }) => {
      const left = `<td class="n key ${remaining < 0 ? "bad" : ""}">${money(remaining)}</td>`;
      const note = (text) => (text ? `<small>${esc(text)}</small>` : "");
      return `<tbody>${chalan.items.map((item, i) => {
        const last = i === chalan.items.length - 1;
        const total = Store.amountOf(chalan);
        const prices = bill ? "" : `
          <td class="n">${item.rate ? money(item.rate) : '<span class="wait">Not set</span>'}</td>
          <td class="n">${item.rate ? money(Store.round(item.pieces * item.rate)) : "–"}</td>
          ${last ? `<td class="n">${total ? money(total) : "–"}</td>${left}` : "<td></td><td></td>"}`;
        const edit = !bill && Store.unratedOf(chalan) ? "Set rate" : "Edit";
        return `<tr>
          <td>${i ? "" : date(chalan.date)}</td>
          <td>${i ? "" : esc(chalan.chalanNo)}</td>
          ${bill ? "" : `<td>${i ? "" : esc(billNo(chalan)) || "–"}</td>`}
          <td>${esc(item.product)}${last ? note(chalan.note) : ""}</td>
          <td class="n">${quantityCell(item)}</td>${prices}
          <td class="act">${i ? "" : button(edit, "chalan", { id: chalan.id }, "link")}</td></tr>`;
      }).join("")}</tbody>`;
    }).join("");
    return `${head}<div class="scroll" tabindex="0" role="region" aria-label="Deliveries"><table class="ledger ${bill ? "narrow" : ""}">
      <thead><tr><th>Date</th><th>Chalan no</th>${bill ? "" : "<th>Bill no</th>"}<th>Product</th><th class="n">Quantity</th>
        ${bill ? "" : `<th class="n">Rate</th><th class="n">Amount</th><th class="n">Total</th><th class="n">Advance left</th>`}<th><span class="sr">Action</span></th></tr></thead>
      ${rows}</table></div>`;
  }

  const billItems = (account) => `${sectionHead("Products on this bill")}
    <div class="scroll" tabindex="0" role="region" aria-label="Products on this bill"><table class="bill-items">
    <thead><tr><th>Product</th><th class="n">Ordered</th><th class="n">Delivered</th><th class="n">Left</th></tr></thead>
    <tbody>${account.items.map((i) => `<tr><td>${esc(i.product)}</td>
      <td class="n">${quantityCell(i)}</td><td class="n">${quantityCell(i, i.done)}</td><td class="n key">${quantityCell(i, i.left)}</td></tr>`).join("")}</tbody>
    </table></div>`;

  // Settling needs every rate set, every cheque passed and nothing left for the client to pay.
  function settling(account, clientId = "") {
    const { bill, balance, settled } = account;
    if (settled || !account.entries.length || account.unrated || account.cheques) return { action: "", hint: "" };
    if (account.toPay) {
      return { action: "", hint: account.open ? "" : `<p class="callout">Everything is delivered. Get the ${money(account.toPay)} from the client, then complete the deal.</p>` };
    }
    const leftover = bill ? account.piecesLeft > 0 || (bill.total > 0 && account.paid > bill.total) : balance > 0;
    const small = !bill && leftover && account.delivered > 0 && balance <= account.paid * 0.05;
    return {
      action: button(leftover ? "Settle and complete" : "Complete deal", "settle", { client: clientId, bill: account.id }, "small"),
      hint: small ? `<p class="callout">Only ${money(balance)} is left. You can settle it by cashback, in the bill, or in a new advance.</p>` 
        : !account.open ? `<p class="callout">Everything is delivered. Press Complete deal and enter the date to complete it.</p>` : ""
    };
  }

  const WAYS = { Cashback: "Cashback given", [Store.IN_BILL]: "Settled in bill", [Store.NEW_ADVANCE]: "Moved to new advance" };

  function settledLine(s) {
    const bank = s.bank ? [`${s.cash ? `${money(s.cash)} cash, ${money(s.bank)} ` : ""}${s.bankName}`,
      s.accountNo && `A/C ${s.accountNo}`, s.chequeNo && `Cheque ${s.chequeNo}`] : [];
    return [`Completed ${date(s.date)}`, !s.billId && s.billNo && `Bill ${s.billNo}`, ...bank, s.note].filter(Boolean).map(esc).join(" · ");
  }

  // Completed deals stay folded away under the current ones.
  const closedDeals = (client) => !client.closed.length ? "" : `<h2 class="closed-title">Completed deals</h2>
    ${client.closed.map((a) => {
      const s = a.settled;
      return `<details class="closed"><summary><b>${a.bill ? `Bill ${esc(a.bill.billNo)}` : "Open advance"}</b>
        <span>Completed ${date(s.date)}</span>${!s.billId && s.billNo ? `<span>Bill ${esc(s.billNo)}</span>` : ""}<span>Advance ${money(a.paid)}</span>
        ${WAYS[s.way] ? `<span>${WAYS[s.way]} ${money(s.amount)}</span>` : ""}</summary>${accountView(a)}</details>`;
    }).join("")}`;

  function accountView(account) {
    const { bill, settled } = account;
    const { action, hint } = settling(account);
    const undo = settled && !settled.locked ? button("Undo", "undoSettle", { id: settled.id }, "small") : "";
    const figure = (label, value, style = "") => `<div><dt>${label}</dt><dd class="${style}">${value}</dd></div>`;
    const figures = bill
      ? figure("Total advance", money(account.paid)) + figure("Ordered", quantity(account.count.ordered)) +
        figure("Delivered", quantity(account.count.done, account.count.ordered)) + figure("Left", quantity(account.count.left, account.count.ordered)) +
        (account.piecesOver ? figure("Over the bill", quantity(account.count.over), "bad") : "") +
        (bill.total ? figure("Bill amount", money(bill.total)) + figure("Still to get", money(account.toPay), account.toPay ? "bad" : "") : "")
      : figure("Total advance", money(account.paid)) + figure("Delivered", money(account.delivered)) +
        (settled ? "" : account.over ? figure("Still to get", money(account.over), "bad") : figure("Still to deliver", money(account.due))) +
        (account.unrated ? figure("Chalans without a rate", num(account.unrated), "wait") : "");
    const settledFigure = settled && WAYS[settled.way] ? figure(WAYS[settled.way], money(settled.amount)) : "";
    return `<section class="panel account">
      <div class="account-head">
        <div><h2>${bill ? `Bill ${esc(bill.billNo)}` : "Open advance"}
            ${dealMarks(account)}
            ${bill && bill.total ? stateMark(account.state) : ""}</h2>
          <p>${settled ? settledLine(settled) : bill ? `Dated ${date(bill.date)}${bill.note ? `. ${esc(bill.note)}` : ""}` : "The client chooses products as they go"}</p>${settled ? window.Cheques.mark("settlements", settled) : ""}</div>
        <div class="actions">${undo}${action}${bill ? invoiceLink(bill) : ""}${bill && !settled ? button("Edit bill", "bill", { id: bill.id }, "small") : ""}</div>
      </div>
      <dl class="account-figures">
        ${figures}${settledFigure}
      </dl>
      ${deliveryBar(account)}
      ${hint}
      ${settled ? "" : window.Cheques.notice(account.payments, "The deal can be completed after that.")}
      ${advances(account)}
      ${bill ? billItems(account) : ""}
      ${deliveries(account)}
      ${bill ? "" : openBills(account)}
    </section>`;
  }

  function clientView(client) {
    const contact = [client.person, client.phone, client.address, client.note].filter(Boolean).map(esc).join(" · ");
    return `
      <a class="back" href="#/due-delivery">All clients</a>
      <div class="title-row">
        <div><h1>${esc(client.name)}</h1><p>${contact || "No phone or address saved"}</p></div>
        <div class="actions">
          ${button("Edit client", "client")}${button("Print", "print")}
          ${button("New advance", "advance")}${button("Add chalan", "chalan", {}, "primary")}
        </div>
      </div>
      <p class="print-only">Vanu Electric. Client account printed on ${date(today())}.</p>
      ${client.accounts.length > 1 ? `<dl class="figures three">
        <div class="lead"><dt>Open advance left</dt><dd>${money(client.due)}</dd></div>
        <div><dt>Left on bills</dt><dd>${quantity(client.count.left, client.count.ordered)}</dd></div>
        <div><dt>Advance received</dt><dd>${money(client.paid)}</dd></div></dl>` : ""}
      ${client.accounts.map(accountView).join("")}
      ${closedDeals(client)}`;
  }

  /* ---------- Sign in, loading and errors ---------- */

  const loginView = () => `<form class="login panel" id="login">
      <h1>Sign in</h1>
      <label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" autofocus></label>
      <label class="check"><input type="checkbox" name="stay" checked> Keep me signed in</label>
      <p class="hint">Untick this on a computer other people use.</p>
      <p class="error" role="alert" hidden></p>
      <button class="btn primary">Sign in</button>
    </form>`;

  const TITLES = { home: "Home", "due-delivery": "Due delivery", bills: "Bills", stock: "Stock", investment: "Investment", "extra-payments": "Extra Payments", "party-ledger": "Party Ledger", cheques: "Cheques", company: "Company", clients: "Clients", catalog: "Catalog" };

  const loadingView = () => `<div class="title-row"><div><h1>${TITLES[section()]}</h1><p>Loading from Google Sheets…</p></div></div>
    <div class="panel skeleton" aria-hidden="true">${"<i></i>".repeat(6)}</div>`;

  const failedView = () => `<div class="title-row"><div><h1>${TITLES[section()]}</h1></div></div>
    <div class="panel failed"><p>${esc(failure)}</p>${button("Try again", "refresh")}</div>`;

  /* ---------- Rendering ---------- */

  const section = () => (location.hash.match(/^#\/(due-delivery|bills|stock|investment|extra-payments|party-ledger|cheques|company|clients|catalog)\b/) || [])[1] || "home";
  const routeId = () => decodeURIComponent((location.hash.match(/^#\/due-delivery\/([^/]+)/) || [])[1] || "");

  const companyRoute = () => decodeURIComponent((location.hash.match(/^#\/investment\/([^/]+)/) || [])[1] || "");
  const payeeRoute = () => decodeURIComponent((location.hash.match(/^#\/extra-payments\/([^/]+)/) || [])[1] || "");
  const partyRoute = () => decodeURIComponent((location.hash.match(/^#\/party-ledger\/([^/]+)/) || [])[1] || "");
  const stockRoute = () => decodeURIComponent((location.hash.match(/^#\/stock\/([^/]+)/) || [])[1] || "");
  const billRoute = () => decodeURIComponent((location.hash.match(/^#\/bills\/([^/]+)/) || [])[1] || "");

  let shown = ""; // the screen as it was last drawn

  // Draws the screen. In the background (after a save) it only redraws what really changed,
  // and keeps the search box and the opened deals as they are.
  function render(go, background = false) {
    if (go && go !== location.hash) { location.hash = go; return; } // hashchange renders again
    const signedIn = Store.signedIn();
    const client = Store.client(routeId());
    const invoice = Store.bill(billRoute());
    const notice = Store.demo
      ? "Demo mode with sample data. Nothing you enter is saved until you connect your Google Sheet (see README)."
      : copyFrom && !updating ? `Could not reach Google Sheets. You see the copy from ${new Date(copyFrom).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. Press Refresh to try again.`
      : Store.outdated && !updating ? "Some new details, such as investments, cannot be saved yet. Update Code.gs in your Google Sheet (see README), then press Refresh." : "";
    $("#notice").textContent = notice;
    $("#notice").hidden = !notice;
    $("#bar-end").innerHTML = !signedIn ? "" : button(updating ? "Updating…" : "Refresh", "refresh", {}, "small") +
      (Store.demo ? "" : button("Sign out", "logout", {}, "small"));

    const html = !signedIn ? loginView()
      : state === "loading" ? loadingView()
      : state === "failed" ? failedView()
      : section() === "home" ? window.Home.view()
      : section() === "investment" ? window.Investment.view(companyRoute(), search.investment)
      : section() === "extra-payments" ? window.Extra.view(payeeRoute(), search["extra-payments"])
      : section() === "party-ledger" ? window.Party.view(partyRoute(), search["party-ledger"])
      : section() === "stock" ? window.Stock.view(stockRoute(), search.stock)
      : section() === "cheques" ? window.Cheques.view(search.cheques)
      : section() === "bills" ? (invoice ? invoiceView(invoice) : billsView())
      : section() === "company" ? firmsView()
      : section() === "clients" ? clientsView()
      : section() === "catalog" ? catalogView()
      : client ? clientView(client) : listView();
    if (!background) view.innerHTML = html;
    else if (html !== shown) {
      const box = document.activeElement.id === "search" ? document.activeElement : null;
      const cursor = box && [box.selectionStart, box.selectionEnd];
      const opened = window.UI.$$("details", view).map((d) => d.open);
      view.innerHTML = html;
      window.UI.$$("details", view).forEach((d, i) => { d.open = Boolean(opened[i]); });
      if (box && $("#search")) { $("#search").focus(); $("#search").setSelectionRange(...cursor); }
    }
    shown = html;

    window.UI.$$(".nav a").forEach((a) => {
      if (a.hash === `#/${section()}`) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    // More also says which of its sections is open.
    const inside = $("#more a[aria-current]");
    $("#more summary").textContent = inside ? `More: ${inside.textContent}` : "More";
    $("#more").classList.toggle("current", Boolean(inside));
    // The browser suggests this as the file name when an invoice is saved as PDF.
    document.title = `${invoice ? `Bill ${invoice.billNo} ${invoice.client.name}` : signedIn && client ? client.name : TITLES[section()]} · Vanu Electric`;
    const options = (clients) => clients.map((c) => `<option value="${esc(c.name)}">${esc(c.phone)}</option>`).join("");
    // The browser shows the label under the name.
    suggest("#client-list", Store.clients.filter((c) => c.listed === "Yes")
      .map((c) => `<option value="${esc(c.name)}" ${c.address ? `label="${esc(c.address)}"` : ""}></option>`).join(""));
    suggest("#account-list", options(Store.clients));
    suggest("#payee-list", window.Extra.suggestions());
  }

  const suggested = {};
  function suggest(list, html) {
    if (suggested[list] === html) return; // rewriting it would close an open list
    suggested[list] = html;
    $(list).innerHTML = html;
  }

  // Opens with the last copy when there is one, then brings the newest from the sheet.
  async function load(asked = false) {
    if (updating) return;
    updating = true;
    if (state !== "ready") {
      copyFrom = Store.openCopy();
      state = copyFrom ? "ready" : "loading";
    }
    render();
    try {
      await Store.load();
      state = Store.signedIn() ? "ready" : "loading";
      copyFrom = 0;
      if (asked) toast("Up to date");
    } catch (err) {
      if (err.code !== "AUTH") {
        failure = err.message;
        if (state === "loading") state = "failed";
        else if (asked) toast(err.message);
      } else {
        state = "loading";
        copyFrom = 0;
      }
    }
    updating = false;
    window.App.refresh();
  }

  function signOut() {
    Store.logout();
    state = "loading";
    copyFrom = 0;
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
    render();
  }

  // Hides everything when the sign-in runs out, when another tab signs out, or after 30 minutes
  // without use when "Keep me signed in" was not ticked.
  const IDLE = 30 * 60 * 1000;
  let used = Date.now();
  ["pointerdown", "keydown"].forEach((type) => document.addEventListener(type, () => { used = Date.now(); }));
  function guard() {
    const idle = !Store.staysSignedIn() && Date.now() - used > IDLE && !Store.queue().length;
    if (state !== "loading" && (idle || !Store.signedIn())) signOut();
  }
  setInterval(guard, 60000);
  window.addEventListener("storage", guard);
  document.addEventListener("visibilitychange", guard);

  /* ---------- Events ---------- */

  document.addEventListener("click", (event) => {
    const filter = event.target.closest("[data-filter]");
    if (filter) {
      list.filter = filter.dataset.filter;
      render();
      $(`[data-filter="${list.filter}"]`).focus();
      return;
    }
    const kind = event.target.closest("[data-kind]");
    if (kind) {
      list.kind = kind.dataset.kind;
      if (OCCASIONAL.includes(list.filter)) list.filter = "due";
      render();
      $(`[data-kind="${list.kind}"]`).focus();
      return;
    }
    const billFilter = event.target.closest("[data-bills]");
    if (billFilter) {
      list.bills = billFilter.dataset.bills;
      render();
      $(`[data-bills="${list.bills}"]`).focus();
      return;
    }
    const target = event.target.closest("[data-act]");
    if (!target) return;
    const { act, client, bill, id, amount, company, year, payee, product, party } = target.dataset;
    const clientId = client || routeId();
    if (act === "refresh") load(true);
    else if (act === "logout") {
      if (Store.queue().length) { toast("Wait until everything is saved, then sign out."); return; }
      signOut();
    }
    else if (act === "print") window.print();
    else if (act === "advance") window.Forms.advance({ clientId });
    else window.Forms[act]({ clientId, billId: bill, id, amount, company, year, payee, product, party });
  });

  document.addEventListener("input", (event) => {
    if (event.target.id !== "search") return;
    search[section()] = event.target.value;
    $("#rows").innerHTML = { "due-delivery": listRows, bills: billRows, stock: () => window.Stock.rows(search.stock), investment: () => window.Investment.rows(search.investment), "extra-payments": () => window.Extra.rows(search["extra-payments"]), "party-ledger": () => window.Party.rows(search["party-ledger"]), cheques: () => window.Cheques.rows(search.cheques), company: firmRows, clients: clientRows, catalog: catalogRows }[section()]();
  });

  document.addEventListener("submit", async (event) => {
    if (event.target.id !== "login") return;
    event.preventDefault();
    const form = event.target;
    const submit = $("button", form);
    submit.disabled = true;
    submit.textContent = "Signing in…";
    try {
      await Store.login(form.elements.password.value, form.elements.stay.checked);
      used = Date.now();
      load();
    } catch (err) {
      $(".error", form).textContent = err.message;
      $(".error", form).hidden = false;
      submit.disabled = false;
      submit.textContent = "Sign in";
    }
  });

  // The More menu closes after a choice, a click anywhere else, leaving it with Tab, or Escape.
  const more = $("#more");
  document.addEventListener("click", (event) => { if (!event.target.closest("#more summary")) more.open = false; });
  more.addEventListener("focusout", (event) => { if (event.relatedTarget && !more.contains(event.relatedTarget)) more.open = false; });
  more.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !more.open) return;
    more.open = false;
    $("summary", more).focus();
  });

  window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); view.focus({ preventScroll: true }); });

  window.App = { render, refresh: () => render("", true) };
  if (Store.queue().length) Store.onQueue(); // left over from before the page was reloaded
  if (window.top !== window.self) document.body.textContent = "Open this website in its own tab."; // another site is showing it inside a frame
  else if (Store.signedIn()) load();
  else signOut(); // also deletes a copy left from a sign-in that ran out
})();
