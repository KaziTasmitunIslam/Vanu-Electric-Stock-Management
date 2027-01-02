/**
 * Vanu Electric: Google Sheets backend.
 *
 * Paste this whole file into Extensions > Apps Script of your Google Sheet.
 * README.md in the website's folder has the full setup steps.
 *
 * @OnlyCurrentDoc
 */

var VERSION = 26; // the website checks this to know what the script can store
var SESSION_DAYS = 7;
var MIN_PASSWORD = 10;
var MAX_TRIES = 10; // wrong passwords in a row before signing in is paused
var PAUSE_MINUTES = 15;
var LOG_SHEET = 'Activity Log';
var LOG_ROWS = 2000; // older lines are removed

// Each tab in the spreadsheet. Columns are found by their heading, so you may
// reorder columns or add your own, but do not rename these headings.
var TABLES = {
  clients: {
    sheet: 'Clients',
    // A client who paid but was not saved to the website's Clients section has "No" in the last column.
    cols: {
      id: 'Client ID', name: 'Client', person: 'Contact Name', phone: 'Phone', address: 'Address', note: 'Note',
      listed: 'In Clients Section'
    },
    nums: [],
    added: { person: '', listed: '' }
  },
  catalog: {
    sheet: 'Catalog',
    cols: { id: 'Product ID', name: 'Product', size: 'Size', perCarton: 'Pieces per Carton' },
    nums: ['perCarton'],
    autoCreate: true, // an older spreadsheet gets this tab by itself
    added: { perCarton: '' }
  },
  payments: {
    sheet: 'Payments',
    cols: {
      id: 'Payment ID', date: 'Date', client: 'Client', billNo: 'Bill No', cash: 'Cash',
      bank: 'Bank Amount', total: 'Total', bankName: 'Bank Name', accountNo: 'Account No', chequeNo: 'Cheque No', chequePassed: 'Cheque Passed',
      note: 'Note', clientId: 'Client ID', billId: 'Bill ID'
    },
    nums: ['cash', 'bank', 'total'],
    // Columns added after the first version. An older sheet gets them automatically.
    added: { bank: 'Card', bankName: '', accountNo: '', chequeNo: '', chequePassed: '' }
  },
  bills: {
    sheet: 'Bills',
    cols: {
      id: 'Bill ID', date: 'Bill Date', billNo: 'Bill No', client: 'Client', product: 'Product', pieces: 'Pieces',
      unit: 'Unit', rate: 'Rate', amount: 'Amount', note: 'Note', clientId: 'Client ID', kind: 'Bill Type', total: 'Bill Amount',
      perCarton: 'Pieces per Carton'
    },
    nums: ['pieces', 'rate', 'amount', 'total', 'perCarton'],
    added: { kind: '', total: '', unit: '', perCarton: '' }
  },
  chalans: {
    sheet: 'Deliveries',
    cols: {
      id: 'Chalan ID', date: 'Date', chalanNo: 'Chalan No', client: 'Client', billNo: 'Bill No', product: 'Product',
      pieces: 'Pieces', unit: 'Unit', rate: 'Rate', amount: 'Amount', note: 'Note', clientId: 'Client ID', billId: 'Bill ID',
      perCarton: 'Pieces per Carton'
    },
    nums: ['pieces', 'rate', 'amount', 'perCarton'],
    // The "Pieces" column holds the number. "Unit" says whether it counts pieces, cartons or sets. Empty means pieces.
    // "Pieces per Carton" is only filled in for cartons.
    added: { unit: '', perCarton: '' }
  },
  // Extra costs written on a bill only, such as a delivery charge. They never touch the advance.
  charges: {
    sheet: 'Extra Charges',
    cols: {
      id: 'Charge ID', client: 'Client', billNo: 'Bill No', name: 'Charge', amount: 'Amount', paid: 'Paid',
      clientId: 'Client ID', billId: 'Bill ID'
    },
    nums: ['amount'],
    autoCreate: true
  },
  // One row for each completed deal: how the leftover was settled, and the IDs of everything in that deal.
  settlements: {
    sheet: 'Settlements',
    cols: {
      id: 'Settlement ID', date: 'Date', client: 'Client', billNo: 'Bill No', way: 'Settled By', amount: 'Amount',
      cash: 'Cash', bank: 'Bank Amount', bankName: 'Bank Name', accountNo: 'Account No', chequeNo: 'Cheque No', chequePassed: 'Cheque Passed',
      note: 'Note', clientId: 'Client ID', billId: 'Bill ID', entries: 'Entry IDs'
    },
    nums: ['amount', 'cash', 'bank'],
    autoCreate: true,
    added: { chequePassed: '' }
  },
  // The website's Company section: every company once, with its details.
  firms: {
    sheet: 'Companies',
    cols: { id: 'Company ID', name: 'Company', owner: 'Owner Name', phone: 'Number', address: 'Address', note: 'Note' },
    nums: [],
    autoCreate: true
  },
  // A company you invest in, for one year and one contract. Another year or contract is another row.
  // Contract is empty when there is one agreement for the whole year.
  companies: {
    sheet: 'Investment Companies',
    cols: { id: 'Company ID', year: 'For Year', name: 'Company', owner: 'Owner Name', phone: 'Number', address: 'Address', note: 'Note', contract: 'Contract', closed: 'Closed On' },
    nums: [],
    autoCreate: true,
    added: { note: '', contract: '', closed: '' } // no closing date means it is still running
  },
  // Money invested in those companies. "For Year" is the year it is meant for, not the year it was paid.
  // "Type" says which way it went: Invested, or Returned and Cashback for money that came back. Empty means Invested.
  investments: {
    sheet: 'Investments',
    cols: {
      id: 'Investment ID', year: 'For Year', company: 'Company', date: 'Date', amount: 'Amount',
      words: 'In Words', cash: 'Cash', bank: 'Bank Amount', bankName: 'Bank Name', accountNo: 'Account No',
      chequeNo: 'Cheque No', chequePassed: 'Cheque Passed', note: 'Note', companyId: 'Company ID', contract: 'Contract', kind: 'Type'
    },
    nums: ['amount', 'cash', 'bank'],
    autoCreate: true,
    added: { companyId: '', contract: '', kind: '', chequePassed: '' }
  },
  // Products given to those companies, one row per product. The amount is for the whole bill, on its first row only.
  // When a client paid the company directly, "Client" has the name and there is one row without a product.
  goods: {
    sheet: 'Investment Products',
    cols: {
      id: 'Entry ID', year: 'For Year', company: 'Company', contract: 'Contract', date: 'Date', billNo: 'Bill No',
      product: 'Product', amount: 'Amount', words: 'In Words', companyId: 'Company ID', client: 'Client'
    },
    nums: ['amount'],
    autoCreate: true,
    added: { amount: '', words: '', client: '' }
  },
  // The website's Extra Payments section: who was paid. They can be a company, a client or anyone else.
  payees: {
    sheet: 'Extra Payment Names',
    cols: { id: 'Name ID', name: 'Name', kind: 'Type', phone: 'Number', address: 'Address' },
    nums: [],
    autoCreate: true
  },
  // The payments made to them. They never change Due delivery or Investment.
  extras: {
    sheet: 'Extra Payments',
    cols: {
      id: 'Payment ID', name: 'Name', date: 'Date', amount: 'Amount', words: 'In Words', cash: 'Cash', bank: 'Bank Amount',
      bankName: 'Bank Name', accountNo: 'Account No', chequeNo: 'Cheque No', chequePassed: 'Cheque Passed', note: 'Note', payeeId: 'Name ID'
    },
    nums: ['amount', 'cash', 'bank'],
    autoCreate: true,
    added: { chequePassed: '' }
  },
  // The website's Party Ledger section: the clients in it.
  parties: {
    sheet: 'Party Ledger Clients',
    // "To Pay at Start" is what the client already had to pay before the first entry.
    cols: { id: 'Party ID', name: 'Client', phone: 'Number', address: 'Address', opening: 'To Pay at Start' },
    nums: ['opening'],
    autoCreate: true,
    added: { opening: '' }
  },
  // What they took and paid. A row has a Bill No and Bill Amount, or a Paid Amount, or a Less Amount (money
  // the client no longer has to pay).
  // "Changed By" is added to what was still to pay before this row, when someone changed that by hand.
  ledger: {
    sheet: 'Party Ledger',
    cols: {
      id: 'Entry ID', name: 'Client', date: 'Date', billNo: 'Bill No', bill: 'Bill Amount', amount: 'Paid Amount', words: 'In Words',
      cash: 'Cash', bank: 'Bank Amount', bankName: 'Bank Name', accountNo: 'Account No', chequeNo: 'Cheque No',
      chequePassed: 'Cheque Passed', note: 'Note', partyId: 'Party ID', adjust: 'Changed By', reason: 'Change Note', less: 'Less Amount'
    },
    nums: ['bill', 'amount', 'cash', 'bank', 'adjust', 'less'],
    autoCreate: true,
    added: { adjust: '', reason: '', less: '' }
  },
  // The Stock section: one entry per product and day, with one row for each chalan that added or sold some.
  // "Stock Before" and "In Stock" are on the first row of an entry and are kept right by refreshStock_().
  // "Before Type" is Start for a first count, Edited when it was changed by hand, else Auto.
  stock: {
    sheet: 'Stock',
    cols: {
      id: 'Entry ID', date: 'Date', product: 'Product', before: 'Stock Before', how: 'Before Type', reason: 'Edit Note',
      kind: 'Added or Sold', quantity: 'Quantity', unit: 'Unit', perCarton: 'Pieces per Carton', total: 'Total Quantity',
      chalanNo: 'Chalan No', closing: 'In Stock', counted: 'Stock Counted In', productId: 'Product ID'
    },
    nums: ['before', 'quantity', 'perCarton', 'total', 'closing'],
    autoCreate: true
  }
};

