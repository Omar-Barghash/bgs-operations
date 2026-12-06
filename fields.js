/* Forms and field display, driven by the table definitions and the shared
 * rules in shared.js: a field appears, is editable, or is required exactly
 * when the rules say so, for this user and this stage. */
import { h, iconEl, fmtDate, fmtMoney, fmtNumber, toast, formDialog, confirmDialog } from './ui.js';
import { model, enqueue, newTempKey, isTemp } from './sync.js';
import { CONFIG } from './config.js';
import { openFile } from './files.js';

const B = window.BGS;

/* Column order of each form (SOURCE: AppSheet form views' ColumnOrder;
 * "null" in AppSheet means all columns in table order). */
const FORM_ORDER = {
  'Projects': ['Stage', 'BD Project Name', 'Project Name', 'Company', 'Customer', 'Project Owner', 'Contract#', 'Quotation_No', 'PO_No', 'Invoice#', 'Expected Cash In', 'Documentation_Verified', 'Satisfaction_Completed', 'Rejection Reason', 'Total_Cost', 'Total_Price', 'Quotation', 'PO', 'Invoice'],
  'Action Tracker': ['Project #', 'BD Project Name', 'Criticality', 'Action', 'Owner', 'Due Date', 'Estimated Time', 'Location', 'Status', 'Created at']
};
/* Project totals (Omar, 14-15 Oct 2026): quantity x unit price, added up over the
 * project's items, unless typed by hand. */
export const TOTAL_COLS = ['Total_Cost', 'Total_Price'];
const TOTAL_FROM = { Total_Cost: 'Estimated_Cost', Total_Price: 'Selling_Price' };
/* One item's quantity x unit price (blank or text counts as 0, like the sheet formula). */
export function lineTotal(it, col) { return (Number(it.Qty) || 0) * (Number(it[col]) || 0); }
export function itemsTotal(pnum, col) {
  const want = String(pnum ?? '').trim().toLowerCase();
  return model.view.Items.filter(it => String(it.Project_ID ?? '').trim().toLowerCase() === want)
    .reduce((s, it) => s + lineTotal(it, TOTAL_FROM[col]), 0);
}
/* What the project screen shows: the typed number, or the items total. */
export function projectTotal(p, col) {
  return p[col + '_Manual'] && !B.isBlank(p[col]) ? { value: Number(p[col]), manual: true } : { value: itemsTotal(p['P#'], col), manual: false };
}
export function formColumns(table) { return FORM_ORDER[table] || B.SCHEMA[table].columns.map(c => c.name); }

export function parentOf(table, rec) {
  if (table !== 'Items' || !rec) return null;
  return findRecord('Projects', rec.Project_ID);
}
export function findRecord(table, key) {
  const kc = B.SCHEMA[table].key;
  return model.view[table].find(r => String(r[kc]).trim().toLowerCase() === String(key).trim().toLowerCase()) || null;
}
export function ruleFor(table, col, rec, isNew) {
  return B.fieldRule(table, col, rec, model.user, { parent: parentOf(table, rec), isNew: !!isNew });
}

/* ---------- display of one value ---------- */
export function valueNode(table, col, rec) {
  const c = B.column(table, col);
  let v = rec[col];
  if (v === '' || v === null || v === undefined) return h('span', { class: 'muted' }, '—');
  if (B.isLatestOnly(table, col)) v = B.latestOf(v); // Omar, 6 Dec 2026: only the latest quotation
  if (c && (c.type === 'file' || c.type === 'image')) {
    const list = B.fileList(v);
    return list.length === 1 ? (list[0].startsWith('pending-upload:') ? h('span', { class: 'muted' }, 'Waiting to upload: ' + list[0].slice(15)) : list[0].split('/').pop()) : list.length + ' files';
  }
  if (typeof v === 'string' && v.startsWith('pending-upload:')) return h('span', { class: 'muted' }, 'Waiting to upload: ' + v.slice(15));
  switch (c && c.type) {
    case 'date': case 'datetime': return fmtDate(v);
    case 'price': return fmtMoney(v);
    case 'number': case 'decimal': return fmtNumber(v);
    case 'bool': return v === true ? 'Yes' : v === false ? 'No' : String(v);
    case 'email': return h('a', { href: 'mailto:' + v }, String(v));
    case 'longtext': return h('span', { class: 'note-text' }, String(v)); // keeps the lines as typed
    case 'ref': {
      const target = c.ref;
      if (target === 'Projects' && (Number(v) === 0 || v === '')) return h('span', { class: 'muted' }, '—');
      const r = findRecord(target, v);
      const label = target === 'Projects' && r ? r['BD Project Name'] || v : String(v);
      return r ? h('a', { href: refHref(target, v) }, String(label)) : String(label);
    }
    default: return String(v);
  }
}
export function refHref(table, key) {
  if (table === 'Projects') return '#/p/' + encodeURIComponent(key);
  if (table === 'Items') return '#/i/' + encodeURIComponent(key);
  if (table === 'Action Tracker') return '#/a/' + encodeURIComponent(key);
  return '#/r/' + encodeURIComponent(table) + '/' + encodeURIComponent(key);
}

