// Chillara storage. IndexedDB keeps the data; memory holds a copy the screens read.
// Each write runs in one transaction and changes memory only after that transaction completes.

const DB_VERSION = 1;
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const KINDS = ['expense', 'income', 'gave', 'got'];

const TYPES = {
  id: v => typeof v === 'string' && v !== '',
  str: v => typeof v === 'string',
  int: v => Number.isSafeInteger(v) && v >= 0,
  date: isDate,
  month: v => v === '' || (typeof v === 'string' && isDate(`${v}-01`)),
  kind: v => KINDS.includes(v),
  day: v => Number.isSafeInteger(v) && v >= 1 && v <= 31,
};

const SHAPES = {
  txn: { id: 'id', kind: 'kind', amount: 'int', title: 'str', category: 'str', date: 'date', person: 'str', owed: 'int', pay: 'str', bill_id: 'str', bill_month: 'month', created: 'int' },
  bill: { id: 'id', title: 'str', amount: 'int', category: 'str', day: 'day' },
  categoryBudget: { category: 'str', amount: 'int' },
  rule: { word: 'str', category: 'str' },
};

function fail(message) {
  throw new Error(message);
}

function need(ok, message) {
  if (!ok) fail(message);
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Copies only the known fields, checking each one's type.
function pick(source, shape, where) {
  need(isObject(source), `${where} is not an object.`);
  const out = {};
  for (const [key, type] of Object.entries(shape)) {
    need(TYPES[type](source[key]), `${where} has a missing or invalid "${key}".`);
    out[key] = source[key];
  }
  return out;
}

function unique(list, what) {
  const seen = new Set();
  for (const item of list) {
    need(!seen.has(item.id), `Two ${what} share the id ${item.id}.`);
    seen.add(item.id);
  }
  return list;
}

// Validates a parsed backup object and returns a clean copy. Throws with a plain sentence.
function readBackup(obj) {
  need(isObject(obj), 'The file is not a Chillara backup.');
  need(obj.app === 'khata', 'The file is not a Chillara backup.');
  need(obj.version === 1, `This backup is version ${String(obj.version)}, and this app reads only version 1.`);
  need(typeof obj.exportedAt === 'string' && !Number.isNaN(Date.parse(obj.exportedAt)), 'The backup has no valid export time.');
  need(TYPES.int(obj.budget), 'The monthly budget in the backup is not a valid amount.');
  for (const key of ['txns', 'bills', 'categoryBudgets', 'rules']) {
    need(Array.isArray(obj[key]), `The backup has no "${key}" list.`);
  }

  const txns = obj.txns.map((x, i) => pick(x, SHAPES.txn, `Entry ${i + 1}`));
  const bills = obj.bills.map((x, i) => {
    const bill = pick(x, SHAPES.bill, `Bill ${i + 1}`);
    // Bills saved by this app also carry `created`; it is optional so older backups still load.
    if (x.created !== undefined) {
      need(TYPES.int(x.created), `Bill ${i + 1} has an invalid "created".`);
      bill.created = x.created;
    }
    return bill;
  });
  const categoryBudgets = obj.categoryBudgets.map((x, i) => pick(x, SHAPES.categoryBudget, `Category budget ${i + 1}`));
  const rules = obj.rules.map((x, i) => pick(x, SHAPES.rule, `Rule ${i + 1}`));

  return {
    app: 'khata',
    version: 1,
    exportedAt: obj.exportedAt,
    txns: unique(txns, 'entries'),
    bills: unique(bills, 'bills'),
    budget: obj.budget,
    categoryBudgets,
    rules,
  };
}

export function checkBackup(text) {
  try {
    need(typeof text === 'string', 'The file could not be read as text.');
    need(new TextEncoder().encode(text).length <= MAX_BACKUP_BYTES, 'The file is larger than 50 MB.');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      fail('The file is not valid JSON.');
    }
    const data = readBackup(parsed);
    return { ok: true, data, counts: { txns: data.txns.length, bills: data.bills.length } };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

function emptyState() {
  return { txns: [], bills: [], budget: 0, categoryBudgets: [], rules: [], lastBackup: null };
}

// Newest date first, then newest created first.
function newestFirst(a, b) {
  if (a.date === b.date) return b.created - a.created;
  return a.date < b.date ? 1 : -1;
}

// Replaces the row with the same id, or appends it.
function withRow(list, row) {
  return list.some(x => x.id === row.id) ? list.map(x => (x.id === row.id ? row : x)) : [...list, row];
}

function mergeById(current, incoming) {
  const byId = new Map(current.map(x => [x.id, x]));
  for (const x of incoming) byId.set(x.id, x);
  return [...byId.values()];
}

function assemble(txns, bills, settings) {
  const value = key => {
    const row = settings.find(r => r.key === key);
    return row ? row.value : undefined;
  };
  return {
    txns: txns.sort(newestFirst),
    bills,
    budget: value('budget') ?? 0,
    categoryBudgets: value('categoryBudgets') ?? [],
    rules: value('rules') ?? [],
    lastBackup: value('lastBackup') ?? null,
  };
}

function openDb(name) {
  return new Promise((resolve, reject) => {
    let gaveUp = false;
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('txns', { keyPath: 'id' });
      db.createObjectStore('bills', { keyPath: 'id' });
      db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onblocked = () => {
      gaveUp = true;
      reject(new Error('Chillara is open in another tab. Close it and reload this one.'));
    };
    req.onsuccess = () => {
      if (gaveUp) {
        req.result.close();
        return;
      }
      // Another tab is upgrading the database: let it through by closing this connection.
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error || new Error('Could not open the app storage.'));
  });
}

function readAll(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['txns', 'bills', 'settings'], 'readonly');
    const txns = tx.objectStore('txns').getAll();
    const bills = tx.objectStore('bills').getAll();
    const settings = tx.objectStore('settings').getAll();
    tx.oncomplete = () => resolve(assemble(txns.result, bills.result, settings.result));
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not read the saved data.'));
  });
}