// "In bill" means the leftover was adjusted in the bill, so no money moves.
// "New advance" moves the leftover into the client's next open advance. "None" means nothing was left.
var WAYS = ['Cashback', 'In bill', 'New advance', 'None'];

// The tables whose payments can have a cheque. "Cheque Passed" is Yes or No, and empty without a cheque.
var CHEQUES = ['payments', 'settlements', 'investments', 'extras', 'ledger'];

// "Open advance" bills are written later for chalans that were already delivered.
// Their chalans carry the Bill ID, and the bill amount is the total of those chalans.
// "Fixed" bills list their products from the start.
var OPEN_BILL = 'Open advance';

/* ---------- Menu inside Google Sheets ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Vanu Electric')
    .addItem('Set up sheets and password', 'setup')
    .addItem('Sign out all devices', 'signOutAll')
    .addToUi();
}

/** Creates any missing tabs and sets the website password. Safe to run again. */
function setup() {
  var ui = SpreadsheetApp.getUi();
  createSheets_();
  var answer = ui.prompt(
    'Website password',
    'Choose the password for the website (at least ' + MIN_PASSWORD + ' characters). ' +
    'Changing it signs everyone out.',
    ui.ButtonSet.OK_CANCEL
  );
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var password = answer.getResponseText().trim();
  if (password.length < MIN_PASSWORD) {
    ui.alert('The password was not changed. It needs at least ' + MIN_PASSWORD + ' characters.');
    return;
  }
  setPassword_(password);
  ui.alert('Done. The sheets are ready and the password is set.');
}

/** For a lost phone, or a computer someone forgot to sign out of. The password stays the same. */
function signOutAll() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.alert('Sign out all devices?', 'Everyone has to type the password again.', ui.ButtonSet.OK_CANCEL);
  if (answer !== ui.Button.OK) return;
  newSecret_();
  ui.alert('Done. All devices are signed out.');
}

function createSheets_() {
  Object.keys(TABLES).forEach(function (key) { createSheet_(TABLES[key]); });
}

