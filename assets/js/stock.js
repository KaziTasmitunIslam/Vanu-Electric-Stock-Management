// The Stock section: every catalog product with its daily entries of what was added and sold.
(function () {
  "use strict";

  const { esc, num, date, plural, button } = window.UI;
  const Store = window.Store;

  const linkTo = (id) => `#/stock/${encodeURIComponent(id)}`;
  const totalOf = (item) => Store.round(item.quantity * (item.unit === "Cartons" ? item.perCarton : 1));
  const sumOf = (items, kind) => Store.sum(items.filter((i) => i.kind === kind), totalOf);
  const count = (n, unit) => plural(n, unit === "Sets" ? "set" : "piece");

  // The entries of a product, oldest first. Each day starts with what the day before ended with, unless the
  // stock before was typed. "auto" is what it would be, or null on the first day. Code.gs does the same in refreshStock_().
  function days(productId, except = "") {
    let last = null;
    return Store.data.stock.filter((s) => s.productId === productId && s.id !== except)
      .sort((a, b) => a.date.localeCompare(b.date)).map((s) => {
        const auto = last;
        const before = s.how === "Auto" && auto !== null ? auto : s.before;
        const [added, sold] = ["Added", "Sold"].map((kind) => sumOf(s.items, kind));
        last = Store.round(before + added - sold);
        return { ...s, auto, before, added, sold, closing: last };
      });
  }

  // What the stock was before a date, or null when there is no earlier entry.
  function before(productId, day, except) {
    const earlier = days(productId, except).filter((s) => s.date < day).pop();
    return earlier ? { amount: earlier.closing, date: earlier.date } : null;
  }

  // The first entry decides whether a product is counted in pieces or sets.
  function product(p) {
    const list = days(p.id);
    const last = list[list.length - 1];
    return {
      ...p, label: Store.label(p), days: list, last, unit: list.length ? list[0].counted : "Pieces", stock: last ? last.closing : 0,
      added: Store.sum(list, (d) => d.added), sold: Store.sum(list, (d) => d.sold)
    };
  }
  const one = (id) => { const p = Store.product(id); return p && product(p); };

  // "= 4 cartons + 10 pieces", when the catalog knows the carton size.
  function cartons(p) {
    if (!p.perCarton || p.unit === "Sets" || p.stock < p.perCarton) return "";
    const whole = Math.floor(p.stock / p.perCarton);
    const loose = Store.round(p.stock - whole * p.perCarton);
    return `= ${plural(whole, "carton")}${loose ? ` + ${plural(loose, "piece")}` : ""}`;
  }

  const FILTERS = {
    all: ["All", () => true],
    in: ["In stock", (p) => p.stock > 0],
    out: ["Out of stock", (p) => p.last && p.stock <= 0],
    none: ["No entry yet", (p) => !p.last]
  };
  let filter = "all";

  function rows(search) {
    const words = Store.key(search);
    const all = Store.data.catalog.map(product);
    const found = all.filter(FILTERS[filter][1]).filter((p) => !words || [p.label, ...p.days.flatMap((d) => d.items.map((i) => i.chalanNo))]
      .some((v) => Store.key(v).includes(words)));
    if (!found.length) {
      return `<p class="empty">${!all.length ? "No products yet. Press New product to add the first one." : words ? "No product matches your search in this list." : "No products in this list."}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Product</th><th>Last entry</th><th class="n">Added</th><th class="n">Sold</th><th class="n">In stock</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((p) => `<tr>
        <td class="who"><a href="${linkTo(p.id)}">${esc(p.label)}</a></td>
        <td class="last" data-label="Last entry">${p.last ? date(p.last.date) : "–"}</td>
        <td class="n" data-label="Added">${p.last ? num(p.added) : "–"}</td>
        <td class="n" data-label="Sold">${p.last ? num(p.sold) : "–"}</td>
        <td class="n key ${p.stock < 0 ? "bad" : ""}">${p.last ? `${count(p.stock, p.unit)}<small>${cartons(p)}</small>` : "–"}</td>
        <td class="act">${button("Add entry", "stock", { product: p.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  function listView(search) {
    const all = Store.data.catalog.map(product);
    const total = (unit) => Store.sum(all.filter((p) => p.last && p.unit === unit), (p) => p.stock);
    const sets = all.some((p) => p.last && p.unit === "Sets");
    const size = (id) => all.filter(FILTERS[id][1]).length;
    return `
      <div class="title-row"><div><h1>Stock</h1><p>What was added, what was sold and what is left of each product</p></div>
        <div class="actions">${button("New product", "product", {}, "primary")}</div></div>
      <dl class="figures three">
        <div class="lead"><dt>Total in stock</dt><dd>${count(total("Pieces"), "Pieces")}</dd>${sets ? `<dd class="aside">and ${count(total("Sets"), "Sets")}</dd>` : ""}</div>
        <div><dt>Products in stock</dt><dd>${num(size("in"))}</dd></div>
        <div><dt>Out of stock</dt><dd>${num(size("out"))}</dd></div>
      </dl>
      <section class="panel">
        <div class="toolbar"><div class="tabs" role="group" aria-label="Show products">${Object.entries(FILTERS).map(([id, [label]]) =>
          `<button type="button" data-stock-filter="${id}" aria-pressed="${id === filter}">${label} <span>${size(id)}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search product or chalan" placeholder="Search product or chalan" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  // The chalans under a day's total: "Chalan 2301: 4 cartons".
  const chalans = (day, kind) => day.items.filter((i) => i.kind === kind).map((i) =>
    `<small>Chalan ${esc(i.chalanNo)}: ${plural(i.quantity, Store.UNITS[Store.unitOf(i)])}</small>`).join("");

  function beforeNote(d) {
    if (d.how === "Edited") return `<small><b>Edited</b>${d.auto === null ? "" : ` from ${num(d.auto)}`}: ${esc(d.reason)}</small>`;
    return d.how === "Start" ? "<small>First count</small>" : "";
  }

  function productView(p) {
    const cell = (d, kind, n) => `<td class="n" data-label="${kind}">${n ? num(n) : "–"}${chalans(d, kind)}</td>`;
    return `<a class="back" href="#/stock">All products</a>
      <div class="title-row"><div><h1>${esc(p.label)}</h1>
        <p>${p.last ? `Last entry on ${date(p.last.date)}. Counted in ${p.unit.toLowerCase()}` : "No entry yet"}${p.perCarton ? `. ${num(p.perCarton)} pieces in one carton` : ""}</p></div>
        <div class="actions">${button("Edit product", "product", { id: p.id })}${button("Add entry", "stock", { product: p.id }, "primary")}</div></div>
      <dl class="figures three">
        <div class="lead"><dt>In stock now</dt><dd class="${p.stock < 0 ? "bad" : ""}">${count(p.stock, p.unit)}</dd><dd class="aside">${cartons(p)}</dd></div>
        <div><dt>Total added</dt><dd>${num(p.added)}</dd></div>
        <div><dt>Total sold</dt><dd>${num(p.sold)}</dd></div>
      </dl>
      <section class="panel"><div class="toolbar"><h2>Daily entries</h2></div>
      ${!p.days.length ? `<p class="empty">No entry yet. Press Add entry and type how many you have now.</p>` : `<table class="clients invested stock-days">
        <thead><tr><th>Date</th><th class="n">Before</th><th class="n">Added</th><th class="n">Sold</th><th class="n">In stock</th>
          <th><span class="sr">Action</span></th></tr></thead>
        <tbody>${[...p.days].reverse().map((d) => `<tr>
          <td class="who"><b>${date(d.date)}</b></td>
          <td class="n" data-label="Before">${num(d.before)}${beforeNote(d)}</td>
          ${cell(d, "Added", d.added)}${cell(d, "Sold", d.sold)}
          <td class="n key ${d.closing < 0 ? "bad" : ""}">${count(d.closing, p.unit)}</td>
          <td class="act">${button("Edit", "stock", { product: p.id, id: d.id }, "link")}</td></tr>`).join("")}</tbody></table>`}</section>`;
  }

  document.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-stock-filter]");
    if (!choice) return;
    filter = choice.dataset.stockFilter;
    window.App.render();
    window.UI.$(`[data-stock-filter="${filter}"]`).focus();
  });

  window.Stock = {
    rows, linkTo, before, one, sumOf, count,
    view: (id, search) => (one(id) ? productView(one(id)) : listView(search))
  };
})();
