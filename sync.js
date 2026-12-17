/* The app's data model and synchronisation.
 *
 * snapshot = the last full copy of the data received from the server.
 * outbox   = the user's changes not yet confirmed by the server.
 * view     = snapshot + outbox applied on top. Screens always show the view,
 *            so a change appears instantly even with no connection.
 *
 * Sending: changes go to the server oldest-first, each with a unique ID.
 * The server applies each ID at most once, so a change sent twice (for
 * example after a dropped connection) is never applied twice. A change is
 * removed from the phone only after the server confirms it.             */
import { call, ApiError } from './api.js';
import { store } from './store.js';
import { CONFIG } from './config.js';

const B = window.BGS;
const listeners = new Set();

export const model = {
  token: null,
  user: null,
  perms: {},
  snapshot: emptyTables(),
  view: emptyTables(),
  outbox: [],
  conflicts: [],
  today: localToday(),
  lastSync: null,
  status: 'idle',        // idle | syncing | synced | offline | failed
  statusMessage: '',
  kpis: null,            // Omar, 6 Dec 2026: this month's KPIs from the last sync { at, data } (kept on the phone)
  kpiMonths: {},         // other months viewed: month -> { at, data, who } (kept on the phone)
  taxes: null,           // Taxes figures { at, data, who } (kept on the phone)
  engagement: {},        // Engagement figures per period: days -> { at, data, who } (admins; kept on the phone)
  ready: false
};

function emptyTables() { const t = {}; Object.keys(B.SCHEMA).forEach(n => { t[n] = []; }); return t; }
export function localToday() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function localNow() { const d = new Date(); return localToday() + ' ' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':'); }
export function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2)); }
export function newTempKey() { return 'tmp-' + uuid().slice(0, 13); }
export function isTemp(k) { return typeof k === 'string' && k.indexOf('tmp-') === 0; }
const clone = o => JSON.parse(JSON.stringify(o));
const sameKey = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(kind, detail) { listeners.forEach(fn => { try { fn(kind, detail); } catch (e) { console.error(e); } }); }

/* ---------------- start-up and sign-in ---------------- */

export async function loadFromPhone() {
  const [token, user, perms, snapshot, lastSync, today, outbox, conflicts, kpis, kpiMonths, taxes, engagement] = await Promise.all([
    store.get('token'), store.get('user'), store.get('perms'), store.get('tables'), store.get('lastSync'), store.get('today'),
    store.outboxAll(), store.conflictsAll(),
    // Omar, 6 Dec 2026: KPIs and Taxes are kept on the phone so their tabs open at once
    store.get('kpis').catch(() => null), store.get('kpiMonths').catch(() => null), store.get('taxes').catch(() => null),
    store.get('engagement').catch(() => null)
  ]);
  model.kpis = kpis || null;
  model.kpiMonths = kpiMonths || {};
  model.taxes = taxes || null;
  model.engagement = engagement || {};
  model.token = token || null;
  model.user = user || null;
  model.perms = perms || {};
  model.snapshot = Object.assign(emptyTables(), snapshot || {});
  model.lastSync = lastSync || null;
  model.today = localToday();
  model.outbox = outbox || [];
  model.conflicts = conflicts || [];
  rebuildView();
  model.ready = true;
  emit('change');
}

export async function signedIn(token, user) {
  model.token = token; model.user = user;
  await store.set('token', token);
  await store.set('user', user);
  emit('change');
}

export async function signOut() {
  const t = model.token;
  try { if (t) await call('logout', {}, t); } catch (e) { /* signing out locally is enough */ }
  await store.clearAll();
  Object.assign(model, { token: null, user: null, perms: {}, snapshot: emptyTables(), view: emptyTables(), outbox: [], conflicts: [], lastSync: null, status: 'idle', statusMessage: '', kpis: null, kpiMonths: {}, taxes: null, engagement: {} });
  emit('change');
}

/* ---------------- local changes ---------------- */

/** Queue a change. It is shown immediately and sent as soon as possible. */
export async function enqueue(change, summary) {
  const item = Object.assign({ id: uuid(), createdAt: new Date().toISOString(), state: 'pending', summary: summary || describe(change) }, change);
  const seq = await store.outboxAdd(item);
  item.seq = seq;
  model.outbox.push(item);
  rebuildView();
  emit('change');
  scheduleSync(600);
  return item;
}