function createSheet_(table) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var headings = Object.keys(table.cols).map(function (c) { return table.cols[c]; });
  var sheet = book.getSheetByName(table.sheet) || book.insertSheet(table.sheet);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headings.length).setValues([headings]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function setPassword_(password) {
  var salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({
    SALT: salt,
    PASSWORD_HASH: sign_(password, salt),
    TRIES: '0',
    PAUSED_UNTIL: '0' // a new password also ends a pause
  });
  newSecret_();
}

/** Every sign-in is signed with this secret, so a new one ends them all. */
function newSecret_() {
  PropertiesService.getScriptProperties().setProperties({ SECRET: Utilities.getUuid() + Utilities.getUuid() });
}

/* ---------- Web app ---------- */

function doGet() {
  return ContentService.createTextOutput('Vanu Electric backend is running.');
}

function doPost(e) {
  var result;
  opened_ = {};
  try {
    var request = JSON.parse(e.postData.contents);
    result = { ok: true, data: handle_(request) };
  } catch (err) {
    result = { ok: false, code: err.code || 'ERROR', error: err.message || String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(request) {
  if (request.action === 'login') return login_(request.password, request.device);
  checkToken_(request.token);
  if (request.action === 'load') return withLock_(readAll_);
  if (request.action === 'save') return withLock_(function () { return save_(request.records || {}); });
  if (request.action === 'remove') return withLock_(function () { return remove_(request.type, request.id); });
  throw fail_('Unknown action.');
}

function withLock_(work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw fail_('The sheet is busy. Please try again.');
  try {
    var result = work();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Sign in ---------- */

function login_(password, device) {
  var props = PropertiesService.getScriptProperties();
  var hash = props.getProperty('PASSWORD_HASH');
  if (!hash) {
    throw fail_('No password is set yet. In the Google Sheet, open Vanu Electric > Set up sheets and password.');
  }
  var wait = Number(props.getProperty('PAUSED_UNTIL') || 0) - Date.now();
  if (wait > 0) {
    throw fail_('Too many wrong passwords. Try again in ' + Math.ceil(wait / 60000) + ' min.', 'LOGIN');
  }
  if (sign_(String(password || '').trim(), props.getProperty('SALT')) !== hash) {
    withLock_(countWrong_);
    Utilities.sleep(1500); // slows down guessing
    throw fail_('That password is not right.', 'LOGIN');
  }
  withLock_(function () {
    props.setProperties({ TRIES: '0' });
    log_('Signed in', text_(device).slice(0, 60));
  });
  var expires = String(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  return { token: expires + '.' + sign_(expires, props.getProperty('SECRET')) };
}

/** Pauses signing in after too many wrong passwords. Devices that are already signed in keep working. */
function countWrong_() {
  var props = PropertiesService.getScriptProperties();
  var tries = Number(props.getProperty('TRIES') || 0) + 1;
  if (tries < MAX_TRIES) {
    props.setProperties({ TRIES: String(tries) });
    return;
  }
  props.setProperties({ TRIES: '0', PAUSED_UNTIL: String(Date.now() + PAUSE_MINUTES * 60 * 1000) });
  log_('Signing in paused', MAX_TRIES + ' wrong passwords in a row');
}

/** Sign-ins and deletions, for the owner to read in the sheet. The website never shows this tab. */
function log_(what, details) {
  var sheet = createSheet_({ sheet: LOG_SHEET, cols: { time: 'Time', what: 'Activity', details: 'Details' } });
  if (sheet.getLastRow() > LOG_ROWS) sheet.deleteRow(2);
  var row = sheet.getLastRow() + 1;
  if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
  var time = Utilities.formatDate(new Date(), SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm');
  sheet.getRange(row, 1, 1, 3).setNumberFormat('@').setValues([[time, what, String(details).slice(0, 45000)]]);
}

function checkToken_(token) {
  var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  var parts = String(token || '').split('.');
  var valid = secret && parts.length === 2 && Number(parts[0]) > Date.now() && sign_(parts[0], secret) === parts[1];
  if (!valid) throw fail_('Please sign in again.', 'AUTH');
}

function sign_(text, key) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(text, key, Utilities.Charset.UTF_8)
  );
}

function fail_(message, code) {
  var err = new Error(message);
  err.code = code || 'ERROR';
  return err;
}

/* ---------- Reading ---------- */

// Reading a tab is the slowest part, so each tab is read once and kept until something is written to it.
var opened_ = {};

function open_(key) {
  if (!opened_[key]) opened_[key] = read_(key);
  return opened_[key];
}

function read_(key) {
  var table = TABLES[key];
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table.sheet);
  if (!sheet && table.autoCreate) sheet = createSheet_(table);
  if (!sheet) throw fail_('The "' + table.sheet + '" tab is missing. Run Vanu Electric > Set up sheets and password.');
  var values = sheet.getDataRange().getValues();
  if (addColumns_(table, sheet, values[0])) values = sheet.getDataRange().getValues();
  var headings = values[0].map(function (h) { return String(h).trim(); });
  var at = {};
  Object.keys(table.cols).forEach(function (col) {
    at[col] = headings.indexOf(table.cols[col]);
    if (at[col] < 0) throw fail_('The "' + table.sheet + '" tab has no "' + table.cols[col] + '" column.');
  });
  return { table: table, sheet: sheet, values: values, at: at, width: headings.length };
}

/** Renames an old heading (Card becomes Bank Amount) or adds the new column at the end. True if it changed anything. */
function addColumns_(table, sheet, firstRow) {
  if (!table.added) return false;
  var headings = firstRow.map(function (h) { return String(h).trim(); });
  var changed = false;
  Object.keys(table.added).forEach(function (col) {
    if (headings.indexOf(table.cols[col]) >= 0) return;
    var at = table.added[col] ? headings.indexOf(table.added[col]) : -1;
    if (at < 0) {
      at = headings.length;
      if (at + 1 > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
    }
    headings[at] = table.cols[col];
    sheet.getRange(1, at + 1).setValue(table.cols[col]).setFontWeight('bold');
    changed = true;
  });
  return changed;
}

function rows_(key) {
  var t = open_(key);
  var zone = '';
  return t.values.slice(1).filter(function (row) { return row[t.at.id] !== ''; }).map(function (row) {
    var record = {};
    Object.keys(t.at).forEach(function (col) {
      var value = row[t.at[col]];
      if (t.table.nums.indexOf(col) >= 0) {
        record[col] = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.\-]/g, '')) || 0;
      } else if (value instanceof Date) {
        zone = zone || SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
        record[col] = Utilities.formatDate(value, zone, 'yyyy-MM-dd');
      } else {
        record[col] = String(value);
      }
    });
    return record;
  });
}

/** Bills and chalans take one row per product. This joins the rows back into one record. */
function grouped_(key, fields) {
  var byId = {};
  var list = [];
  rows_(key).forEach(function (row) {
    var record = byId[row.id];
    if (!record) {
      record = byId[row.id] = { id: row.id, items: [] };
      fields.forEach(function (f) { record[f] = row[f]; });
      list.push(record);
    }
    if (row.product) record.items.push({ product: row.product, pieces: row.pieces, unit: row.unit, rate: row.rate, perCarton: row.perCarton });
  });
  return list;
}

/** Investments saved before companies had their own tab get a company from their name and year. */
function adoptInvestments_() {
  var loose = rows_('investments').filter(function (i) { return !i.companyId && i.company; });
  if (!loose.length) return;
  function same(i) { return i.year + '|' + String(i.company || i.name).trim().toLowerCase(); }
  var known = {};
  rows_('companies').forEach(function (c) { known[same(c)] = c.id; });
  loose.forEach(function (i) {
    var k = same(i);
    if (!known[k]) {
      known[k] = Utilities.getUuid();
      put_('companies', known[k], [{ id: known[k], year: i.year, name: i.company }]);
    }
    put_('investments', i.id, [merge_(i, { companyId: known[k] })]);
  });
}

/** Once, fills the Companies tab with the companies that already have investments. The newest details are used. */
function adoptCompanies_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('COMPANIES_COPIED')) return;
  function same(c) { return c.name.trim().replace(/\s+/g, ' ').toLowerCase(); }
  var known = {};
  rows_('firms').forEach(function (f) { known[same(f)] = true; });
  var found = {};
  rows_('companies').sort(function (a, b) { return b.year.localeCompare(a.year); }).forEach(function (c) {
    if (!same(c) || known[same(c)]) return;
    var firm = found[same(c)] = found[same(c)] || { id: Utilities.getUuid(), name: c.name, note: '' };
    ['owner', 'phone', 'address'].forEach(function (k) { firm[k] = firm[k] || c[k]; });
  });
  Object.keys(found).forEach(function (k) { put_('firms', found[k].id, [found[k]]); });
  props.setProperties({ COMPANIES_COPIED: 'yes' });
}

function readAll_() {
  adoptInvestments_();
  adoptCompanies_();
  return {
    version: VERSION,
    clients: rows_('clients'),
    catalog: rows_('catalog'),
    payments: rows_('payments').map(function (p) {
      return {
        id: p.id, clientId: p.clientId, billId: p.billId, date: p.date, cash: p.cash, bank: p.bank,
        bankName: p.bankName, accountNo: p.accountNo, chequeNo: p.chequeNo, chequePassed: p.chequePassed, note: p.note
      };
    }),
    bills: grouped_('bills', ['clientId', 'billNo', 'date', 'note', 'kind', 'total']),
    chalans: grouped_('chalans', ['clientId', 'billId', 'chalanNo', 'date', 'note']),
    settlements: rows_('settlements'),
    charges: rows_('charges'),
    firms: rows_('firms'),
    companies: rows_('companies'),
    investments: rows_('investments'),
    goods: grouped_('goods', ['companyId', 'date', 'billNo', 'amount', 'words', 'client']),
    payees: rows_('payees'),
    extras: rows_('extras'),
    parties: rows_('parties'),
    ledger: rows_('ledger'),
    stock: stock_()
  };
}

/** Joins the rows of each stock entry back into one record. */
function stock_() {
  var byId = {};
  var list = [];
  rows_('stock').forEach(function (row) {
    var entry = byId[row.id];
    if (!entry) {
      entry = byId[row.id] = {
        id: row.id, productId: row.productId, date: row.date, before: row.before, how: row.how, reason: row.reason,
        counted: row.counted, items: []
      };
      list.push(entry);
    }
    if (row.kind) entry.items.push({ kind: row.kind, quantity: row.quantity, unit: row.unit, perCarton: row.perCarton, chalanNo: row.chalanNo });
  });
  return list;
}

function stockTotal_(item) {
  return round_(item.quantity * (item.unit === 'Cartons' ? item.perCarton : 1));
}

/* ---------- Saving ---------- */

/** Adds or replaces records by ID. Everything is checked before anything is written. */
function save_(records) {
  var now = readAll_();
  var clients = (records.clients || []).map(cleanClient_);
  var catalog = (records.catalog || []).map(cleanProduct_);
  var bills = (records.bills || []).map(cleanBill_);
  var payments = (records.payments || []).map(cleanPayment_);
  var chalans = (records.chalans || []).map(cleanChalan_);
  var settlements = (records.settlements || []).map(cleanSettlement_);
  var charges = (records.charges || []).map(cleanCharge_); // allowed on a completed deal too

  var firms = (records.firms || []).map(cleanFirm_);
  // Investments belong to a company, not to a client.
  var companies = (records.companies || []).map(cleanCompany_);
  var investments = (records.investments || []).map(cleanInvestment_);
  var companyById = index_(now.companies.concat(companies));
  var goods = (records.goods || []).map(cleanGoods_);
  investments.concat(goods).forEach(function (i) {
    if (!companyById[i.companyId]) throw fail_('That company no longer exists. Refresh the page.');
  });

  var payees = (records.payees || []).map(cleanPayee_);
  var extras = (records.extras || []).map(cleanExtra_);
  var payeeById = index_(now.payees.concat(payees));
  extras.forEach(function (p) {
    if (!payeeById[p.payeeId]) throw fail_('That name no longer exists. Refresh the page.');
  });

  var parties = (records.parties || []).map(cleanParty_);
  var ledger = (records.ledger || []).map(cleanLedger_);
  var partyById = index_(now.parties.concat(parties));
  ledger.forEach(function (e) {
    if (!partyById[e.partyId]) throw fail_('That client is no longer in Party Ledger. Refresh the page.');
  });

  var stock = (records.stock || []).map(cleanStock_);
  var productById = index_(now.catalog.concat(catalog));
  var stockById = index_(stock);
  now.stock.filter(function (s) { return !stockById[s.id]; }).concat(stock).forEach(function (s, i, all) {
    if (!stockById[s.id]) return;
    if (!productById[s.productId]) throw fail_('That product no longer exists. Refresh the page.');
    var twice = all.some(function (o) { return o.id !== s.id && o.productId === s.productId && o.date === s.date; });
    if (twice) throw fail_('This product already has an entry on that day. Refresh the page and add to it.');
  });

  // Marking a cheque as passed changes nothing else, so it is also allowed in a completed deal.
  var cheques = (records.cheques || []).map(function (c) {
    if (CHEQUES.indexOf(c.type) < 0) throw fail_('Unknown record type.');
    var found = now[c.type].filter(function (r) { return r.id === c.id && r.chequeNo; })[0];
    if (!found) throw fail_('That cheque no longer exists. Refresh the page.');
    return { type: c.type, id: found.id, chequePassed: c.chequePassed === 'Yes' ? 'Yes' : 'No' };
  });

  var closed = closed_(now);
  // The same settlement may be sent twice after a lost connection. Its own entries are then allowed.
  var saving = index_(settlements);
  function shut(id) { return closed[id] && !saving[closed[id]]; }
  bills.concat(payments, chalans).forEach(function (r) {
    if (shut(r.id) || shut(r.billId)) throw fail_(CLOSED);
  });
  settlements.forEach(function (s) { checkSettlement_(s, now, closed); });

  var clientById = index_(now.clients.concat(clients));
  var billById = index_(now.bills.concat(bills));
  bills.concat(payments, chalans, settlements, charges).forEach(function (r) {
    if (!clientById[r.clientId]) throw fail_('That client no longer exists. Refresh the page.');
    if (r.billId && (!billById[r.billId] || billById[r.billId].clientId !== r.clientId)) {
      throw fail_('That bill no longer exists. Refresh the page.');
    }
  });

  function names(r) {
    return { client: clientById[r.clientId].name, billNo: r.billId ? billById[r.billId].billNo : '' };
  }
  function lines(r) {
    var shared = merge_(r, names(r), r.billNo ? { billNo: r.billNo } : {});
    if (!r.items.length) return [shared];
    return r.items.map(function (item, i) {
      // The bill amount goes on the first line only, so adding up the column stays right.
      return merge_(shared, item, { amount: round_(item.pieces * item.rate) }, i ? { total: '' } : {});
    });
  }

  catalog.forEach(function (p) {
    put_('catalog', p.id, [p]);
    relabel_('stock', 'productId', p.id, 'product', productLabel_(p));
  });
  stock.forEach(function (s) {
    put_('stock', s.id, (s.items.length ? s.items : [{}]).map(function (item, i) {
      return merge_(s, item, { product: productLabel_(productById[s.productId]), total: item.kind ? stockTotal_(item) : '' },
        i ? { before: '', how: '', reason: '' } : {});
    }));
  });
  cheques.forEach(function (c) { relabel_(c.type, 'id', c.id, 'chequePassed', c.chequePassed); });
  if (stock.length) refreshStock_();
  clients.forEach(function (c) {
    put_('clients', c.id, [c]);
    ['payments', 'bills', 'chalans', 'settlements', 'charges'].forEach(function (key) { relabel_(key, 'clientId', c.id, 'client', c.name); });
  });
  bills.forEach(function (b) {
    put_('bills', b.id, lines(b));
    ['payments', 'chalans', 'settlements', 'charges'].forEach(function (key) { relabel_(key, 'billId', b.id, 'billNo', b.billNo); });
  });
  payments.forEach(function (p) { put_('payments', p.id, [merge_(p, names(p), { total: round_(p.cash + p.bank) })]); });
  chalans.forEach(function (c) { put_('chalans', c.id, lines(c)); });
  settlements.forEach(function (s) { put_('settlements', s.id, [merge_(s, names(s), s.billId ? {} : { billNo: s.billNo })]); });
  charges.forEach(function (c) { put_('charges', c.id, [merge_(c, names(c))]); });
  firms.forEach(function (f) { put_('firms', f.id, [f]); });
  companies.forEach(function (c) {
    put_('companies', c.id, [c]);
    ['investments', 'goods'].forEach(function (key) {
      relabel_(key, 'companyId', c.id, 'company', c.name);
      relabel_(key, 'companyId', c.id, 'year', c.year);
      relabel_(key, 'companyId', c.id, 'contract', c.contract);
    });
  });
  investments.forEach(function (i) {
    var company = companyById[i.companyId];
    put_('investments', i.id, [merge_(i, { company: company.name, year: company.year, contract: company.contract })]);
  });
  goods.forEach(function (g) {
    var company = companyById[g.companyId];
    put_('goods', g.id, (g.client ? [{}] : g.items).map(function (item, i) {
      return merge_(g, item, { company: company.name, year: company.year, contract: company.contract }, i ? { amount: '', words: '' } : {});
    }));
  });
  payees.forEach(function (p) {
    put_('payees', p.id, [p]);
    relabel_('extras', 'payeeId', p.id, 'name', p.name);
  });
  extras.forEach(function (p) { put_('extras', p.id, [merge_(p, { name: payeeById[p.payeeId].name })]); });
  parties.forEach(function (p) {
    put_('parties', p.id, [p]);
    relabel_('ledger', 'partyId', p.id, 'name', p.name);
  });
  ledger.forEach(function (e) {
    // The amounts that do not belong to this kind of row stay empty in the sheet.
    put_('ledger', e.id, [merge_(e, { name: partyById[e.partyId].name, adjust: e.adjust || '', less: e.less || '', bill: e.bill || '' },
      e.bill || e.less ? { amount: '', cash: '', bank: '' } : {})]);
  });
  refreshTotals_();

  SpreadsheetApp.flush();
  return readAll_();
}

var CLOSED = 'This deal is complete. Undo it first, then make the change.';

/** Which settlement each entry of a completed deal belongs to. */
function closed_(now) {
  var closed = {};
  now.settlements.forEach(function (s) {
    s.entries.split(' ').forEach(function (id) { if (id) closed[id] = s.id; });
  });
  return closed;
}

/** Refuses a settlement made from an old copy of the page. */
function checkSettlement_(s, now, closed) {
  var changed = 'This account has changed. Press Refresh and settle it again.';
  var mine = {};
  s.entries.split(' ').forEach(function (id) {
    if (closed[id] && closed[id] !== s.id) throw fail_(changed);
    mine[id] = true;
  });
  if (closed[s.id]) throw fail_(CLOSED);
  if (s.billId) {
    if (!mine[s.billId]) throw fail_(changed);
    return;
  }
  function own(list) { return list.filter(function (r) { return mine[r.id] && r.clientId === s.clientId; }); }
  var left = 0;
  own(now.payments).forEach(function (p) { left += p.cash + p.bank; });
  own(now.settlements).forEach(function (c) { if (c.way === 'New advance') left += c.amount; });
  own(now.chalans).forEach(function (c) {
    c.items.forEach(function (i) { left -= round_(i.pieces * i.rate); });
  });
  if (round_(left) !== s.amount) throw fail_(changed);
}

function remove_(type, id) {
  if (!Object.prototype.hasOwnProperty.call(TABLES, type)) throw fail_('Unknown record type.');
  var now = readAll_();
  if (closed_(now)[id]) throw fail_(CLOSED);
  function uses(field) {
    return now.payments.concat(now.chalans, now.bills, now.settlements, now.charges).some(function (r) { return r[field] === id; });
  }
  if (type === 'companies' && now.investments.concat(now.goods).some(function (i) { return i.companyId === id; })) {
    throw fail_('This company still has investments or products. Delete those first.');
  }
  if (type === 'payees' && now.extras.some(function (p) { return p.payeeId === id; })) {
    throw fail_('This name still has payments. Delete those first.');
  }
  if (type === 'parties' && now.ledger.some(function (e) { return e.partyId === id; })) {
    throw fail_('This client still has bills or payments. Delete those first.');
  }
  if (type === 'catalog' && now.stock.some(function (s) { return s.productId === id; })) {
    throw fail_('This product still has stock entries. Delete those first, in Stock.');
  }
  if (type === 'clients' && uses('clientId')) throw fail_('This client still has entries. Delete those first.');
  if (type === 'bills' && now.charges.some(function (c) { return c.billId === id; })) {
    throw fail_('This bill still has extra charges. Delete those first, in Bills.');
  }
  var openBill = type === 'bills' && now.bills.some(function (b) { return b.id === id && b.kind === OPEN_BILL; });
  if (openBill) {
    // The chalans stay. They only lose the bill.
    relabel_('chalans', 'billId', id, 'billNo', '');
    relabel_('chalans', 'billId', id, 'billId', '');
  } else if (type === 'bills' && uses('billId')) throw fail_('This bill still has payments or chalans. Delete those first.');
  // Written down first, so a record deleted by mistake can be typed in again.
  now[type].forEach(function (r) { if (r.id === id) log_('Deleted from ' + TABLES[type].sheet, JSON.stringify(r)); });
  put_(type, id, []);
  refreshTotals_();
  if (type === 'stock') refreshStock_();
  SpreadsheetApp.flush();
  return readAll_();
}

/** Keeps the Bill Amount of open advance bills equal to the total of their chalans. */
function refreshTotals_() {
  var totals = {};
  rows_('chalans').forEach(function (c) {
    if (c.billId) totals[c.billId] = round_((totals[c.billId] || 0) + round_(c.pieces * c.rate));
  });
  var t = open_('bills');
  t.values.forEach(function (row, i) {
    if (i === 0 || row[t.at.kind] !== OPEN_BILL) return;
    var total = totals[String(row[t.at.id])] || 0;
    if (row[t.at.total] !== total) {
      delete opened_.bills;
      t.sheet.getRange(i + 1, t.at.total + 1).setNumberFormat('#,##0.##').setValue(total);
    }
  });
}

function productLabel_(p) {
  return [p.name, p.size].filter(String).join(' ');
}

/** Carries the stock of each product from one day to the next. The website works it out the same way (stock.js). */
function refreshStock_() {
  var result = {};
  var last = {};
  stock_().sort(function (a, b) { return a.date.localeCompare(b.date); }).forEach(function (s) {
    var known = last[s.productId] !== undefined;
    var before = s.how === 'Auto' && known ? last[s.productId] : s.before;
    var closing = before;
    s.items.forEach(function (i) { closing += i.kind === 'Added' ? stockTotal_(i) : -stockTotal_(i); });
    last[s.productId] = round_(closing);
    result[s.id] = { before: before, closing: round_(closing) };
  });
  var t = open_('stock');
  var seen = {};
  t.values.forEach(function (row, i) {
    var id = String(row[t.at.id]);
    if (i === 0 || !result[id]) return;
    ['before', 'closing'].forEach(function (col) {
      var value = seen[id] ? '' : result[id][col];
      if (row[t.at[col]] === value) return;
      delete opened_.stock;
      t.sheet.getRange(i + 1, t.at[col] + 1).setNumberFormat('#,##0.##').setValue(value);
    });
    seen[id] = true;
  });
}

/** Writes the new rows first and only then deletes the old ones, so a failure never loses data. */
function put_(key, id, records) {
  var t = open_(key);
  delete opened_[key];
  var old = [];
  t.values.forEach(function (row, i) { if (i > 0 && String(row[t.at.id]) === id) old.push(i + 1); });

  var rows = records.map(function (record, n) {
    // Keep anything typed in extra columns of a row that is being replaced.
    var row = old[n] ? t.values[old[n] - 1].slice() : new Array(t.width).fill('');
    Object.keys(t.at).forEach(function (col) {
      row[t.at[col]] = record[col] === undefined ? '' : record[col];
    });
    return row;
  });

  if (rows.length && rows.length === old.length && old[old.length - 1] - old[0] === old.length - 1) {
    write_(t, old[0], rows);
    return;
  }
  if (rows.length) {
    var start = t.sheet.getLastRow() + 1;
    var missing = start + rows.length - 1 - t.sheet.getMaxRows();
    if (missing > 0) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), missing);
    write_(t, start, rows);
  }
  old.reverse().forEach(function (n) { t.sheet.deleteRow(n); });
}

