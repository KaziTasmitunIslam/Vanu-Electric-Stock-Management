// The saving list in the bottom right corner, and the warning when the page is closed too early.
(function () {
  "use strict";

  const { $, esc, money, date, plural, ask, toast } = window.UI;
  const Store = window.Store;
  const box = $("#saving");
  let open = false;
  let told = ""; // the refused change that was already shown
  let before = 0;
  let timer = 0;

  /* ---------- What a change is called ---------- */

  const find = (list, id) => list.find((r) => r.id === id);
  const NAMES = {
    cheques: (r) => `Cheque ${find(Store.data[r.type], r.id).chequeNo} ${r.chequePassed === "Yes" ? "passed" : "not passed"}`,
    settlements: () => "Completed deal",
    stock: (r) => `Stock of ${Store.label(find(Store.data.catalog, r.productId))}, ${date(r.date)}`,
    bills: (r) => `Bill ${r.billNo}`,
    payments: (r) => `Payment of ${money(Store.paidOf(r))}, ${date(r.date)}`,
    chalans: (r) => `Chalan ${r.chalanNo}`,
    charges: (r) => `${r.name}, ${money(r.amount)}`,
    goods: (r) => (r.client ? `Payment by ${r.client} on bill ${r.billNo}` : `Products on bill ${r.billNo}`),
    extras: (r) => `Extra payment of ${money(r.amount)}, ${date(r.date)}`,
    payees: (r) => `Extra payments to ${r.name}`,
    ledger: (r) => (r.bill ? `Bill ${r.billNo} of ${money(r.bill)}` : r.less ? `Less ${money(r.less)}, ${date(r.date)}` : `Payment of ${money(r.amount)}, ${date(r.date)}`),
    parties: (r) => `Party Ledger of ${r.name}`,
    investments: (r) => `${{ Returned: "Money returned", Cashback: "Cashback" }[r.kind] || "Investment"} of ${money(r.amount)}, ${date(r.date)}`,
    firms: (r) => `Company ${r.name}`,
    companies: (r) => [r.name, r.year, r.contract].filter(Boolean).join(", "),
    clients: (r) => `Client ${r.name}`,
    catalog: (r) => `Product ${Store.label(r)}`
  };

  // One form can save several records. The first type found here gives the name.
  function describe(records) {
    const type = Object.keys(NAMES).find((t) => records[t] && records[t].length);
    const record = records[type][0];
    const owner = record.clientId ? find([...(records.clients || []), ...Store.data.clients], record.clientId)
      : record.companyId ? find(Store.data.companies, record.companyId)
      : record.payeeId ? find(Store.data.payees, record.payeeId)
      : record.partyId ? find(Store.data.parties, record.partyId) : null;
    return [NAMES[type](record), owner && owner.name, owner && owner.contract].filter(Boolean).join(" · ");
  }
  const describeRemoval = (type, id) => `${type === "settlements" ? "Undo" : "Delete"}: ${describe({ [type]: [find(Store.data[type], id)] })}`;

  /* ---------- The list ---------- */

  const STATES = { waiting: "Waiting", saving: "Saving now", again: "Could not reach the sheet. Trying again by itself.", refused: "Not saved" };

  function show() {
    const jobs = Store.queue();
    const first = jobs[0];
    const state = !jobs.length ? "done" : !Store.signedIn() ? "waiting" : first.state;
    const text = {
      done: "All saved", waiting: `${jobs.length} waiting to save`, saving: `Saving ${jobs.length}`,
      again: `Trying again, ${jobs.length} waiting`, refused: `Not saved: ${jobs.length}`
    }[state];
    const onButton = document.activeElement && document.activeElement.closest("#saving") ? document.activeElement.dataset.saving : "";
    box.className = `saving is-${state}`;
    box.innerHTML = `${open ? `<section id="saving-list" aria-label="Changes being saved">
        <h2>${jobs.length ? `${plural(jobs.length, "change")} not in the Google Sheet yet` : "Everything is saved"}</h2>
        ${jobs.length ? `<ol>${jobs.map((job) => `<li><b>${esc(job.name)}</b>
          <small class="${job.state === "refused" ? "bad" : ""}">${STATES[job.state]}${job.state === "refused" ? `. ${esc(job.error)}` : ""}</small>
          ${job.state === "refused" ? `<div class="actions"><button type="button" class="btn small" data-saving="retry">Try again</button>
            <button type="button" class="btn small text-danger" data-saving="discard">Discard</button></div>` : ""}
          ${job.state === "again" ? `<div class="actions"><button type="button" class="btn small" data-saving="retry">Try now</button></div>` : ""}</li>`).join("")}</ol>
        <p>${state === "refused" && jobs.length > 1 ? "The other changes wait until this one is solved. " : ""}Keep this page open until everything is saved.</p>` : ""}
      </section>` : ""}
      <button type="button" class="saving-button" data-saving="toggle" aria-expanded="${open}" aria-controls="saving-list"><i aria-hidden="true"></i><span role="status">${text}</span></button>`;
    if (onButton) ($(`[data-saving="${onButton}"]`, box) || $(".saving-button", box)).focus();
  }

  Store.onQueue = () => {
    const jobs = Store.queue();
    clearTimeout(timer);
    const refused = jobs.length && jobs[0].state === "refused" ? jobs[0] : null;
    if (refused && told !== refused.id) open = true;
    told = refused ? refused.id : "";
    if (jobs.length || before) {
      box.hidden = false;
      show();
    }
    // "All saved" stays for a moment, then the corner is empty again.
    if (!jobs.length) timer = setTimeout(() => { open = false; box.hidden = true; }, 3000);
    if (jobs.length && !Store.signedIn() && jobs[0].error) toast("Please sign in again. The waiting changes are then saved.");
    before = jobs.length;
    window.App.refresh();
  };

  box.addEventListener("click", async (event) => {
    const target = event.target.closest("[data-saving]");
    if (!target) return;
    const act = target.dataset.saving;
    if (act === "toggle") { open = !open; show(); }
    if (act === "retry") Store.retry();
    if (act === "discard" && await ask(`Discard "${Store.queue()[0].name}"? It is not in your Google Sheet and will be lost.`, "Discard")) Store.discard();
  });

  // Browsers show their own question here. A website cannot change its words or block closing completely.
  window.addEventListener("beforeunload", (event) => {
    if (!Store.queue().length) return;
    event.preventDefault();
    event.returnValue = "unsaved";
  });

  window.Saving = { describe, describeRemoval };
})();