function describe(ch) {
  const label = B.SCHEMA[ch.table] ? ch.table : '';
  switch (ch.op) {
    case 'create': return 'New ' + singular(label);
    case 'update': return 'Edit ' + singular(label) + ' ' + ch.key;
    case 'delete': return 'Delete ' + singular(label) + ' ' + ch.key;
    case 'move': return 'Move project ' + ch.key + ' to ' + ch.to;
    case 'reject': return 'Reject project ' + ch.key;
    case 'restore': return 'Bring back project ' + ch.key + ' to ' + ch.to;
    case 'complete': return 'Complete action ' + ch.key;
    case 'verify': return (ch.result === 'Verified' ? 'Verify' : 'Send back') + ' action ' + ch.key;
    case 'upload': return 'Upload ' + (ch.fileName || 'file') + ' to ' + singular(label) + ' ' + ch.key;
    case 'removeFile': return 'Remove ' + String(ch.path || 'file').split('/').pop() + ' from ' + singular(label) + ' ' + ch.key;
    default: return ch.op;
  }
}
function singular(t) {
  return ({ 'Projects': 'project', 'Items': 'item', 'Action Tracker': 'action', 'Customer_Satisfaction': 'satisfaction record', 'Quality_Checks': 'quality check', 'Stage_History': 'history entry', 'Project_Notes': 'note', 'Action_Verifications': 'verification', 'Lists': 'company', 'Customers': 'customer', 'Locations': 'location', 'Item Type': 'item category', 'Users': 'user' })[t] || 'record';
}

/** Rebuild the view: server snapshot + every unconfirmed change on top. */
export function rebuildView() {
  const v = clone(model.snapshot);
  model.outbox.filter(c => c.state !== 'refused').forEach(c => { try { applyLocal(v, c); } catch (e) { console.warn('Could not preview change', c, e); } });
  // Open actions past their due date show as Late straight away (also offline, also overnight).
  const today = localToday();
  v['Action Tracker'].forEach(a => { a.Status = B.statusAfterEdit(a, today); });
  model.view = v;
}

function keyCol(table) { return B.SCHEMA[table].key; }
function findIn(tables, table, key) { return tables[table].find(r => sameKey(r[keyCol(table)], key)); }