function write_(t, start, rows) {
  // Plain text keeps numbers such as chalan 0012 and phone 017... exactly as typed.
  Object.keys(t.at).forEach(function (col) {
    var isNumber = t.table.nums.indexOf(col) >= 0;
    t.sheet.getRange(start, t.at[col] + 1, rows.length, 1).setNumberFormat(isNumber ? '#,##0.##' : '@');
  });
  t.sheet.getRange(start, 1, rows.length, t.width).setValues(rows);
}

/** Keeps the readable Client and Bill No columns right after a rename. */
function relabel_(key, idCol, id, col, value) {
  var t = open_(key);
  t.values.forEach(function (row, i) {
    if (i > 0 && String(row[t.at[idCol]]) === id && String(row[t.at[col]]) !== value) {
      delete opened_[key];
      t.sheet.getRange(i + 1, t.at[col] + 1).setNumberFormat('@').setValue(value);
    }
  });
}

/* ---------- Checks ---------- */

function cleanClient_(c) {
  return {
    id: id_(c.id), name: text_(c.name, 'Company name', true), person: text_(c.person), phone: text_(c.phone),
    address: text_(c.address), note: text_(c.note), listed: c.listed === 'No' ? 'No' : 'Yes'
  };
}

function cleanProduct_(p) {
  return { id: id_(p.id), name: text_(p.name, 'Product name', true), size: text_(p.size), perCarton: number_(p.perCarton, 'Pieces per carton') };
}

