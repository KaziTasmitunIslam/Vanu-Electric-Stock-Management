// The Investment section: companies by year, and the money invested in each of them.
(function () {
  "use strict";

  const { esc, num, money, date, today, inWords, paidWith } = window.UI;
  const Store = window.Store;
  const ALL = "all";
  let shown = ""; // the chosen year, or ALL. Empty picks one.

  const nextYear = () => String(Number(today().slice(0, 4)) + 1);
  const linkTo = (id) => `#/investment/${encodeURIComponent(id)}`;

  // Every company with its investments, the newest first.
  const companies = () => Store.data.companies.map((c) => {
    const payments = Store.data.investments.filter((i) => i.companyId === c.id).sort((a, b) => b.date.localeCompare(a.date));
    return {
      ...c, payments, amount: Store.sum(payments, (i) => i.amount),
      cash: Store.sum(payments, (i) => i.cash), bank: Store.sum(payments, (i) => i.bank)
    };
  });
  const company = (id) => companies().find((c) => c.id === id);
  const details = (c) => [c.owner, c.phone, c.address].filter(Boolean);

  const years = () => [...new Set(Store.data.companies.map((c) => c.year))].sort().reverse();

  function year() {
    const list = years();
    if (shown === ALL || list.includes(shown)) return shown;
    return list.includes(nextYear()) ? nextYear() : list[0] || ALL;
  }

  const inYear = () => companies().filter((c) => year() === ALL || c.year === year());

  const button = (label, act, data = {}, style = "") =>
    `<button type="button" class="btn ${style}" data-act="${act}" ${Object.entries(data)
      .map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")}>${label}</button>`;

  function rows(search) {
    const words = Store.key(search);
    const found = inYear().filter((c) => !words || [c.name, ...details(c), c.note].some((v) => Store.key(v).includes(words)))
      .sort((a, b) => b.year.localeCompare(a.year) || b.amount - a.amount || a.name.localeCompare(b.name));
    if (!found.length) {
      return `<p class="empty">${Store.data.companies.length ? "No company matches your search in this list."
        : "No companies yet. Press New company, then add the investments inside it."}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Company</th><th>Last payment</th><th class="n">Payments</th><th class="n">Invested</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((c) => {
        const about = [year() === ALL ? `For ${c.year}` : "", ...details(c)].filter(Boolean).join(" · ");
        return `<tr>
          <td class="who"><a href="${linkTo(c.id)}">${esc(c.name)}</a>${about ? `<small>${esc(about)}</small>` : ""}</td>
          <td class="last" data-label="Last payment">${c.payments.length ? date(c.payments[0].date) : "–"}</td>
          <td class="n" data-label="Payments">${num(c.payments.length)}</td>
          <td class="n key">${money(c.amount)}<small>${inWords(c.amount)}</small></td>
          <td class="act">${button("Add investment", "investment", { company: c.id }, "small")}</td>
        </tr>`;
      }).join("")}</tbody></table>`;
  }

  const figures = (label, amount, cash, bank, count = "") => `<dl class="figures ${count ? "" : "three"}">
      <div class="lead"><dt>${label}</dt><dd>${money(amount)}</dd><dd class="aside">${inWords(amount)}</dd></div>
      ${count}
      <div><dt>Paid by cash</dt><dd>${money(cash)}</dd></div>
      <div><dt>Paid by bank</dt><dd>${money(bank)}</dd></div>
    </dl>`;

  function listView(search) {
    const list = inYear();
    const now = year();
    const total = (part) => Store.sum(list, (c) => c[part]);
    return `
      <div class="title-row"><div><h1>Investment</h1><p>Sorted by the year the investment is for</p></div>
        <div class="actions">${button("New company", "company", { year: now === ALL ? "" : now }, "primary")}</div></div>
      ${years().length ? `<div class="tabs kinds" role="group" aria-label="Investment for year">${[...years(), ALL].map((y) =>
        `<button type="button" data-invest-year="${esc(y)}" aria-pressed="${y === now}">${y === ALL ? "All years" : esc(y)}</button>`).join("")}</div>` : ""}
      ${figures(now === ALL ? "Invested in all years" : `Invested for ${esc(now)}`, total("amount"), total("cash"), total("bank"),
        `<div><dt>Companies</dt><dd>${num(new Set(list.map((c) => Store.key(c.name))).size)}</dd></div>`)}
      <section class="panel">
        <div class="toolbar"><h2>Companies</h2>
          <input type="search" id="search" aria-label="Search company" placeholder="Search company" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  function companyView(c) {
    const others = companies().filter((o) => o.id !== c.id && Store.key(o.name) === Store.key(c.name))
      .sort((a, b) => b.year.localeCompare(a.year));
    return `<a class="back" href="#/investment">All companies</a>
      <div class="title-row"><div><h1>${esc(c.name)}</h1>
        <p>${esc([`Investment for ${c.year}`, ...details(c)].join(" · "))}</p>
        ${c.note ? `<p class="company-note"><b>Note for ${esc(c.year)}:</b> ${esc(c.note)}</p>` : ""}
        ${others.length ? `<p>Other years: ${others.map((o) => `<a href="${linkTo(o.id)}">${esc(o.year)}</a>`).join(", ")}</p>` : ""}</div>
        <div class="actions">${button("Edit company", "company", { id: c.id })}${button("Add investment", "investment", { company: c.id }, "primary")}</div></div>
      ${figures(`Invested for ${esc(c.year)}`, c.amount, c.cash, c.bank)}
      <section class="panel"><div class="toolbar"><h2>Investments</h2></div>
      ${!c.payments.length ? `<p class="empty">No investment yet. Press Add investment to enter the first one.</p>` : `<table class="clients invested">
        <thead><tr><th>Date</th><th>Paid by</th><th class="n">Amount</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${c.payments.map((i) => {
          const [way, numbers] = paidWith(i);
          return `<tr>
            <td class="who"><b>${date(i.date)}</b>${i.note ? `<small>${esc(i.note)}</small>` : ""}</td>
            <td data-label="Paid by">${esc(way)}${numbers ? `<small>${esc(numbers)}</small>` : ""}
              ${i.cash && i.bank ? `<small>${money(i.cash)} cash, ${money(i.bank)} bank</small>` : ""}</td>
            <td class="n key">${money(i.amount)}<small>${inWords(i.amount)}</small></td>
            <td class="act">${button("Edit", "investment", { company: c.id, id: i.id }, "link")}</td></tr>`;
        }).join("")}</tbody></table>`}</section>`;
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