/** A list of label/value rows for the visible columns. */
export function fieldList(table, rec, cols) {
  const rows = [];
  cols.forEach(col => {
    const c = B.column(table, col); if (!c) return;
    const rule = ruleFor(table, col, rec, false);
    if (!rule.visible) return;
    if (c.type === 'file' || c.type === 'image') { rows.push(fileRow(table, col, rec, rule)); return; }
    rows.push(h('div', { class: 'field-row' }, h('dt', null, B.labelOf(table, col)), h('dd', null, valueNode(table, col, rec))));
  });
  return h('dl', { class: 'fields' }, rows);
}

/* A file field: every attached file with its own Open button, then "Add".
 * (Farida, 14 Oct 2026: several quotations / POs / invoices / photos per project.) */
function fileRow(table, col, rec, rule) {
  // Omar, 6 Dec 2026: latestOnly (Quotation) shows the newest file only; a new upload replaces it
  // on the project and the older files stay in the project's Drive folder
  const latestOnly = B.isLatestOnly(table, col);
  const list = latestOnly ? B.fileList(B.latestOf(rec[col])) : B.fileList(rec[col]);
  const key = rec[B.SCHEMA[table].key];
  const type = B.column(table, col).type;
  const dd = h('dd', null);
  const canEdit = rule.editable && !isTemp(key);
  if (!list.length) dd.append(h('span', { class: 'muted' }, type === 'image' ? 'No photo' : 'No file'));
  const ul = h('ul', { class: 'file-list' });
  list.forEach(p => {
    if (p.startsWith('pending-upload:')) { ul.append(h('li', null, h('span', { class: 'muted' }, 'Waiting to upload: ' + p.slice(15)))); return; }
    ul.append(h('li', null,
      h('button', { class: 'btn small', type: 'button', onclick: () => openFile(table, key, col, p) }, iconEl('file'), 'Open'),
      h('span', { class: 'file-name' }, p.split('/').pop()),
      canEdit && !latestOnly ? h('button', { class: 'file-x', type: 'button', 'aria-label': 'Remove ' + p.split('/').pop(), title: 'Remove from this list', onclick: async () => {
        const ok = await confirmDialog({ title: 'Remove this file?', message: p.split('/').pop() + ' will be taken off this list. The file itself stays in Google Drive.', confirmText: 'Remove', danger: true });
        if (!ok) return;
        await enqueue({ op: 'removeFile', table, key, column: col, path: p }, 'Remove ' + p.split('/').pop());
      } }, '×') : null));
  });
  if (list.length) dd.append(ul);
  const row = h('div', { class: 'field-row file' }, h('dt', null, B.labelOf(table, col)), dd);
  if (canEdit && (latestOnly || list.length < B.MAX_FILES)) {
    const add = async (f) => {
      await enqueue({ op: 'upload', table, key, column: col, fileName: f.name, mimeType: f.mimeType, data: f.data }, 'Upload ' + f.name);
      toast(latestOnly && list.length ? 'Replaced. The old file stays in the project folder. It uploads when online.' : 'Added. It uploads when online.');
    };
    dd.append(filePickerButtons(type, add, latestOnly ? (list.length ? 'Upload new' : 'Upload') : list.length ? 'Add another' : 'Upload', latestOnly));
    dropTarget(row, type, add, latestOnly ? 1 : B.MAX_FILES - list.length);
  }
  if (latestOnly && list.length && canEdit) dd.append(h('div', { class: 'hint' }, 'Only the latest version shows here. Older versions stay in the project’s Drive folder.'));
  return row;
}