function cleanPayment_(p) {
  var cash = number_(p.cash, 'Cash');
  // A page opened before this version still sends "card". Refuse it rather than lose the amount.
  if (p.bank === undefined) throw fail_('The website was updated. Press Ctrl+F5 and enter this again.');
  var bank = number_(p.bank, 'Bank amount');
  if (cash + bank <= 0) throw fail_('Enter a cash or bank amount.');
  return {
    id: id_(p.id), clientId: id_(p.clientId), billId: p.billId ? id_(p.billId) : '',
    date: date_(p.date), cash: cash, bank: bank,
    bankName: bank ? text_(p.bankName, 'Bank name', true) : '',
    accountNo: bank ? text_(p.accountNo) : '', chequeNo: bank ? text_(p.chequeNo) : '', chequePassed: bank ? passed_(p) : '', note: text_(p.note)
  };
}

function passed_(p) {
  return !text_(p.chequeNo) ? '' : p.chequePassed === 'Yes' ? 'Yes' : 'No';
}

function cleanBill_(b) {
  var open = b.kind === OPEN_BILL;
  return {
    kind: open ? OPEN_BILL : 'Fixed', total: open ? 0 : number_(b.total, 'Bill amount'),
    id: id_(b.id), clientId: id_(b.clientId), billNo: text_(b.billNo, 'Bill no', true),
    date: date_(b.date), note: text_(b.note), items: open ? [] : items_(b.items)
  };
}

