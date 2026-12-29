// Data layer: talks to Google Sheets (or sample data in demo mode) and works out balances.
(function () {
  "use strict";

  const API_URL = (window.VANU_CONFIG.API_URL || "").trim();
  const TOKEN_KEY = "vanu-electric-token";
  const EMPTY = { clients: [], catalog: [], bills: [], payments: [], chalans: [] };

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
    if (action === "remove") demo[body.type] = demo[body.type].filter((r) => r.id !== body.id);
    return structuredClone(demo);
  }

  const send = API_URL ? call : demoCall;

  /* ---------- Balances ---------- */

  const amountOf = (record) => sum(record.items, (i) => round(i.pieces * i.rate));
  const piecesOf = (record) => sum(record.items, (i) => i.pieces);
  // A rate of zero means "not set yet".
  const unratedOf = (record) => record.items.filter((i) => !i.rate).length;
  // How a catalog product is written on bills and chalans.
  const label = (product) => [product.name, product.size].filter(Boolean).join(" ");
  const paidOf = (payment) => round(payment.cash + payment.bank);
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const byNumber = (a, b) => a.chalanNo.localeCompare(b.chalanNo, undefined, { numeric: true });

  // One account is either a client's open advance (bill = null) or one bill.
  // An open advance is counted in money. A bill has no rates, so it is counted in pieces.
  function buildAccount(bill, payments, chalans) {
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
        chalans.flatMap((c) => c.items).filter((i) => key(i.product) === key(item.product)),
        (i) => i.pieces
      );
      return { ...item, done, left: Math.max(0, round(item.pieces - done)) };
    }) : [];
    const piecesLeft = sum(items, (i) => i.left);
    const pieces = sum(items, (i) => i.pieces);
    const piecesDone = bill ? sum(chalans, piecesOf) : 0;
    // Pieces beyond the bill, including products that are not on it.
    const piecesOver = bill ? round(piecesDone - (pieces - piecesLeft)) : 0;

    return {
      id: bill ? bill.id : "",
      bill, payments, chalans, deliveries, items, pieces, piecesDone, piecesLeft, piecesOver,
      paid, delivered, balance, unrated,
      due: Math.max(0, balance),
      over: Math.max(0, -balance),
      open: balance > 0 || piecesLeft > 0 || unrated > 0
    };
  }

  function buildClients(data) {
    return data.clients.map((client) => {
      const mine = (list) => list.filter((r) => r.clientId === client.id);
      const payments = mine(data.payments);
      const chalans = mine(data.chalans);
      const bills = mine(data.bills).sort(byDate);
      const known = new Set(bills.map((b) => b.id));
      const loose = (r) => !known.has(r.billId);

      const accounts = bills.map((bill) => buildAccount(
        bill,
        payments.filter((p) => p.billId === bill.id),
        chalans.filter((c) => c.billId === bill.id)
      ));
      if (payments.some(loose) || chalans.some(loose) || !bills.length) {
        accounts.unshift(buildAccount(null, payments.filter(loose), chalans.filter(loose)));
      }

      const dates = chalans.map((c) => c.date).sort();
      return {
        ...client,
        accounts,
        paid: sum(accounts, (a) => a.paid),
        delivered: sum(accounts, (a) => a.delivered),
        due: sum(accounts, (a) => a.due),
        over: sum(accounts, (a) => a.over),
        unrated: sum(accounts, (a) => a.unrated),
        pieces: sum(accounts, (a) => a.pieces),
        piecesDone: sum(accounts, (a) => a.piecesDone),
        piecesLeft: sum(accounts, (a) => a.piecesLeft),
        piecesOver: sum(accounts, (a) => a.piecesOver),
        open: accounts.some((a) => a.open),
        lastDelivery: dates[dates.length - 1] || "",
        entries: payments.length + chalans.length + bills.length
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /* ---------- Public ---------- */

  const Store = {
    demo: !API_URL,
    data: EMPTY,
    clients: [],
    label, round, sum, key, newId, amountOf, piecesOf, unratedOf, paidOf,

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
      Store.outdated = Boolean(API_URL) && data !== EMPTY && !(data.version >= 3);
      const payments = data.payments.map(({ card, ...p }) => ({
        bankName: "", accountNo: "", chequeNo: "", ...p, bank: p.bank ?? card ?? 0
      }));
      const clients = data.clients.map((c) => ({ person: "", ...c, listed: c.listed === "No" ? "No" : "Yes" }));
      const catalog = [...(data.catalog || [])].sort((a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }));
      data = { ...data, payments, clients, catalog };
      Store.data = data;
      Store.clients = buildClients(data);
    },
    load: async () => Store.set(await send("load", {})),
    async save(records) {
      const { payments = [], clients = [], catalog = [] } = records;
      if (Store.outdated && (catalog.length || clients.length || payments.some((p) => p.bank))) {
        throw new Error("This needs the new Google script. Update Code.gs first (see README), then press Refresh.");
      }
      Store.set(await send("save", { records }));
    },
    remove: async (type, id) => Store.set(await send("remove", { type, id })),

    client: (id) => Store.clients.find((c) => c.id === id),
    clientByName: (name) => Store.clients.find((c) => key(c.name) === key(name)),

    product: (id) => Store.data.catalog.find((p) => p.id === id),
    productByLabel: (text) => Store.data.catalog.find((p) => key(label(p)) === key(text))
  };

  window.Store = Store;
})();