/** Show a change locally the way the server will apply it. */
function applyLocal(t, ch) {
  const u = model.user || {};
  const today = localToday();
  const now = localNow();
  const mark = r => { r.__pending = true; return r; };
  if (ch.op === 'create') {
    const rec = Object.assign({}, ch.fields);
    const k = ch.tempKey;
    if (ch.table === 'Projects') {
      const company = findIn(t, 'Lists', rec.Company);
      if (B.isBlank(rec['Project Owner'])) rec['Project Owner'] = u.name;
      Object.assign(rec, { 'P#': k, Stage: B.S.S1, Created_By: u.email, Documentation_Verified: false,
        'BD Project Name': B.bdProjectName('New', company ? company['Company Code'] : '', rec['Project Name']) });
    } else if (ch.table === 'Items') {
      const p = findIn(t, 'Projects', rec.Project_ID);
      Object.assign(rec, { Item_ID: k, 'BD Project Name': p ? p['BD Project Name'] : '' });
      rec.Selling_Price = B.sellingPriceRule(rec); // promised date: set by the server at Executing
    } else if (ch.table === 'Action Tracker') {
      const p = B.isBlank(rec['Project #']) ? null : findIn(t, 'Projects', rec['Project #']);
      Object.assign(rec, { 'Action #': k, Owner: B.isBlank(rec.Owner) ? u.name : rec.Owner, 'Project #': p ? p['P#'] : 0,
        'BD Project Name': p ? p['BD Project Name'] : '', Criticality: p ? p.Criticality : '', 'Created By': u.name || u.email });
      if (B.isBlank(rec['Created at'])) rec['Created at'] = today;
      if (B.isBlank(rec['Due Date'])) rec['Due Date'] = today;
      rec.Status = B.statusForNewAction(rec['Due Date'], today);
    } else if (ch.table === 'Customer_Satisfaction') {
      Object.assign(rec, { Satisfaction_ID: k, Submitted_By: u.email, Submitted_At: now });
    } else if (ch.table === 'Stage_History') {
      Object.assign(rec, { History_ID: k, Changed_By: u.name, Changed_At: now });
    } else if (ch.table === 'Project_Notes') {
      Object.assign(rec, { Note_ID: k, Created_By: u.name || u.email, Created_At: now });
    } else if (ch.table === 'Quality_Checks') {
      rec.Check_ID = k;
    }
    t[ch.table].push(mark(rec));
  } else if (ch.op === 'update') {
    const r = findIn(t, ch.table, ch.key); if (!r) return;
    Object.assign(r, ch.fields);
    if (ch.table === 'Items') r.Selling_Price = B.sellingPriceRule(r);
    if (ch.table === 'Action Tracker') r.Status = B.statusAfterEdit(r, today);
    if (ch.table === 'Projects') ['Total_Cost', 'Total_Price'].forEach(c => { if (c in ch.fields) r[c + '_Manual'] = !B.isBlank(ch.fields[c]); });
    mark(r);
  } else if (ch.op === 'delete') {
    const kc = keyCol(ch.table);
    t[ch.table] = t[ch.table].filter(r => !sameKey(r[kc], ch.key));
  } else if (ch.op === 'move') {
    const r = findIn(t, 'Projects', ch.key); if (!r) return;
    const from = r.Stage;
    r.Stage = ch.to;
    const m = B.moveTo(ch.to);
    if (m && m.sets && m.sets.Execution_Started_At) r.Execution_Started_At = today;
    mark(r);
    t.Stage_History.push(mark({ History_ID: 'tmp-h-' + ch.id.slice(0, 8), Project_ID: r['P#'], From_Stage: from, To_Stage: ch.to, Changed_By: u.name, Changed_At: now, Comment: '' }));
  } else if (ch.op === 'back') {
    const r = findIn(t, 'Projects', ch.key); if (!r) return;
    const from = r.Stage, prev = B.previousStage(r); if (!prev) return;
    r.Stage = prev; mark(r);
    t.Stage_History.push(mark({ History_ID: 'tmp-h-' + ch.id.slice(0, 8), Project_ID: r['P#'], From_Stage: from, To_Stage: prev, Changed_By: u.name, Changed_At: now, Comment: '' }));
  } else if (ch.op === 'reject') {
    const r = findIn(t, 'Projects', ch.key); if (!r) return;
    const from = r.Stage;
    Object.assign(r, { Stage: B.S.S7, 'Rejection Reason': ch.reason });
    mark(r);
    t.Stage_History.push(mark({ History_ID: 'tmp-h-' + ch.id.slice(0, 8), Project_ID: r['P#'], From_Stage: from, To_Stage: B.S.S7, Changed_By: u.name, Changed_At: now, Comment: '' }));
  } else if (ch.op === 'restore') {
    // Omar, 26 Nov 2026: back from Rejected to the stage the user picked; the reason is kept
    const r = findIn(t, 'Projects', ch.key); if (!r || !B.same(r.Stage, B.S.S7)) return;
    r.Stage = ch.to; mark(r);
    t.Stage_History.push(mark({ History_ID: 'tmp-h-' + ch.id.slice(0, 8), Project_ID: r['P#'], From_Stage: B.S.S7, To_Stage: ch.to, Changed_By: u.name, Changed_At: now, Comment: '' }));
  } else if (ch.op === 'complete') {
    // R018: an action someone else added waits for that person's check
    const r = findIn(t, 'Action Tracker', ch.key); if (r) { r.Status = B.verifierFor(r, t.Users) ? B.WAITING_VERIFICATION : 'Completed'; mark(r); }
  } else if (ch.op === 'verify') {
    const r = findIn(t, 'Action Tracker', ch.key); if (r) { r.Status = ch.result === 'Verified' ? 'Completed' : B.statusAfterReturn(r, today); mark(r); }
  } else if (ch.op === 'upload') {
    // files are added, never replaced: the new one shows as waiting at the end of the list
    // (latestOnly columns, Omar 6 Dec 2026: the new file takes the old one's place)
    const r = findIn(t, ch.table, ch.key);
    if (r) { const w = 'pending-upload:' + (ch.fileName || 'file'); r[ch.column] = B.isLatestOnly(ch.table, ch.column) ? w : B.fileJoin(B.fileList(r[ch.column]).concat([w])); mark(r); }
  } else if (ch.op === 'removeFile') {
    const r = findIn(t, ch.table, ch.key); if (r) { r[ch.column] = B.fileJoin(B.fileList(r[ch.column]).filter(p => p !== ch.path)); mark(r); }
  }
}