function cleanChalan_(c) {
  return {
    id: id_(c.id), clientId: id_(c.clientId), billId: c.billId ? id_(c.billId) : '',
    chalanNo: text_(c.chalanNo, 'Chalan no', true), date: date_(c.date), note: text_(c.note), items: items_(c.items)
  };
}

function cleanCharge_(c) {
  var amount = number_(c.amount, 'Amount');
  if (amount <= 0) throw fail_('Enter the amount.');
  return {
    id: id_(c.id), clientId: id_(c.clientId), billId: id_(c.billId), name: text_(c.name, 'Charge name', true),
    amount: amount, paid: c.paid === 'Yes' ? 'Yes' : 'No'
  };
}

function cleanSettlement_(s) {
  if (WAYS.indexOf(s.way) < 0) throw fail_('Choose how to settle.');
  var cashback = s.way === 'Cashback';
  var cash = cashback ? number_(s.cash, 'Cash') : 0;
  var bank = cashback ? number_(s.bank, 'Bank amount') : 0;
  var amount = cashback ? round_(cash + bank) : s.way === 'None' ? 0 : number_(s.amount, 'Amount');
  if (s.way !== 'None' && amount <= 0) throw fail_('Enter the amount.');
  var entries = String(s.entries || '').split(' ').filter(String).map(id_).join(' ');
  if (!entries) throw fail_('There is nothing to settle.');
  if (entries.length > 49000) throw fail_('This deal has too many entries to complete.'); // one cell holds 50,000 characters
  return {
    id: id_(s.id), clientId: id_(s.clientId), billId: s.billId ? id_(s.billId) : '', date: date_(s.date),
    billNo: text_(s.billNo), way: s.way, amount: amount, cash: cash, bank: bank,
    bankName: bank ? text_(s.bankName, 'Bank name', true) : '',
    accountNo: bank ? text_(s.accountNo) : '', chequeNo: bank ? text_(s.chequeNo) : '', chequePassed: bank ? passed_(s) : '',
    note: text_(s.note), entries: entries
  };
}

