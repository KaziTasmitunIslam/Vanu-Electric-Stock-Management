// Sample data for demo mode only. It is never sent to Google Sheets.
window.VANU_DEMO = function () {
  "use strict";
  const item = (product, pieces, rate = 0) => ({ product, pieces, rate });
  const pay = (id, clientId, billId, date, cash, bank = 0, bankName = "", accountNo = "", chequeNo = "") =>
    ({ id, clientId, billId, date, cash, bank, bankName, accountNo, chequeNo, note: "" });
  const chalan = (id, clientId, billId, chalanNo, date, ...items) =>
    ({ id, clientId, billId, chalanNo, date, note: "", items });

  return {
    firms: [
      { id: "demo-f1", name: "Sample Fan Industries", owner: "Sample owner", phone: "01700-000011", address: "Sample address 11", note: "" },
      { id: "demo-f2", name: "Sample Motor House", owner: "", phone: "", address: "", note: "" },
      { id: "demo-f3", name: "Sample Cable Works", owner: "", phone: "", address: "", note: "" }
    ],
    companies: [
      { id: "demo-w1", year: "2027", name: "Sample Fan Industries", owner: "Sample owner", phone: "01700-000011", address: "Sample address 11", note: "Half before June, the rest before the season" },
      { id: "demo-w3", year: "2027", name: "Sample Motor House", owner: "", phone: "", address: "", note: "Motors only", contract: "A-1", closed: "2026-12-10" },
      { id: "demo-w4", year: "2027", name: "Sample Motor House", owner: "", phone: "", address: "", note: "", contract: "A-2" },
      { id: "demo-w2", year: "2026", name: "Sample Cable Works", owner: "", phone: "", address: "", closed: "2026-10-31" }
    ],
    goods: [
      { id: "demo-g1", companyId: "demo-w1", date: "2026-12-05", billNo: "5021", amount: 36000, items: [{ product: "Ceiling fan 56 inch" }, { product: "Table fan 16 inch" }] },
      { id: "demo-g2", companyId: "demo-w4", date: "2026-12-18", billNo: "5030", amount: 24000, items: [{ product: "Water pump motor 1 HP" }] },
      { id: "demo-g3", companyId: "demo-w1", date: "2026-12-20", billNo: "5042", amount: 45000, client: "Rahman Traders", items: [] }
    ],
    investments: [
      { id: "demo-v5", companyId: "demo-w1", date: "2026-11-15", amount: 50000, cash: 50000, bank: 0, kind: "Returned",
        bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-v6", companyId: "demo-w3", date: "2026-12-12", amount: 4000, cash: 0, bank: 4000, kind: "Cashback",
        bankName: "City Bank", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-v1", companyId: "demo-w1", date: "2026-06-05", amount: 500000, cash: 100000, bank: 400000,
        bankName: "Sonali Bank", accountNo: "000-000-0002", chequeNo: "0000654", chequePassed: "No", note: "" },
      { id: "demo-v2", companyId: "demo-w1", date: "2026-10-12", amount: 11050, cash: 11050, bank: 0,
        bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-v4", companyId: "demo-w3", date: "2026-11-02", amount: 80000, cash: 80000, bank: 0,
        bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-v3", companyId: "demo-w2", date: "2025-11-20", amount: 275000, cash: 0, bank: 275000,
        bankName: "Islami Bank Bangladesh", accountNo: "", chequeNo: "0000789", chequePassed: "Yes", note: "" }
    ],
    stock: [
      { id: "demo-k1", productId: "demo-i1", date: "2026-12-20", before: 100, how: "Start", reason: "", counted: "Pieces", items: [
        { kind: "Added", quantity: 4, unit: "Cartons", perCarton: 30, chalanNo: "F-210" }, { kind: "Sold", quantity: 25, unit: "Pieces", perCarton: 0, chalanNo: "2309" }] },
      { id: "demo-k2", productId: "demo-i1", date: "2026-12-24", before: 195, how: "Auto", reason: "", counted: "Pieces", items: [
        { kind: "Sold", quantity: 15, unit: "Pieces", perCarton: 0, chalanNo: "2337" }, { kind: "Sold", quantity: 20, unit: "Pieces", perCarton: 0, chalanNo: "2341" }] },
      { id: "demo-k3", productId: "demo-i1", date: "2026-12-28", before: 158, how: "Edited", reason: "2 fans were broken", counted: "Pieces", items: [
        { kind: "Added", quantity: 30, unit: "Pieces", perCarton: 0, chalanNo: "F-222" }] },
      { id: "demo-k4", productId: "demo-i4", date: "2026-12-15", before: 6, how: "Start", reason: "", counted: "Pieces", items: [
        { kind: "Sold", quantity: 6, unit: "Pieces", perCarton: 0, chalanNo: "2344" }] }
    ],
    payees: [
      { id: "demo-n1", name: "Sample Van Driver", kind: "Other", phone: "01700-000021", address: "" },
      { id: "demo-n2", name: "Mitali Electronics", kind: "Client", phone: "01700-000002", address: "Sample address 2" },
      { id: "demo-n3", name: "Sample Fan Industries", kind: "Company", phone: "01700-000011", address: "Sample address 11" }
    ],
    extras: [
      { id: "demo-x1", payeeId: "demo-n1", date: "2026-12-22", amount: 3500, cash: 3500, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "Van rent" },
      { id: "demo-x2", payeeId: "demo-n1", date: "2026-12-08", amount: 2000, cash: 2000, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-x3", payeeId: "demo-n2", date: "2026-12-15", amount: 12000, cash: 2000, bank: 10000, bankName: "City Bank", accountNo: "", chequeNo: "0000321", chequePassed: "No", note: "" }
    ],
    parties: [
      { id: "demo-l1", name: "Karim Hardware", phone: "01700-000003", address: "", opening: 8000 },
      { id: "demo-l2", name: "Shapla Enterprise", phone: "01700-000004", address: "Sample address 4" }
    ],
    ledger: [
      { id: "demo-y1", partyId: "demo-l1", date: "2026-12-03", billNo: "2201", bill: 45000, amount: 0, cash: 0, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-y2", partyId: "demo-l1", date: "2026-12-10", billNo: "", bill: 0, amount: 20000, cash: 20000, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-y3", partyId: "demo-l1", date: "2026-12-18", billNo: "2214", bill: 32500, amount: 0, cash: 0, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "", adjust: 500, reason: "An old repair bill was not entered" },
      { id: "demo-y4", partyId: "demo-l1", date: "2026-12-27", billNo: "", bill: 0, amount: 30000, cash: 5000, bank: 25000, bankName: "City Bank", accountNo: "", chequeNo: "0000777", chequePassed: "No", note: "" },
      { id: "demo-y7", partyId: "demo-l1", date: "2026-12-29", billNo: "", bill: 0, less: 1000, amount: 0, cash: 0, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "Regular client" },
      { id: "demo-y5", partyId: "demo-l2", date: "2026-12-14", billNo: "2209", bill: 18000, amount: 0, cash: 0, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "" },
      { id: "demo-y6", partyId: "demo-l2", date: "2026-12-20", billNo: "", bill: 0, amount: 18000, cash: 18000, bank: 0, bankName: "", accountNo: "", chequeNo: "", note: "" }
    ],
    charges: [
      { id: "demo-e1", clientId: "demo-c3", billId: "demo-b3", name: "Delivery charge", amount: 1200, paid: "No" },
      { id: "demo-e2", clientId: "demo-c4", billId: "demo-b2", name: "Delivery charge", amount: 800, paid: "Yes" }
    ],
    settlements: [
      { id: "demo-s1", clientId: "demo-c3", billId: "", date: "2026-11-28", billNo: "1045", way: "New advance", amount: 1596, cash: 0, bank: 0,
        bankName: "", accountNo: "", chequeNo: "", note: "", entries: "demo-b4 demo-p6 demo-d9" }
    ],
    catalog: [
      { id: "demo-i1", name: "Ceiling fan", size: "56 inch", perCarton: 30 },
      { id: "demo-i2", name: "Exhaust fan", size: "10 inch" },
      { id: "demo-i3", name: "Table fan", size: "16 inch" },
      { id: "demo-i4", name: "Water pump motor", size: "1 HP" },
      { id: "demo-i5", name: "Wire", size: "1.5 rm coil", perCarton: 24 }
    ],
    clients: [
      { id: "demo-c1", name: "Rahman Traders", person: "Sample contact", phone: "01700-000001", address: "Sample address 1", note: "" },
      { id: "demo-c2", name: "Mitali Electronics", phone: "01700-000002", address: "Sample address 2", note: "" },
      { id: "demo-c3", name: "Karim Hardware", phone: "01700-000003", address: "", note: "" },
      { id: "demo-c4", name: "Shapla Enterprise", phone: "01700-000004", address: "Sample address 4", note: "" }
    ],
    bills: [
      { id: "demo-b1", clientId: "demo-c2", billNo: "1042", date: "2026-11-18", note: "", kind: "Fixed", total: 300000, items: [
        item("Ceiling fan 56 inch", 60), item("Water pump motor 1 HP", 8), { ...item("Wire 1.5 rm coil", 25), unit: "Cartons" }
      ] },
      { id: "demo-b2", clientId: "demo-c4", billNo: "1037", date: "2026-11-05", note: "", kind: "Fixed", total: 43500, items: [
        item("Exhaust fan 10 inch", 30)
      ] },
      { id: "demo-b4", clientId: "demo-c3", billNo: "1045", date: "2026-11-28", note: "", kind: "Open advance", total: 0, items: [] },
      { id: "demo-b3", clientId: "demo-c3", billNo: "1049", date: "2026-12-05", note: "", kind: "Open advance", total: 0, items: [] }
    ],
    payments: [
      pay("demo-p1", "demo-c1", "", "2026-11-10", 150000, 50000, "Dutch-Bangla Bank", "000-000-0001"),
      pay("demo-p2", "demo-c1", "", "2026-12-12", 0, 80000, "Islami Bank Bangladesh", "", "0000123"),
      pay("demo-p3", "demo-c2", "demo-b1", "2026-11-18", 200000, 83950, "Sonali Bank", "", "0000456"),
      pay("demo-p6", "demo-c3", "", "2026-11-12", 50000),
      pay("demo-p4", "demo-c3", "", "2026-12-01", 60000),
      pay("demo-p5", "demo-c4", "demo-b2", "2026-11-05", 43500)
    ],
    chalans: [
      chalan("demo-d1", "demo-c1", "", "2301", "2026-11-14", item("Ceiling fan 56 inch", 20, 2850), item("Wire 1.5 rm coil", 10, 2150)),
      chalan("demo-d2", "demo-c1", "", "2318", "2026-11-27", item("Table fan 16 inch", 25, 2300)),
      chalan("demo-d3", "demo-c1", "", "2344", "2026-12-15", item("Water pump motor 1 HP", 6, 7400)),
      chalan("demo-d4", "demo-c2", "demo-b1", "2309", "2026-11-22", item("Ceiling fan 56 inch", 25), { ...item("Wire 1.5 rm coil", 10), unit: "Cartons" }),
      chalan("demo-d5", "demo-c2", "demo-b1", "2337", "2026-12-09", item("Ceiling fan 56 inch", 15), item("Water pump motor 1 HP", 4)),
      chalan("demo-d8", "demo-c1", "", "2352", "2026-12-24", item("Exhaust fan 10 inch", 12)),
      chalan("demo-d9", "demo-c3", "demo-b4", "2314", "2026-11-25", item("Water pump motor 1 HP", 6, 7400), item("Wire 1.5 rm coil", 2, 2002)),
      chalan("demo-d6", "demo-c3", "demo-b3", "2329", "2026-12-04", item("Table fan 16 inch", 28, 2300)),
      chalan("demo-d7", "demo-c4", "demo-b2", "2305", "2026-11-19", item("Exhaust fan 10 inch", 30))
    ]
  };
};