/* ---------------- sync ---------------- */

let syncing = null;
let timer = null;

export function scheduleSync(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow().catch(() => {}); }, ms);
}

function setStatus(status, message) {
  model.status = status; model.statusMessage = message || '';
  emit('status');
}

export function pendingCount() { return model.outbox.filter(c => c.state !== 'refused').length; }
export function attentionCount() { return model.outbox.filter(c => c.state === 'refused').length + model.conflicts.length; }

/** Send everything waiting, then download fresh data. Safe to call any time. */
let again = false;
export function syncNow() {
  if (syncing) { again = true; return syncing; } // a change arrived mid-sync: run once more afterwards
  if (!model.token) return Promise.resolve();
  syncing = (async () => {
    if (navigator.onLine === false) { setStatus('offline', 'No connection. Changes are kept on this phone.'); return; }
    setStatus('syncing');
    try {
      await pushAll();
      const data = await call('pull', {}, model.token);
      if (!data.tables || !Array.isArray(data.tables.Projects) || !Array.isArray(data.tables.Users)) {
        throw new ApiError('NETWORK', 'The data download was incomplete. Your data on this phone was kept.');
      }
      model.snapshot = Object.assign(emptyTables(), data.tables);
      model.user = data.user; model.perms = data.perms; model.today = data.today || localToday();
      model.lastSync = new Date().toISOString();
      if (data.kpis && data.kpis.month) { model.kpis = { at: Date.now(), data: data.kpis }; store.set('kpis', model.kpis).catch(() => {}); }
      await Promise.all([store.set('tables', model.snapshot), store.set('user', model.user), store.set('perms', model.perms), store.set('lastSync', model.lastSync), store.set('today', model.today)]);
      rebuildView();
      emit('change');
      setStatus('synced');
    } catch (e) {
      rebuildView();
      emit('change');
      if (e instanceof ApiError && e.isAuth) { setStatus('failed', e.message); emit('auth', e); return; }
      if (e instanceof ApiError && e.code === 'APP_TOO_OLD') { setStatus('failed', e.message); emit('update-required', e); return; }
      if (e instanceof ApiError && e.isNetwork) { setStatus(navigator.onLine === false ? 'offline' : 'failed', e.message + ' Your changes are kept on this phone.'); return; }
      setStatus('failed', (e && e.message) || 'Sync failed.');
    } finally {
      syncing = null;
      if (again) { again = false; if (pendingCount() && model.status !== 'offline') setTimeout(() => syncNow(), 50); }
    }
  })();
  return syncing;
}

