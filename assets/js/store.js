// Data layer: talks to Google Sheets (or sample data in demo mode) and works out balances.
(function () {
  "use strict";

  const API_URL = (window.VANU_CONFIG.API_URL || "").trim();
  const TOKEN_KEY = "vanu-electric-token";
  const EMPTY = { clients: [], catalog: [], bills: [], payments: [], chalans: [], settlements: [], charges: [], companies: [], investments: [] };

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
        body: JSON.stringify({ action, token: localStorage.getItem(TOKEN_KEY), ...body }),
        signal: abort.signal
      });
      reply = await response.json();
    } catch {
      throw new Error("Could not reach Google Sheets. Check your internet connection and try again.");
    } finally {
      clearTimeout(timer);
    }
    if (!reply.ok) {
      const error = new Error(reply.error);
      error.code = reply.code;
      if (reply.code === "AUTH") localStorage.removeItem(TOKEN_KEY);
      throw error;
    }
    return reply.data;
  }

  /* ---------- Demo mode: same actions, kept in memory only ---------- */

  let demo = null;

  async function demoCall(action, body) {
    demo = demo || window.VANU_DEMO();
    if (action === "save") {
      for (const [type, records] of Object.entries(body.records)) {
        for (const record of records) {
          const at = demo[type].findIndex((r) => r.id === record.id);
          if (at >= 0) demo[type][at] = record;
          else demo[type].push(record);
        }
      }
    }
    if (action === "remove" && body.type === "bills") {
      demo.chalans = demo.chalans.map((c) => (c.billId === body.id ? { ...c, billId: "" } : c));
    }
    if (action === "remove") demo[body.type] = demo[body.type].filter((r) => r.id !== body.id);
    return structuredClone(demo);
  }

  const send = API_URL ? call : demoCall;

  /* ---------- Balances ---------- */

  const amountOf = (record) => sum(record.items, (i) => round(i.pieces * i.rate));
  const piecesOf = (record) => sum(record.items, (i) => i.pieces);
  // What a quantity can count, with the word for one. Units are never added together or converted.
  // Code.gs keeps the same list in items_().
  const UNITS = { Pieces: "piece", Cartons: "carton", Sets: "set" };
  const perUnit = (count) => Object.fromEntries(Object.keys(UNITS).map((unit) => [unit, count(unit)]));
  const unitOf = (item) => (UNITS[item.unit] ? item.unit : "Pieces");
  // Cartons of a product are a different line from pieces of it.
  const itemKey = (item) => `${key(item.product)}|${unitOf(item)}`;
  const tally = (items) => perUnit((unit) => sum(items.filter((i) => unitOf(i) === unit), (i) => i.pieces));
  // A rate of zero means "not set yet".
  const unratedOf = (record) => record.items.filter((i) => !i.rate).length;
  // How a catalog product is written on bills and chalans.
  const label = (product) => [product.name, product.size].filter(Boolean).join(" ");
  const paidOf = (payment) => round(payment.cash + payment.bank + (payment.carried || 0));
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
  function buildAccount(bill, payments, chalans, openBills = []) {
    payments = [...payments].sort(byDate);
    chalans = [...chalans].sort((a, b) => byDate(a, b) || byNumber(a, b));

    const paid = sum(payments, paidOf);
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
      paid, delivered, balance, unrated,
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
          inside(everyPayment), inside(everyChalan), s.billId ? [] : inside(everyBill)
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
    label, OPEN_BILL, NEW_ADVANCE, IN_BILL, payBills, round, sum, key, newId, amountOf, piecesOf, UNITS, unitOf, itemKey, tally, addCounts, unratedOf, paidOf,

    signedIn: () => !API_URL || Boolean(localStorage.getItem(TOKEN_KEY)),
    async login(password) {
      const { token } = await call("login", { password });
      localStorage.setItem(TOKEN_KEY, token);
    },
    logout() {
      localStorage.removeItem(TOKEN_KEY);
      Store.set(EMPTY);
    },

    // True while the Google Sheet still runs an older script, which would drop the newer details.
    outdated: false,

    set(data) {
      Store.outdated = Boolean(API_URL) && data !== EMPTY && !(data.version >= 11);
      const payments = data.payments.map(({ card, ...p }) => ({
        bankName: "", accountNo: "", chequeNo: "", ...p, bank: p.bank ?? card ?? 0
      }));
      const clients = data.clients.map((c) => ({ person: "", ...c, listed: c.listed === "No" ? "No" : "Yes" }));
      const catalog = [...(data.catalog || [])].sort((a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }));
      const bills = data.bills.map((b) => ({ ...b, kind: b.kind || "Fixed", total: b.total || 0 }));
      const settlements = (data.settlements || []).map((s) => ({ ...s, entries: String(s.entries).split(" ") }));
      data = { ...data, bills, payments, clients, catalog, settlements, charges: data.charges || [], companies: data.companies || [], investments: data.investments || [] };
      Store.data = data;
      Store.clients = buildClients(data);
    },
    load: async () => Store.set(await send("load", {})),
    async save(records) {
      const { payments = [], clients = [], catalog = [], bills = [], settlements = [], charges = [], companies = [], investments = [] } = records;
      // Which version of Code.gs can store these details.
      const uses = (unit) => [...bills, ...(records.chalans || [])].some((r) => r.items.some((i) => unitOf(i) === unit));
      const needs = companies.length || investments.length ? 11 : uses("Sets") ? 9 : uses("Cartons") ? 8 : charges.length ? 7 : settlements.length ? 6 : bills.some((b) => b.total || b.kind === OPEN_BILL) ? 4
        : catalog.length || clients.length ? 3 : payments.some((p) => p.bank) ? 2 : 1;
      if (Store.outdated && (Store.data.version || 1) < needs) {
        throw new Error("This needs the new Google script. Update Code.gs first (see README), then press Refresh.");
      }
      Store.set(await send("save", { records }));
    },
    remove: async (type, id) => Store.set(await send("remove", { type, id })),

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

    product: (id) => Store.data.catalog.find((p) => p.id === id),
    productByLabel: (text) => Store.data.catalog.find((p) => key(label(p)) === key(text))
  };

  window.Store = Store;
})();
