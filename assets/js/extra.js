// The Extra Payments section: who was paid, and the payments made to each of them.
(function () {
  "use strict";

  const { esc, num, money, date, inWords, paidWith, button } = window.UI;
  const Store = window.Store;

  const linkTo = (id) => `#/extra-payments/${encodeURIComponent(id)}`;
  const KINDS = { Company: "Company", Client: "Client", Other: "Other person" };

  // Every name with its payments, the newest first.
  const payees = () => Store.data.payees.map((p) => {
    const payments = Store.data.extras.filter((x) => x.payeeId === p.id).sort((a, b) => b.date.localeCompare(a.date));
    const total = (part) => Store.sum(payments, (x) => Store.counted(x)[part]);
    return { ...p, payments, amount: total("amount"), cash: total("cash"), bank: total("bank") };
  });
  const payee = (id) => payees().find((p) => p.id === id);
  const about = (p) => [KINDS[p.kind] || KINDS.Other, p.phone, p.address].filter(Boolean).join(" · ");

  // The saved company or client with this name, whose details are used here too.
  const saved = (kind, name) => {
    if (kind === "Company") return Store.firmByName(name);
    const client = kind === "Client" && Store.clientByName(name);
    return client && client.listed === "Yes" ? client : undefined;
  };

  // Saved companies and clients, for the name box. The browser shows the label under the name.
  function suggestions() {
    const names = new Map();
    const add = (kind, list) => list.forEach((r) => {
      const k = Store.key(r.name);
      names.set(k, { name: r.name, kinds: [...(names.has(k) ? names.get(k).kinds : []), kind] });
    });
    add("Company", Store.data.firms);
    add("Client", Store.clients.filter((c) => c.listed === "Yes"));
    return [...names.values()].map((n) => `<option value="${esc(n.name)}" label="${n.kinds.join(" and ")}"></option>`).join("");
  }

  function rows(search) {
    const words = Store.key(search);
    const all = payees();
    const found = all.filter((p) => !words || [p.name, about(p), ...p.payments.map((x) => x.note)].some((v) => Store.key(v).includes(words)))
      .sort((a, b) => ((b.payments[0] || {}).date || "9").localeCompare((a.payments[0] || {}).date || "9") || a.name.localeCompare(b.name));
    if (!found.length) {
      return `<p class="empty">${all.length ? "No name matches your search." : "No names yet. Press New name, then add the payments inside it."}</p>`;
    }
    return `<table class="clients">
      <thead><tr><th>Name</th><th>Last payment</th><th class="n">Payments</th><th class="n">Total paid</th>
        <th><span class="sr">Action</span></th></tr></thead>
      <tbody>${found.map((p) => `<tr>
        <td class="who"><a href="${linkTo(p.id)}">${esc(p.name)}</a><small>${esc(about(p))}</small></td>
        <td class="last" data-label="Last payment">${p.payments.length ? date(p.payments[0].date) : "–"}</td>
        <td class="n" data-label="Payments">${num(p.payments.length)}</td>
        <td class="n key">${money(p.amount)}<small>${inWords(p.amount)}</small></td>
        <td class="act">${button("Add payment", "extra", { payee: p.id }, "small")}</td></tr>`).join("")}</tbody></table>`;
  }

  const figures = ({ amount, cash, bank }, names = "") => `<dl class="figures ${names ? "" : "three"}">
      <div class="lead"><dt>Total paid</dt><dd>${money(amount)}</dd><dd class="aside">${inWords(amount)}</dd></div>
      ${names}
      <div><dt>Paid by cash</dt><dd>${money(cash)}</dd></div>
      <div><dt>Paid by bank</dt><dd>${money(bank)}</dd></div>
    </dl>`;

  function listView(search) {
    const all = payees();
    const total = (part) => Store.sum(all, (p) => p[part]);
    return `
      <div class="title-row"><div><h1>Extra Payments</h1><p>Payments to companies, clients and other people</p></div>
        <div class="actions">${button("New name", "payee", {}, "primary")}</div></div>
      ${figures({ amount: total("amount"), cash: total("cash"), bank: total("bank") }, `<div><dt>Names</dt><dd>${num(all.length)}</dd></div>`)}
      <section class="panel">
        <div class="toolbar"><input type="search" id="search" aria-label="Search name, number or note"
          placeholder="Search name, number or note" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  function payeeView(p) {
    return `<a class="back" href="#/extra-payments">All names</a>
      <div class="title-row"><div><h1>${esc(p.name)}</h1><p>${esc(about(p))}</p></div>
        <div class="actions">${button("Edit name", "payee", { id: p.id })}${button("Add payment", "extra", { payee: p.id }, "primary")}</div></div>
      ${figures(p)}
      ${window.Cheques.notice(p.payments)}
      <section class="panel"><div class="toolbar"><h2>Payments</h2></div>
      ${!p.payments.length ? `<p class="empty">No payment yet. Press Add payment to enter the first one.</p>` : `<table class="clients invested">
        <thead><tr><th>Date</th><th>Paid by</th><th class="n">Amount</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${p.payments.map((x) => {
          const [way, numbers] = paidWith(x);
          return `<tr>
            <td class="who"><b>${date(x.date)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ""}</td>
            <td data-label="Paid by">${esc(way)}${numbers ? `<small>${esc(numbers)}</small>` : ""}
              ${x.cash && x.bank ? `<small>${money(x.cash)} cash, ${money(x.bank)} bank</small>` : ""}${window.Cheques.mark("extras", x)}</td>
            <td class="n key">${money(x.amount)}<small>${inWords(x.amount)}</small></td>
            <td class="act">${button("Edit", "extra", { payee: p.id, id: x.id }, "link")}</td></tr>`;
        }).join("")}</tbody></table>`}</section>`;
  }

  window.Extra = {
    rows, linkTo, payee, saved, suggestions, KINDS,
    view: (id, search) => (payee(id) ? payeeView(payee(id)) : listView(search))
  };
})();
