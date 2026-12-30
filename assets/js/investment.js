// The Investment section: money put into other companies, sorted by the year it is meant for.
(function () {
  "use strict";

  const { esc, num, money, date, today, plural, inWords, paidWith } = window.UI;
  const Store = window.Store;
  const ALL = "all";
  let shown = ""; // the chosen year, or ALL. Empty picks one.

  const every = () => Store.data.investments;
  const total = (list) => Store.sum(list, (i) => i.amount);
  const years = (list) => [...new Set(list.map((i) => i.year))].sort().reverse();
  const nextYear = () => String(Number(today().slice(0, 4)) + 1);
  const newestFirst = (a, b) => b.date.localeCompare(a.date);
  const linkTo = (company) => `#/investment/${encodeURIComponent(Store.key(company))}`;

  function year() {
    const list = years(every());
    if (shown === ALL || list.includes(shown)) return shown;
    return list.includes(nextYear()) ? nextYear() : list[0] || ALL;
  }

  const inYear = () => every().filter((i) => year() === ALL || i.year === year());

  const add = (label, { company = "", forYear = "" } = {}, style = "") =>
    `<button type="button" class="btn ${style}" data-act="investment" data-company="${esc(company)}" data-year="${esc(forYear)}">${label}</button>`;

  // One row for each company, the largest amount first.
  function companies(list) {
    const found = new Map();
    [...list].sort(newestFirst).forEach((i) => {
      const k = Store.key(i.company);
      if (!found.has(k)) found.set(k, { name: i.company, payments: [] });
      found.get(k).payments.push(i);
    });
    return [...found.values()].map((c) => ({ ...c, amount: total(c.payments) }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  }

  function rows(search) {
    const words = Store.key(search);
    const found = companies(inYear()).filter((c) => !words || Store.key(c.name).includes(words));
    if (!found.length) {
      return `<p class="empty">${every().length ? "No company matches your search in this list."
        : "No investments yet. Press New investment to add the first one."}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Company</th><th>Last payment</th><th class="n">Payments</th><th class="n">Invested</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((c) => `<tr>
        <td class="who"><a href="${linkTo(c.name)}">${esc(c.name)}</a>
          ${year() === ALL ? `<small>For ${years(c.payments).join(", ")}</small>` : ""}</td>
        <td class="last" data-label="Last payment">${date(c.payments[0].date)}</td>
        <td class="n" data-label="Payments">${num(c.payments.length)}</td>
        <td class="n key">${money(c.amount)}<small>${inWords(c.amount)}</small></td>
        <td class="act">${add("Add investment", { company: c.name, forYear: year() === ALL ? "" : year() }, "small")}</td>
      </tr>`).join("")}</tbody></table>`;
  }

  function listView(search) {
    const list = inYear();
    const now = year();
    return `
      <div class="title-row"><div><h1>Investment</h1><p>Sorted by the year the investment is for</p></div>
        <div class="actions">${add("New investment", { forYear: now === ALL ? "" : now }, "primary")}</div></div>
      ${every().length ? `<div class="tabs kinds" role="group" aria-label="Investment for year">${[...years(every()), ALL].map((y) =>
        `<button type="button" data-invest-year="${esc(y)}" aria-pressed="${y === now}">${y === ALL ? "All years" : esc(y)}</button>`).join("")}</div>` : ""}
      <dl class="figures">
        <div class="lead"><dt>${now === ALL ? "Invested in all years" : `Invested for ${esc(now)}`}</dt><dd>${money(total(list))}</dd>
          <dd class="aside">${inWords(total(list))}</dd></div>
        <div><dt>Companies</dt><dd>${num(companies(list).length)}</dd></div>
        <div><dt>Paid by cash</dt><dd>${money(Store.sum(list, (i) => i.cash))}</dd></div>
        <div><dt>Paid by bank</dt><dd>${money(Store.sum(list, (i) => i.bank))}</dd></div>
      </dl>
      <section class="panel">
        <div class="toolbar"><h2>Companies</h2>
          <input type="search" id="search" aria-label="Search company" placeholder="Search company" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  function yearPanel(company, y) {
    const list = company.payments.filter((i) => i.year === y);
    return `<section class="panel">
      <div class="toolbar year-head"><h2>For ${esc(y)}</h2>${add("Add investment", { company: company.name, forYear: y }, "small")}</div>
      <table class="clients invested">
        <thead><tr><th>Date</th><th>Paid by</th><th>Note</th><th class="n">Amount</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${list.map((i) => {
          const [way, numbers] = paidWith(i);
          return `<tr>
            <td class="who"><b>${date(i.date)}</b></td>
            <td data-label="Paid by">${esc(way)}${numbers ? `<small>${esc(numbers)}</small>` : ""}
              ${i.cash && i.bank ? `<small>${money(i.cash)} cash, ${money(i.bank)} bank</small>` : ""}</td>
            <td ${i.note ? `data-label="Note"` : ""}>${esc(i.note)}</td>
            <td class="n key">${money(i.amount)}<small>${inWords(i.amount)}</small></td>
            <td class="act"><button type="button" class="btn link" data-act="investment" data-id="${esc(i.id)}">Edit</button></td></tr>`;
        }).join("")}</tbody></table>
      <p class="year-total"><span>Total for ${esc(y)}</span><b>${money(total(list))}</b><small>${inWords(total(list))}</small></p>
    </section>`;
  }

  const company = (id) => companies(every()).find((c) => Store.key(c.name) === id);

  function companyView(c) {
    return `<a class="back" href="#/investment">All companies</a>
      <div class="title-row"><div><h1>${esc(c.name)}</h1>
        <p>${money(c.amount)} invested in ${plural(c.payments.length, "payment")}</p></div>
        <div class="actions">${add("Add investment", { company: c.name }, "primary")}</div></div>
      ${years(c.payments).map((y) => yearPanel(c, y)).join("")}`;
  }

  document.addEventListener("click", (event) => {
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
