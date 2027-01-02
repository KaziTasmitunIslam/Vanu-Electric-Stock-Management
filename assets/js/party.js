// The Party Ledger section: the bills each client took, what they paid and what they still have to pay.
(function () {
  "use strict";

  const { esc, num, money, date, today, inWords, paidWith, button } = window.UI;
  const Store = window.Store;

  const linkTo = (id) => `#/party-ledger/${encodeURIComponent(id)}`;
  const FILTERS = { all: ["All", () => true], due: ["Still to get", (p) => p.due > 0], clear: ["Nothing to get", (p) => p.due <= 0] };
  let filter = "all";
  const ALL = "all";
  let shown = ""; // the chosen year, or ALL. Empty is this year.

  // Oldest first, and on one day the bills before the payments. "left" is what the client had to pay after that entry.
  const order = (a, b) => a.date.localeCompare(b.date) || Boolean(b.bill) - Boolean(a.bill);
  // "auto" is what was still to get before it, and "adjust" is added when someone changed that by hand.
  // It starts with the "opening" amount typed in the client's first entry.
  function run(p, list) {
    let left = p.opening;
    return list.filter((e) => e.partyId === p.id).sort(order).map((e) => {
      const auto = left;
      const before = Store.round(auto + e.adjust);
      left = Store.round(before + (e.bill || -(e.less || Store.counted(e).amount)));
      return { ...e, auto, before, left };
    });
  }
  function withTotals(p) {
    const entries = run(p, Store.data.ledger);
    return { ...p, ...totals(entries), due: entries.length ? entries[entries.length - 1].left : p.opening, start: p.opening, first: true, known: true };
  }
  // What is still to get before an entry that is being typed.
  function dueBefore(p, draft) {
    const list = Store.data.ledger.map((e) => (e.id === draft.id ? { ...e, ...draft } : e));
    if (!list.some((e) => e.id === draft.id)) list.push({ cash: 0, bank: 0, less: 0, adjust: 0, partyId: p.id, ...draft });
    return run(p, list).find((e) => e.id === draft.id).auto;
  }
  function totals(entries) {
    const payments = entries.filter((e) => !e.bill && !e.less);
    const total = (part) => Store.sum(payments, (e) => Store.counted(e)[part]);
    return { entries, payments, billed: Store.sum(entries, (e) => e.bill), less: Store.sum(entries, (e) => e.less), paid: total("amount"), cash: total("cash"), bank: total("bank") };
  }
  const parties = () => Store.data.parties.map(withTotals);
  const party = (id) => parties().find((p) => p.id === id);

  const yearOf = (e) => e.date.slice(0, 4);
  const thisYear = () => today().slice(0, 4);
  // Every year with an entry, and this year.
  const years = () => [...new Set([thisYear(), ...Store.data.ledger.map(yearOf)])].sort().reverse();
  const year = () => (shown === ALL || years().includes(shown) ? shown : thisYear());
  // The newest year shows what is still to get now. An older one shows what was still to get when it ended.
  const isNow = (y) => y === ALL || y === years()[0];

  // The same client for one year. What was still to get at the end of a year is what the next one starts with.
  function inYear(p, y) {
    if (y === ALL) return p;
    const until = p.entries.filter((e) => yearOf(e) <= y);
    const earlier = until.filter((e) => yearOf(e) < y).pop();
    const known = until.length > 0 || isNow(y);
    const opening = known ? p.opening : 0;
    return {
      ...p, ...totals(until.filter((e) => yearOf(e) === y)), start: earlier ? earlier.left : opening, first: !earlier,
      due: until.length ? until[until.length - 1].left : opening, known
    };
  }
  // An older year leaves out the clients who had nothing in the ledger yet.
  const listed = () => parties().map((p) => inYear(p, year())).filter((p) => p.known);

  const yearTabs = () => `<div class="tabs kinds" role="group" aria-label="Ledger of year">${[...years(), ALL].map((y) =>
    `<button type="button" data-party-year="${esc(y)}" aria-pressed="${y === year()}">${y === ALL ? "All years" : esc(y)}</button>`).join("")}</div>`;
  const inThat = (y) => (y === ALL ? "" : ` in ${esc(y)}`);
  const about = (p) => [p.phone, p.address].filter(Boolean).join(" · ");
  // A client who paid more than the bills has money left with us.
  const dueText = (due) => (due < 0 ? `${money(-due)}<small>Client paid extra</small>` : money(due));

  function rows(search) {
    const words = Store.key(search);
    const all = listed();
    const found = all.filter(FILTERS[filter][1])
      .filter((p) => !words || [p.name, about(p), ...p.entries.map((e) => e.billNo)].some((v) => Store.key(v).includes(words)))
      .sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
    if (!found.length) {
      return `<p class="empty">${!all.length ? Store.data.parties.length ? "No client had a bill or payment yet in this year." : "No clients yet. Press New client, then add the bills and payments inside it."
        : words ? "No client or bill matches your search in this list." : "No client in this list."}</p>`;
    }
    return `<table class="clients owed">
      <thead><tr><th>Client</th><th>Last entry</th><th class="n">Total bills</th><th class="n">Received</th><th class="n">${isNow(year()) ? "Still to get" : `Still to get at end of ${esc(year())}`}</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((p) => `<tr>
        <td class="who"><a href="${linkTo(p.id)}">${esc(p.name)}</a><small>${esc(about(p))}</small></td>
        <td class="last" data-label="Last entry">${p.entries.length ? date(p.entries[p.entries.length - 1].date) : "–"}</td>
        <td class="n" data-label="Total bills">${money(p.billed)}</td>
        <td class="n" data-label="Received">${money(p.paid)}${p.less ? `<small>${money(p.less)} less</small>` : ""}</td>
        <td class="n key">${dueText(p.due)}</td>
        <td class="act">${button("Add bill", "partyBill", { party: p.id }, "small")} ${button("Receive payment", "partyPayment", { party: p.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  function listView(search) {
    const y = year();
    const all = listed();
    const total = (pick) => Store.sum(all, pick);
    const get = owed(all);
    return `
      <div class="title-row"><div><h1>Party Ledger</h1><p>What each client took, what you received and what you will still get</p></div>
        <div class="actions">${button("New client", "party", {}, "primary")}</div></div>
      ${yearTabs()}
      <dl class="figures ${total((p) => p.less) ? "five" : ""}">
        <div class="lead"><dt>${isNow(y) ? "Still to get from clients" : `Still to get at the end of ${esc(y)}`}</dt><dd>${money(get)}</dd><dd class="aside">${inWords(get)}</dd></div>
        <div><dt>Total bills${inThat(y)}</dt><dd>${money(total((p) => p.billed))}</dd></div>
        <div><dt>Received${inThat(y)}</dt><dd>${money(total((p) => p.paid))}</dd></div>
        ${total((p) => p.less) ? `<div><dt>Less amount${inThat(y)}</dt><dd>${money(total((p) => p.less))}</dd></div>` : ""}
        <div><dt>Clients who owe you</dt><dd>${num(all.filter(FILTERS.due[1]).length)}</dd></div>
      </dl>
      <section class="panel">
        <div class="toolbar"><div class="tabs" role="group" aria-label="Show clients">${Object.entries(FILTERS).map(([id, [label, test]]) =>
          `<button type="button" data-party-filter="${id}" aria-pressed="${id === filter}">${label} <span>${num(all.filter(test).length)}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search client or bill" placeholder="Search client or bill" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  function entryRow(p, e) {
    const [way, numbers] = e.bill ? [`Bill ${e.billNo}`, ""] : e.less ? ["Less amount", ""] : paidWith(e);
    return `<tr>
      <td class="who"><b>${date(e.date)}</b></td>
      <td data-label="${e.bill ? "Took products" : e.less ? "Less" : "Payment"}">${esc(way)}${[numbers, e.note].filter(Boolean).map((t) => `<small>${esc(t)}</small>`).join("")}
        ${e.adjust ? `<small><b>Edited</b> still to get before, from ${amountText(e.auto)} to ${amountText(e.before)}: ${esc(e.reason)}</small>` : ""}
        ${e.cash && e.bank ? `<small>${money(e.cash)} cash, ${money(e.bank)} bank</small>` : ""}${e.bill ? "" : window.Cheques.mark("ledger", e)}</td>
      <td class="n ${e.bill ? "" : "none"}" data-label="Bill amount">${e.bill ? money(e.bill) : "–"}</td>
      <td class="n ${e.bill ? "none" : ""}" data-label="${e.less ? "Amount" : "Received"}">${e.bill ? "–" : e.less ? `${money(e.less)}<small>Less</small>` : `${money(e.amount)}${Store.waitingCheque(e) ? "<small>Not counted yet</small>" : ""}`}</td>
      <td class="n key" data-label="Still to get">${dueText(e.left)}</td>
      <td class="act">${button("Edit", e.bill ? "partyBill" : e.less ? "partyLess" : "partyPayment", { party: p.id, id: e.id }, "link")}</td></tr>`;
  }

  const amountText = (due) => (due < 0 ? `${money(-due)} extra` : money(due));

  // The first line of a year: what the client still had to pay from before.
  const startRow = (p, y) => `<tr>
      <td class="who"><b>${p.first ? "At the start" : `Before ${esc(y)}`}</b></td><td data-label="Details">${p.first ? "Still to get before the first entry" : "From the years before"}</td>
      <td class="n none">–</td><td class="n none">–</td><td class="n key" data-label="Still to get">${dueText(p.start)}</td><td class="act"></td></tr>`;

  function partyView(whole) {
    const y = year();
    const p = inYear(whole, y);
    const before = y !== ALL || p.start;
    const at = isNow(y) ? "" : ` at the end of ${esc(y)}`;
    return `<a class="back" href="#/party-ledger">All clients</a>
      <div class="title-row"><div><h1>${esc(p.name)}</h1><p>${esc(about(p)) || "No number or address saved"}</p></div>
        <div class="actions">${button("Edit client", "party", { id: p.id })}${button("Less amount", "partyLess", { party: p.id })}${button("Receive payment", "partyPayment", { party: p.id })}${button("Add bill", "partyBill", { party: p.id }, "primary")}</div></div>
      ${yearTabs()}
      <dl class="figures ${["", "five", "six"][(before ? 1 : 0) + (p.less ? 1 : 0)]}">
        <div class="lead"><dt>${p.due < 0 ? "Client paid extra" : "Still to get"}${at}</dt><dd>${money(Math.abs(p.due))}</dd><dd class="aside">${inWords(Math.abs(p.due))}</dd></div>
        ${!before ? "" : `<div><dt>${p.start < 0 ? "Client paid extra" : "To get"} from before</dt><dd>${money(Math.abs(p.start))}</dd></div>`}
        <div><dt>Total bills${inThat(y)}</dt><dd>${money(p.billed)}</dd></div>
        ${p.less ? `<div><dt>Less amount${inThat(y)}</dt><dd>${money(p.less)}</dd></div>` : ""}
        <div><dt>Received by cash</dt><dd>${money(p.cash)}</dd></div>
        <div><dt>Received by bank</dt><dd>${money(p.bank)}</dd></div>
      </dl>
      ${window.Cheques.notice(p.payments)}
      <section class="panel"><div class="toolbar"><h2>Bills and payments${inThat(y)}</h2></div>
      ${!p.entries.length && !p.start ? `<p class="empty">Nothing here yet${inThat(y)}. Press Add bill when the client takes products.</p>` : `<table class="clients invested party">
        <thead><tr><th>Date</th><th>Details</th><th class="n">Bill amount</th><th class="n">Received</th><th class="n">Still to get</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${p.start ? startRow(p, y) : ""}${p.entries.map((e) => entryRow(p, e)).join("")}</tbody></table>`}</section>`;
  }

  // Money still to come from every client. One client's extra payment does not lower what another has to pay.
  const owed = (list) => Store.sum(list, (p) => Math.max(0, p.due));
  const toGet = () => owed(parties());

  document.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-party-year]");
    if (tab) {
      shown = tab.dataset.partyYear;
      window.App.render();
      window.UI.$(`[data-party-year="${shown}"]`).focus();
      return;
    }
    const choice = event.target.closest("[data-party-filter]");
    if (!choice) return;
    filter = choice.dataset.partyFilter;
    window.App.render();
    window.UI.$(`[data-party-filter="${filter}"]`).focus();
  });

  // Opens the year of an entry that was just saved. "All years" stays as it is.
  const show = (day) => { if (year() !== ALL) shown = day.slice(0, 4); };

  window.Party = { rows, linkTo, party, dueBefore, amountText, toGet, show, view: (id, search) => (party(id) ? partyView(party(id)) : listView(search)) };
})();
