// The Investment section: companies by year, and the money invested in each of them.
(function () {
  "use strict";

  const { esc, num, money, date, today, inWords, paidWith, plural, button } = window.UI;
  const Store = window.Store;
  const ALL = "all";
  let shown = ""; // the chosen year, or ALL. Empty picks one.
  const STATUS = { running: ["Running", (c) => !c.closed], closed: ["Closed", (c) => Boolean(c.closed)], all: ["All", () => true] };
  let status = "running";

  const nextYear = () => String(Number(today().slice(0, 4)) + 1);
  const linkTo = (id) => `#/investment/${encodeURIComponent(id)}`;

  // Every entry with its investments, the newest first. One entry is a company in one year, or one of
  // its contracts in that year.
  const companies = () => Store.data.companies.map((c) => {
    const entries = Store.data.investments.filter((i) => i.companyId === c.id);
    const total = (kind) => Store.sum(entries.filter((i) => i.kind === kind), (i) => Store.counted(i).amount);
    const moneyIn = entries.filter((i) => i.kind === "Invested");
    const [paid, returned, cashback] = ["Invested", "Returned", "Cashback"].map(total);
    const goods = Store.data.goods.filter((g) => g.companyId === c.id);
    const inGoods = Store.sum(goods.filter((g) => !g.client), (g) => g.amount || 0);
    const byClients = Store.sum(goods.filter((g) => g.client), (g) => g.amount);
    const amount = Store.round(paid + inGoods + byClients);
    const newest = (list) => list.sort((a, b) => b.date.localeCompare(a.date));

    return {
      ...c, entries: newest([...entries, ...goods]), payments: newest([...moneyIn, ...goods]), goods, inGoods, byClients, amount, returned, cashback, net: Store.round(amount - returned - cashback),
      cash: Store.sum(moneyIn, (i) => i.cash), bank: Store.sum(moneyIn, (i) => Store.counted(i).bank)
    };
  });
  const company = (id) => companies().find((c) => c.id === id);
  const same = (a, b) => Store.key(a.name) === Store.key(b.name);
  const contractName = (c) => (c.contract ? `Contract ${c.contract}` : "No contract");
  const details = (c) => [c.owner, c.phone, c.address].filter(Boolean);

  const years = () => [...new Set(Store.data.companies.map((c) => c.year))].sort().reverse();

  function year() {
    const list = years();
    if (shown === ALL || list.includes(shown)) return shown;
    return list.includes(nextYear()) ? nextYear() : list[0] || ALL;
  }

  const inYear = () => companies().filter((c) => year() === ALL || c.year === year());

  const mark = (c) => (c.closed ? `<span class="status done">Closed</span>` : `<span class="status due">Running</span>`);

  function rows(search) {
    const words = Store.key(search);
    const list = inYear();
    // The contracts of one company stay together, the company with the most invested first.
    const whole = (c) => Store.sum(list.filter((o) => o.year === c.year && same(o, c)), (o) => o.amount);
    const found = list.filter(STATUS[status][1]).filter((c) => !words || [c.name, ...details(c), c.contract, c.note, ...c.goods.flatMap((g) => [g.billNo, g.client])].some((v) => Store.key(v).includes(words)))
      .map((c) => ({ ...c, whole: whole(c) }))
      .sort((a, b) => b.year.localeCompare(a.year) || b.whole - a.whole || Store.key(a.name).localeCompare(Store.key(b.name))
        || a.contract.localeCompare(b.contract, undefined, { numeric: true }));
    if (!found.length) {
      return `<p class="empty">${Store.data.companies.length ? (words ? "No company matches your search in this list." : status === "closed" ? "Nothing is closed yet." : "Nothing is running here.")
        : "No companies yet. Press New company, then add the investments inside it."}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Company</th><th>Last payment</th><th class="n">Payments</th><th class="n">Invested</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((c) => {
        const about = [year() === ALL ? `For ${c.year}` : "", ...details(c)].filter(Boolean).join(" · ");
        return `<tr>
          <td class="who"><a href="${linkTo(c.id)}">${esc(c.name)}</a>${c.contract ? `<small class="contract">${esc(contractName(c))}</small>` : ""}${about ? `<small>${esc(about)}</small>` : ""}
            <div class="marks">${mark(c)}${c.closed ? ` <small>${date(c.closed)}</small>` : ""}</div></td>
          <td class="last" data-label="Last payment">${c.payments.length ? date(c.payments[0].date) : "–"}</td>
          <td class="n" data-label="Payments">${num(c.payments.length)}</td>
          <td class="n key">${money(c.amount)}<small>${inWords(c.amount)}</small>${c.returned || c.cashback
            ? `<small>${money(Store.round(c.returned + c.cashback))} came back, net ${money(c.net)}</small>` : ""}${extras(c)}</td>
          <td class="act">${c.closed ? "" : button("Add investment", "investment", { company: c.id }, "small")}</td>
        </tr>`;
      }).join("")}</tbody></table>`;
  }

  function extras(c) {
    const clients = c.goods.filter((g) => g.client).length;
    const products = c.goods.length - clients;
    const cheques = window.Cheques.waiting(c.entries);
    return `${cheques.length ? `<small class="wait">${plural(cheques.length, "cheque")} not passed yet</small>` : ""}${products ? `<small>Products on ${plural(products, "bill")}</small>` : ""}${clients ? `<small>${plural(clients, "client payment")}</small>` : ""}`;
  }

  const figures = (label, { amount, cash, bank, inGoods, byClients }, count = "") => `<dl class="figures ${
    ["three", "", "five", "six"][Boolean(count) + Boolean(inGoods) + Boolean(byClients)]}">
      <div class="lead"><dt>${label}</dt><dd>${money(amount)}</dd><dd class="aside">${inWords(amount)}</dd></div>
      ${count}
      <div><dt>Paid by cash</dt><dd>${money(cash)}</dd></div>
      <div><dt>Paid by bank</dt><dd>${money(bank)}</dd></div>
      ${inGoods ? `<div><dt>Paid by product</dt><dd>${money(inGoods)}</dd></div>` : ""}
      ${byClients ? `<div><dt>Paid by clients</dt><dd>${money(byClients)}</dd></div>` : ""}
    </dl>`;

  // Money that came back. Only shown when there is some.
  const backFigures = (returned, cashback, net) => (!returned && !cashback ? "" : `<dl class="figures returns">
      <div><dt>Net invested</dt><dd>${money(net)}</dd></div>
      <div><dt>Money returned</dt><dd>${money(returned)}</dd></div>
      <div><dt>Cashback</dt><dd>${money(cashback)}</dd></div>
    </dl>`);
  const KINDS = { Returned: "Money returned", Cashback: "Cashback" };

  function listView(search) {
    const list = inYear();
    const now = year();
    const total = (part) => Store.sum(list, (c) => c[part]);
    return `
      <div class="title-row"><div><h1>Investment</h1><p>Sorted by the year the investment is for</p></div>
        <div class="actions">${button("New company", "company", { year: now === ALL ? "" : now }, "primary")}</div></div>
      ${years().length ? `<div class="tabs kinds" role="group" aria-label="Investment for year">${[...years(), ALL].map((y) =>
        `<button type="button" data-invest-year="${esc(y)}" aria-pressed="${y === now}">${y === ALL ? "All years" : esc(y)}</button>`).join("")}</div>` : ""}
      ${figures(now === ALL ? "Invested in all years" : `Invested for ${esc(now)}`, Object.fromEntries(["amount", "cash", "bank", "inGoods", "byClients"].map((k) => [k, total(k)])),
        `<div><dt>Companies</dt><dd>${num(new Set(list.map((c) => Store.key(c.name))).size)}</dd></div>`)}
      ${backFigures(total("returned"), total("cashback"), total("net"))}
      <section class="panel">
        <div class="toolbar"><div class="tabs" role="group" aria-label="Show companies">${Object.entries(STATUS).map(([id, [label, test]]) =>
          `<button type="button" data-invest-status="${id}" aria-pressed="${id === status}">${label} <span>${list.filter(test).length}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search company" placeholder="Search company or contract" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  function companyView(c) {
    const others = companies().filter((o) => o.id !== c.id && same(o, c))
      .sort((a, b) => b.year.localeCompare(a.year) || a.contract.localeCompare(b.contract, undefined, { numeric: true }));
    const siblings = others.filter((o) => o.year === c.year);
    const elsewhere = others.filter((o) => o.year !== c.year);
    const links = (list, label) => list.map((o) => `<a href="${linkTo(o.id)}">${esc(label(o))}</a>${o.closed ? " (closed)" : ""}`).join(", ");
    const place = [c.year, c.contract && `contract ${c.contract}`].filter(Boolean).join(", ");
    return `<a class="back" href="#/investment">All companies</a>
      <div class="title-row"><div><h1>${esc(c.name)}</h1>
        <div class="marks">${mark(c)}${c.closed ? ` <small>Closed on ${date(c.closed)}</small>` : ""}</div>
        <p>${esc([`Investment for ${c.year}`, ...(c.contract || siblings.length ? [contractName(c)] : []), ...details(c)].join(" · "))}</p>
        ${c.note ? `<p class="company-note"><b>Note for ${esc(place)}:</b> ${esc(c.note)}</p>` : ""}
        ${siblings.length ? `<p>Other contracts for ${esc(c.year)}: ${links(siblings, (o) => o.contract || "No contract")}</p>` : ""}
        ${elsewhere.length ? `<p>Other years: ${links(elsewhere, (o) => [o.year, o.contract && `(${o.contract})`].filter(Boolean).join(" "))}</p>` : ""}</div>
        <div class="actions">${c.closed ? button("Open again", "reopenCompany", { id: c.id })
          : button("Edit company", "company", { id: c.id }) + button("Mark as closed", "closeCompany", { id: c.id })}${
          button("Add contract", "company", { company: c.id, year: c.year }, c.closed ? "primary" : "")}${

          c.closed ? "" : button("Add investment", "investment", { company: c.id }, "primary")}</div></div>
      ${figures(`Invested for ${esc(place)}`, c, siblings.length
        ? `<div><dt>All contracts for ${esc(c.year)}</dt><dd>${money(Store.sum([c, ...siblings], (o) => o.amount))}</dd></div>` : "")}
      ${backFigures(c.returned, c.cashback, c.net)}
      ${window.Cheques.notice(c.entries)}
      <section class="panel"><div class="toolbar"><h2>${c.returned || c.cashback ? "Investments and money back" : "Investments"}</h2>${c.entries.length ? button("Add money back", "moneyBack", { company: c.id }, "small") : ""}</div>
      ${!c.entries.length ? `<p class="empty">No investment yet.${c.closed ? "" : " Press Add investment to enter the first one."}</p>` : `<table class="clients invested">
        <thead><tr><th>Date</th><th>Paid by</th><th class="n">Amount</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${c.entries.map((i) => {
          if (i.items) return goodsRow(c, i);
          const [way, numbers] = paidWith(i);
          const back = KINDS[i.kind];
          return `<tr>
            <td class="who"><b>${date(i.date)}</b>${back ? `<div class="marks"><span class="status part">${back}</span></div>` : ""}${i.note ? `<small>${esc(i.note)}</small>` : ""}</td>
            <td data-label="${back ? "Received by" : "Paid by"}">${esc(way)}${numbers ? `<small>${esc(numbers)}</small>` : ""}
              ${i.cash && i.bank ? `<small>${money(i.cash)} cash, ${money(i.bank)} bank</small>` : ""}${window.Cheques.mark("investments", i)}</td>
            <td class="n key">${money(back ? -i.amount : i.amount)}<small>${inWords(i.amount)}</small></td>
            <td class="act">${c.closed && !back ? "" : button("Edit", back ? "moneyBack" : "investment", { company: c.id, id: i.id }, "link")}</td></tr>`;
        }).join("")}</tbody></table>`}</section>`;
  }

  const goodsRow = (c, g) => `<tr>
      <td class="who"><b>${date(g.date)}</b></td>
      <td class="given">${g.client ? "Client" : "Product"}<small>Bill ${esc(g.billNo)}</small>
        <ul>${(g.client ? [g.client] : g.items.map((i) => i.product)).map((name) => `<li>${esc(name)}</li>`).join("")}</ul></td>
      <td class="n key">${g.amount ? `${money(g.amount)}<small>${inWords(g.amount)}</small>` : "–"}</td>
      <td class="act">${c.closed ? "" : button("Edit", "goods", { company: c.id, id: g.id }, "link")}</td></tr>`;

  document.addEventListener("click", (event) => {
    const group = event.target.closest("[data-invest-status]");
    if (group) {
      status = group.dataset.investStatus;
      window.App.render();
      window.UI.$(`[data-invest-status="${status}"]`).focus();
      return;
    }
    const choice = event.target.closest("[data-invest-year]");
    if (!choice) return;
    shown = choice.dataset.investYear;
    window.App.render();
    window.UI.$(`[data-invest-year="${shown}"]`).focus();
  });

  window.Investment = {
    rows, nextYear, linkTo, company,
    view: (id, search) => (company(id) ? companyView(company(id)) : listView(search)),
    show: (y) => { shown = y; }
  };
})();