/* ---------- picking files and photos ---------- */
export function filePickerButtons(type, onPicked, verb = 'Upload', single = false) {
  const wrap = h('span', { class: 'filepick' });
  const make = (label, ic, accept, capture) => {
    // several files can be chosen at once (not with the camera)
    const input = h('input', { type: 'file', accept, hidden: true, capture: capture || null, multiple: capture || single ? null : true });
    input.addEventListener('change', async () => {
      const picked = Array.from(input.files || []);
      input.value = '';
      for (const file of picked) {
        try { await onPicked(await readPicked(file)); }
        catch (e) { toast(file.name + ': ' + e.message, { error: true }); }
      }
    });
    return [input, h('button', { type: 'button', class: 'btn small', onclick: () => input.click() }, iconEl(ic), label)];
  };
  if (type === 'image') {
    wrap.append(...make('Take photo', 'camera', 'image/*', 'environment'), ...make('Choose photo', 'upload', 'image/*'));
  } else {
    wrap.append(...make(verb + ' file', 'upload', 'application/pdf,image/*,.doc,.docx,.xls,.xlsx'));
  }
  return wrap;
}

/* Drag and drop (Omar, 20 Oct 2026): files dropped on a file field are added
 * exactly as if they were chosen with the button. Photo fields take images only. */
export function dropTarget(el, type, onPicked, room = B.MAX_FILES) {
  let depth = 0;
  const hasFiles = e => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
  el.classList.add('droppable');
  el.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; el.classList.add('drop-over'); });
  el.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  el.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) el.classList.remove('drop-over'); });
  el.addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; el.classList.remove('drop-over');
    let list = Array.from(e.dataTransfer.files || []);
    if (type === 'image') {
      const skipped = list.filter(f => !/^image\//.test(f.type));
      if (skipped.length) toast('Only photos can go here. Skipped: ' + skipped.map(f => f.name).join(', '), { error: true });
      list = list.filter(f => /^image\//.test(f.type));
    }
    if (list.length > room) { toast('Only ' + room + ' more file(s) fit here. The first ' + room + ' were added.', { error: true }); list = list.slice(0, room); }
    for (const file of list) {
      try { await onPicked(await readPicked(file)); }
      catch (err) { toast(file.name + ': ' + err.message, { error: true }); }
    }
  });
}

async function readPicked(file) {
  const maxMb = 20;
  if (file.size > maxMb * 1024 * 1024 * 1.5) throw new Error('This file is larger than ' + maxMb + ' MB. Choose a smaller file.');
  let blob = file, name = file.name || 'file', mime = file.type || 'application/octet-stream';
  if (/^image\/(jpeg|png|webp|heic|heif)/.test(mime)) {
    try { blob = await shrinkImage(file); mime = 'image/jpeg'; name = name.replace(/\.\w+$/, '') + '.jpg'; } catch (e) { /* keep the original */ }
  }
  if (blob.size > maxMb * 1024 * 1024) throw new Error('This file is larger than ' + maxMb + ' MB. Choose a smaller file.');
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(new Error('The file could not be read.')); r.readAsDataURL(blob); });
  return { name, mimeType: mime, data };
}

async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, CONFIG.PHOTO_MAX_PX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.82));
}

/* ---------- the form ---------- */
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NEW = '__add_new__';
/* Lists that can be added to from inside a form (Omar, 5 Oct 2026). */
const ADDABLE = { 'Customers': true, 'Lists': true, 'Item Type': true };

/**
 * renderForm({table, record, isNew, context, onDone})
 *  record  : the existing record, or starting values for a new one
 *  context : extra fields set by where the form was opened from
 *            (e.g. {Project_ID: 563} when adding an item to a project)
 */
