// Screens: sign in, Due delivery (the list and one client's account), Clients and Catalog.
(function () {
  "use strict";

  const { $, esc, num, money, date, today, plural, toast } = window.UI;
  const Store = window.Store;
  const view = $("#view");

  const list = { filter: "due" };
  const search = { "due-delivery": "", clients: "", catalog: "" };
  // Clients saved without any payment, bill or chalan are only shown in the Clients section.
  const withAccount = () => Store.clients.filter((c) => c.entries);
  let state = "loading"; // loading, ready or failed
  let failure = "";

  const FILTERS = {
    due: ["To deliver", (c) => c.open],
    rates: ["Rate not set", (c) => c.unrated > 0],
    over: ["Over delivered", (c) => c.over > 0 || c.piecesOver > 0],
    done: ["Complete", (c) => !c.open && !c.over && !c.piecesOver],
    all: ["All clients", () => true]
  };

  const button = (label, act, data = {}, style = "") =>
    `<button type="button" class="btn ${style}" data-act="${act}" ${Object.entries(data)
      .map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")}>${label}</button>`;

  /* ---------- The delivery bar: each chalan takes its share of the advance or the bill ---------- */

  function deliveryBar(account) {
    const { bill } = account;
    const show = bill ? (n) => plural(n, "piece") : money;
    const whole = bill ? account.pieces : account.paid;
    const taken = bill ? account.piecesDone : account.delivered;
    const scale = Math.max(whole, taken);
    if (!scale) return "";
    let used = 0;
    const parts = account.chalans.map((c) => {
      const value = bill ? Store.piecesOf(c) : Store.amountOf(c);
      const inside = Math.max(0, Math.min(value, whole - used));
      used += value;
      const tip = esc(`Chalan ${c.chalanNo}, ${date(c.date)}: ${show(value)}`);
      const part = (amount, style) => amount > 0
        ? `<i class="${style}" style="width:${(amount / scale) * 100}%" title="${tip}"></i>` : "";
      return part(inside, "") + part(value - inside, "beyond");
    }).join("");
    const label = `${show(taken)} delivered from ${bill ? "a bill" : "an advance"} of ${show(whole)}`;
    return `<div class="advance-bar" role="img" aria-label="${esc(label)}">${parts}</div>`;
  }

  /* ---------- List ---------- */

  function listRows() {
    const words = Store.key(search["due-delivery"]);
    const found = withAccount().filter(FILTERS[list.filter][1]).filter((c) => !words || [
      c.name, c.person, c.phone, c.address,
      ...c.accounts.map((a) => (a.bill ? a.bill.billNo : "")),
      ...c.accounts.flatMap((a) => a.chalans.map((x) => x.chalanNo))
    ].some((value) => Store.key(value).includes(words)));

    if (!found.length) {
      const message = !withAccount().length
        ? "No advances yet. Use New advance when a client pays you, and their account starts here."
        : words ? "No client, phone, bill or chalan matches your search in this list." : "No clients in this list.";
      return `<p class="empty">${message}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Client</th><th>Last delivery</th><th class="n">Advance</th><th class="n">Delivered</th>
        <th class="n">Still to deliver</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.sort((a, b) => b.due - a.due || b.piecesLeft - a.piecesLeft).map((c) => {
        const bills = c.accounts.filter((a) => a.bill).map((a) => a.bill.billNo);
        const kinds = [c.accounts.some((a) => !a.bill) ? "Open advance" : "", bills.length ? `Bill ${bills.join(", ")}` : ""];
        // Open advances are counted in money, bills in pieces. A client can have both.
        const open = c.accounts.some((a) => !a.bill);
        const both = (inMoney, inPieces) => [open ? inMoney : "", bills.length ? inPieces : ""].filter(Boolean).join("<br>");
        return `<tr>
          <td class="who"><a href="#/due-delivery/${esc(c.id)}">${esc(c.name)}</a>
            <small>${esc(kinds.filter(Boolean).join(" · "))}</small></td>
          <td class="last" data-label="Last delivery">${c.lastDelivery ? date(c.lastDelivery) : "–"}</td>
          <td class="n" data-label="Advance">${money(c.paid)}</td>
          <td class="n" data-label="Delivered">${both(money(c.delivered), `${num(c.piecesDone)} of ${plural(c.pieces, "piece")}`)}</td>
          <td class="n key">${both(money(c.due), plural(c.piecesLeft, "piece"))}
            ${c.unrated ? `<small class="wait">${plural(c.unrated, "chalan")} without rate</small>` : ""}
            ${c.over ? `<small class="bad">${money(c.over)} over advance</small>` : ""}
            ${c.piecesOver ? `<small class="bad">${plural(c.piecesOver, "piece")} over bill</small>` : ""}</td>
          <td class="act">${button("Add chalan", "chalan", { client: c.id }, "small")}</td>
        </tr>`;
      }).join("")}</tbody></table>`;
  }

  function listView() {
    const total = (pick) => Store.sum(Store.clients, pick);
    const waiting = withAccount().filter(FILTERS.due[1]).length;
    const over = total((c) => c.over);
    const unrated = total((c) => c.unrated);
    return `
      <div class="title-row">
        <div><h1>Due delivery</h1>
          <p>${waiting ? `${plural(waiting, "client")} waiting for goods` : "Nothing is waiting to be delivered"}</p></div>
        <div class="actions">${button("Add chalan", "chalan")}${button("New advance", "advance", {}, "primary")}</div>
      </div>
      <dl class="figures">
        <div class="lead"><dt>Open advance left</dt><dd>${money(total((c) => c.due))}</dd></div>
        <div><dt>Pieces left on bills</dt><dd>${num(total((c) => c.piecesLeft))}</dd></div>
        <div><dt>Chalans without a rate</dt><dd class="${unrated ? "wait" : ""}">${num(unrated)}</dd></div>
        <div><dt>Delivered over advance</dt><dd class="${over ? "bad" : ""}">${money(over)}</dd></div>
      </dl>
      <section class="panel">
        <div class="toolbar">
          <div class="tabs" role="group" aria-label="Show">${Object.entries(FILTERS).map(([id, [label, test]]) =>
            `<button type="button" data-filter="${id}" aria-pressed="${id === list.filter}">${label}
              <span>${withAccount().filter(test).length}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search client, phone, bill or chalan"
            placeholder="Search client, phone, bill or chalan" value="${esc(search["due-delivery"])}">
        </div>
        <div id="rows">${listRows()}</div>
      </section>`;
  }

  /* ---------- Clients and Catalog sections ---------- */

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

  function catalogRows() {
    const all = Store.data.catalog;
    const found = all.filter((p) => matches("catalog", [Store.label(p)]));
    if (!found.length) return `<p class="empty">${all.length ? "No product matches your search." : "No products saved yet. Add one with New product."}</p>`;
    return `<table class="directory">
      <thead><tr><th>Product name</th><th>Size</th><th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((p) => `<tr><td class="who"><b>${esc(p.name)}</b></td>
        <td data-label="Size">${esc(p.size) || "–"}</td>
        <td class="act">${button("Edit", "product", { id: p.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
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

  const catalogView = () => directoryView("catalog", "Catalog", plural(Store.data.catalog.length, "product"),
    button("New product", "product", {}, "primary"), "Search product or size", catalogRows());

  /* ---------- One client ---------- */

  const sectionHead = (title, action = "") => `<div class="section-head"><h3>${title}</h3>${action}</div>`;

  function advances(account) {
    const { payments } = account;
    const head = sectionHead("Advances", button("Add payment", "payment", { bill: account.id }, "small"));
    if (!payments.length) return `${head}<p class="empty">No advance received yet.</p>`;
    const details = (p) => {
      const numbers = [p.accountNo && `A/C ${p.accountNo}`, p.chequeNo && `Cheque ${p.chequeNo}`].filter(Boolean).join(" · ");
      const main = p.bank ? `${p.cash ? "Cash + " : ""}${p.bankName || "Bank (name not set)"}` : "Cash";
      return `${esc(main)}${[numbers, p.note].filter(Boolean).map((t) => `<small>${esc(t)}</small>`).join("")}`;
    };
    const cell = (n) => `<td class="n">${n ? money(n) : "–"}</td>`;
    return `${head}<div class="scroll" tabindex="0" role="region" aria-label="Advances"><table class="advances">
      <thead><tr><th>Date</th><th>Paid by</th><th class="n">Cash</th><th class="n">Bank</th><th class="n">Amount</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${payments.map((p) => `<tr><td>${date(p.date)}</td><td class="details">${details(p)}</td>
        ${cell(p.cash)}${cell(p.bank)}<td class="n key">${money(Store.paidOf(p))}</td>
        <td class="act">${button("Edit", "payment", { id: p.id }, "link")}</td></tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row" colspan="2">Total advance</th>
        ${cell(Store.sum(payments, (p) => p.cash))}${cell(Store.sum(payments, (p) => p.bank))}
        <td class="n">${money(account.paid)}</td><td class="act"></td></tr></tfoot>
    </table></div>`;
  }

  function deliveries(account) {
    const { bill } = account;
    const head = sectionHead("Deliveries", button("Add chalan", "chalan", { bill: account.id }, "small"));
    if (!account.deliveries.length) return `${head}<p class="empty">No chalans yet.</p>`;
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
          <td>${esc(item.product)}${last ? note(chalan.note) : ""}</td>
          <td class="n">${num(item.pieces)}</td>${prices}
          <td class="act">${i ? "" : button(edit, "chalan", { id: chalan.id }, "link")}</td></tr>`;
      }).join("")}</tbody>`;
    }).join("");
    return `${head}<div class="scroll" tabindex="0" role="region" aria-label="Deliveries"><table class="ledger ${bill ? "narrow" : ""}">
      <thead><tr><th>Date</th><th>Chalan no</th><th>Product</th><th class="n">Pieces</th>
        ${bill ? "" : `<th class="n">Rate</th><th class="n">Amount</th><th class="n">Total</th><th class="n">Advance left</th>`}<th><span class="sr">Action</span></th></tr></thead>
      ${rows}</table></div>`;
  }

  const billItems = (account) => `${sectionHead("Products on this bill")}
    <div class="scroll" tabindex="0" role="region" aria-label="Products on this bill"><table class="bill-items">
    <thead><tr><th>Product</th><th class="n">Ordered</th><th class="n">Delivered</th><th class="n">Left</th></tr></thead>
    <tbody>${account.items.map((i) => `<tr><td>${esc(i.product)}</td>
      <td class="n">${num(i.pieces)}</td><td class="n">${num(i.done)}</td><td class="n key">${num(i.left)}</td></tr>`).join("")}</tbody>
    </table></div>`;

  function accountView(account) {
    const { bill } = account;
    const figure = (label, value, style = "") => `<div><dt>${label}</dt><dd class="${style}">${value}</dd></div>`;
    const figures = bill
      ? figure("Total advance", money(account.paid)) + figure("Pieces ordered", num(account.pieces)) +
        figure("Pieces delivered", num(account.piecesDone)) + figure("Pieces left", num(account.piecesLeft)) +
        (account.piecesOver ? figure("Over the bill", num(account.piecesOver), "bad") : "")
      : figure("Total advance", money(account.paid)) + figure("Delivered", money(account.delivered)) +
        (account.over ? figure("Over advance", money(account.over), "bad") : figure("Still to deliver", money(account.due))) +
        (account.unrated ? figure("Chalans without a rate", num(account.unrated), "wait") : "");
    const status = account.over ? ["over", "Over advance"] : account.piecesOver ? ["over", "Over bill"] : account.open ? ["due", "To deliver"] : account.paid || bill ? ["done", "Complete"] : null;
    return `<section class="panel account">
      <div class="account-head">
        <div><h2>${bill ? `Bill ${esc(bill.billNo)}` : "Open advance"}
            ${status ? `<span class="status ${status[0]}">${status[1]}</span>` : ""}</h2>
          <p>${bill ? `Dated ${date(bill.date)}${bill.note ? `. ${esc(bill.note)}` : ""}` : "The client chooses products as they go"}</p></div>
        ${bill ? `<div class="actions">${button("Edit bill", "bill", { id: bill.id }, "small")}</div>` : ""}
      </div>
      <dl class="account-figures">
        ${figures}
      </dl>
      ${deliveryBar(account)}
      ${advances(account)}
      ${bill ? billItems(account) : ""}
      ${deliveries(account)}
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
        <div><dt>Pieces left on bills</dt><dd>${num(client.piecesLeft)}</dd></div>
        <div><dt>Advance received</dt><dd>${money(client.paid)}</dd></div></dl>` : ""}
      ${client.accounts.map(accountView).join("")}`;
  }

  /* ---------- Sign in, loading and errors ---------- */

  const loginView = () => `<form class="login panel" id="login">
      <h1>Sign in</h1>
      <label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" autofocus></label>
      <p class="error" role="alert" hidden></p>
      <button class="btn primary">Sign in</button>
    </form>`;

  const TITLES = { "due-delivery": "Due delivery", clients: "Clients", catalog: "Catalog" };

  const loadingView = () => `<div class="title-row"><div><h1>${TITLES[section()]}</h1><p>Loading from Google Sheets…</p></div></div>
    <div class="panel skeleton" aria-hidden="true">${"<i></i>".repeat(6)}</div>`;

  const failedView = () => `<div class="title-row"><div><h1>${TITLES[section()]}</h1></div></div>
    <div class="panel failed"><p>${esc(failure)}</p>${button("Try again", "refresh")}</div>`;

  /* ---------- Rendering ---------- */

  const section = () => (location.hash.match(/^#\/(clients|catalog)\b/) || [])[1] || "due-delivery";
  const routeId = () => decodeURIComponent((location.hash.match(/^#\/due-delivery\/([^/]+)/) || [])[1] || "");

  function render(go) {
    if (go && go !== location.hash) { location.hash = go; return; } // hashchange renders again
    const signedIn = Store.signedIn();
    const client = Store.client(routeId());
    const notice = Store.demo
      ? "Demo mode with sample data. Nothing you enter is saved until you connect your Google Sheet (see README)."
      : Store.outdated ? "New clients, products and bank payments cannot be saved yet. Update Code.gs in your Google Sheet (see README), then press Refresh." : "";
    $("#notice").textContent = notice;
    $("#notice").hidden = !notice;
    $("#bar-end").innerHTML = !signedIn ? "" : button("Refresh", "refresh", {}, "small") +
      (Store.demo ? "" : button("Sign out", "logout", {}, "small"));

    if (!signedIn) view.innerHTML = loginView();
    else if (state === "loading") view.innerHTML = loadingView();
    else if (state === "failed") view.innerHTML = failedView();
    else if (section() === "clients") view.innerHTML = clientsView();
    else if (section() === "catalog") view.innerHTML = catalogView();
    else view.innerHTML = client ? clientView(client) : listView();

    window.UI.$$(".nav a").forEach((a) => {
      if (a.hash === `#/${section()}`) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.title = `${signedIn && client ? client.name : TITLES[section()]} · Vanu Electric`;
    const options = (clients) => clients.map((c) => `<option value="${esc(c.name)}">${esc(c.phone)}</option>`).join("");
    $("#client-list").innerHTML = options(Store.clients.filter((c) => c.listed === "Yes"));
    $("#account-list").innerHTML = options(Store.clients);
  }

  async function load() {
    const first = state !== "ready";
    if (first) { state = "loading"; render(); }
    try {
      await Store.load();
      state = "ready";
      if (!first) toast("Up to date");
    } catch (err) {
      if (err.code !== "AUTH") {
        failure = err.message;
        if (first) state = "failed";
        else toast(err.message);
      }
    }
    render();
  }

  /* ---------- Events ---------- */

  document.addEventListener("click", (event) => {
    const filter = event.target.closest("[data-filter]");
    if (filter) {
      list.filter = filter.dataset.filter;
      render();
      $(`[data-filter="${list.filter}"]`).focus();
      return;
    }
    const target = event.target.closest("[data-act]");
    if (!target) return;
    const { act, client, bill, id } = target.dataset;
    const clientId = client || routeId();
    if (act === "refresh") load();
    else if (act === "logout") { Store.logout(); state = "loading"; render(); }
    else if (act === "print") window.print();
    else if (act === "advance") window.Forms.advance({ clientId });
    else window.Forms[act]({ clientId, billId: bill, id });
  });

  document.addEventListener("input", (event) => {
    if (event.target.id !== "search") return;
    search[section()] = event.target.value;
    $("#rows").innerHTML = { "due-delivery": listRows, clients: clientRows, catalog: catalogRows }[section()]();
  });

  document.addEventListener("submit", async (event) => {
    if (event.target.id !== "login") return;
    event.preventDefault();
    const form = event.target;
    const submit = $("button", form);
    submit.disabled = true;
    submit.textContent = "Signing in…";
    try {
      await Store.login(form.elements.password.value);
      load();
    } catch (err) {
      $(".error", form).textContent = err.message;
      $(".error", form).hidden = false;
      submit.disabled = false;
      submit.textContent = "Sign in";
    }
  });

  window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); view.focus({ preventScroll: true }); });

  window.App = { render };
  if (Store.signedIn()) load();
  else render();
})();