function cleanFirm_(f) {
  return {
    id: id_(f.id), name: text_(f.name, 'Company name', true), owner: text_(f.owner), phone: text_(f.phone),
    address: text_(f.address), note: text_(f.note)
  };
}

function cleanCompany_(c) {
  if (!/^\d{4}$/.test(String(c.year || ''))) throw fail_('Choose the year.');
  return {
    id: id_(c.id), year: String(c.year), name: text_(c.name, 'Company name', true), owner: text_(c.owner),
    phone: text_(c.phone), address: text_(c.address), note: text_(c.note), contract: text_(c.contract),
    closed: c.closed ? date_(c.closed) : ''
  };
}

function cleanInvestment_(i) {
  var cash = number_(i.cash, 'Cash');
  var bank = number_(i.bank, 'Bank amount');
  if (cash + bank <= 0) throw fail_('Enter the amount.');
  return {
    id: id_(i.id), companyId: id_(i.companyId), date: date_(i.date),
    kind: ['Returned', 'Cashback'].indexOf(i.kind) >= 0 ? i.kind : 'Invested',
    amount: round_(cash + bank), words: text_(i.words), cash: cash, bank: bank,
    bankName: bank ? text_(i.bankName, 'Bank name', true) : '',
    accountNo: bank ? text_(i.accountNo) : '', chequeNo: bank ? text_(i.chequeNo) : '', chequePassed: bank ? passed_(i) : '', note: text_(i.note)
  };
}

