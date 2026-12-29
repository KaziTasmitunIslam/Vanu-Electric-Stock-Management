// Data layer: talks to Google Sheets (or sample data in demo mode) and works out balances.
(function () {
  "use strict";

  const API_URL = (window.VANU_CONFIG.API_URL || "").trim();
  const TOKEN_KEY = "vanu-electric-token";
  const EMPTY = { clients: [], bills: [], payments: [], chalans: [] };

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
  const paidOf = (payment) => round(payment.cash + payment.card);
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const byNumber = (a, b) => a.chalanNo.localeCompare(b.chalanNo, undefined, { numeric: true });

  // One account is either a client's open advance (bill = null) or one bill.
  function buildAccount(bill, payments, chalans) {
    payments = [...payments].sort(byDate);
    chalans = [...chalans].sort((a, b) => byDate(a, b) || byNumber(a, b));

    const paid = sum(payments, paidOf);
    const delivered = sum(chalans, amountOf);
    const balance = round(paid - delivered);

    // Advances add, chalans subtract. On the same day the advance comes first.
    let running = 0;
    const ledger = [
      ...payments.map((payment) => ({ date: payment.date, payment })),
      ...chalans.map((chalan) => ({ date: chalan.date, chalan }))
    ].sort(byDate).map((row) => {
      running = round(running + (row.payment ? paidOf(row.payment) : -amountOf(row.chalan)));
      return { ...row, balance: running };
    });

    const items = bill ? bill.items.map((item) => {
      const done = sum(
        chalans.flatMap((c) => c.items).filter((i) => key(i.product) === key(item.product)),
        (i) => i.pieces
      );
      return { ...item, done, left: Math.max(0, round(item.pieces - done)) };
    }) : [];
    const piecesLeft = sum(items, (i) => i.left);

    return {
      id: bill ? bill.id : "",
      bill, payments, chalans, ledger, items, piecesLeft, paid, delivered, balance,
      billTotal: bill ? amountOf(bill) : 0,
      due: Math.max(0, balance),
      over: Math.max(0, -balance),
      open: balance > 0 || piecesLeft > 0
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
    round, sum, key, newId, amountOf, paidOf,

    signedIn: () => !API_URL || Boolean(localStorage.getItem(TOKEN_KEY)),
    async login(password) {
      const { token } = await call("login", { password });
      localStorage.setItem(TOKEN_KEY, token);
    },
    logout() {
      localStorage.removeItem(TOKEN_KEY);
      Store.set(EMPTY);
    },

    set(data) {
      Store.data = data;
      Store.clients = buildClients(data);
    },
    load: async () => Store.set(await send("load", {})),
    save: async (records) => Store.set(await send("save", { records })),
    remove: async (type, id) => Store.set(await send("remove", { type, id })),

    client: (id) => Store.clients.find((c) => c.id === id),
    clientByName: (name) => Store.clients.find((c) => key(c.name) === key(name)),

    products() {
      const names = new Map();
      for (const record of [...Store.data.bills, ...Store.data.chalans]) {
        for (const item of record.items) if (!names.has(key(item.product))) names.set(key(item.product), item.product);
      }
      return [...names.values()].sort((a, b) => a.localeCompare(b));
    },

    // The bill's rate, else the last rate this client paid, else the last rate anyone paid.
    rateFor(product, client, account) {
      const same = (i) => key(i.product) === key(product);
      const onBill = account && account.items.find(same);
      if (onBill) return onBill.rate;
      const recent = [...Store.data.chalans].filter((c) => c.items.some(same)).sort((a, b) => byDate(b, a));
      const chosen = recent.find((c) => client && c.clientId === client.id) || recent[0];
      return chosen ? chosen.items.find(same).rate : null;
    }
  };

  window.Store = Store;
})();