export function renderForm({ table, record, isNew, context = {}, onDone, submitText }) {
  const def = B.SCHEMA[table];
  const start = Object.assign({}, record || {});
  if (isNew) Object.assign(start, previewDefaults(table, start, context));
  // project totals: empty in the form while they follow the items (Omar, 14 Oct 2026)
  if (table === 'Projects' && !isNew) TOTAL_COLS.forEach(col => { if (!record[col + '_Manual']) start[col] = ''; });
  const values = Object.assign({}, start);
  // Omar, 6 Dec 2026: a latestOnly text (Quotation Number) is edited as its latest entry only
  if (!isNew) def.columns.forEach(c => { if (c.latestOnly && c.type !== 'file' && !B.isBlank(values[c.name])) values[c.name] = B.latestOf(values[c.name]); });
  const files = {};
  const inputs = {};
  const errors = {};
  const box = h('div', { class: 'form' });
  // Omar, 29 Nov 2026: a changed Due Date on an existing action needs a reason
  const dueReason = { text: '' };
  const needsDueReason = () => table === 'Action Tracker' && !isNew && B.dueDateChanged(start['Due Date'], values['Due Date']);
  function dueReasonBox() {
    const id = 'f-due-reason';
    const ta = h('textarea', { id, rows: 3, placeholder: 'Why is the due date changing?', oninput: e => { dueReason.text = e.target.value; delete errors._dueReason; } });
    ta.value = dueReason.text;
    return h('div', { class: 'field due-reason' },
      h('label', { class: 'lbl', for: id }, 'Reason for changing the due date', h('span', { class: 'req' }, ' *')),
      ta,
      h('div', { class: 'hint' }, 'Kept with the action, with your name and the time.'),
      errors._dueReason ? h('div', { class: 'error-text' }, errors._dueReason) : null);
  }
  const formEl = h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } }, box);

  function draw() {
    box.innerHTML = '';
    formColumns(table).forEach(col => {
      const c = B.column(table, col); if (!c) return;
      const rule = ruleFor(table, col, values, isNew);
      if (!rule.visible) return;
      if (isNew && c.auto && B.isBlank(values[col]) && !['Stage', 'Owner', 'Status'].includes(col)) return;
      if (isNew && table === 'Projects' && TOTAL_COLS.includes(col)) return;
      box.append(fieldEditor(c, rule));
      if (col === 'Due Date' && needsDueReason()) box.append(dueReasonBox());
    });
  }

  function fieldEditor(c, rule) {
    const col = c.name;
    const id = 'f-' + col.replace(/\W/g, '_');
    const v = values[col];
    const label = h('label', { class: 'lbl', for: id }, B.labelOf(table, col), rule.required ? h('span', { class: 'req' }, ' *') : null);
    const wrap = h('div', { class: 'field' }, label);
    const hint = (t) => wrap.append(h('div', { class: 'hint' }, t));
    const err = errors[col] ? h('div', { class: 'error-text' }, errors[col]) : null;
    const set = (val) => { values[col] = val; delete errors[col]; };
    let input;

    if (!rule.editable) {
      const shown = c.type === 'ref' ? refLabel(c.ref, v) : c.type === 'date' || c.type === 'datetime' ? fmtDate(v) : c.type === 'price' ? fmtMoney(v) : c.type === 'bool' ? (v === true ? 'Yes' : v === false ? 'No' : String(v ?? '')) : String(v ?? '');
      input = h('input', { id, class: 'input', readonly: true, value: shown || '—' });
      wrap.append(input);
      return wrap;
    }

    if (table === 'Projects' && TOTAL_COLS.includes(col)) {
      const auto = itemsTotal(record && record['P#'], col);
      input = h('input', { id, class: 'input', inputmode: 'decimal', value: v ?? '', placeholder: 'Items total: ' + fmtMoney(auto), oninput: e => set(e.target.value.trim()) });
      wrap.append(input);
      hint(B.isBlank(v) ? 'Follows the items (' + fmtMoney(auto) + '). Type a number to set it by hand.' : 'Set by hand. Clear it to go back to the items total (' + fmtMoney(auto) + ').');
      return wrap;
    }

    switch (c.type) {
      case 'longtext':
        input = h('textarea', { id, oninput: e => set(e.target.value) }); input.value = v ?? ''; break;
      case 'number': case 'price': case 'decimal':
        input = h('input', { id, class: 'input', inputmode: 'decimal', value: v ?? '', oninput: e => set(e.target.value.trim()) });
        if (c.type === 'price') hint(table === 'Items' ? 'Price of ONE unit, in Egyptian pounds (EGP). The project total multiplies it by the Qty.' : 'Egyptian pounds (EGP)');
        break;
      case 'date': case 'datetime': {
        const legacy = !B.isBlank(v) && !ISO.test(String(v).slice(0, 10));
        input = h('input', { id, class: 'input', type: 'date', value: legacy ? '' : String(v ?? '').slice(0, 10), onchange: e => { set(e.target.value); if (table === 'Action Tracker' && col === 'Due Date' && !isNew) { draw(); const r = box.querySelector('#f-due-reason'); if (r) r.focus(); } } });
        if (legacy) hint('Currently stored as "' + v + '". Pick a date to replace it, or leave empty to keep it.');
        break;
      }
      case 'bool': {
        const odd = v !== true && v !== false && !B.isBlank(v);
        input = h('input', { id, type: 'checkbox', checked: v === true, onchange: e => set(e.target.checked) });
        wrap.append(h('div', { class: 'toggle' }, input, h('span', null, 'Yes')));
        if (odd) hint('Currently stored as "' + v + '". Switching sets it to Yes or No.');
        if (err) wrap.append(err);
        inputs[col] = input;
        return wrap;
      }
      case 'enum':
        input = h('select', { id, onchange: e => set(e.target.value) }, h('option', { value: '' }, '—'), c.values.map(o => h('option', { value: o, selected: o === v }, o)));
        break;
      case 'ref':
        input = refSelect(id, c, v, (val) => {
          set(val);
          if (table === 'Projects' && col === 'Company') { values.Customer = ''; draw(); }
          if (table === 'Action Tracker' && col === 'Project #') {
            const p = B.isBlank(val) ? null : findRecord('Projects', val);
            values['BD Project Name'] = p ? p['BD Project Name'] : '';
            values.Criticality = p ? p.Criticality : '';
            draw();
          }
        });
        break;
      case 'email':
        input = h('input', { id, class: 'input', type: 'email', autocomplete: 'off', value: v ?? '', oninput: e => set(e.target.value.trim()) }); break;
      case 'file': case 'image': {
        // files are added to the ones already attached (never replaced)
        const have = B.fileList(v).filter(p => !p.startsWith('pending-upload:')).map(p => p.split('/').pop());
        const name = h('span', { class: 'name' });
        const show = () => { const add = (files[col] || []).map(f => f.name + ' (will upload)'); name.textContent = have.concat(add).join(', ') || 'No file'; };
        show();
        const pick = f => { (files[col] = files[col] || []).push(f); show(); };
        wrap.append(h('div', { class: 'filepick' }, name, filePickerButtons(c.type, pick, have.length || files[col] ? 'Add another' : 'Choose')));
        dropTarget(wrap, c.type, pick, B.MAX_FILES - have.length);
        return wrap;
      }
      default:
        input = h('input', { id, class: 'input', value: v ?? '', oninput: e => set(e.target.value) });
    }
    if (input.tagName !== 'TEXTAREA' && input.tagName !== 'SELECT' && !input.classList.contains('input')) input.classList.add('input');
    if (errors[col]) input.classList.add('invalid');
    wrap.insertBefore(input, null);
    if (c.rating) {
      wrap.append(h('div', { class: 'chips', role: 'group', 'aria-label': 'Quick rating' }, ['1', '2', '3', '4', '5'].map(n =>
        h('button', { type: 'button', 'aria-pressed': String(values[col]) === n ? 'true' : 'false', onclick: () => { set(n); input.value = n; draw(); } }, n))));
    }
    if (err) wrap.append(err);
    inputs[col] = input;
    return wrap;
  }

  function refSelect(id, c, v, onPick) {
    let opts = [];
    if (c.ref === 'Customers' && table === 'Projects') opts = B.customersForCompany(values.Company, model.view.Customers).map(r => [r.Customer, r.Customer]);
    else if (c.ref === 'Projects') opts = model.view.Projects.slice().sort((a, b) => Number(b['P#']) - Number(a['P#'])).map(r => [r['P#'], r['BD Project Name'] || r['Project Name'] || r['P#']]);
    else if (c.ref === 'Users') opts = model.view.Users.filter(u => u.Active !== false && !B.same(u.Active, 'Inactive') && !B.isBlank(u.Name)).map(u => [u.Name, u.Name]).sort((a, b) => a[1].localeCompare(b[1]));
    else {
      const t = B.SCHEMA[c.ref];
      opts = model.view[c.ref].map(r => [r[t.key], r[t.key]]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    }
    const has = opts.some(o => String(o[0]) === String(v));
    const blankText = c.ref === 'Customers' && B.isBlank(values.Company) ? 'Choose a company first'
      : (table === 'Action Tracker' && c.name === 'Project #') ? 'No project (general action)'
      : (table === 'Action Tracker' && c.name === 'Owner') ? 'Me' : '—';
    const addable = ADDABLE[c.ref] && B.canAdd(c.ref, model.user);
    const sel = h('select', { id, onchange: async e => {
        if (e.target.value !== NEW) { onPick(e.target.value); return; }
        e.target.value = v ?? '';
        const key = await addNew(c.ref);
        if (key) { onPick(key); draw(); }
      } },
      h('option', { value: '' }, blankText),
      !has && !B.isBlank(v) ? h('option', { value: v, selected: true }, String(v) + ' (not in list)') : null,
      opts.map(([val, lab]) => h('option', { value: val, selected: String(val) === String(v) }, String(lab))),
      addable ? h('option', { value: NEW }, '+ Add new ' + humanTable(c.ref) + '…') : null);
    return sel;
  }

  /* Add a company, customer or item category from inside a form, then select it.
   * It is saved like any other change (works offline, sent in order before this form). */
  async function addNew(ref) {
    let fields;
    if (ref === 'Customers') {
      const company = values.Company;
      if (B.isBlank(company)) { toast('Choose the company first, then add its customer.', { error: true }); return null; }
      const r = await formDialog({ title: 'New customer', message: 'For ' + company + '.', confirmText: 'Add customer',
        fields: [{ name: 'Customer', label: 'Customer name', required: true }] });
      if (!r) return null;
      fields = { Customer: r.Customer, Company: company, Active: true };
    } else if (ref === 'Lists') {
      const r = await formDialog({ title: 'New company', confirmText: 'Add company',
        fields: [{ name: 'Company', label: 'Company name', required: true },
                 { name: 'Company Code', label: 'Company code', required: true, hint: 'Short code used in project names, e.g. HO for Henkel OCT.' }] });
      if (!r) return null;
      fields = { Company: r.Company, 'Company Code': r['Company Code'] };
    } else if (ref === 'Item Type') {
      const r = await formDialog({ title: 'New item category', confirmText: 'Add category',
        fields: [{ name: 'Item_Type', label: 'Item category', required: true }] });
      if (!r) return null;
      fields = { Item_Type: r.Item_Type };
    } else return null;
    const keyCol = B.SCHEMA[ref].key;
    const existing = findRecord(ref, fields[keyCol]);
    if (existing) { toast('"' + existing[keyCol] + '" already exists. It is now selected.'); return existing[keyCol]; }
    await enqueue({ op: 'create', table: ref, fields }, 'New ' + humanTable(ref) + ': ' + fields[keyCol]);
    toast('Added ' + humanTable(ref) + ' "' + fields[keyCol] + '".');
    return fields[keyCol];
  }

  function validate() {
    let ok = true;
    for (const k of Object.keys(errors)) delete errors[k];
    formColumns(table).forEach(col => {
      const c = B.column(table, col); if (!c) return;
      const rule = ruleFor(table, col, values, isNew);
      if (!rule.visible || !rule.editable) return;
      const v = values[col];
      if (rule.required && B.isBlank(v) && !(files[col] && files[col].length)) { errors[col] = B.labelOf(table, col) + ' is required.'; ok = false; }
      if (['number', 'price', 'decimal'].includes(c.type) && !B.isBlank(v) && isNaN(Number(v))) { errors[col] = 'Enter a number.'; ok = false; }
      if (c.type === 'email' && !B.isBlank(v) && !/^\S+@\S+\.\S+$/.test(String(v))) { errors[col] = 'Enter a valid email address.'; ok = false; }
    });
    if (needsDueReason()) { const why = B.justificationError(dueReason.text); if (why) { errors._dueReason = why; ok = false; } }
    if (isNew && !def.columns.find(c => c.name === def.key).auto && B.isBlank(values[def.key])) { errors[def.key] = B.labelOf(table, def.key) + ' is required.'; ok = false; }
    if (isNew && !def.columns.find(c => c.name === def.key).auto && !B.isBlank(values[def.key]) && findRecord(table, values[def.key])) { errors[def.key] = '"' + values[def.key] + '" already exists.'; ok = false; }
    return ok;
  }

  async function save() {
    if (!validate()) { draw(); const f = box.querySelector('.invalid, .error-text'); if (f) f.scrollIntoView({ block: 'center' }); toast('Check the highlighted fields.', { error: true }); return; }
    const fields = {}, orig = {};
    formColumns(table).concat(def.columns.map(c => c.name)).forEach(col => {
      if (col in fields) return;
      const c = B.column(table, col); if (!c || c.type === 'file' || c.type === 'image') return;
      const rule = ruleFor(table, col, values, isNew);
      if (!rule.editable) return;
      const now = values[col], was = start[col];
      if (isNew) { if (!B.isBlank(now)) fields[col] = normalise(c, now); }
      else if (String(now ?? '') !== String(was ?? '')) { fields[col] = normalise(c, now); orig[col] = was ?? ''; }
    });
    let key;
    if (isNew) {
      const tempKey = newTempKey();
      for (const k of Object.keys(context)) { if (!(k in fields) && !(B.column(table, k) && ruleFor(table, k, values, isNew).editable)) fields[k] = context[k]; }
      await enqueue({ op: 'create', table, tempKey, fields }, 'New ' + humanTable(table) + (fields['Project Name'] || fields.Item_Name || fields.Action ? ': ' + (fields['Project Name'] || fields.Item_Name || fields.Action) : ''));
      key = def.columns.find(c => c.name === def.key).auto ? tempKey : fields[def.key];
    } else {
      key = record[def.key];
      const change = { op: 'update', table, key, fields, orig };
      if ('Due Date' in fields && needsDueReason()) change.justification = dueReason.text.trim();
      if (Object.keys(fields).length) await enqueue(change, 'Edit ' + humanTable(table) + ' ' + (record[def.label] || key));
    }
    for (const col of Object.keys(files)) {
      for (const f of files[col]) await enqueue({ op: 'upload', table, key, column: col, fileName: f.name, mimeType: f.mimeType, data: f.data }, 'Upload ' + f.name);
    }
    toast(navigator.onLine ? 'Saved.' : 'Saved on this phone. It will sync when online.');
    onDone && onDone(key);
  }

  draw();
  return { el: formEl, save, submitText: submitText || (isNew ? 'Add' : 'Save') };
}

