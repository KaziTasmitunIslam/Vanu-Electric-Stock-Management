// The Home section: what sells the most, who buys the most and the main totals.
(function () {
  "use strict";

  const { esc, num, money, today, plural, quantity } = window.UI;
  const Store = window.Store;
  const TOP = 10;
  const MONTHS = 6;

  const PERIODS = {
    month: ["This month", (day) => day.slice(0, 7) === today().slice(0, 7)],
    year: ["This year", (day) => day.slice(0, 4) === today().slice(0, 4)],
    all: ["All time", () => true]
  };
  // What each list is measured by. An empty choice picks the first one that has something to show.
  const show = { period: "all", products: "", clients: "" };

  /* ---------- Sales ---------- */

  // A bill with fixed products is one sale, on its bill date. From an open advance, every chalan is a sale.
  // "missing" marks a sale whose amount is not known, or only partly known.
  // Cartons are counted as pieces here. Only a carton of unknown size stays a carton.
  function sales() {
    return Store.clients.flatMap((client) => [...client.accounts, ...client.closed].flatMap((a) => {
      if (!a.bill) {
        return a.chalans.map((c) => ({
          client, date: c.date, items: Store.asPieces(c.items), amount: Store.amountOf(c), missing: Store.unratedOf(c) > 0
        }));
      }
      const lines = new Map();
      const add = (part) => (item) => {
        const k = Store.itemKey(item);
        const line = lines.get(k) || { product: item.product, unit: Store.unitOf(item), ordered: 0, done: 0 };
        line[part] += item.pieces;
        lines.set(k, line);
      };
      Store.asPieces(a.bill.items).forEach(add("ordered"));
      // A delivery without its own carton size uses the size written on the bill.
      Store.asPieces(a.chalans.flatMap((c) => c.items).map((item) => {
        const ordered = !item.perCarton && a.bill.items.find((i) => Store.itemKey(i) === Store.itemKey(item));
        return ordered ? { ...item, perCarton: ordered.perCarton } : item;
      })).forEach(add("done"));
      // In a completed deal only delivered goods were sold. Money given back for the rest is taken off.
      const extraPaid = Math.max(0, a.paid - a.bill.total);
      const back = a.settled ? Math.max(0, a.settled.amount - extraPaid) : 0;
      return [{
        client, date: a.bill.date, missing: !a.bill.total,
        amount: Math.max(0, Store.round(a.bill.total - back)),
        items: [...lines.values()].map((l) => ({
          product: l.product, unit: l.unit, pieces: Store.round(a.settled ? l.done : Math.max(l.ordered, l.done))
        })).filter((i) => i.pieces > 0)
      }];
    }));
  }

  // Adds up rows of [key, entry, value] and sorts them, largest first.
  function rank(rows) {
    const totals = new Map();
    rows.forEach(([k, entry, value]) => {
      const now = totals.get(k) || { ...entry, value: 0 };
      now.value = Store.round(now.value + value);
      totals.set(k, now);
    });
    return [...totals.values()].filter((r) => r.value > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  }

  const inUnit = (sale, unit) => sale.items.filter((i) => Store.unitOf(i) === unit);

  const topProducts = (list, unit) => rank(list.flatMap((s) => inUnit(s, unit).map((i) => {
    const saved = Store.productByLabel(i.product);
    return [Store.key(i.product), { name: saved ? Store.label(saved) : i.product }, i.pieces];
  })));

  const topClients = (list, by) => rank(list.map((s) => [
    s.client.id, { name: s.client.name, link: `#/due-delivery/${s.client.id}` },
    by === "Amount" ? s.amount : Store.sum(inUnit(s, by), (i) => i.pieces)
  ]));

  /* ---------- Page ---------- */

  const written = (by) => (value) => (by === "Amount" ? money(value) : plural(value, Store.UNITS[by]));

  function bars(rows, text) {
    const most = Math.max(...rows.map((r) => r.value));
    return `<ol class="bars">${rows.map((r) => `<li>
      <span class="bar-name">${r.link ? `<a href="${esc(r.link)}">${esc(r.name)}</a>` : esc(r.name)}</span>
      <b>${text(r.value)}</b>
      <span class="bar-track" aria-hidden="true"><i style="width:${most ? (r.value / most) * 100 : 0}%"></i></span></li>`).join("")}</ol>`;
  }

  function ranking(id, title, choices, make, empty) {
    const usable = choices.filter((by) => make(by).length);
    const by = usable.includes(show[id]) ? show[id] : usable[0];
    const rows = by ? make(by) : [];
    return `<section class="panel">
      <div class="toolbar"><h2>${title}</h2>
        ${usable.length > 1 ? `<div class="tabs" role="group" aria-label="${title}, measured by">${usable.map((c) =>
          `<button type="button" data-home="${id}" data-value="${c}" aria-pressed="${c === by}">${c}</button>`).join("")}</div>` : ""}</div>
      ${rows.length ? bars(rows.slice(0, TOP), written(by)) : `<p class="empty">${empty}</p>`}
      ${rows.length > TOP ? `<p class="more">Top ${TOP} of ${num(rows.length)}</p>` : ""}
    </section>`;
  }

  function monthly(all) {
    const [year, month] = today().split("-").map(Number);
    const rows = Array.from({ length: MONTHS }, (_, i) => {
      const first = new Date(year, month - MONTHS + i, 1);
      const id = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}`;
      return {
        name: first.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
        value: Store.sum(all.filter((s) => s.date.slice(0, 7) === id), (s) => s.amount)
      };
    });
    return `<section class="panel"><div class="toolbar"><h2>Sales by month</h2><span class="muted">Last ${MONTHS} months</span></div>
      ${rows.some((r) => r.value) ? bars(rows, money) : `<p class="empty">No sales with an amount in these months.</p>`}</section>`;
  }

  function homeView() {
    const inPeriod = PERIODS[show.period][1];
    const all = sales();
    const list = all.filter((s) => inPeriod(s.date));
    const units = Object.keys(Store.UNITS);
    const missing = list.filter((s) => s.missing).length;
    const total = (pick) => Store.sum(Store.clients, pick);
    const received = Store.sum(Store.data.payments.filter((p) => inPeriod(p.date)), (p) => Store.counted(p).amount);
    const deals = Store.clients.flatMap((c) => c.accounts).filter((a) => a.entries.length);
    const onBills = (part) => Store.tally(Store.asPieces(deals.flatMap((a) => a.items).map((i) => ({ ...i, pieces: i[part] }))));
    const unsized = new Map(list.flatMap((s) => inUnit(s, "Cartons")).map((i) => [Store.key(i.product), i.product]));
    const toPay = total((c) => c.toPay);
    const cheques = window.Cheques.waiting(window.Cheques.all());
    const unrated = total((c) => c.unrated);
    const none = "Nothing sold in this period.";
    return `
      <div class="title-row"><div><h1>Home</h1><p>Sales and what is still to do</p></div>
        <div class="tabs kinds" role="group" aria-label="Period">${Object.entries(PERIODS).map(([id, [label]]) =>
          `<button type="button" data-home="period" data-value="${id}" aria-pressed="${id === show.period}">${label}</button>`).join("")}</div></div>
      <dl class="figures">
        <div class="lead"><dt>Sales</dt><dd>${money(Store.sum(list, (s) => s.amount))}</dd>
          ${missing ? `<dd class="aside wait">${plural(missing, "sale")} without a full amount</dd>` : ""}</div>
        <div><dt>Payments received</dt><dd>${money(received)}</dd></div>
        <div><dt>Goods sold</dt><dd>${quantity(Store.tally(list.flatMap((s) => s.items)))}</dd></div>
        <div><dt>Clients who bought</dt><dd>${num(new Set(list.map((s) => s.client.id)).size)}</dd></div>
      </dl>
      ${unsized.size ? `<p class="callout">Pieces in one carton is not set for ${[...unsized.values()].map(esc).join(", ")}, so these cartons are not counted as pieces.
        Set it in <a href="#/catalog">Catalog</a>, or edit the bill or chalan.</p>` : ""}
      <div class="halves">
        ${ranking("products", "Top products", units, (by) => topProducts(list, by), none)}
        ${ranking("clients", "Top clients", ["Amount", ...units], (by) => topClients(list, by), none)}
      </div>
      <div class="halves">
        ${monthly(all)}
        <section class="panel"><div class="toolbar"><h2>Still to do</h2><a class="muted" href="#/due-delivery">Due delivery</a></div>
          <dl class="todo">
            <div><dt>Open advance left to deliver</dt><dd>${money(total((c) => c.due))}</dd></div>
            <div><dt>Left to deliver on bills</dt><dd>${quantity(onBills("left"), onBills("pieces"))}</dd></div>
            <div><dt>Still to get from clients</dt><dd class="${toPay ? "bad" : ""}">${money(toPay)}</dd></div>
            <div><dt><a href="#/party-ledger">Still to get in Party Ledger</a></dt><dd class="${window.Party.toGet() ? "bad" : ""}">${money(window.Party.toGet())}</dd></div>
            <div><dt>Chalans without a rate</dt><dd class="${unrated ? "wait" : ""}">${num(unrated)}</dd></div>
            <div><dt><a href="#/cheques">Cheques not passed yet</a></dt><dd class="${cheques.length ? "wait" : ""}">${cheques.length ? `${money(window.Cheques.total(cheques))} (${num(cheques.length)})` : "0"}</dd></div>
            <div><dt>Deals in Complete pending</dt><dd>${num(deals.filter((a) => !a.open && !a.cheques).length)}</dd></div>
          </dl></section>
      </div>
      <p class="hint">A bill counts as sold on its bill date. Goods from an open advance count when they are delivered. Cartons are counted as pieces. Extra charges are not included.</p>`;
  }

  document.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-home]");
    if (!choice) return;
    const { home, value } = choice.dataset;
    show[home] = value;
    window.App.render();
    window.UI.$(`[data-home="${home}"][data-value="${value}"]`).focus();
  });

  window.Home = { view: homeView };
})();
