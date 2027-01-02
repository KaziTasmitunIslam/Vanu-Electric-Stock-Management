// The Party Ledger section: the bills each client took, what they paid and what they still have to pay.
(function () {
  "use strict";

  const { esc, num, money, date, inWords, paidWith, button } = window.UI;
  const Store = window.Store;

  const linkTo = (id) => `#/party-ledger/${encodeURIComponent(id)}`;
  const FILTERS = { all: ["All", () => true], due: ["Still to pay", (p) => p.due > 0], clear: ["Nothing to pay", (p) => p.due <= 0] };
  let filter = "all";

  // Oldest first, and on one day the bills before the payments. "left" is what the client had to pay after that entry.
  const order = (a, b) => a.date.localeCompare(b.date) || Boolean(b.bill) - Boolean(a.bill);
  function withTotals(p) {
    let left = 0;
    const entries = Store.data.ledger.filter((e) => e.partyId === p.id).sort(order).map((e) => {
      left = Store.round(left + (e.bill || -Store.counted(e).amount));
      return { ...e, left };
    });
    const payments = entries.filter((e) => !e.bill);
    const total = (part) => Store.sum(payments, (e) => Store.counted(e)[part]);
    return { ...p, entries, payments, billed: Store.sum(entries, (e) => e.bill), paid: total("amount"), cash: total("cash"), bank: total("bank"), due: left };
  }
  const parties = () => Store.data.parties.map(withTotals);
  const party = (id) => parties().find((p) => p.id === id);
  const about = (p) => [p.phone, p.address].filter(Boolean).join(" · ");
  // A client who paid more than the bills has money left with us.
  const dueText = (due) => (due < 0 ? `${money(-due)}<small>Paid extra</small>` : money(due));

  function rows(search) {
    const words = Store.key(search);
    const all = parties();
    const found = all.filter(FILTERS[filter][1])
      .filter((p) => !words || [p.name, about(p), ...p.entries.map((e) => e.billNo)].some((v) => Store.key(v).includes(words)))
      .sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
    if (!found.length) {
      return `<p class="empty">${!all.length ? "No clients yet. Press New client, then add the bills and payments inside it."
        : words ? "No client or bill matches your search in this list." : "No client in this list."}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Client</th><th>Last entry</th><th class="n">Total bills</th><th class="n">Paid</th><th class="n">Still to pay</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((p) => `<tr>
        <td class="who"><a href="${linkTo(p.id)}">${esc(p.name)}</a><small>${esc(about(p))}</small></td>
        <td class="last" data-label="Last entry">${p.entries.length ? date(p.entries[p.entries.length - 1].date) : "–"}</td>
        <td class="n" data-label="Total bills">${money(p.billed)}</td>
        <td class="n" data-label="Paid">${money(p.paid)}</td>
        <td class="n key">${dueText(p.due)}</td>
        <td class="act">${button("Add bill", "partyBill", { party: p.id }, "small")} ${button("Add payment", "partyPayment", { party: p.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  function listView(search) {
    const all = parties();
    const total = (pick) => Store.sum(all, pick);
    return `
      <div class="title-row"><div><h1>Party Ledger</h1><p>What each client took, paid and still has to pay</p></div>
        <div class="actions">${button("New client", "party", {}, "primary")}</div></div>
      <dl class="figures">
        <div class="lead"><dt>Still to get from clients</dt><dd>${money(toGet())}</dd><dd class="aside">${inWords(toGet())}</dd></div>
        <div><dt>Total bills</dt><dd>${money(total((p) => p.billed))}</dd></div>
        <div><dt>Received</dt><dd>${money(total((p) => p.paid))}</dd></div>
        <div><dt>Clients still to pay</dt><dd>${num(all.filter(FILTERS.due[1]).length)}</dd></div>
      </dl>
      <section class="panel">
        <div class="toolbar"><div class="tabs" role="group" aria-label="Show clients">${Object.entries(FILTERS).map(([id, [label, test]]) =>
          `<button type="button" data-party-filter="${id}" aria-pressed="${id === filter}">${label} <span>${num(all.filter(test).length)}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search client or bill" placeholder="Search client or bill" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  function entryRow(p, e) {
    const [way, numbers] = e.bill ? [`Bill ${e.billNo}`, ""] : paidWith(e);
    return `<tr>
      <td class="who"><b>${date(e.date)}</b></td>
      <td data-label="${e.bill ? "Took products" : "Payment"}">${esc(way)}${[numbers, e.note].filter(Boolean).map((t) => `<small>${esc(t)}</small>`).join("")}
        ${e.cash && e.bank ? `<small>${money(e.cash)} cash, ${money(e.bank)} bank</small>` : ""}${e.bill ? "" : window.Cheques.mark("ledger", e)}</td>
      <td class="n ${e.bill ? "" : "none"}" data-label="Bill amount">${e.bill ? money(e.bill) : "–"}</td>
      <td class="n ${e.bill ? "none" : ""}" data-label="Paid">${e.bill ? "–" : `${money(e.amount)}${Store.waitingCheque(e) ? "<small>Not counted yet</small>" : ""}`}</td>
      <td class="n key" data-label="Still to pay">${dueText(e.left)}</td>
      <td class="act">${button("Edit", e.bill ? "partyBill" : "partyPayment", { party: p.id, id: e.id }, "link")}</td></tr>`;
  }

  function partyView(p) {
    return `<a class="back" href="#/party-ledger">All clients</a>
      <div class="title-row"><div><h1>${esc(p.name)}</h1><p>${esc(about(p)) || "No number or address saved"}</p></div>
        <div class="actions">${button("Edit client", "party", { id: p.id })}${button("Add payment", "partyPayment", { party: p.id })}${button("Add bill", "partyBill", { party: p.id }, "primary")}</div></div>
      <dl class="figures">
        <div class="lead"><dt>${p.due < 0 ? "Paid extra" : "Still to pay"}</dt><dd>${money(Math.abs(p.due))}</dd><dd class="aside">${inWords(Math.abs(p.due))}</dd></div>
        <div><dt>Total bills</dt><dd>${money(p.billed)}</dd></div>
        <div><dt>Paid by cash</dt><dd>${money(p.cash)}</dd></div>
        <div><dt>Paid by bank</dt><dd>${money(p.bank)}</dd></div>
      </dl>
      ${window.Cheques.notice(p.payments)}
      <section class="panel"><div class="toolbar"><h2>Bills and payments</h2></div>
      ${!p.entries.length ? `<p class="empty">Nothing here yet. Press Add bill when the client takes products.</p>` : `<table class="clients invested party">
        <thead><tr><th>Date</th><th>Details</th><th class="n">Bill amount</th><th class="n">Paid</th><th class="n">Still to pay</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${p.entries.map((e) => entryRow(p, e)).join("")}</tbody></table>`}</section>`;
  }

  // Money still to come from every client. One client's extra payment does not lower what another has to pay.
  const toGet = () => Store.sum(parties(), (p) => Math.max(0, p.due));

  document.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-party-filter]");
    if (!choice) return;
    filter = choice.dataset.partyFilter;
    window.App.render();
    window.UI.$(`[data-party-filter="${filter}"]`).focus();
  });

  window.Party = { rows, linkTo, party, toGet, view: (id, search) => (party(id) ? partyView(party(id)) : listView(search)) };
})();