function normalise(c, v) {
  if (['number', 'price', 'decimal'].includes(c.type)) return v === '' ? '' : Number(v);
  if (c.type === 'bool') return v === true || v === false ? v : v;
  return typeof v === 'string' ? v.trim() : v;
}
function refLabel(table, v) {
  if (B.isBlank(v)) return '';
  if (table === 'Projects') { const r = findRecord('Projects', v); return r ? r['BD Project Name'] : String(v); }
  return String(v);
}
export function humanTable(t) {
  return ({ 'Projects': 'project', 'Items': 'item', 'Action Tracker': 'action', 'Customer_Satisfaction': 'satisfaction record', 'Quality_Checks': 'quality check', 'Stage_History': 'history entry', 'Project_Notes': 'note', 'Lists': 'company', 'Customers': 'customer', 'Locations': 'location', 'Item Type': 'item category', 'Users': 'user' })[t] || 'record';
}

/** Starting values shown on a new form (the server sets the real ones). */
function previewDefaults(table, rec, ctx) {
  const today = model.today || new Date().toISOString().slice(0, 10);
  const out = Object.assign({}, ctx);
  if (table === 'Projects') { out.Stage = B.S.S1; out.Documentation_Verified = false; if (B.isBlank(rec['Project Owner'])) out['Project Owner'] = model.user && model.user.name; }
  if (table === 'Items') { const p = findRecord('Projects', ctx.Project_ID); if (p) out['BD Project Name'] = p['BD Project Name']; }
  if (table === 'Action Tracker') {
    out.Owner = model.user && model.user.name; out['Created at'] = today; out['Due Date'] = rec['Due Date'] || today; out.Status = 'In Progress';
    const p = ctx['Project #'] ? findRecord('Projects', ctx['Project #']) : null;
    if (p) { out['BD Project Name'] = p['BD Project Name']; out.Criticality = p.Criticality; }
  }
  return out;
}