async function pushAll() {
  for (let round = 0; round < 40; round++) {
    const queue = model.outbox.filter(c => c.state === 'pending' || c.state === 'waiting').sort((a, b) => a.seq - b.seq);
    if (!queue.length) return;
    const batch = [];
    let size = 0;
    for (const c of queue) {
      const s = c.op === 'upload' ? (c.data || '').length : 1000;
      if (batch.length && (batch.length >= 20 || size + s > 4000000)) break;
      batch.push(c); size += s;
      if (c.op === 'upload') break; // one file per request
    }
    const payload = batch.map(c => {
      const o = { id: c.id, op: c.op, table: c.table };
      ['key', 'fields', 'orig', 'to', 'from', 'reason', 'result', 'justification', 'tempKey', 'column', 'fileName', 'mimeType', 'data', 'path'].forEach(k => { if (c[k] !== undefined) o[k] = c[k]; });
      return o;
    });
    const res = await call('push', { changes: payload }, model.token);
    let progressed = false, serverError = null;
    for (const r of res.results) {
      const c = batch.find(b => b.id === r.id);
      if (!c) continue;
      if (r.status === 'applied') {
        progressed = true;
        await removeFromOutbox(c);
        (r.records || []).forEach(x => upsert(x.table, x.record));
        (r.deleted || []).forEach(x => removeRecord(x.table, x.key));
        if (r.tempKey && r.key !== undefined) await remapKey(r.tempKey, r.key);
        emit('applied', { change: c, result: r });
      } else if (r.status === 'conflict') {
        progressed = true;
        await removeFromOutbox(c);
        const conflict = { id: c.id, change: c, server: r.server, fields: r.fields, message: r.message, at: new Date().toISOString() };
        model.conflicts.push(conflict);
        await store.conflictPut(conflict);
        if (r.server) upsert(c.table, r.server);
      } else if (r.status === 'refused' && r.code === 'WAITING') {
        c.state = 'waiting'; c.message = r.message; await store.outboxPut(c);
      } else if (r.status === 'refused') {
        progressed = true;
        c.state = 'refused'; c.message = r.message; await store.outboxPut(c);
      } else {
        c.message = r.message; await store.outboxPut(c);
        serverError = r.message;
      }
    }
    if (res.keyMap) for (const tmp of Object.keys(res.keyMap)) await remapKey(tmp, res.keyMap[tmp]);
    await store.set('tables', model.snapshot);
    rebuildView();
    emit('change');
    if (serverError) throw new ApiError('SERVER_ERROR', serverError);
    if (!progressed) return; // only waiting items left
  }
}

async function removeFromOutbox(c) {
  model.outbox = model.outbox.filter(x => x.seq !== c.seq);
  await store.outboxDelete(c.seq);
}

function upsert(table, rec) {
  if (!rec || !model.snapshot[table]) return;
  const kc = keyCol(table);
  const i = model.snapshot[table].findIndex(r => sameKey(r[kc], rec[kc]));
  if (i >= 0) model.snapshot[table][i] = rec; else model.snapshot[table].push(rec);
}
function removeRecord(table, key) {
  const kc = keyCol(table);
  model.snapshot[table] = model.snapshot[table].filter(r => !sameKey(r[kc], key));
}

/** A record made offline got its real number: update every reference to it. */
async function remapKey(tmp, real) {
  for (const c of model.outbox) {
    let changed = false;
    if (c.key === tmp) { c.key = real; changed = true; }
    if (c.fields) Object.keys(c.fields).forEach(k => { if (c.fields[k] === tmp) { c.fields[k] = real; changed = true; } });
    if (changed) await store.outboxPut(c);
  }
  emit('keymap', { tmp, real });
}

/* ---------------- fixing problems ---------------- */

export async function discardChange(seq) {
  const c = model.outbox.find(x => x.seq === seq);
  if (c) await removeFromOutbox(c);
  rebuildView(); emit('change');
}
export async function retryChange(seq) {
  const c = model.outbox.find(x => x.seq === seq);
  if (c) { c.state = 'pending'; c.message = ''; await store.outboxPut(c); }
  rebuildView(); emit('change');
  return syncNow();
}
/** Keep my version: send my values again, this time on top of the server's. */
export async function keepMine(conflictId) {
  const k = model.conflicts.find(x => x.id === conflictId);
  if (!k) return;
  await dropConflict(conflictId);
  if (k.change.op === 'update') {
    const orig = {};
    Object.keys(k.change.fields).forEach(f => { orig[f] = k.server ? k.server[f] : ''; });
    const again = { op: 'update', table: k.change.table, key: k.change.key, fields: k.change.fields, orig };
    if (k.change.justification) again.justification = k.change.justification; // due date reason (Omar, 29 Nov 2026)
    await enqueue(again, k.change.summary);
  }
}
export async function keepTheirs(conflictId) { await dropConflict(conflictId); }
async function dropConflict(id) {
  model.conflicts = model.conflicts.filter(x => x.id !== id);
  await store.conflictDelete(id);
  emit('change');
}

/* ---------------- background triggers ---------------- */

export function startBackgroundSync() {
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => setStatus('offline', 'No connection. Changes are kept on this phone.'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const age = model.lastSync ? Date.now() - Date.parse(model.lastSync) : Infinity;
      if (age > 60000 || pendingCount()) syncNow();
    }
  });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, CONFIG.SYNC_EVERY_MINUTES * 60000);
}
