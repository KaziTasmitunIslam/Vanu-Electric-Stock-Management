// The Cheques section: every cheque used anywhere on the website, and whether it has passed.
(function () {
  "use strict";

  const { esc, num, money, date, plural, toast } = window.UI;
  const Store = window.Store;

  const PLACES = { all: "All cheques", investment: "Company investments", delivery: "Due delivery", party: "Party Ledger", extra: "Extra Payments" };
  const STATUS = { waiting: ["Not passed yet", (c) => !c.passed], passed: ["Passed", (c) => c.passed], all: ["All", () => true] };
  let place = "all";
  let status = "waiting";

  // Which cheques count in the totals is decided in store.js.
  const hasCheque = (p) => Boolean(p.bank && p.chequeNo);
  const isPassed = (p) => p.chequePassed === "Yes";

  // Every payment with a cheque, the newest first. "given" means we gave it, otherwise we received it.
  function all() {
    const d = Store.data;
    const list = (type, where, about) => d[type].filter(hasCheque).map((p) => ({ ...p, type, where, passed: isPassed(p), ...about(p) }));
    const client = (p) => ({ name: (Store.client(p.clientId) || {}).name, link: `#/due-delivery/${p.clientId}` });
    return [
      ...list("payments", "delivery", (p) => ({ ...client(p), what: "Payment from client", given: false })),
      ...list("settlements", "delivery", (p) => ({ ...client(p), what: "Cashback to client", given: true })),
      ...list("investments", "investment", (p) => {
        const c = d.companies.find((o) => o.id === p.companyId) || {};
        const what = { Returned: "Money returned", Cashback: "Cashback from company" }[p.kind] || "Investment";
        return { name: c.name, link: window.Investment.linkTo(p.companyId), given: p.kind === "Invested", what: [`${what} for ${c.year}`, c.contract && `contract ${c.contract}`].filter(Boolean).join(", ") };
      }),
      ...list("ledger", "party", (p) => ({
        name: (d.parties.find((o) => o.id === p.partyId) || {}).name, link: window.Party.linkTo(p.partyId), what: "Payment from client", given: false
      })),
      ...list("extras", "extra", (p) => ({
        name: (d.payees.find((o) => o.id === p.payeeId) || {}).name, link: window.Extra.linkTo(p.payeeId), what: p.note || "Extra payment", given: true
      }))
    ].sort((a, b) => b.date.localeCompare(a.date));
  }

  // The status of a payment's cheque with a button to change it. Empty when there is no cheque.
  const mark = (type, p) => (!hasCheque(p) ? "" : `<div class="marks cheque">${isPassed(p)
    ? `<span class="status done">Cheque passed</span>` : `<span class="status part">Cheque not passed yet</span>`}
    <button type="button" class="btn link" data-cheque="${type}" data-id="${esc(p.id)}" data-passed="${isPassed(p) ? "No" : "Yes"}"
      aria-label="Mark cheque ${esc(p.chequeNo)} as ${isPassed(p) ? "not passed" : "passed"}">${isPassed(p) ? "Mark as not passed" : "Mark as passed"}</button></div>`);

  const waiting = (payments) => payments.filter(Store.waitingCheque);
  const total = (list) => Store.sum(list, (p) => p.bank);

  // One line for a page that has cheques still waiting.
  function notice(payments, more = "") {
    const list = waiting(payments);
    return list.length ? `<p class="callout">${plural(list.length, "cheque")} of ${money(total(list))} not passed yet, so not counted in the totals. ${more}</p>` : "";
  }

  const here = () => all().filter((c) => place === "all" || c.where === place);

  function rows(search) {
    const words = Store.key(search);
    const list = here();
    const found = list.filter(STATUS[status][1]).filter((c) => !words || [c.chequeNo, c.bankName, c.accountNo, c.name, c.what].some((v) => Store.key(v).includes(words)));
    if (!found.length) {
      return `<p class="empty">${words ? "No cheque matches your search in this list." : !list.length ? "No cheques here yet. A cheque shows here when a payment by bank has a cheque no."
        : status === "waiting" ? "Every cheque here has passed." : "No cheque here has passed yet."}</p>`;
    }
    return `<table class="clients invested">
      <thead><tr><th>Cheque no</th><th>Date</th><th>For</th><th class="n">Amount</th></tr></thead>
      <tbody>${found.map((c) => `<tr>
        <td class="who"><b>${esc(c.chequeNo)}</b><small>${esc([c.bankName, c.accountNo && `A/C ${c.accountNo}`].filter(Boolean).join(" · "))}</small>${mark(c.type, c)}</td>
        <td class="last" data-label="Date">${date(c.date)}</td>
        <td data-label="For"><a href="${esc(c.link)}">${esc(c.name)}</a><small>${esc(c.what)}</small></td>
        <td class="n key">${money(c.bank)}<small>${c.given ? "You gave" : "You received"}</small></td></tr>`).join("")}</tbody></table>`;
  }

  function view(search) {
    const list = here();
    const open = waiting(list);
    return `
      <div class="title-row"><div><h1>Cheques</h1><p>Every cheque you gave or received, and whether it has passed</p></div></div>
      <div class="tabs kinds" role="group" aria-label="Where the cheque was used">${Object.entries(PLACES).map(([id, label]) =>
        `<button type="button" data-cheque-place="${id}" aria-pressed="${id === place}">${label}</button>`).join("")}</div>
      <dl class="figures">
        <div class="lead"><dt>Not passed yet</dt><dd>${money(total(open))}</dd><dd class="aside">${plural(open.length, "cheque")}</dd></div>
        <div><dt>You gave, not passed</dt><dd>${money(total(open.filter((c) => c.given)))}</dd></div>
        <div><dt>You received, not passed</dt><dd>${money(total(open.filter((c) => !c.given)))}</dd></div>
        <div><dt>Passed</dt><dd>${money(total(list.filter((c) => c.passed)))}</dd></div>
      </dl>
      <section class="panel">
        <div class="toolbar"><div class="tabs" role="group" aria-label="Show cheques">${Object.entries(STATUS).map(([id, [label, test]]) =>
          `<button type="button" data-cheque-status="${id}" aria-pressed="${id === status}">${label} <span>${num(list.filter(test).length)}</span></button>`).join("")}</div>
          <input type="search" id="search" aria-label="Search cheque, bank or name" placeholder="Search cheque, bank or name" value="${esc(search)}"></div>
        <div id="rows">${rows(search)}</div>
      </section>`;
  }

  document.addEventListener("click", (event) => {
    const target = event.target.closest("[data-cheque], [data-cheque-place], [data-cheque-status]");
    if (!target) return;
    const { cheque, id, passed, chequePlace, chequeStatus } = target.dataset;
    if (cheque) {
      const records = { cheques: [{ type: cheque, id, chequePassed: passed }] };
      try {
        Store.save(records, window.Saving.describe(records));
        toast(passed === "Yes" ? "Cheque marked as passed" : "Cheque marked as not passed yet");
      } catch (err) {
        toast(err.message);
      }
    }
    place = chequePlace || place;
    status = chequeStatus || status;
    window.App.refresh();
    const again = chequePlace ? `[data-cheque-place="${place}"]` : chequeStatus ? `[data-cheque-status="${status}"]` : `[data-cheque="${cheque}"][data-id="${id}"]`;
    const button = window.UI.$(again);
    if (button) button.focus();
  });

  window.Cheques = { view, rows, mark, notice, waiting, total, all };
})();