// Reads everything inside `tx`, then calls `use` with it while the transaction is still open.
function readIn(tx, use) {
  const reads = ['txns', 'bills', 'settings'].map(name => tx.objectStore(name).getAll());
  let left = reads.length;
  for (const read of reads) {
    read.onsuccess = () => {
      left -= 1;
      if (left === 0) use(assemble(...reads.map(r => r.result)));
    };
  }
}

// Runs `fill` inside one readwrite transaction. Resolves on complete, rejects on error or abort.
function runTx(db, names, fill) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = event => reject((event && event.target && event.target.error) || tx.error || new Error('The save failed.'));
    tx.onabort = () => reject(tx.error || new Error('The save was cancelled.'));
    try {
      fill(tx);
    } catch (err) {
      tx.abort();
      reject(err);
    }
  });
}

// CSV helpers. Amounts are whole paise; the split uses integer maths only.
function rupees(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rem = abs % 100;
  const whole = (abs - rem) / 100;
  return `${sign}${whole}.${String(rem).padStart(2, '0')}`;
}

function csvText(value) {
  let s = String(value);
  // Stop spreadsheets from running text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function openStore(name = 'khata') {
  const db = await openDb(name);
  let loaded;
  try {
    loaded = await readAll(db);
  } catch (err) {
    db.close();
    throw err;
  }

  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`khata:${name}`) : null;

  const store = {
    state: loaded,
    onchange: null,

    async saveTxn(txn) {
      const row = pick({
        person: '', owed: 0, pay: '', bill_id: '', bill_month: '',
        ...txn,
        id: txn.id || crypto.randomUUID(),
        created: txn.created ?? Date.now(),
      }, SHAPES.txn, 'The entry');
      await write(['txns'], tx => tx.objectStore('txns').put(row), () => {
        store.state.txns = withRow(store.state.txns, row).sort(newestFirst);
      });
      return { ...row };
    },

    async deleteTxn(id) {
      await write(['txns'], tx => tx.objectStore('txns').delete(id), () => {
        store.state.txns = store.state.txns.filter(t => t.id !== id);
      });
    },

    async saveBill(bill) {
      const row = pick({
        ...bill,
        id: bill.id || crypto.randomUUID(),
        created: bill.created ?? Date.now(),
      }, { ...SHAPES.bill, created: 'int' }, 'The bill');
      await write(['bills'], tx => tx.objectStore('bills').put(row), () => {
        store.state.bills = withRow(store.state.bills, row);
      });
      return { ...row };
    },

    async deleteBill(id) {
      await write(['bills'], tx => tx.objectStore('bills').delete(id), () => {
        store.state.bills = store.state.bills.filter(b => b.id !== id);
      });
    },

    async setBudget(paise) {
      need(TYPES.int(paise), 'The budget must be a whole number of paise.');
      await write(['settings'], tx => tx.objectStore('settings').put({ key: 'budget', value: paise }), () => {
        store.state.budget = paise;
      });
    },

    async setCategoryBudget(category, paise) {
      need(TYPES.str(category), 'The category must be text.');
      need(TYPES.int(paise), 'The budget must be a whole number of paise.');
      await updateSetting('categoryBudgets', current => {
        const list = current.filter(c => c.category !== category);
        return paise > 0 ? [...list, { category, amount: paise }] : list;
      });
    },

    async learn(word, category) {
      const w = String(word ?? '').trim().toLowerCase();
      if (!w) return;
      await updateSetting('rules', current => [...current.filter(r => r.word !== w), { word: w, category: String(category ?? '') }]);
    },

    exportBackup() {
      const s = store.state;
      return JSON.stringify({
        app: 'khata',
        version: 1,
        exportedAt: new Date().toISOString(),
        txns: s.txns,
        bills: s.bills,
        budget: s.budget,
        categoryBudgets: s.categoryBudgets,
        rules: s.rules,
      });
    },

    async markBackedUp() {
      const when = new Date().toISOString();
      await write(['settings'], tx => tx.objectStore('settings').put({ key: 'lastBackup', value: when }), () => {
        store.state.lastBackup = when;
      });
    },

    // mode "replace" swaps all data for the backup; "merge" adds what is missing and keeps
    // what is here, so an old backup never undoes a newer edit.
    async restore(data, mode) {
      need(mode === 'replace' || mode === 'merge', 'The restore mode must be "replace" or "merge".');
      const backup = readBackup(data);
      const incomingBudgets = backup.categoryBudgets.filter(c => c.amount > 0);
      let next;
      const plan = current => {
        if (mode === 'replace') return {
          txns: backup.txns,
          bills: backup.bills,
          budget: backup.budget,
          categoryBudgets: incomingBudgets,
          rules: backup.rules,
        };
        const haveBudget = new Set(current.categoryBudgets.map(c => c.category));
        const haveWord = new Set(current.rules.map(r => r.word));
        return {
          txns: mergeById(backup.txns, current.txns),
          bills: mergeById(backup.bills, current.bills),
          budget: current.budget > 0 ? current.budget : backup.budget,
          categoryBudgets: [...current.categoryBudgets, ...incomingBudgets.filter(c => !haveBudget.has(c.category))],
          rules: [...current.rules, ...backup.rules.filter(r => !haveWord.has(r.word))],
        };
      };
      await write(['txns', 'bills', 'settings'], tx => readIn(tx, current => {
        next = plan(current);
        next.txns.sort(newestFirst);
        const txns = tx.objectStore('txns');
        txns.clear();
        for (const t of next.txns) txns.put(t);
        const bills = tx.objectStore('bills');
        bills.clear();
        for (const b of next.bills) bills.put(b);
        const settings = tx.objectStore('settings');
        settings.put({ key: 'budget', value: next.budget });
        settings.put({ key: 'categoryBudgets', value: next.categoryBudgets });
        settings.put({ key: 'rules', value: next.rules });
      }), () => {
        Object.assign(store.state, next);
      });
    },

    exportCsv() {
      const head = ['Date', 'Type', 'Title', 'Category', 'Amount', 'Person', 'They owe', 'Paid by'];
      const rows = [head.map(csvText)];
      for (const t of store.state.txns) {
        rows.push([
          csvText(t.date),
          csvText(t.kind),
          csvText(t.title),
          csvText(t.category),
          rupees(t.amount),
          csvText(t.person),
          rupees(t.owed),
          csvText(t.pay),
        ]);
      }
      return '\uFEFF' + rows.map(r => r.join(',')).join('\r\n') + '\r\n';
    },

    async askToPersist() {
      try {
        const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
        if (!storage || typeof storage.persist !== 'function') return false;
        return (await storage.persist()) === true;
      } catch {
        return false;
      }
    },

    async eraseAll() {
      await write(['txns', 'bills', 'settings'], tx => {
        tx.objectStore('txns').clear();
        tx.objectStore('bills').clear();
        tx.objectStore('settings').clear();
      }, () => {
        Object.assign(store.state, emptyState());
      });
    },
  };

  // Changes a list in the settings from what is stored now, so other tabs' changes survive.
  async function updateSetting(key, change) {
    let value;
    await write(['settings'], tx => {
      const settings = tx.objectStore('settings');
      const all = settings.getAll();
      all.onsuccess = () => {
        value = change(all.result.find(r => r.key === key)?.value ?? []);
        settings.put({ key, value });
      };
    }, () => { store.state[key] = value; });
  }

  // Runs a write, then updates memory and tells listeners. Failed writes change nothing.
  async function write(names, fill, apply) {
    await runTx(db, names, fill);
    apply();
    notify();
  }

  function notify() {
    if (channel) channel.postMessage('changed');
    if (typeof store.onchange === 'function') store.onchange(store.state);
  }

  if (channel) {
    channel.onmessage = async () => {
      try {
        Object.assign(store.state, await readAll(db));
      } catch {
        return; // keep the copy we have if the database cannot be read right now
      }
      if (typeof store.onchange === 'function') store.onchange(store.state);
    };
  }

  return store;
}