function cleanGoods_(g) {
  var client = text_(g.client);
  if (!client && (!Array.isArray(g.items) || !g.items.length)) throw fail_('Add at least one product.');
  var amount = number_(g.amount, 'Amount');
  if (amount <= 0) throw fail_('Enter the amount.');
  return {
    id: id_(g.id), companyId: id_(g.companyId), date: date_(g.date), billNo: text_(g.billNo, 'Bill no', true),
    amount: amount, words: text_(g.words), client: client,
    items: client ? [] : g.items.map(function (item) { return { product: text_(item.product, 'Product', true) }; })
  };
}

function cleanPayee_(p) {
  return {
    id: id_(p.id), name: text_(p.name, 'Name', true), kind: ['Company', 'Client'].indexOf(p.kind) >= 0 ? p.kind : 'Other',
    phone: text_(p.phone), address: text_(p.address)
  };
}

function cleanExtra_(p) {
  var cash = number_(p.cash, 'Cash');
  var bank = number_(p.bank, 'Bank amount');
  if (cash + bank <= 0) throw fail_('Enter the amount.');
  return {
    id: id_(p.id), payeeId: id_(p.payeeId), date: date_(p.date),
    amount: round_(cash + bank), words: text_(p.words), cash: cash, bank: bank,
    bankName: bank ? text_(p.bankName, 'Bank name', true) : '',
    accountNo: bank ? text_(p.accountNo) : '', chequeNo: bank ? text_(p.chequeNo) : '', chequePassed: bank ? passed_(p) : '', note: text_(p.note)
  };
}

function cleanParty_(p) {
  return {
    id: id_(p.id), name: text_(p.name, 'Client name', true), phone: text_(p.phone), address: text_(p.address),
    opening: number_(p.opening, 'Still to pay')
  };
}

/** A bill the client took, a payment from the client, or an amount the client no longer has to pay. */
function cleanLedger_(e) {
  var bill = number_(e.bill, 'Bill amount');
  var less = bill ? 0 : number_(e.less, 'Less amount');
  var cash = bill || less ? 0 : number_(e.cash, 'Cash');
  var bank = bill || less ? 0 : number_(e.bank, 'Bank amount');
  if (bill + less + cash + bank <= 0) throw fail_('Enter the amount.');
  var adjust = Number(e.adjust || 0); // it can be below zero
  if (!isFinite(adjust)) throw fail_('Still to pay must be a number.');
  adjust = round_(adjust);
  return {
    less: less, adjust: adjust, reason: adjust ? text_(e.reason, 'A note about the change', true) : '',
    id: id_(e.id), partyId: id_(e.partyId), date: date_(e.date), billNo: bill ? text_(e.billNo, 'Bill no', true) : '',
    bill: bill, amount: round_(cash + bank), words: text_(e.words), cash: cash, bank: bank,
    bankName: bank ? text_(e.bankName, 'Bank name', true) : '',
    accountNo: bank ? text_(e.accountNo) : '', chequeNo: bank ? text_(e.chequeNo) : '', chequePassed: bank ? passed_(e) : '', note: text_(e.note)
  };
}

function cleanStock_(s) {
  var how = ['Start', 'Edited'].indexOf(s.how) >= 0 ? s.how : 'Auto';
  var items = (s.items || []).map(function (i) {
    var quantity = number_(i.quantity, 'Quantity');
    var carton = i.unit === 'Cartons';
    var perCarton = carton ? number_(i.perCarton, 'Pieces per carton') : '';
    if (quantity <= 0) throw fail_('Quantity must be more than zero.');
    if (carton && !perCarton) throw fail_('Enter how many pieces are in one carton.');
    return {
      kind: i.kind === 'Added' ? 'Added' : 'Sold', quantity: quantity, perCarton: perCarton,
      unit: carton || i.unit === 'Sets' ? i.unit : 'Pieces', chalanNo: text_(i.chalanNo, 'Chalan no', true)
    };
  });
  if (how === 'Auto' && !items.length) throw fail_('Enter what was added or sold.');
  return {
    id: id_(s.id), productId: id_(s.productId), date: date_(s.date), how: how,
    before: how === 'Auto' ? round_(Number(s.before) || 0) : number_(s.before, 'Stock before'),
    reason: how === 'Edited' ? text_(s.reason, 'A note about the change', true) : '',
    counted: s.counted === 'Sets' ? 'Sets' : 'Pieces', items: items
  };
}

function items_(items) {
  if (!Array.isArray(items) || !items.length) throw fail_('Add at least one product.');
  return items.map(function (item) {
    var pieces = number_(item.pieces, 'Quantity');
    if (pieces <= 0) throw fail_('Quantity must be more than zero.');
    return {
      product: text_(item.product, 'Product', true), pieces: pieces,
      unit: ['Cartons', 'Sets'].indexOf(item.unit) >= 0 ? item.unit : 'Pieces', rate: number_(item.rate, 'Rate'),
      perCarton: item.unit === 'Cartons' ? number_(item.perCarton, 'Pieces per carton') : ''
    };
  });
}

function id_(value) {
  if (!/^[A-Za-z0-9-]{6,64}$/.test(String(value || ''))) throw fail_('A record has no valid ID.');
  return String(value);
}

function text_(value, label, required) {
  // A leading "=" would become a live formula in the sheet, so it is removed.
  var text = String(value === undefined || value === null ? '' : value).replace(/^[\s=]+/, '').trim().slice(0, 500);
  if (required && !text) throw fail_(label + ' is required.');
  return text;
}

function number_(value, label) {
  var n = Number(value || 0);
  if (!isFinite(n) || n < 0) throw fail_(label + ' must be a number, zero or more.');
  return round_(n);
}

function date_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) throw fail_('Choose a date.');
  return String(value);
}

function round_(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function index_(list) {
  var byId = {};
  list.forEach(function (r) { byId[r.id] = r; });
  return byId;
}

function merge_() {
  return Object.assign.apply(null, [{}].concat(Array.prototype.slice.call(arguments)));
}
