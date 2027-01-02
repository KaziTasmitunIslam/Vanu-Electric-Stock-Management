// Data layer: talks to Google Sheets (or sample data in demo mode) and works out balances.
(function () {
  "use strict";

  const API_URL = (window.VANU_CONFIG.API_URL || "").trim();
  const TOKEN_KEY = "vanu-electric-token";
  const EMPTY = { clients: [], catalog: [], bills: [], payments: [], chalans: [], settlements: [], charges: [], firms: [], companies: [], investments: [], goods: [], payees: [], extras: [], parties: [], ledger: [], stock: [] };

  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const sum = (list, pick) => round(list.reduce((total, x) => total + pick(x), 0));
  const key = (text) => String(text || "").trim().replace(/\s+/g, " ").toLowerCase();

  function newId() {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /* ---------- Google Sheets ---------- */

  async function call(action, body) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 60000);
    let reply;
    try {
      // text/plain avoids a CORS pre-check, which Apps Script cannot answer.
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, token: token(), ...body }),
        signal: abort.signal
      });
      reply = await response.json();
    } catch {
      const error = new Error("Could not reach Google Sheets. Check your internet connection and try again.");
      error.again = true; // worth trying again
      throw error;
    } finally {
      clearTimeout(timer);
    }
    if (!reply.ok) {
      const error = new Error(reply.error);
      error.code = reply.code;
      error.again = /sheet is busy/i.test(reply.error);
      if (reply.code === "AUTH") forget();
      throw error;
    }
    return reply.data;
  }

  /* ---------- Demo mode: same actions, kept in memory only ---------- */

  let demo = null;

  async function demoCall(action, body) {
    demo = apply(demo || window.VANU_DEMO(), { action, body });
    return structuredClone(demo);
  }

  const send = API_URL ? call : demoCall;

  /* ---------- Saving in the background ----------
     A change shows on the screen at once and waits in a queue. The queue is sent one change at a time, in order,
     because a chalan can need the client saved just before it. The screen shows the last copy of the sheet plus
     every change still in the queue. */

  const COPY_KEY = "vanu-electric-copy";
  const QUEUE_KEY = "vanu-electric-unsaved";
  const PAUSES = [3, 6, 12, 30]; // seconds before trying again

  let sheet = EMPTY; // the last copy that came from the Google Sheet
  let queue = restore(); // { id, action, body, name, state: waiting | saving | again | refused, error, tries }
  let working = false;
  let timer = 0;
  let line = Promise.resolve();

  // The sign-in and the last copy are kept on this computer, or only until the browser is closed
  // when "Keep me signed in" was not ticked.
  const vault = () => (localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage);
  const token = () => vault().getItem(TOKEN_KEY);

  // The last copy lets the website open at once.
  function keep(data) {
    if (!Store.signedIn()) return; // signed out while the answer was on its way
    sheet = data;
    if (!API_URL) return;
    try {
      vault().setItem(COPY_KEY, JSON.stringify({ at: Date.now(), data }));
    } catch {
      vault().removeItem(COPY_KEY); // too big or blocked: the website then waits for the sheet
    }
  }
  function forget() {
    [localStorage, sessionStorage].forEach((place) => {
      place.removeItem(TOKEN_KEY);
      place.removeItem(COPY_KEY);
    });
  }

  // The data as it will be once this change is saved.
  function apply(data, { action, body }) {
    const next = { ...data };
    if (action === "save") {
      const { cheques = [], ...saved } = body.records;
      // A cheque marked as passed only changes that one detail of its payment.
      for (const { type, id, chequePassed } of cheques) next[type] = next[type].map((r) => (r.id === id ? { ...r, chequePassed } : r));
      for (const [type, records] of Object.entries(saved)) {
        const list = [...(next[type] || [])];
        for (const record of records) {
          const at = list.findIndex((r) => r.id === record.id);
          if (at >= 0) list[at] = record;
          else list.push(record);
        }
        next[type] = list;
      }
    }
    if (action === "remove") {
      if (body.type === "bills") next.chalans = next.chalans.map((c) => (c.billId === body.id ? { ...c, billId: "" } : c));
      next[body.type] = (next[body.type] || []).filter((r) => r.id !== body.id);
    }
    return next;
  }

  // Kept until this tab is closed, so reloading the page does not lose what is still waiting.
  function restore() {
    try {
      return JSON.parse(sessionStorage.getItem(QUEUE_KEY) || "[]").map((job) => ({ ...job, state: job.state === "refused" ? "refused" : "waiting" }));
    } catch { return []; }
  }
  function changed() {
    try {
      if (queue.length) sessionStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      else sessionStorage.removeItem(QUEUE_KEY);
    } catch { /* Storage is full or blocked. The queue still works while the page is open. */ }
    Store.onQueue();
  }

  const showAll = () => Store.set(queue.reduce(apply, sheet));

  // One request at a time, so an older reply can never replace a newer one.
  function inLine(work) {
    const result = line.then(work);
    line = result.catch(() => {});
    return result;
  }

  async function sendQueue() {
    if (working) return;
    working = true;
    clearTimeout(timer);
    while (queue.length && queue[0].state !== "refused" && Store.signedIn()) {
      const job = queue[0];
      job.state = "saving";
      changed();
      try {
        keep(await inLine(() => send(job.action, job.body)));
      } catch (err) {
        job.error = err.message;
        if (err.code === "AUTH") job.state = "waiting"; // goes on after signing in
        else if (err.again) {
          job.state = "again";
          timer = setTimeout(sendQueue, PAUSES[Math.min(job.tries, PAUSES.length - 1)] * 1000);
          job.tries += 1;
        } else job.state = "refused"; // the changes after it may need it, so they wait
        break;
      }
      queue.shift();
      showAll();
    }
    working = false;
    changed();
  }

  function enqueue(action, body, name) {
    queue.push({ id: newId(), action, body: structuredClone(body), name, state: "waiting", error: "", tries: 0 });
    showAll();
    changed();
    sendQueue();
  }

  window.addEventListener("online", sendQueue);

  // The same rules as remove_() in Code.gs, checked before the entry leaves the screen.
  function checkRemove(type, id) {
    const d = Store.data;
    const uses = (field) => [...d.payments, ...d.chalans, ...d.bills, ...d.settlements, ...d.charges].some((r) => r[field] === id);
    const bill = type === "bills" && d.bills.find((b) => b.id === id);
    const problem =
      d.settlements.some((s) => s.entries.includes(id)) ? "This deal is complete. Undo it first, then make the change."
      : type === "companies" && [...d.investments, ...d.goods].some((i) => i.companyId === id) ? "This company still has investments or products. Delete those first."
      : type === "payees" && d.extras.some((p) => p.payeeId === id) ? "This name still has payments. Delete those first."
      : type === "parties" && d.ledger.some((e) => e.partyId === id) ? "This client still has bills or payments. Delete those first."
      : type === "catalog" && d.stock.some((s) => s.productId === id) ? "This product still has stock entries. Delete those first, in Stock."
      : type === "clients" && uses("clientId") ? "This client still has entries. Delete those first."
      : bill && d.charges.some((c) => c.billId === id) ? "This bill still has extra charges. Delete those first, in Bills."
      : bill && !isOpenBill(bill) && uses("billId") ? "This bill still has payments or chalans. Delete those first." : "";
    if (problem) throw new Error(problem);
  }

  /* ---------- Balances ---------- */

  const amountOf = (record) => sum(record.items, (i) => round(i.pieces * i.rate));
  const piecesOf = (record) => sum(record.items, (i) => i.pieces);
  // What a quantity can count, with the word for one. In an account the units are never added together
  // or converted. Only Home counts cartons as pieces, with asPieces().
  // Code.gs keeps the same list in items_().
  const UNITS = { Pieces: "piece", Cartons: "carton", Sets: "set" };
  const perUnit = (count) => Object.fromEntries(Object.keys(UNITS).map((unit) => [unit, count(unit)]));
  const unitOf = (item) => (UNITS[item.unit] ? item.unit : "Pieces");
  // Cartons of a product are a different line from pieces of it.
  const itemKey = (item) => `${key(item.product)}|${unitOf(item)}`;
  const tally = (items) => perUnit((unit) => sum(items.filter((i) => unitOf(i) === unit), (i) => i.pieces));
  // How many pieces are in one carton of this line. Older lines have no number of their own and use the
  // catalog's. Zero means it is not known.
  const perCarton = (item) => (unitOf(item) !== "Cartons" ? 0 : item.perCarton || (Store.productByLabel(item.product) || {}).perCarton || 0);
  // The same lines with cartons turned into pieces. A carton of unknown size stays a carton. A set has no piece count.
  const asPieces = (items) => items.map((item) => {
    const size = perCarton(item);
    return size ? { ...item, unit: "Pieces", pieces: round(item.pieces * size) } : item;
  });
  // A rate of zero means "not set yet".
  const unratedOf = (record) => record.items.filter((i) => !i.rate).length;
  // How a catalog product is written on bills and chalans.
  const label = (product) => [product.name, product.size].filter(Boolean).join(" ");
  const paidOf = (payment) => round(payment.cash + payment.bank + (payment.carried || 0));
  // A cheque counts in the totals only after it has passed. This is the same payment with what counts now.
  const waitingCheque = (p) => Boolean(p.bank && p.chequeNo && p.chequePassed !== "Yes");
  const counted = (p) => {
    const bank = waitingCheque(p) ? 0 : p.bank;
    return { ...p, bank, amount: round(p.cash + bank) };
  };
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const byNumber = (a, b) => a.chalanNo.localeCompare(b.chalanNo, undefined, { numeric: true });

  // An open advance bill is written later, for chalans that were already delivered.
  // A fixed bill lists its products from the start and has an account of its own.
  const OPEN_BILL = "Open advance";
  const NEW_ADVANCE = "New advance";
  const IN_BILL = "In bill";
  const isOpenBill = (bill) => bill.kind === OPEN_BILL;

  const payState = (total, paid) => (total <= 0 ? "unset" : paid >= total ? "paid" : paid > 0 ? "part" : "unpaid");

  // Pays the oldest bill first from the money received, then the next one.
  function payBills(bills, received) {
    let left = received;
    return [...bills].sort((a, b) => byDate(a, b) || a.billNo.localeCompare(b.billNo, undefined, { numeric: true })).map((bill) => {
      const paid = Math.min(bill.total, left);
      left = round(left - paid);
      return { ...bill, paid, toPay: round(bill.total - paid), state: payState(bill.total, paid) };
    });
  }

  // A bill as the client sees it: its products plus extra charges such as delivery.
  // Charges are only on the bill, so the balances in Due delivery never include them.
  function withCharges(bill) {
    const charges = Store.data.charges.filter((c) => c.billId === bill.id);
    const extra = sum(charges, (c) => c.amount);
    const charged = sum(charges.filter((c) => c.paid === "Yes"), (c) => c.amount);
    const s = bill.settled;
    const here = s && s.way === IN_BILL && (s.billId === bill.id || (!s.billId && key(s.billNo) === key(bill.billNo)));
    // A leftover settled in the bill pays the charges that are still open.
    const adjusted = here ? Math.min(s.amount, round(extra - charged)) : 0;
    const noAmount = !isOpenBill(bill) && !bill.total;
    const productsPaid = noAmount ? bill.paid : Math.min(bill.paid, bill.total);
    const paid = round(productsPaid + charged);
    const toPay = round(bill.toPay + extra - charged - adjusted);
    const grand = round(bill.total + extra);
    const state = noAmount || !grand ? "unset" : toPay <= 0 ? "paid" : paid + adjusted > 0 ? "part" : "unpaid";
    return { ...bill, charges, extra, adjusted, noAmount, grand, paid, toPay, productsToPay: bill.toPay, state };
  }

  // One account is either a client's open advance (bill = null) or one bill.
  // An open advance is counted in money. A bill has no rates, so it is counted in pieces, cartons and sets.
  // A completed deal was settled with all its payments, so there every cheque counts.
  function buildAccount(bill, payments, chalans, openBills = [], complete = false) {
    payments = [...payments].sort(byDate);
    chalans = [...chalans].sort((a, b) => byDate(a, b) || byNumber(a, b));

    const paid = sum(payments, (p) => paidOf(complete ? p : counted(p)));
    const cheques = complete ? 0 : sum(payments.filter(waitingCheque), (p) => p.bank); // not passed yet
    const delivered = bill ? 0 : sum(chalans, amountOf);
    const balance = bill ? 0 : round(paid - delivered);
    const unrated = bill ? 0 : chalans.filter(unratedOf).length;

    // Each chalan is taken from the total advance, oldest first.
    let left = paid;
    const deliveries = chalans.map((chalan) => {
      left = round(left - amountOf(chalan));
      return { chalan, left };
    });

    const items = bill ? bill.items.map((item) => {
      const done = sum(
        chalans.flatMap((c) => c.items).filter((i) => itemKey(i) === itemKey(item)),
        (i) => i.pieces
      );
      return { ...item, done, left: Math.max(0, round(item.pieces - done)) };
    }) : [];
    const piecesLeft = sum(items, (i) => i.left);
    const pieces = sum(items, (i) => i.pieces);
    const piecesDone = bill ? sum(chalans, piecesOf) : 0;
    // Pieces beyond the bill, including products that are not on it.
    const piecesOver = bill ? round(piecesDone - (pieces - piecesLeft)) : 0;

    // The same counts with the units kept apart, for showing.
    const ordered = tally(items);
    const doneCount = tally(bill ? chalans.flatMap((c) => c.items) : []);
    const leftCount = tally(items.map((i) => ({ ...i, pieces: i.left })));

    const count = {
      ordered, done: doneCount, left: leftCount, over: perUnit((u) => round(doneCount[u] - (ordered[u] - leftCount[u])))
    };

    const bills = payBills(openBills.map((b) => {
      const own = chalans.filter((c) => c.billId === b.id);
      return { ...b, chalans: own, total: sum(own, amountOf), unrated: own.filter(unratedOf).length };
    }), paid);
    const billed = new Set(openBills.map((b) => b.id));

    return {
      id: bill ? bill.id : "",
      bill, bills,
      // Everything this account holds, kept when the deal is completed.
      entries: [...(bill ? [bill] : openBills), ...payments, ...chalans].map((r) => r.id),
      unbilled: bill ? [] : chalans.filter((c) => !billed.has(c.billId)),
      toPay: bill ? Math.max(0, round(bill.total - paid)) : Math.max(0, -balance),
      state: bill ? payState(bill.total, paid) : "", payments, chalans, deliveries, items, pieces, piecesDone, piecesLeft, piecesOver, count,
      paid, cheques, delivered, balance, unrated,
      due: Math.max(0, balance),
      over: Math.max(0, -balance),
      open: balance > 0 || piecesLeft > 0 || unrated > 0
    };
  }

  const addCounts = (counts) => Object.fromEntries(["ordered", "done", "left", "over"].map((part) =>
    [part, perUnit((unit) => sum(counts, (c) => c[part][unit]))]));

  // A leftover moved to a new advance counts as money received there. It keeps the settlement's ID.
  const carriedPayment = (s) => ({ id: s.id, date: s.date, cash: 0, bank: 0, carried: s.amount, note: "" });

  function buildClients(data) {
    return data.clients.map((client) => {
      const mine = (list) => list.filter((r) => r.clientId === client.id);
      const settlements = mine(data.settlements);
      const everyPayment = [...mine(data.payments), ...settlements.filter((s) => s.way === NEW_ADVANCE).map(carriedPayment)];
      const everyChalan = mine(data.chalans);
      const everyBill = mine(data.bills).sort(byDate);

      // Completed deals are set aside. What is left is the client's current business.
      const done = new Set(settlements.flatMap((s) => s.entries));
      const closed = settlements.map((s) => {
        const inside = (list) => list.filter((r) => s.entries.includes(r.id));
        const account = buildAccount(
          s.billId ? everyBill.find((b) => b.id === s.billId) || null : null,
          inside(everyPayment), inside(everyChalan), s.billId ? [] : inside(everyBill), true
        );
        return { ...account, settled: { ...s, locked: done.has(s.id) } };
      }).sort((a, b) => b.settled.date.localeCompare(a.settled.date));

      const current = (list) => list.filter((r) => !done.has(r.id));
      const payments = current(everyPayment);
      const chalans = current(everyChalan);
      const allBills = current(everyBill);
      const openBills = allBills.filter(isOpenBill);
      const bills = allBills.filter((b) => !isOpenBill(b));
      const known = new Set(bills.map((b) => b.id));
      const loose = (r) => !known.has(r.billId);

      const accounts = bills.map((bill) => buildAccount(
        bill,
        payments.filter((p) => p.billId === bill.id),
        chalans.filter((c) => c.billId === bill.id)
      ));
      if (payments.some(loose) || chalans.some(loose) || openBills.length || !bills.length) {
        accounts.unshift(buildAccount(null, payments.filter(loose), chalans.filter(loose), openBills));
      }

      const dates = everyChalan.map((c) => c.date).sort();
      return {
        ...client,
        accounts, closed,
        paid: sum(accounts, (a) => a.paid),
        delivered: sum(accounts, (a) => a.delivered),
        due: sum(accounts, (a) => a.due),
        over: sum(accounts, (a) => a.over),
        toPay: sum(accounts, (a) => a.toPay),
        cheques: sum(accounts, (a) => a.cheques),
        unrated: sum(accounts, (a) => a.unrated),
        count: addCounts(accounts.map((a) => a.count)),
        piecesLeft: sum(accounts, (a) => a.piecesLeft),
        piecesOver: sum(accounts, (a) => a.piecesOver),
        open: accounts.some((a) => a.open),
        lastDelivery: dates[dates.length - 1] || "",
        entries: everyPayment.length + everyChalan.length + everyBill.length
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /* ---------- Public ---------- */

  const Store = {
    demo: !API_URL,
    data: EMPTY,
    clients: [],
    label, OPEN_BILL, NEW_ADVANCE, IN_BILL, payBills, round, sum, key, newId, amountOf, piecesOf, UNITS, unitOf, itemKey, tally, perCarton, asPieces, addCounts, unratedOf, paidOf, waitingCheque, counted,

    // The token starts with the time it expires.
    signedIn: () => !API_URL || Number((token() || "").split(".")[0]) > Date.now(),
    staysSignedIn: () => !API_URL || vault() === localStorage,
    async login(password, stay) {
      const device = /Mobi|Android/i.test(navigator.userAgent) ? "Phone" : "Computer";
      const reply = await call("login", { password, device });
      forget();
      (stay ? localStorage : sessionStorage).setItem(TOKEN_KEY, reply.token);
    },
    logout() {
      forget();
      sheet = EMPTY;
      Store.set(EMPTY);
    },

    // True while the Google Sheet still runs an older script, which would drop the newer details.
    outdated: false,

    set(data) {
      Store.outdated = Boolean(API_URL) && data !== EMPTY && !(data.version >= 26);
      const payments = data.payments.map(({ card, ...p }) => ({
        bankName: "", accountNo: "", chequeNo: "", ...p, bank: p.bank ?? card ?? 0
      }));
      const clients = data.clients.map((c) => ({ person: "", ...c, listed: c.listed === "No" ? "No" : "Yes" }));
      const catalog = [...(data.catalog || [])].sort((a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }));
      const bills = data.bills.map((b) => ({ ...b, kind: b.kind || "Fixed", total: b.total || 0 }));
      const settlements = (data.settlements || []).map((s) => ({ ...s, entries: String(s.entries).split(" ") }));
      data = { ...data, bills, payments, clients, catalog, settlements, charges: data.charges || [], firms: [...(data.firms || [])].sort((a, b) => a.name.localeCompare(b.name)), companies: (data.companies || []).map((c) => ({ note: "", contract: "", closed: "", ...c })), investments: (data.investments || []).map((i) => ({ ...i, kind: i.kind || "Invested" })), goods: data.goods || [], payees: data.payees || [], extras: data.extras || [], parties: (data.parties || []).map((p) => ({ ...p, opening: p.opening || 0 })), ledger: (data.ledger || []).map((e) => ({ ...e, less: e.less || 0, adjust: e.adjust || 0, reason: e.reason || "" })), stock: data.stock || [] };
      Store.data = data;
      Store.clients = buildClients(data);
    },
    // Shows the copy kept on this computer. Returns when it was made, or 0 if there is none.
    openCopy() {
      try {
        const { at, data } = JSON.parse(vault().getItem(COPY_KEY));
        sheet = data;
        showAll();
        return at;
      } catch {
        sheet = EMPTY;
        return 0;
      }
    },
    async load() {
      keep(await inLine(() => send("load", {})));
      showAll();
      sendQueue();
    },

    // Changes not in the Google Sheet yet, oldest first. onQueue is called whenever this list changes.
    queue: () => queue,
    onQueue() {},
    retry() {
      if (queue.length && queue[0].state === "refused") queue[0].state = "waiting";
      return sendQueue();
    },
    // Drops the change the sheet refused, then goes on with the rest.
    discard() {
      if (!queue.length || queue[0].state !== "refused") return;
      queue.shift();
      showAll();
      changed();
      sendQueue();
    },

    // Both return at once. "name" is shown in the saving list. They throw when the change is not possible.
    save(records, name) {
      const { payments = [], clients = [], catalog = [], bills = [], settlements = [], charges = [], firms = [], companies = [], investments = [], goods = [], payees = [], extras = [], parties = [], ledger = [], stock = [], cheques = [] } = records;
      // Which version of Code.gs can store these details.
      const uses = (unit) => [...bills, ...(records.chalans || [])].some((r) => r.items.some((i) => unitOf(i) === unit));
      const sized = [...catalog, ...[...bills, ...(records.chalans || [])].flatMap((r) => r.items)].some((r) => r.perCarton);
      const needs = ledger.some((e) => e.less) ? 26 : parties.some((p) => p.opening) || ledger.some((e) => e.adjust) ? 25 : parties.length || ledger.length ? 24 : cheques.length || [...payments, ...settlements, ...investments, ...extras].some((p) => p.chequeNo) ? 23 : stock.length ? 22 : payees.length || extras.length ? 21 : firms.length || goods.some((g) => g.client) ? 20 : goods.length ? 19 : investments.some((i) => (i.kind || "Invested") !== "Invested") ? 16 : companies.some((c) => c.closed) ? 15 : sized ? 14 : companies.some((c) => c.contract) ? 13 : companies.some((c) => c.note) ? 12 : companies.length || investments.length ? 11 : uses("Sets") ? 9 : uses("Cartons") ? 8 : charges.length ? 7 : settlements.length ? 6 : bills.some((b) => b.total || b.kind === OPEN_BILL) ? 4
        : catalog.length || clients.length ? 3 : payments.some((p) => p.bank) ? 2 : 1;
      if (Store.outdated && (Store.data.version || 1) < needs) {
        throw new Error("This needs the new Google script. Update Code.gs first (see README), then press Refresh.");
      }
      enqueue("save", { records }, name);
    },
    remove(type, id, name) {
      checkRemove(type, id);
      enqueue("remove", { type, id }, name);
    },

    // The account a payment or chalan belongs to: a fixed bill's ID, or "" for the open advance.
    accountId(record) {
      const bill = Store.data.bills.find((b) => b.id === record.billId);
      return bill && !isOpenBill(bill) ? bill.id : "";
    },

    // Every bill of every client, with what is paid and what is still to pay.
    allBills: () => Store.clients.flatMap((client) => [...client.accounts, ...client.closed].flatMap((a) => (a.bill
      ? [{ ...a.bill, client, accountId: a.id, paid: a.paid, toPay: a.settled ? 0 : a.toPay, state: a.state, settled: a.settled }]
      : a.bills.map((b) => ({ ...b, client, accountId: "", settled: a.settled }))))).map(withCharges),
    bill: (id) => Store.allBills().find((b) => b.id === id),

    client: (id) => Store.clients.find((c) => c.id === id),
    clientByName: (name) => Store.clients.find((c) => key(c.name) === key(name)),

    firm: (id) => Store.data.firms.find((f) => f.id === id),
    firmByName: (name) => Store.data.firms.find((f) => key(f.name) === key(name)),

    product: (id) => Store.data.catalog.find((p) => p.id === id),
    productByLabel: (text) => Store.data.catalog.find((p) => key(label(p)) === key(text))
  };

  window.Store = Store;
})();
