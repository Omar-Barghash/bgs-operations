/* All screens. Each screen function returns
 *   { title, back?, node, live, fab? }
 * live = true means the screen redraws itself when new data arrives
 * (forms are not live, so typing is never interrupted). */
import { h, iconEl, icon, toast, confirmDialog, promptDialog, fmtDate, fmtMoney, fmtNumber, relTime, stageShort } from './ui.js';
import { store } from './store.js';
import { model, enqueue, syncNow, pendingCount, attentionCount, discardChange, retryChange, keepMine, keepTheirs, signOut, isTemp, newTempKey } from './sync.js';
import { renderForm, fieldList, findRecord, ruleFor, refHref, humanTable, valueNode, projectTotal, lineTotal } from './fields.js';
import { CONFIG } from './config.js';
import { call } from './api.js';
import { quoteButton } from './quote.js';

const B = window.BGS;
const S = B.S;
const sameKey = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
let navList = { keys: [], from: '#/active' };
const ui = { active: { q: '', sel: null, open: {} }, all: { q: '', sel: null, open: {} }, actions: { tab: 'mine', q: '' } };
/* Omar, 6 Nov 2026: project lists show all projects, or only the ones I own.
 * The choice is remembered on this phone. */
const OWNER_KEY = 'bgs.projectsShow';
function savedOwnerChoice() { try { return localStorage.getItem(OWNER_KEY) === 'mine' ? 'mine' : 'all'; } catch (e) { return 'all'; } }
let ownerChoice = savedOwnerChoice();
function setOwnerChoice(v) { ownerChoice = v; try { localStorage.setItem(OWNER_KEY, v); } catch (e) { /* not kept, fine */ } }
function ownedByMe(p) { return !!(model.user && B.same(p['Project Owner'], model.user.name)); }

/* ================= shared pieces ================= */

function searchBox(state, placeholder, onInput) {
  const input = h('input', { type: 'search', placeholder, value: state.q, 'aria-label': placeholder, oninput: e => { state.q = e.target.value; onInput(); } });
  return h('label', { class: 'search' }, h('span', { html: icon.search, style: 'display:inline-flex' }), input);
}
function matches(rec, cols, q) {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  return cols.some(c => String(rec[c] ?? '').toLowerCase().includes(needle));
}
function rail(stage, small) {
  const idx = B.stageIndex(stage);
  const rejected = B.same(stage, S.S7);
  const done = B.same(stage, S.S6);
  const cls = 'rail' + (rejected ? ' rejected' : '') + (done ? ' complete' : '');
  const segs = [];
  for (let i = 1; i <= 6; i++) {
    let c = '';
    if (rejected) c = i === 6 ? 'now' : '';
    else if (i < idx) c = 'done';
    else if (i === idx) c = 'now';
    segs.push(h('i', { class: c }));
  }
  return h('div', { class: cls, 'aria-hidden': small ? 'true' : null }, segs);
}
function statusBadge(status) {
  const s = String(status || '');
  const cls = /late/i.test(s) ? 'late' : /waiting/i.test(s) ? 'pending' : /complet|closed/i.test(s) ? 'completed' : /progress/i.test(s) ? 'progress' : /pending/i.test(s) ? 'pending' : '';
  return h('span', { class: 'badge ' + cls }, s || '—');
}
function emptyState(title, text, action) {
  return h('div', { class: 'empty' }, h('strong', null, title), text ? h('div', null, text) : null, action ? h('div', { style: 'margin-top:16px' }, action) : null);
}
function sectionHead(title, count, button) {
  return h('div', { class: 'section-head' }, title, count !== undefined ? h('span', { class: 'count' }, String(count)) : null, button || null);
}
function projectData(pnum) {
  return {
    items: model.view.Items.filter(i => sameKey(i.Project_ID, pnum)),
    satisfactions: model.view.Customer_Satisfaction.filter(s => sameKey(s.Project_ID, pnum))
  };
}

/* ================= project lists ================= */

const PROJECT_SEARCH = ['P#', 'Project Name', 'BD Project Name', 'Company', 'Customer', 'Criticality', 'Quotation_No', 'PO_No', 'Invoice#', 'Rejection Reason', 'Contract#'];

export function projectsScreen(mode) {
  const st = ui[mode];
  const node = h('div');
  const isActive = mode === 'active';
  // The search box is built once and never redrawn, so the phone keyboard stays open while typing.
  const selBtn = h('button', { class: 'btn small', onclick: () => { st.sel = st.sel ? null : new Set(); draw(); } });
  const body = h('div');
  const allBtn = h('button', { onclick: () => { setOwnerChoice('all'); draw(); } }, isActive ? 'All active projects' : 'All projects');
  const mineBtn = h('button', { onclick: () => { setOwnerChoice('mine'); draw(); } }, 'Projects I own');
  node.append(h('div', { class: 'segmented', role: 'group', 'aria-label': 'Which projects to show' }, allBtn, mineBtn),
    h('div', { class: 'toolbar' }, searchBox(st, 'Search projects', () => draw()), selBtn), body);
  function draw() {
    selBtn.textContent = st.sel ? 'Done' : 'Select';
    selBtn.setAttribute('aria-pressed', st.sel ? 'true' : 'false');
    allBtn.setAttribute('aria-pressed', ownerChoice === 'all' ? 'true' : 'false');
    mineBtn.setAttribute('aria-pressed', ownerChoice === 'mine' ? 'true' : 'false');
    body.innerHTML = '';
    let list = model.view.Projects.filter(p => isActive ? !B.inList(p.Stage, [S.S6, S.S7]) : true);
    if (ownerChoice === 'mine') list = list.filter(ownedByMe);
    list = list.filter(p => matches(p, PROJECT_SEARCH, st.q)).sort((a, b) => (Number(a['P#']) || 1e9) - (Number(b['P#']) || 1e9));
    const groups = isActive ? [S.S1, S.S2, S.S3, S.S4, S.S5] : B.STAGES;
    // remember the order shown, so the project screen can swipe to the next / previous one
    navList = { keys: [], from: isActive ? '#/active' : '#/projects' };
    groups.forEach(stage => list.filter(p => B.same(p.Stage, stage)).forEach(p => navList.keys.push(String(p['P#']))));
    if (!isActive) list.filter(p => !B.inList(p.Stage, groups)).forEach(p => navList.keys.push(String(p['P#'])));
    if (!list.length) {
      body.append(model.lastSync || model.view.Projects.length
        ? (ownerChoice === 'mine' && !st.q
          ? emptyState('No projects owned by you', 'Projects you create are yours. To take over another project, open it, tap Edit and choose yourself as Project Owner.', h('button', { class: 'btn', onclick: () => { setOwnerChoice('all'); draw(); } }, 'Show all projects'))
          : emptyState(st.q ? 'No matching projects' : 'No active projects', st.q ? 'Try a different word, or clear the search.' : 'Add a project to start the pipeline.'))
        : emptyState('Loading projects', 'The first download can take a few seconds.'));
      return;
    }
    groups.forEach(stage => {
      const rows = list.filter(p => B.same(p.Stage, stage));
      if (!rows.length) return;
      const big = rows.length > 40 && !st.q;
      const open = st.open[stage] || !big;
      const g = h('section', { class: 'group' },
        h('div', { class: 'group-head' }, stageShort(stage), h('span', { class: 'count' }, String(rows.length)),
          big ? h('button', { class: 'btn link', onclick: () => { st.open[stage] = !open; draw(); } }, open ? 'Hide' : 'Show all') : null));
      if (open) g.append(h('div', { class: 'list' }, rows.map(p => projectRow(p, st, draw))));
      body.append(g);
    });
    // anything with an unknown stage still shows, at the end
    const odd = list.filter(p => !B.inList(p.Stage, groups));
    if (odd.length && !isActive) body.append(h('section', { class: 'group' }, h('div', { class: 'group-head' }, 'Other', h('span', { class: 'count' }, String(odd.length))), h('div', { class: 'list' }, odd.map(p => projectRow(p, st, draw)))));
    if (st.sel) body.append(bulkBar(st, draw));
  }
  draw();
  return {
    title: isActive ? 'Active Projects' : 'Projects', node, live: true, redraw: draw,
    fab: st.sel ? null : { label: 'New project', href: '#/new/Projects' }
  };
}

/* Right side of a project row: Total Price (Omar, 20 Oct 2026; from Pricing on,
 * like the project screen) and the criticality stars. */
function projectMeta(p) {
  const showPrice = ruleFor('Projects', 'Total_Price', p).visible;
  const t = showPrice ? projectTotal(p, 'Total_Price') : null;
  const price = t && t.value ? h('div', { class: 'row-price', title: 'Total Price' + (t.manual ? ' (set by hand)' : '') }, fmtMoney(t.value)) : null;
  const crit = !B.isBlank(p.Criticality) ? h('div', { title: 'Criticality' }, p.Criticality) : null;
  return price || crit ? h('div', { class: 'meta' }, price, crit) : null;
}

function projectRow(p, st, redraw) {
  const key = p['P#'];
  const sub = [p.Company, p.Customer].filter(x => !B.isBlank(x)).join(', ');
  const inner = [
    st.sel ? h('input', { type: 'checkbox', class: 'check', checked: st.sel.has(String(key)), 'aria-label': 'Select project ' + key, onclick: e => e.stopPropagation(), onchange: e => { e.target.checked ? st.sel.add(String(key)) : st.sel.delete(String(key)); redraw(); } }) : null,
    h('span', { class: 'pnum' }, isTemp(key) ? 'new' : String(key)),
    h('div', { class: 'main' },
      h('div', { class: 'title' }, p['BD Project Name'] || p['Project Name'] || 'Project ' + key, p.__pending ? h('span', { class: 'sr-only' }, ' (not yet synced)') : null),
      sub ? h('div', { class: 'sub' }, sub) : null,
      rail(p.Stage, true)),
    projectMeta(p),
    p.__pending ? h('span', { class: 'badge pending', title: 'Waiting to sync' }, 'Pending') : null
  ];
  if (st.sel) return h('label', { class: 'row' }, inner);
  return h('a', { class: 'row', href: '#/p/' + encodeURIComponent(key) }, inner);
}

function bulkBar(st, redraw) {
  const chosen = model.view.Projects.filter(p => st.sel.has(String(p['P#'])));
  const ready = chosen.map(p => ({ p, nm: B.nextMove(p, model.user, projectData(p['P#'])) })).filter(x => x.nm && x.nm.ok);
  const rejectable = chosen.filter(p => B.canReject(p) && !isTemp(p['P#']));
  return h('div', { class: 'bulkbar' },
    h('span', { class: 'count' }, chosen.length + ' selected'),
    h('button', { class: 'btn small primary', disabled: !ready.length, onclick: async () => {
      for (const x of ready) await enqueue({ op: 'move', table: 'Projects', key: x.p['P#'], to: x.nm.move.to }, x.nm.move.name + ': ' + (x.p['BD Project Name'] || x.p['P#']));
      toast(ready.length + ' project(s) moved to their next stage.');
      st.sel = new Set(); redraw();
    } }, 'Move to next stage (' + ready.length + ')'),
    h('button', { class: 'btn small danger', disabled: !rejectable.length, onclick: async () => {
      if (!await confirmDialog({ title: 'Reject ' + rejectable.length + ' project(s)?', message: 'Are you sure you want to reject project?', confirmText: 'Continue', danger: true })) return;
      const reason = await promptDialog({ title: 'Rejection reason', label: 'Rejection Reason', confirmText: 'Reject', danger: true });
      if (!reason) return;
      for (const p of rejectable) await enqueue({ op: 'reject', table: 'Projects', key: p['P#'], reason }, 'Reject project ' + (p['BD Project Name'] || p['P#']));
      st.sel = new Set(); redraw();
    } }, 'Reject (' + rejectable.length + ')'));
}

/* ================= project detail ================= */

const PROJECT_DETAIL = ['Project Name', 'Company', 'Customer', 'Project Owner', 'Contract#', 'Quotation_No', 'Quotation', 'PO_No', 'PO', 'Committed_Due_Date', 'Quoted_Cost', 'Quoted_Price', 'Quoted_Margin', 'WfP_Date', 'Invoice#', 'Invoice', 'Expected Cash In', 'Rejection Reason', 'Documentation_Verified', 'Satisfaction_Completed'];

/* Swipe left / right on a project to open the next / previous one (Omar, 9 Oct 2026).
 * The order is the list the project was opened from (Active or Projects, with any
 * search applied). Opened from elsewhere: the Active order (or all projects for a
 * Done/Rejected one). */
function neighbours(key) {
  let keys = navList.keys;
  if (!keys.includes(String(key))) {
    const p = findRecord('Projects', key);
    const active = p && !B.inList(p.Stage, [S.S6, S.S7]);
    keys = model.view.Projects.filter(x => active ? !B.inList(x.Stage, [S.S6, S.S7]) : true)
      .sort((a, b) => (B.stageIndex(a.Stage) || 99) - (B.stageIndex(b.Stage) || 99) || (Number(a['P#']) || 1e9) - (Number(b['P#']) || 1e9))
      .map(x => String(x['P#']));
  }
  const i = keys.indexOf(String(key));
  return { i, n: keys.length, prev: i > 0 ? keys[i - 1] : null, next: i >= 0 && i < keys.length - 1 ? keys[i + 1] : null };
}
let slideFrom = null;
function goProject(target, dir) {
  slideFrom = dir;
  location.replace('#/p/' + encodeURIComponent(target));
}

export function projectScreen(key) {
  const node = h('div', { class: 'swipe-area' });
  if (slideFrom) { node.classList.add(slideFrom === 'next' ? 'slide-from-right' : 'slide-from-left'); slideFrom = null; }
  // swipe gesture (ignored when it starts in a text field or drop-down)
  let sx = null, sy = 0, t0 = 0;
  node.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || e.target.closest('input, textarea, select')) { sx = null; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  node.addEventListener('touchend', e => {
    if (sx === null) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy) || Date.now() - t0 > 700) return;
    const nb = neighbours(key), dir = dx < 0 ? 'next' : 'prev';
    if (nb[dir]) goProject(nb[dir], dir);
    else toast(dir === 'next' ? 'This is the last project in the list.' : 'This is the first project in the list.');
  }, { passive: true });
  function draw() {
    node.innerHTML = '';
    const p = findRecord('Projects', key);
    if (!p) { node.append(emptyState('Project not found', 'It may be hidden from you, or it was removed. Open More, then Sync, and tap Sync now.')); return; }
    const pnum = p['P#'];
    const nb = neighbours(key);
    if (nb.i >= 0 && nb.n > 1) {
      node.append(h('div', { class: 'pager', role: 'navigation', 'aria-label': 'Other projects in this list' },
        h('button', { class: 'icon-btn', 'aria-label': 'Previous project', disabled: !nb.prev, html: icon.back, onclick: () => nb.prev && goProject(nb.prev, 'prev') }),
        h('span', null, (nb.i + 1) + ' of ' + nb.n),
        h('button', { class: 'icon-btn flip', 'aria-label': 'Next project', disabled: !nb.next, html: icon.back, onclick: () => nb.next && goProject(nb.next, 'next') })));
    }
    const data = projectData(pnum);
    const nm = B.nextMove(p, model.user, data);
    const tempNote = isTemp(pnum) ? h('div', { class: 'banner info' }, 'This project was created on this phone. It gets its P# when it syncs.') : null;

    node.append(h('div', { class: 'hero' },
      h('div', { class: 'num' }, isTemp(pnum) ? 'New' : 'P' + pnum),
      h('h2', null, p['BD Project Name'] || p['Project Name']),
      h('div', { class: 'who' },
        !B.isBlank(p.Company) ? h('a', { href: refHref('Lists', p.Company) }, p.Company) : null,
        !B.isBlank(p.Company) && !B.isBlank(p.Customer) ? ', ' : null,
        !B.isBlank(p.Customer) ? h('a', { href: refHref('Customers', p.Customer) }, p.Customer) : null,
        !B.isBlank(p.Criticality) ? h('span', { class: 'badge', style: 'margin-left:8px' }, p.Criticality) : null)),
      ...[tempNote, stageTrack(p)].filter(Boolean));

    const bar = h('div', { class: 'actions-bar' });
    let needs = null;
    if (nm) {
      // The next-stage button is always shown; it stays greyed out until every requirement is met.
      bar.append(h('button', { class: 'btn primary next-move', disabled: !nm.ok, 'aria-describedby': nm.ok ? null : 'move-needs', onclick: async () => {
        if (!nm.ok) return;
        await enqueue({ op: 'move', table: 'Projects', key: pnum, to: nm.move.to }, nm.move.name + ': ' + (p['BD Project Name'] || pnum));
        toast('Moved to ' + stageShort(nm.move.to) + '.');
      } }, h('span', null, nm.move.name), iconEl('arrow')));
      if (!nm.ok) {
        const lines = [];
        if (!nm.userAllowed) lines.push(B.moveAccessNote(nm.move));
        nm.reasons.forEach(r => lines.push(r));
        needs = h('div', { class: 'needs', id: 'move-needs', role: 'note' },
          h('div', { class: 'needs-title' }, 'Still needed before "' + nm.move.name + '"'),
          h('ul', null, lines.map(t => h('li', null, t))));
      }
    }
    const prev = isTemp(pnum) ? null : B.previousStage(p);
    if (prev) {
      bar.append(h('button', { class: 'btn step-back', onclick: async () => {
        if (!await confirmDialog({ title: 'Move back to ' + stageShort(prev) + '?', message: 'The project goes back from ' + stageShort(p.Stage) + ' to ' + stageShort(prev) + '. This is recorded in the stage history.', confirmText: 'Move back' })) return;
        await enqueue({ op: 'back', table: 'Projects', key: pnum, from: p.Stage, to: prev }, 'Move project ' + (p['BD Project Name'] || pnum) + ' back to ' + stageShort(prev));
        toast('Moved back to ' + stageShort(prev) + '.');
      } }, iconEl('back'), 'Back to ' + stageShort(prev)));
    }
    // Omar, 26 Nov 2026: bring a rejected project back to a stage the user picks
    if (!isTemp(pnum) && B.canRestore(p, model.user)) {
      bar.append(h('button', { class: 'btn primary restore', onclick: async () => {
        const suggested = B.rejectedFrom(pnum, model.view.Stage_History);
        const choices = h('div', { class: 'restore-choices', role: 'radiogroup', 'aria-label': 'Stage to bring it back to' },
          B.RESTORE_STAGES.map(s => h('label', { class: 'restore-choice' },
            h('input', { type: 'radio', name: 'restore-stage', value: s, checked: s === suggested ? true : null }),
            h('span', null, s, s === suggested ? h('span', { class: 'hint' }, ' (rejected from here)') : null))));
        if (!await confirmDialog({ title: 'Bring this project back?', message: 'Choose the stage it goes back to. The rejection reason stays on the project, and this is recorded in the stage history.', extra: choices, confirmText: 'Bring back' })) return;
        const picked = choices.querySelector('input[name="restore-stage"]:checked');
        const to = picked ? picked.value : suggested;
        await enqueue({ op: 'restore', table: 'Projects', key: pnum, to }, 'Bring back project ' + (p['BD Project Name'] || pnum) + ' to ' + stageShort(to));
        toast('Brought back to ' + stageShort(to) + '.');
      } }, iconEl('back'), 'Bring back'));
    }
    // Omar, 2 Dec 2026: Email Quotation, only in Pricing and only for people who may set the quotation
    if (!isTemp(pnum) && B.same(p.Stage, S.S2) && ruleFor('Projects', 'Quotation_No', p).editable) bar.append(quoteButton(p, data.items));
    bar.append(h('a', { class: 'btn', href: '#/edit/Projects/' + encodeURIComponent(pnum) }, iconEl('edit'), 'Edit'));
    if (B.canReject(p)) {
      bar.append(h('button', { class: 'btn danger', onclick: async () => {
        if (!await confirmDialog({ title: 'Reject this project?', message: 'Are you sure you want to reject project?', confirmText: 'Continue', danger: true })) return;
        const reason = await promptDialog({ title: 'Rejection reason', message: 'A reason is required for rejected projects.', label: 'Rejection Reason', confirmText: 'Reject project', danger: true });
        if (!reason) return;
        await enqueue({ op: 'reject', table: 'Projects', key: pnum, reason }, 'Reject project ' + (p['BD Project Name'] || pnum));
        toast('Project rejected.');
      } }, 'Reject'));
    }
    node.append(bar);
    if (needs) node.append(needs);

    // Project totals (Omar, 14 Oct 2026): sum of the items, or a number typed by hand under Edit
    const totals = ['Total_Cost', 'Total_Price'].filter(c => ruleFor('Projects', c, p).visible);
    if (totals.length) {
      node.append(h('div', { class: 'totals', role: 'group', 'aria-label': 'Project totals' }, totals.map(c => {
        const t = projectTotal(p, c);
        return h('div', { class: 'total' },
          h('div', { class: 'total-label' }, B.labelOf('Projects', c)),
          h('div', { class: 'total-value' }, fmtMoney(t.value)),
          h('div', { class: 'total-note' }, t.manual ? 'Set by hand' : 'Qty × unit price, ' + data.items.length + ' item' + (data.items.length === 1 ? '' : 's')));
      })));
    }

    node.append(h('div', { class: 'section' }, fieldList('Projects', p, PROJECT_DETAIL)));

    // Items (SOURCE: Related Items, "➕ Add Items")
    node.append(h('div', { class: 'section' },
      sectionHead('Items', data.items.length, B.canAdd('Items', model.user) ? h('a', { class: 'btn small', href: '#/new/Items?Project_ID=' + encodeURIComponent(pnum) }, iconEl('plus'), 'Add items') : null),
      data.items.length ? h('div', { class: 'list' }, data.items.sort((a, b) => String(a.Item_ID).localeCompare(String(b.Item_ID))).map(it => itemRow(it, p))) : h('div', { class: 'list' }, h('div', { class: 'note' }, 'No items yet. A project needs at least one item to move to Pricing.'))));

    // Customer satisfaction (SOURCE: Related Customer_Satisfactions Show_If)
    if (ruleFor('Projects', 'Satisfaction_Completed', p).visible) {
      node.append(h('div', { class: 'section' },
        sectionHead('Customer satisfaction', data.satisfactions.length, h('a', { class: 'btn small', href: '#/new/Customer_Satisfaction?Project_ID=' + encodeURIComponent(pnum) }, iconEl('plus'), 'Add')),
        data.satisfactions.length ? h('div', { class: 'list' }, data.satisfactions.map(s => h('a', { class: 'row', href: refHref('Customer_Satisfaction', s.Satisfaction_ID) },
          h('div', { class: 'main' }, h('div', { class: 'title' }, 'Overall ' + (s.Overall_Rating || '—') + ', delivery ' + (s.Delivery_Rating || '—') + ', quality ' + (s.Quality_Rating || '—')), h('div', { class: 'sub' }, (s.Comments || '') + ' ' + fmtDate(s.Submitted_At)))))) : h('div', { class: 'list' }, h('div', { class: 'note' }, 'No feedback yet. One record is needed before moving to Done.'))));
    }

    // Actions (SOURCE: Related Action Trackers, "➕ Add Actions")
    const acts = model.view['Action Tracker'].filter(a => sameKey(a['Project #'], pnum));
    node.append(h('div', { class: 'section' },
      sectionHead('Actions', acts.length, h('a', { class: 'btn small', href: '#/new/Action%20Tracker?' + new URLSearchParams({ 'Project #': pnum }) }, iconEl('plus'), 'Add actions')),
      acts.length ? h('div', { class: 'list' }, acts.map(a => actionRow(a, true, true))) : null));

    // Notes (Omar, 6 Nov 2026): written inside the project, newest first
    node.append(notesSection(pnum));

    // Stage history (hidden column in AppSheet; shown here folded, read-only)
    const hist = model.view.Stage_History.filter(x => sameKey(x.Project_ID, pnum)).sort((a, b) => String(b.Changed_At).localeCompare(String(a.Changed_At)));
    if (hist.length) {
      node.append(h('details', { class: 'more' }, h('summary', null, 'Stage history (' + hist.length + ')'),
        h('div', { class: 'list' }, hist.map(x => h('a', { class: 'row', href: refHref('Stage_History', x.History_ID) },
          h('div', { class: 'main' }, h('div', { class: 'title' }, stageShort(x.From_Stage) + ' to ' + stageShort(x.To_Stage)), h('div', { class: 'sub' }, (x.Changed_By || '') + ', ' + fmtDate(x.Changed_At))))))));
    }
  }
  draw();
  return { title: 'Project', back: navList.keys.includes(String(key)) ? navList.from : '#/active', node, live: true, redraw: draw };
}

/* Notes at the bottom of a project (Omar, 6 Nov 2026). "Add note" opens a box
 * right here; the writer can remove their own note. */
let noteDraft = { key: null, open: false, text: '' };
function notesSection(pnum) {
  const notes = (model.view.Project_Notes || []).filter(n => sameKey(n.Project_ID, pnum))
    .sort((a, b) => String(b.Created_At).localeCompare(String(a.Created_At)));
  if (noteDraft.key !== String(pnum)) noteDraft = { key: String(pnum), open: false, text: '' };
  const sec = h('div', { class: 'section notes' });
  const temp = isTemp(pnum);
  const addBtn = temp ? null : h('button', { class: 'btn small', 'aria-expanded': noteDraft.open ? 'true' : 'false', onclick: () => { noteDraft.open = true; drawBox(); } }, iconEl('plus'), 'Add note');
  sec.append(sectionHead('Notes', notes.length, addBtn));
  const box = h('div');
  sec.append(box);
  function drawBox() {
    box.innerHTML = '';
    if (addBtn) addBtn.hidden = noteDraft.open;
    if (!noteDraft.open) return;
    const ta = h('textarea', { class: 'input', id: 'note-text', rows: 3, maxlength: 5000, placeholder: 'Write a note about this project', 'aria-label': 'New note', oninput: e => { noteDraft.text = e.target.value; save.disabled = !e.target.value.trim(); } });
    ta.value = noteDraft.text;
    const save = h('button', { class: 'btn primary small', disabled: !noteDraft.text.trim(), onclick: async () => {
      const text = noteDraft.text.trim();
      if (!text) return;
      noteDraft = { key: String(pnum), open: false, text: '' };
      await enqueue({ op: 'create', table: 'Project_Notes', tempKey: newTempKey(), fields: { Project_ID: pnum, Note: text } }, 'Add a note to project ' + pnum);
      toast('Note added.');
    } }, 'Save note');
    const cancel = h('button', { class: 'btn small', onclick: () => { noteDraft = { key: String(pnum), open: false, text: '' }; drawBox(); } }, 'Cancel');
    box.append(h('div', { class: 'note-composer' }, ta, h('div', { class: 'note-buttons' }, cancel, save)));
    setTimeout(() => ta.focus(), 0);
  }
  drawBox();
  if (temp) sec.append(h('div', { class: 'list' }, h('div', { class: 'note' }, 'Notes can be added once the project has synced.')));
  else if (!notes.length) sec.append(h('div', { class: 'list' }, h('div', { class: 'note' }, 'No notes yet.')));
  else sec.append(h('div', { class: 'list note-list' }, notes.map(n => h('div', { class: 'row note-row' + (n.__pending ? ' pending' : '') },
    h('div', { class: 'main' },
      h('div', { class: 'note-text' }, n.Note),
      h('div', { class: 'sub' }, [n.Created_By, fmtDate(n.Created_At)].filter(Boolean).join(', '), n.__pending ? ' (not yet synced)' : '')),
    B.canDelete('Project_Notes', model.user, n) && !isTemp(n.Note_ID) ? h('button', { class: 'icon-btn', 'aria-label': 'Delete this note', html: icon.trash, onclick: async () => {
      if (!await confirmDialog({ title: 'Delete this note?', message: 'The note is removed for everyone.', confirmText: 'Delete', danger: true })) return;
      await enqueue({ op: 'delete', table: 'Project_Notes', key: n.Note_ID }, 'Delete a note');
      toast('Note deleted.');
    } }) : null))));
  return sec;
}

function stageTrack(p) {
  const idx = B.stageIndex(p.Stage);
  const rejected = B.same(p.Stage, S.S7);
  const label = rejected ? h('span', { class: 'rej' }, 'Rejected')
    : idx >= 1 && idx <= 6 ? [h('span', { class: 'now' }, stageShort(p.Stage)), h('span', { class: 'of' }, 'Stage ' + idx + ' of 6')]
    : h('span', { class: 'now' }, String(p.Stage || 'No stage'));
  return h('div', { class: 'stage-track', role: 'img', 'aria-label': 'Stage: ' + p.Stage }, rail(p.Stage), h('div', { class: 'stage-label' }, label));
}

/* ================= items ================= */

function itemRow(it, project) {
  const fromExec = project && B.inList(project.Stage, [S.S4, S.S5, S.S6, S.S7]);
  const sub = [it.Item_Type, !B.isBlank(it.Qty) ? 'Qty ' + fmtNumber(it.Qty) : '', B.isBlank(it.Specification) ? '' : String(it.Specification).replace(/\s*\r?\n\s*/g, ' · ')].filter(x => !B.isBlank(x)).join(', ');
  return h('a', { class: 'row', href: '#/i/' + encodeURIComponent(it.Item_ID) },
    h('div', { class: 'main' },
      h('div', { class: 'title' }, it.Item_Name || 'Item'),
      h('div', { class: 'sub' }, (isTemp(it.Item_ID) ? 'New' : it.Item_ID) + (sub ? ', ' + sub : ''))),
    h('div', { class: 'meta' },
      ruleFor('Items', 'Selling_Price', it).visible && !B.isBlank(it.Selling_Price) ? [
        h('div', null, fmtMoney(lineTotal(it, 'Selling_Price'))),
        h('div', { class: 'unit-price' }, fmtMoney(it.Selling_Price) + ' each')] : null,
      fromExec ? (B.isTrue(it.Delivered) ? h('span', { class: 'badge done' }, 'Delivered') : h('span', { class: 'badge' }, 'Not delivered')) : null,
      it.__pending ? h('span', { class: 'badge pending' }, 'Pending') : null));
}

const ITEM_DETAIL = ['Execution_Photos', 'Item_Name', 'Project_ID', 'BD Project Name', 'Item_ID', 'Item_Type', 'Specification', 'Qty', 'Lead_Time_Days', 'Estimated_Cost', 'Selling_Price', 'Delivered', 'Delivery_Date'];

export function itemScreen(key) {
  const node = h('div');
  let back = '#/active';
  function draw() {
    node.innerHTML = '';
    const it = findRecord('Items', key);
    if (!it) { node.append(emptyState('Item not found', 'It may have been deleted.')); return; }
    back = '#/p/' + encodeURIComponent(it.Project_ID);
    node.append(h('div', { class: 'hero' }, h('div', { class: 'num' }, isTemp(it.Item_ID) ? 'New item' : it.Item_ID), h('h2', null, it.Item_Name || 'Item'),
      h('div', { class: 'who' }, h('a', { href: '#/p/' + encodeURIComponent(it.Project_ID) }, it['BD Project Name'] || ('Project ' + it.Project_ID)))));
    node.append(h('div', { class: 'actions-bar' },
      h('a', { class: 'btn', href: '#/edit/Items/' + encodeURIComponent(it.Item_ID) }, iconEl('edit'), 'Edit'),
      B.canDelete('Items', model.user) ? deleteButton('Items', it.Item_ID, back) : null));
    node.append(h('div', { class: 'section' }, fieldList('Items', it, ITEM_DETAIL)));
    // Quality checks for this item (Item_ID is plain text in the sheet, matched exactly)
    const qcs = model.view.Quality_Checks.filter(q => sameKey(q.Item_ID, it.Item_ID));
    node.append(h('div', { class: 'section' },
      sectionHead('Quality checks', qcs.length, isTemp(it.Item_ID) ? null : h('a', { class: 'btn small', href: '#/new/Quality_Checks?Item_ID=' + encodeURIComponent(it.Item_ID) }, iconEl('plus'), 'Add')),
      qcs.length ? h('div', { class: 'list' }, qcs.map(q => h('a', { class: 'row', href: refHref('Quality_Checks', q.Check_ID) }, h('div', { class: 'main' }, h('div', { class: 'title' }, q.Check || 'Check'), h('div', { class: 'sub' }, [q.Result, q.Checked_By, q.Checked_At].filter(Boolean).join(', ')))))) : null));
  }
  draw();
  return { title: 'Item', get back() { return back; }, node, live: true, redraw: draw };
}

/* ================= actions ================= */

const ACTION_SEARCH = ['Action', 'BD Project Name', 'Owner', 'Location', 'Status', 'Criticality'];

/* R018 (Omar, 13 Dec 2026): an action someone else added goes to that person to verify. */
const verifierOf = a => B.verifierFor(a, model.view.Users);
async function completeAction(a) {
  const v = verifierOf(a);
  await enqueue({ op: 'complete', table: 'Action Tracker', key: a['Action #'] }, 'Complete: ' + a.Action);
  toast(v ? 'Sent to ' + v + ' to verify.' : 'Marked as complete.');
}
const iVerify = a => B.isWaitingVerification(a) && !!model.user && B.same(verifierOf(a), model.user.name);
async function verify(a, ok) {
  let reason = '';
  if (!ok) {
    reason = await promptDialog({ title: 'Not verified', message: 'The action goes back to ' + (a.Owner || 'its owner') + ' with its due date' + (/^\d{4}-\d{2}-\d{2}/.test(String(a['Due Date'])) && String(a['Due Date']).slice(0, 10) < (model.today || '') ? ' (already passed, so it shows as late)' : '') + '. You can add a reason.', label: 'Reason (optional)', confirmText: 'Send back', required: false, danger: true });
    if (reason === null || reason === undefined || reason === false) return;
  }
  await enqueue({ op: 'verify', table: 'Action Tracker', key: a['Action #'], result: ok ? 'Verified' : 'Not verified', reason: ok ? undefined : String(reason || '') }, (ok ? 'Verify: ' : 'Send back: ') + a.Action);
  toast(ok ? 'Verified and closed.' : 'Sent back to ' + (a.Owner || 'the owner') + '.');
}
function verifyBar(a) {
  return h('div', { class: 'verify-bar', onclick: e => e.stopPropagation() },
    h('button', { class: 'btn small primary', onclick: () => verify(a, true) }, iconEl('check'), 'Verify'),
    h('button', { class: 'btn small', onclick: () => verify(a, false) }, 'Not verified'));
}

function actionRow(a, showOwner, inProject, toVerify) {
  const open = B.isOpenAction(a);
  const waiting = B.isWaitingVerification(a);
  const dueLate = /late/i.test(a.Status);
  return h('div', { class: 'row', onclick: () => { location.hash = '#/a/' + encodeURIComponent(a['Action #']); } },
    open ? h('button', { class: 'icon-btn', title: 'Mark as complete', 'aria-label': 'Mark "' + a.Action + '" as complete', style: 'border:2px solid var(--line);width:36px;height:36px',
      onclick: async (e) => { e.stopPropagation(); await completeAction(a); } }) :
      waiting ? h('span', { class: 'icon-btn', style: 'color:var(--amber)', html: icon.check, 'aria-label': 'Waiting for verification' }) :
      h('span', { class: 'icon-btn', style: 'color:var(--green)', html: icon.check, 'aria-label': 'Completed' }),
    h('div', { class: 'main' },
      h('div', { class: 'title' }, a.Action || 'Action'),
      h('div', { class: 'sub' }, [inProject ? null : a['BD Project Name'], showOwner ? a.Owner : null, a.Location].filter(x => !B.isBlank(x)).join(', ')),
      // Omar, 20 Oct 2026: who added the action
      !B.isBlank(a['Created By']) ? h('div', { class: 'sub by' }, 'Added by ' + a['Created By']) : null,
      waiting && !toVerify ? h('div', { class: 'sub by' }, 'Waiting for ' + (verifierOf(a) || 'the person who added it') + ' to verify') : null,
      toVerify ? verifyBar(a) : null),
    h('div', { class: 'meta' }, h('div', { style: dueLate ? 'color:var(--red);font-weight:600' : '' }, fmtDate(a['Due Date'])), statusBadge(a.Status)));
}

export function actionsScreen() {
  const st = ui.actions;
  const node = h('div');
  const tabBtn = (tab, label) => h('button', { 'aria-pressed': 'false', onclick: () => { st.tab = tab; draw(); } }, label);
  const mineBtn = tabBtn('mine', 'My Actions'), allBtn = tabBtn('all', 'All Actions');
  const body = h('div');
  // search box built once (keeps the phone keyboard open while typing)
  node.append(h('div', { class: 'segmented', role: 'group' }, mineBtn, allBtn), h('div', { class: 'toolbar' }, searchBox(st, 'Search actions', () => draw())), body);
  function draw() {
    mineBtn.setAttribute('aria-pressed', st.tab === 'mine' ? 'true' : 'false');
    allBtn.setAttribute('aria-pressed', st.tab === 'all' ? 'true' : 'false');
    body.innerHTML = '';
    const me = model.user ? model.user.name : '';
    // SOURCE: slices "My Actions" and "All Actions" (open = not Completed and not Closed)
    let rows = model.view['Action Tracker'].filter(a => B.isOpenAction(a) && matches(a, ACTION_SEARCH, st.q));
    if (st.tab === 'mine') {
      // R018: actions I added for others that they marked complete, waiting for my check
      const toVerify = model.view['Action Tracker'].filter(a => iVerify(a) && matches(a, ACTION_SEARCH, st.q))
        .sort((a, b) => String(a['Due Date']).localeCompare(String(b['Due Date'])));
      if (toVerify.length) body.append(h('section', { class: 'group verify-group' }, h('div', { class: 'group-head' }, 'Action verification', h('span', { class: 'count' }, String(toVerify.length))),
        h('div', { class: 'list' }, toVerify.map(a => actionRow(a, true, false, true)))));
      body.append(hoursByLocation(st, me, draw));
      rows = rows.filter(a => B.same(a.Owner, me)).sort((a, b) => String(a['Due Date']).localeCompare(String(b['Due Date'])));
      body.append(rows.length ? h('div', { class: 'list', style: 'margin-top:12px' }, rows.map(a => actionRow(a, false))) : emptyState('Nothing on your list', st.q ? 'No open actions match the search.' : 'Open actions assigned to you appear here.'));
      const sent = model.view['Action Tracker'].filter(a => B.isWaitingVerification(a) && B.same(a.Owner, me) && matches(a, ACTION_SEARCH, st.q));
      if (sent.length) body.append(h('section', { class: 'group' }, h('div', { class: 'group-head' }, 'Waiting for verification', h('span', { class: 'count' }, String(sent.length))),
        h('div', { class: 'list' }, sent.map(a => actionRow(a, false)))));
    } else {
      const owners = [...new Set(rows.map(a => a.Owner || ''))].sort((a, b) => a.localeCompare(b));
      if (!rows.length) body.append(emptyState('No open actions', st.q ? 'No actions match the search.' : ''));
      owners.forEach(o => {
        const mine = rows.filter(a => (a.Owner || '') === o);
        body.append(h('section', { class: 'group' }, h('div', { class: 'group-head' }, o || 'No owner', h('span', { class: 'count' }, String(mine.length))), h('div', { class: 'list' }, mine.map(a => actionRow(a, false)))));
      });
    }
  }
  draw();
  return { title: 'Actions', node, live: true, redraw: draw, fab: { label: 'Add action', href: '#/new/Action%20Tracker' } };
}

/* Open hours by location (Omar, 9 Oct 2026): the estimated hours of a person's
 * open actions, added up per location. Everyone sees their own; Management can
 * pick any person. Actions without an estimate are counted but add no hours. */
function hoursByLocation(st, me, redraw) {
  const isMgmt = model.perms && model.perms.manageUsers;
  const who = isMgmt && st.hoursFor ? st.hoursFor : me;
  const open = model.view['Action Tracker'].filter(a => B.isOpenAction(a) && B.same(a.Owner, who));
  const byLoc = new Map();
  let total = 0, noEstimate = 0;
  open.forEach(a => {
    const loc = B.isBlank(a.Location) ? 'No location' : String(a.Location).trim();
    const n = Number(a['Estimated Time']);
    const hrs = B.isBlank(a['Estimated Time']) || isNaN(n) ? 0 : n;
    if (B.isBlank(a['Estimated Time']) || isNaN(n)) noEstimate++;
    const g = byLoc.get(loc) || { hrs: 0, count: 0, late: 0 };
    g.hrs += hrs; g.count++; if (/late/i.test(a.Status)) g.late++;
    byLoc.set(loc, g); total += hrs;
  });
  const fmtH = x => (Math.round(x * 10) / 10).toLocaleString('en-GB') + ' h';
  const picker = isMgmt ? h('select', { class: 'hours-who', 'aria-label': 'Show hours for', onchange: e => { st.hoursFor = e.target.value; redraw(); } },
    model.view.Users.filter(u => u.Active !== false && !B.same(u.Active, 'Inactive') && !B.isBlank(u.Name)).map(u => u.Name).sort()
      .map(n => h('option', { value: n, selected: B.same(n, who) }, B.same(n, me) ? n + ' (me)' : n))) : null;
  const rows = [...byLoc.entries()].sort((a, b) => b[1].hrs - a[1].hrs || a[0].localeCompare(b[0]));
  return h('section', { class: 'hours', 'aria-label': 'Open hours by location' },
    h('div', { class: 'hours-head' }, h('span', null, 'Open hours by location'), picker),
    rows.length ? h('table', null,
      h('tbody', null, rows.map(([loc, g]) => {
        const href = locationHref(loc === 'No location' ? NO_LOC : loc, who, me);
        return h('tr', { class: 'hours-link', onclick: () => { location.hash = href; } },
          h('th', { scope: 'row' }, h('a', { href }, loc), h('span', { class: 'hours-sub' }, g.count + ' action' + (g.count === 1 ? '' : 's') + (g.late ? ', ' + g.late + ' late' : ''))),
          h('td', null, fmtH(g.hrs), h('span', { class: 'chev', html: icon.back })));
      })),
      h('tfoot', null, h('tr', { class: 'hours-link', onclick: () => { location.hash = locationHref(ALL_LOC, who, me); } },
        h('th', { scope: 'row' }, h('a', { href: locationHref(ALL_LOC, who, me) }, 'Total'), h('span', { class: 'hours-sub' }, open.length + ' open action' + (open.length === 1 ? '' : 's'))),
        h('td', null, fmtH(total), h('span', { class: 'chev', html: icon.back }))))) :
      h('div', { class: 'hours-empty' }, B.same(who, me) ? 'You have no open actions.' : who + ' has no open actions.'),
    noEstimate ? h('div', { class: 'hours-note' }, noEstimate + ' open action' + (noEstimate === 1 ? ' has' : 's have') + ' no estimated time.') : null);
}

/* Tapping a location in "Open hours by location" opens that person's open actions
 * there (Omar, 9 Oct 2026). NO_LOC = actions without a location; ALL_LOC = every location. */
const NO_LOC = '-', ALL_LOC = '*';
function locationHref(loc, who, me) {
  return '#/actions/at/' + encodeURIComponent(loc) + (B.same(who, me) ? '' : '?who=' + encodeURIComponent(who));
}
function sameLocation(a, loc) {
  if (loc === ALL_LOC) return true;
  if (loc === NO_LOC) return B.isBlank(a.Location);
  return B.same(a.Location, loc);
}

export function actionsAtScreen(loc, whoParam) {
  const node = h('div');
  const me = model.user ? model.user.name : '';
  const isMgmt = model.perms && model.perms.manageUsers;
  const who = isMgmt && whoParam ? whoParam : me;   // only Management may look at someone else's
  const place = loc === ALL_LOC ? 'All locations' : loc === NO_LOC ? 'No location' : loc;
  function draw() {
    node.innerHTML = '';
    const rows = model.view['Action Tracker'].filter(a => B.isOpenAction(a) && B.same(a.Owner, who) && sameLocation(a, loc))
      .sort((a, b) => String(a['Due Date']).localeCompare(String(b['Due Date'])));
    let hrs = 0, noEst = 0;
    rows.forEach(a => { const n = Number(a['Estimated Time']); if (B.isBlank(a['Estimated Time']) || isNaN(n)) noEst++; else hrs += n; });
    const late = rows.filter(a => /late/i.test(a.Status)).length;
    node.append(h('div', { class: 'hero' },
      h('h2', { style: 'margin-top:0' }, place),
      h('div', { class: 'who' }, (B.same(who, me) ? 'My' : who + "'s") + ' open actions'),
      h('div', { class: 'loc-stats' },
        h('div', null, h('strong', null, (Math.round(hrs * 10) / 10).toLocaleString('en-GB') + ' h'), h('span', null, 'estimated')),
        h('div', null, h('strong', null, String(rows.length)), h('span', null, 'open')),
        h('div', { class: late ? 'is-late' : '' }, h('strong', null, String(late)), h('span', null, 'late'))),
      noEst ? h('div', { class: 'hours-note' }, noEst + ' of these ' + (noEst === 1 ? 'has' : 'have') + ' no estimated time.') : null));
    node.append(rows.length ? h('div', { class: 'list', style: 'margin-top:12px' }, rows.map(a => actionRow(a, false)))
      : emptyState('No open actions here', 'Completed actions are not listed.'));
  }
  draw();
  return { title: place + ' actions', back: '#/actions', node, live: true, redraw: draw, fab: { label: 'Add action', href: '#/new/Action%20Tracker' } };
}

const ACTION_DETAIL = ['Action', 'BD Project Name', 'Criticality', 'Owner', 'Due Date', 'Location', 'Estimated Time', 'Status', 'Created By', 'Created at'];

export function actionScreen(key) {
  const node = h('div');
  function draw() {
    node.innerHTML = '';
    const a = findRecord('Action Tracker', key);
    if (!a) { node.append(emptyState('Action not found', 'It may have been deleted.')); return; }
    node.append(h('div', { class: 'hero' }, h('h2', { style: 'margin-top:0' }, a.Action || 'Action'), h('div', { class: 'who' }, statusBadge(a.Status))));
    const bar = h('div', { class: 'actions-bar' });
    if (B.isOpenAction(a)) bar.append(h('button', { class: 'btn primary', onclick: () => completeAction(a) }, iconEl('check'), 'Mark as complete'));
    if (iVerify(a)) bar.append(h('button', { class: 'btn primary', onclick: () => verify(a, true) }, iconEl('check'), 'Verify'), h('button', { class: 'btn', onclick: () => verify(a, false) }, 'Not verified'));
    else if (B.isWaitingVerification(a)) node.append(h('div', { class: 'banner warn' }, 'Marked complete. Waiting for ' + (verifierOf(a) || 'the person who added it') + ' to verify.'));
    bar.append(h('a', { class: 'btn', href: '#/edit/Action%20Tracker/' + encodeURIComponent(a['Action #']) }, iconEl('edit'), 'Edit'));
    if (!B.isBlank(a['Project #']) && Number(a['Project #']) !== 0 && findRecord('Projects', a['Project #'])) bar.append(h('a', { class: 'btn', href: '#/p/' + encodeURIComponent(a['Project #']) }, 'Open project'));
    bar.append(deleteButton('Action Tracker', a['Action #'], '#/actions'));
    node.append(bar, h('div', { class: 'section' }, fieldList('Action Tracker', a, ACTION_DETAIL)));
    // Omar, 29 Nov 2026: every due date change with its reason, newest first
    const changes = (model.view.Due_Date_Changes || []).filter(c => B.same(c['Action #'], a['Action #']))
      .sort((x, y) => String(y.Changed_At).localeCompare(String(x.Changed_At)));
    if (changes.length) node.append(h('div', { class: 'section' },
      h('div', { class: 'section-head' }, 'Due date changes', h('span', { class: 'count' }, String(changes.length))),
      h('div', { class: 'list' }, changes.map(c => h('div', { class: 'row note-row due-row' },
        h('div', { class: 'main' },
          h('div', { class: 'title' }, fmtDate(c.Old_Due_Date) + ' → ' + fmtDate(c.New_Due_Date)),
          h('div', { class: 'note-text' }, c.Justification || ''),
          h('div', { class: 'sub' }, [c.Changed_By, String(c.Changed_At || '').slice(0, 16)].filter(Boolean).join(', '))))))));
    // R018: completions and the assigner's checks, newest first
    const checks = (model.view.Action_Verifications || []).filter(c => B.same(c['Action #'], a['Action #']))
      .sort((x, y) => String(y.Completed_At).localeCompare(String(x.Completed_At)));
    if (checks.length) node.append(h('div', { class: 'section' },
      h('div', { class: 'section-head' }, 'Completion and verification', h('span', { class: 'count' }, String(checks.length))),
      h('div', { class: 'list' }, checks.map(c => h('div', { class: 'row note-row' },
        h('div', { class: 'main' },
          h('div', { class: 'title' }, c.Result === 'Waiting' ? 'Waiting for ' + (c.Verifier || 'verification') : c.Result || ''),
          c.Reason ? h('div', { class: 'note-text' }, c.Reason) : null,
          h('div', { class: 'sub' }, ['Marked complete ' + String(c.Completed_At || '').slice(0, 16), c.Decided_By ? 'checked by ' + c.Decided_By + ' ' + String(c.Decided_At || '').slice(0, 16) : null].filter(Boolean).join(' · '))))))));
  }
  draw();
  return { title: 'Action', back: '#/actions', node, live: true, redraw: draw };
}

/* ================= customer satisfaction menu ================= */

export function satisfactionScreen() {
  const node = h('div');
  const intro = h('div', { class: 'hero' }, h('h2', { style: 'margin-top:0' }, 'Customer feedback'), h('div', { class: 'who' }, 'Record how the customer rated a project. Rating fields take any text; tap a number for a quick score.'));
  function fresh() {
    const f = renderForm({ table: 'Customer_Satisfaction', record: {}, isNew: true, onDone: () => { node.innerHTML = ''; node.append(intro, h('div', { class: 'banner info' }, 'Feedback saved. You can record another one below.'), fresh()); window.scrollTo(0, 0); } });
    return h('div', null, f.el, h('div', { class: 'form-actions' }, h('button', { class: 'btn primary', onclick: () => f.save() }, 'Save feedback')));
  }
  node.append(intro, fresh());
  return { title: 'Customer Satisfaction', node, live: false };
}

/* ================= add / edit forms ================= */

export function formScreen(table, key, params) {
  const def = B.SCHEMA[table];
  if (!def) return { title: 'Not found', node: emptyState('Unknown screen', '') };
  const isNew = key === null;
  if (isNew && !B.canAdd(table, model.user)) return { title: 'Not allowed', node: emptyState('Not allowed', 'Only Management can add records here.') };
  const rec = isNew ? {} : findRecord(table, key);
  if (!isNew && !rec) return { title: 'Not found', node: emptyState('Record not found', 'It may have been deleted.') };
  const context = {};
  if (isNew && params) params.forEach((v, k) => { if (B.column(table, k)) context[k] = /^\d+$/.test(v) ? Number(v) : v; });
  const backTo = isNew
    ? (context.Project_ID && table !== 'Customer_Satisfaction' ? '#/p/' + encodeURIComponent(context.Project_ID) : context['Project #'] ? '#/p/' + encodeURIComponent(context['Project #']) : context.Project_ID ? '#/p/' + encodeURIComponent(context.Project_ID) : context.Item_ID ? '#/i/' + encodeURIComponent(context.Item_ID) : defaultBack(table))
    : refHref(table, key);
  const f = renderForm({
    table, record: rec, isNew, context,
    onDone: (newKey) => {
      if (isNew && table === 'Projects') location.replace('#/p/' + encodeURIComponent(newKey));
      else if (isNew && (table === 'Items' || table === 'Action Tracker' || table === 'Customer_Satisfaction' || table === 'Quality_Checks')) location.replace(backTo);
      else location.replace(refHref(table, newKey));
    }
  });
  const node = h('div', null, f.el, h('div', { class: 'form-actions' },
    h('a', { class: 'btn', href: backTo }, 'Cancel'),
    h('button', { class: 'btn primary', onclick: () => f.save() }, f.submitText)));
  return { title: (isNew ? 'New ' : 'Edit ') + humanTable(table), back: backTo, node, live: false };
}
function defaultBack(table) {
  if (table === 'Projects') return '#/active';
  if (table === 'Action Tracker') return '#/actions';
  if (table === 'Customer_Satisfaction') return '#/cs';
  return '#/t/' + encodeURIComponent(table);
}

function deleteButton(table, key, after) {
  return h('button', { class: 'btn danger', onclick: async () => {
    if (!await confirmDialog({ title: 'Delete this ' + humanTable(table) + '?', message: 'This removes it from the Google Sheet for everyone. It cannot be undone in the app.', confirmText: 'Delete', danger: true })) return;
    await enqueue({ op: 'delete', table, key }, 'Delete ' + humanTable(table) + ' ' + key);
    toast('Deleted.');
    location.replace(after);
  } }, iconEl('trash'), 'Delete');
}

/* ================= reference tables (companies, customers, …) ================= */

const TABLE_TITLES = { 'Lists': 'Companies', 'Customers': 'Customers', 'Locations': 'Locations', 'Item Type': 'Item categories', 'Users': 'Users', 'Stage_History': 'Stage history', 'Quality_Checks': 'Quality checks', 'Customer_Satisfaction': 'Customer satisfaction' };
const tableUi = {};

export function tableScreen(table) {
  const def = B.SCHEMA[table];
  const st = tableUi[table] || (tableUi[table] = { q: '' });
  const node = h('div');
  const body = h('div');
  node.append(h('div', { class: 'toolbar' }, searchBox(st, 'Search ' + (TABLE_TITLES[table] || table).toLowerCase(), () => draw())), body);
  function draw() {
    body.innerHTML = '';
    const cols = def.columns.map(c => c.name);
    const rows = model.view[table].filter(r => matches(r, cols, st.q)).sort((a, b) => String(a[def.label] ?? '').localeCompare(String(b[def.label] ?? '')));
    if (!rows.length) { body.append(emptyState('Nothing here', st.q ? 'No matches.' : '')); return; }
    body.append(h('div', { class: 'list', style: 'margin-top:12px' }, rows.map(r => h('a', { class: 'row', href: refHref(table, r[def.key]) },
      h('div', { class: 'main' }, h('div', { class: 'title' }, String(r[def.label] ?? r[def.key])), subLine(table, r))))));
  }
  draw();
  return { title: TABLE_TITLES[table] || table, back: '#/more', node, live: true, redraw: draw, fab: B.canAdd(table, model.user) ? { label: 'Add', href: '#/new/' + encodeURIComponent(table) } : null };
}
function subLine(table, r) {
  const t = { 'Customers': [r.Company, B.same(r.Active, 'Inactive') ? 'Inactive' : ''], 'Lists': [r['Company Code']], 'Users': [r.Departement, r.Role, r.Email] }[table];
  const s = (t || []).filter(x => !B.isBlank(x)).join(', ');
  return s ? h('div', { class: 'sub' }, s) : null;
}

export function recordScreen(table, key) {
  const def = B.SCHEMA[table];
  const node = h('div');
  function draw() {
    node.innerHTML = '';
    const r = def && findRecord(table, key);
    if (!r) { node.append(emptyState('Not found', 'It may have been deleted.')); return; }
    node.append(h('div', { class: 'hero' }, h('h2', { style: 'margin-top:0' }, String(r[def.label] ?? key)), h('div', { class: 'who' }, TABLE_TITLES[table] || table)));
    const canEdit = def.columns.some(c => ruleFor(table, c.name, r, false).editable);
    node.append(h('div', { class: 'actions-bar' },
      canEdit ? h('a', { class: 'btn', href: '#/edit/' + encodeURIComponent(table) + '/' + encodeURIComponent(key) }, iconEl('edit'), 'Edit') : null,
      B.canDelete(table, model.user) ? deleteButton(table, key, table === 'Customer_Satisfaction' || table === 'Stage_History' ? '#/p/' + encodeURIComponent(r.Project_ID) : '#/t/' + encodeURIComponent(table)) : null));
    node.append(h('div', { class: 'section' }, fieldList(table, r, def.columns.map(c => c.name))));
    related(table, r).forEach(sec => node.append(sec));
  }
  draw();
  return { title: TABLE_TITLES[table] || humanTable(table), back: '#/t/' + encodeURIComponent(table), node, live: true, redraw: draw };
}

function related(table, r) {
  const out = [];
  const projList = (title, rows) => h('div', { class: 'section' }, sectionHead(title, rows.length), rows.length ? h('div', { class: 'list' }, rows.map(p => h('a', { class: 'row', href: '#/p/' + encodeURIComponent(p['P#']) }, h('span', { class: 'pnum' }, String(p['P#'])), h('div', { class: 'main' }, h('div', { class: 'title' }, p['BD Project Name'] || p['Project Name']), rail(p.Stage, true))))) : null);
  const actList = (title, rows) => h('div', { class: 'section' }, sectionHead(title, rows.length), rows.length ? h('div', { class: 'list' }, rows.map(a => actionRow(a, true))) : null);
  if (table === 'Lists') {
    out.push(projList('Projects', model.view.Projects.filter(p => B.same(p.Company, r.Company))));
    const cs = model.view.Customers.filter(c => B.same(c.Company, r.Company));
    out.push(h('div', { class: 'section' }, sectionHead('Customers', cs.length), cs.length ? h('div', { class: 'list' }, cs.map(c => h('a', { class: 'row', href: refHref('Customers', c.Customer) }, h('div', { class: 'main' }, h('div', { class: 'title' }, c.Customer))))) : null));
  }
  if (table === 'Customers') out.push(projList('Projects', model.view.Projects.filter(p => B.same(p.Customer, r.Customer))));
  if (table === 'Locations') {
    const me = model.user ? model.user.name : '';
    out.push(actList('My Actions', model.view['Action Tracker'].filter(a => B.same(a.Location, r.Location) && B.same(a.Owner, me) && B.isOpenAction(a))));
    out.push(actList('All Actions', model.view['Action Tracker'].filter(a => B.same(a.Location, r.Location))));
  }
  if (table === 'Item Type') {
    const items = model.view.Items.filter(i => B.same(i.Item_Type, r.Item_Type));
    out.push(h('div', { class: 'section' }, sectionHead('Items', items.length), items.length ? h('div', { class: 'list' }, items.map(i => itemRow(i, findRecord('Projects', i.Project_ID)))) : null));
  }
  if (table === 'Users') out.push(actList('Actions', model.view['Action Tracker'].filter(a => B.same(a.Owner, r.Name))));
  return out;
}

/* ================= more menu ================= */

export function moreScreen() {
  const u = model.user || {};
  const node = h('div');
  node.append(h('div', { class: 'hero' }, h('h2', { style: 'margin-top:0' }, u.name || ''), h('div', { class: 'who' }, [u.email, u.dept, u.role].filter(Boolean).join(', '))));
  const link = (href, label, sub) => h('a', { class: 'row', href }, h('div', { class: 'main' }, h('div', { class: 'title' }, label), sub ? h('div', { class: 'sub' }, sub) : null));
  node.append(h('div', { class: 'section' }, sectionHead('Sync'), h('div', { class: 'list' }, link('#/sync', 'Sync and offline changes', syncSummary()))));
  node.append(h('div', { class: 'section' }, sectionHead('Lists'), h('div', { class: 'list' },
    link('#/t/Lists', 'Companies', model.view.Lists.length + ' companies'),
    link('#/t/Customers', 'Customers', model.view.Customers.length + ' customers'),
    link('#/t/Locations', 'Locations'),
    link('#/t/Item%20Type', 'Item categories'),
    link('#/t/Users', 'Users', B.PERM.manageUsers(model.user) ? 'Who can sign in, and their department and role' : 'View only'))));
  if (B.PERM.manageUsers(model.user)) node.append(h('div', { class: 'section' }, sectionHead('Admin'), h('div', { class: 'list' }, link('#/engagement', 'Team engagement', 'Who uses the app, on-track days, late actions'))));
  node.append(h('div', { class: 'section', style: 'padding:0 16px' }, h('button', { class: 'btn danger block', onclick: doSignOut }, 'Sign out'),
    h('p', { style: 'color:var(--ink-3);font-size:13px;text-align:center' }, 'BGS Operations ' + CONFIG.APP_VERSION)));
  return { title: 'More', node, live: true, redraw: () => {} };
}
function syncSummary() {
  const p = pendingCount(), a = attentionCount();
  return (p ? p + ' change(s) waiting to send. ' : 'Everything is sent. ') + (a ? a + ' need your attention. ' : '') + 'Last sync ' + relTime(model.lastSync) + '.';
}
async function doSignOut() {
  const p = pendingCount() + attentionCount();
  const ok = await confirmDialog({ title: 'Sign out?', message: p ? p + ' change(s) on this phone have not reached the server yet. Signing out deletes them. Sync first if you can.' : 'All data is removed from this phone. Your work is safe in the Google Sheet.', confirmText: p ? 'Sign out and delete them' : 'Sign out', danger: !!p });
  if (!ok) return;
  await signOut();
  location.hash = '#/';
}

/* ================= sync screen ================= */

export function syncScreen() {
  const node = h('div');
  function draw() {
    node.innerHTML = '';
    const stateText = { idle: 'Not synced yet', syncing: 'Syncing…', synced: 'Up to date', offline: 'Offline', failed: 'Sync failed' }[model.status] || model.status;
    node.append(h('dl', { class: 'kv', style: 'margin-top:12px' },
      h('dt', null, 'Status'), h('dd', null, stateText),
      h('dt', null, 'Last sync'), h('dd', null, relTime(model.lastSync)),
      h('dt', null, 'Waiting to send'), h('dd', null, String(pendingCount())),
      h('dt', null, 'Needs attention'), h('dd', null, String(attentionCount()))));
    if (model.statusMessage) node.append(h('div', { class: 'banner ' + (model.status === 'offline' ? 'warn' : 'error') }, model.statusMessage));
    node.append(h('div', { class: 'actions-bar' }, h('button', { class: 'btn primary', onclick: () => syncNow() }, iconEl('refresh'), 'Sync now')));

    if (model.conflicts.length) {
      node.append(h('div', { class: 'section' }, sectionHead('Conflicts', model.conflicts.length),
        h('p', { style: 'padding:0 16px;margin:0 0 8px;color:var(--ink-2)' }, 'Someone else changed the same thing first. Choose which version to keep.'),
        model.conflicts.map(k => conflictCard(k))));
    }
    const refused = model.outbox.filter(c => c.state === 'refused');
    if (refused.length) {
      node.append(h('div', { class: 'section' }, sectionHead('Not accepted by the server', refused.length),
        refused.map(c => h('div', { class: 'change' }, h('div', { class: 'what' }, c.summary), h('div', { class: 'why' }, c.message),
          h('div', { class: 'btns' }, h('button', { class: 'btn small', onclick: () => retryChange(c.seq) }, 'Try again'), h('button', { class: 'btn small danger', onclick: async () => { if (await confirmDialog({ title: 'Discard this change?', message: c.summary, confirmText: 'Discard', danger: true })) discardChange(c.seq); } }, 'Discard'))))));
    }
    const waiting = model.outbox.filter(c => c.state !== 'refused');
    if (waiting.length) {
      node.append(h('div', { class: 'section' }, sectionHead('Waiting to send', waiting.length),
        waiting.map(c => h('div', { class: 'change' }, h('div', { class: 'what' }, c.summary), h('div', { class: 'sub', style: 'font-size:13px;color:var(--ink-3)' }, 'Saved ' + relTime(c.createdAt) + (c.message ? '. ' + c.message : ''))))));
    }
  }
  draw();
  return { title: 'Sync', back: '#/more', node, live: true, redraw: draw };
}

function conflictCard(k) {
  const ch = k.change;
  const rows = (k.fields || []).map(f => h('tr', null, h('th', null, B.labelOf(ch.table, f)), h('td', null, String(ch.fields ? ch.fields[f] ?? '' : '')), h('td', null, String(k.server ? k.server[f] ?? '' : ''))));
  return h('div', { class: 'change' }, h('div', { class: 'what' }, ch.summary), h('div', { class: 'why' }, k.message),
    rows.length ? h('table', { class: 'conflict-table' }, h('tr', null, h('th', null, 'Field'), h('th', null, 'Yours'), h('th', null, 'On the server')), rows) : null,
    h('div', { class: 'btns' },
      ch.op === 'update' ? h('button', { class: 'btn small primary', onclick: () => keepMine(k.id) }, 'Keep mine') : null,
      h('button', { class: 'btn small', onclick: () => keepTheirs(k.id) }, ch.op === 'update' ? 'Keep theirs' : 'OK')));
}


/* ================= taxes dashboard (Omar, 24 Nov 2026) =================
 * Legal figures from the ETA e-invoicing portal (ETA Legal Accounting sheet,
 * updated every hour). Read from the server and kept on the phone (Omar, 6 Dec 2026).
 *  - profit of the month from Valid reported documents: sales − purchases,
 *    credit notes reduce and debit notes add; all ex-VAT;
 *  - the total tax gap and the categories that make up the top 80% of it, in kEGP. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function thisMonth() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function shiftMonth(ym, n) { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + '-' + String(m).padStart(2, '0'); }
function monthLabel(ym) { const [y, m] = ym.split('-').map(Number); return MONTHS[m - 1] + ' ' + y; }
const egp = v => fmtNumber(Math.round(v)) + ' EGP';
const kegp = v => fmtNumber(Math.round(v)) + ' kEGP';
/* v1.10.1 (Omar, 24 Nov 2026): one download brings every month; it is kept in memory for
 * 10 minutes, so moving between months is instant. Kept on the phone since 1.18.1 (Omar, 6 Dec 2026). */
const TAXES_FRESH_MS = 10 * 60 * 1000;
let taxesLoading = null;
const taxesFor = () => { const c = model.taxes; return c && model.user && c.who === model.user.email ? c : null; };
/** Fetch the Taxes figures (all months in one call) unless fresh ones are in memory. */
export function warmTaxes(force) {
  if (!model.token || !model.perms || !model.perms.seeTaxes) return Promise.resolve(null);
  const c = taxesFor();
  if (!force && c && Date.now() - c.at < TAXES_FRESH_MS) return Promise.resolve(c.data);
  if (taxesLoading) return taxesLoading;
  const who = model.user && model.user.email;
  taxesLoading = call('taxes', { month: thisMonth() }, model.token)
    .then(d => { model.taxes = { at: Date.now(), data: d, who }; store.set('taxes', model.taxes).catch(() => {}); return d; })
    .finally(() => { taxesLoading = null; });
  return taxesLoading;
}
const blankProfit = () => ({ sales: 0, salesCredit: 0, salesDebit: 0, purchases: 0, purchaseCredit: 0, purchaseDebit: 0, profit: 0, counts: { sales: 0, salesCredit: 0, salesDebit: 0, purchases: 0, purchaseCredit: 0, purchaseDebit: 0 } });

export function taxesScreen(monthParam, viewParam) {
  /* v1.11.0 (Omar, 24 Nov 2026): Month and Year views. Month = that month's profit and its gap
   * (from the "Gap Monthly" tab); Year = the year's profit (sum of its months) and the yearly gap
   * (Pivot Table 1). Arrows move one month or one year. */
  const view = viewParam === 'year' ? 'year' : 'month';
  const month = /^\d{4}-\d{2}$/.test(monthParam || '') ? monthParam : thisMonth();
  const year = month.slice(0, 4);
  const node = h('div');
  const body = h('div', null, h('p', { class: 'note' }, 'Loading the figures from the tax portal data…'));
  const href = (m, v) => '#/taxes?m=' + m + (v === 'year' ? '&v=year' : '');
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'View' },
    h('button', { 'aria-pressed': String(view === 'month'), onclick: () => { location.hash = href(month, 'month'); } }, 'Month'),
    h('button', { 'aria-pressed': String(view === 'year'), onclick: () => { location.hash = href(month, 'year'); } }, 'Year'));
  const step = view === 'year' ? 12 : 1;
  const prev = shiftMonth(month, -step), next = shiftMonth(month, step);
  const nextAllowed = view === 'year' ? next.slice(0, 4) <= thisMonth().slice(0, 4) : month < thisMonth();
  const nav = h('div', { class: 'month-nav' },
    h('a', { class: 'btn small', href: href(prev, view), 'aria-label': view === 'year' ? 'Previous year' : 'Previous month' }, '‹'),
    h('div', { class: 'month-label' }, view === 'year' ? year : monthLabel(month)),
    nextAllowed ? h('a', { class: 'btn small', href: href(view === 'year' && next > thisMonth() ? thisMonth() : next, view), 'aria-label': view === 'year' ? 'Next year' : 'Next month' }, '›') : h('span', { class: 'btn small', 'aria-hidden': 'true', style: 'visibility:hidden' }, '›'));
  node.append(seg, nav, body);

  const tile = (label, value, note, cls) => h('div', { class: 'total' + (cls ? ' ' + cls : '') },
    h('div', { class: 'total-label' }, label), h('div', { class: 'total-value' }, value), note ? h('div', { class: 'total-note' }, note) : null);
  const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  // credit / debit notes are counted in the profit; mentioned under Sales / Purchases only when there are any
  // v1.11.1 (Omar, 24 Nov 2026): every figure on this tab in kEGP
  const k = v => kegp(v / 1000);
  const notesText = (cr, crN, dr, drN) => (crN ? ' · credit notes − ' + k(cr) : '') + (drN ? ' · debit notes + ' + k(dr) : '');

  function yearProfit(all) {
    const out = blankProfit();
    Object.keys(all.months || {}).filter(k => k.slice(0, 4) === year).forEach(k => {
      const p = all.months[k];
      ['sales', 'salesCredit', 'salesDebit', 'purchases', 'purchaseCredit', 'purchaseDebit', 'profit'].forEach(f => { out[f] += p[f] || 0; });
      Object.keys(out.counts).forEach(f => { out.counts[f] += (p.counts && p.counts[f]) || 0; });
    });
    return out;
  }

  function gapList(g, title, sourceNote) {
    const sec = h('div', { class: 'section' }, sectionHead(title));
    if (!g || g.missing) { sec.append(h('p', { class: 'note' }, sourceNote ? 'The gap table was not found: ' + sourceNote : 'No gap figures for this period yet.')); return sec; }
    sec.append(h('div', { class: 'totals' }, tile('Total gap', kegp(g.total), sourceNote, g.total > 0 ? 'neg' : 'pos')));
    if (!g.categories.length) { sec.append(h('p', { class: 'note' }, 'No gap in this period.')); return sec; }
    sec.append(h('div', { class: 'section-head', style: 'margin-top:12px' }, 'Top ' + Math.round((g.topShare || 0.8) * 100) + '% of the gap', h('span', { class: 'count' }, String(g.categories.length))));
    sec.append(h('div', { class: 'list' }, g.categories.map(cat => h('div', { class: 'row gap-row' },
      h('div', { class: 'main' }, h('div', { class: 'title' }, cat.name),
        h('div', { class: 'gap-bar', 'aria-hidden': 'true' }, h('span', { style: 'width:' + Math.max(2, Math.round(cat.share * 100)) + '%' })),
        h('div', { class: 'sub' }, Math.round(cat.share * 100) + '% of the gap · ' + Math.round(cat.cumulative * 100) + '% together')),
      h('div', { class: 'meta' }, h('span', { class: 'row-price' }, kegp(cat.gap)))))));
    return sec;
  }

  function draw(all) {
    body.innerHTML = '';
    const p = view === 'year' ? yearProfit(all) : ((all.months && all.months[month]) || all.profit || blankProfit());
    const c = p.counts;
    body.append(h('div', { class: 'section' }, sectionHead('Profit – ' + (view === 'year' ? year : monthLabel(month))),
      h('div', { class: 'totals', role: 'group', 'aria-label': 'Profit' },
        tile('Profit (reported)', k(p.profit), 'Sales − purchases after credit notes, ex-VAT', p.profit < 0 ? 'neg' : 'pos'),
        tile('Sales', k(p.sales), count(c.sales, 'invoice') + notesText(p.salesCredit, c.salesCredit, p.salesDebit, c.salesDebit)),
        tile('Purchases', k(p.purchases), count(c.purchases, 'invoice') + notesText(p.purchaseCredit, c.purchaseCredit, p.purchaseDebit, c.purchaseDebit)))));
    if (view === 'year') body.append(gapList(all.gap, 'Tax gap – ' + year, 'Pivot Table 1, column D'));
    else body.append(gapList((all.gapMonths || {})[month] || { total: 0, categories: [], topShare: 0.8 }, 'Tax gap – ' + monthLabel(month), 'Gap Monthly tab'));
    body.append(h('p', { class: 'note' }, 'Source: ETA e-invoicing portal (Valid documents only), updated every hour. Read at ' + all.updatedAt + '.'
      + (view === 'month' ? ' A month’s gap uses the same rule as the yearly one, so months do not add up to the year.' : '')));
  }

  function fail(e) {
    body.innerHTML = '';
    const offline = e && (e.code === 'NETWORK' || (typeof navigator !== 'undefined' && navigator.onLine === false));
    body.append(h('div', { class: 'banner ' + (offline ? 'warn' : 'error') }, offline ? 'The Taxes tab needs an internet connection the first time. After that the last figures stay on this phone.' : (e && e.message) || 'Could not load the figures.'),
      h('div', { class: 'actions-bar' }, h('button', { class: 'btn primary', onclick: () => load(true) }, iconEl('refresh'), 'Try again')));
  }
  // Omar, 6 Dec 2026 (too slow): the last figures show at once, then are refreshed in the
  // background when older than TAXES_FRESH_MS. They are also fetched after the first sync.
  function load(force) {
    const c = taxesFor();
    if (c && c.data.months && c.data.gapMonths) {
      draw(c.data);
      if (!force && Date.now() - c.at < TAXES_FRESH_MS) return;
      body.append(h('p', { class: 'note updating' }, 'Updating…'));
      warmTaxes(true).then(d => { if (node.isConnected && d) draw(d); }, () => { const u = body.querySelector('.updating'); if (u) u.remove(); });
      return;
    }
    body.innerHTML = ''; body.append(h('p', { class: 'note' }, 'Loading the figures from the tax portal data…'));
    warmTaxes(true).then(d => draw(d), fail);
  }
  load();
  return { title: 'Taxes', node, live: false };
}


/* ================= KPIs (Omar, 1 Dec 2026; 2027 People Plan, APR-001) =================
 * Each person's monthly KPIs and bonus, worked out by the server from the app's own data
 * (and actual costs from Costs & Suppliers). Practice view until January 2027: nothing is
 * paid before then. Each person sees their own card; a manager sees their team. The last figures are kept on the phone. */
const KPI_FRESH_MS = 60 * 1000;
// other months: model.kpiMonths (month -> { at, data, who }), kept on the phone (Omar, 6 Dec 2026)
export function kpisScreen(monthParam) {
  const month = /^\d{4}-\d{2}$/.test(monthParam || '') ? monthParam : thisMonth();
  const node = h('div');
  const body = h('div', null, h('p', { class: 'note' }, 'Working out the KPIs…'));
  const href = m => '#/kpis?m=' + m;
  const prev = shiftMonth(month, -1), next = shiftMonth(month, 1);
  node.append(h('div', { class: 'month-nav' },
    h('a', { class: 'btn small', href: href(prev), 'aria-label': 'Previous month' }, '‹'),
    h('div', { class: 'month-label' }, monthLabel(month)),
    month < thisMonth() ? h('a', { class: 'btn small', href: href(next), 'aria-label': 'Next month' }, '›') : h('span', { class: 'btn small', 'aria-hidden': 'true', style: 'visibility:hidden' }, '›')));
  // Omar, 17 Dec 2026: admins open the Engagement dashboard from here
  if (B.PERM.manageUsers(model.user)) node.append(h('a', { class: 'row eng-link', href: '#/engagement' }, h('div', { class: 'main' }, h('div', { class: 'title' }, 'Team engagement'), h('div', { class: 'sub' }, 'Who uses the app, on-track days, late actions')), h('div', { class: 'meta' }, '›')));
  node.append(body);
  const pct = v => v === null || v === undefined ? '–' : Math.round(v * 100) + '%';
  const tile = (label, value, note, cls) => h('div', { class: 'total' + (cls ? ' ' + cls : '') },
    h('div', { class: 'total-label' }, label), h('div', { class: 'total-value' }, value), note ? h('div', { class: 'total-note' }, note) : null);
  const scoreNote = s => 'score ' + (Math.round(s * 100) / 100);
  const bar = (v, t) => h('div', { class: 'gap-bar', 'aria-hidden': 'true' }, h('span', { style: 'width:' + Math.max(2, Math.min(100, Math.round((t ? v / t : 0) * 100))) + '%' }));

  function card(p, d) {
    const sec = h('div', { class: 'section' }, sectionHead(p.name + (p.name === d.viewer ? ' (you)' : '')));
    const tiles = [];
    const a = p.actions;
    if (p.bonusPerson) {
      const label = p.paid ? 'Bonus this month' : 'Bonus (practice – not paid)';
      // R018 (Omar, 13 Dec 2026): 80% of the sales bonus + action tracking (fixed amount × on-track days)
      const split = p.salesBonus !== undefined && p.salesShare && p.salesShare < 1
        ? 'Sales ' + fmtNumber(Math.round(p.salesBonus * p.salesShare)) + ' + actions ' + (p.actionBonus === null || p.actionBonus === undefined ? '–' : fmtNumber(p.actionBonus))
        : 'Counted value × 1% × quality factor';
      const startNote = p.paid || month >= p.bonusStarts ? split : 'Bonus starts ' + monthLabel(p.bonusStarts) + ' · ' + split;
      tiles.push(tile(label, fmtNumber(p.bonus) + ' EGP', startNote, 'pos'));
      if (p.salesBonus !== undefined && p.salesShare < 1) tiles.push(tile('Sales bonus (' + Math.round(p.salesShare * 100) + '%)', fmtNumber(Math.round(p.salesBonus * p.salesShare)) + ' EGP', 'counted value × 1% × quality factor × ' + Math.round(p.salesShare * 100) + '%'));
      if (a && p.actionFixed) tiles.push(tile('Action tracking bonus', (p.actionBonus === null ? '–' : fmtNumber(p.actionBonus)) + ' EGP', 'up to ' + fmtNumber(p.actionFixed) + ' · not linked to sales'));
      tiles.push(tile('Converted value', fmtNumber(Math.round(p.converted)) + ' EGP', 'target ' + fmtNumber(p.target) + ' EGP a month'));
    } else {
      tiles.push(tile('Converted value', fmtNumber(Math.round(p.converted)) + ' EGP', 'no KPI bonus for this role'));
    }
    tiles.push(tile('Counted value', fmtNumber(Math.round(p.counted)) + ' EGP', p.projectCount + ' project' + (p.projectCount === 1 ? '' : 's') + ' to Waiting for Payment'));
    tiles.push(tile('Quality factor', String(p.qualityFactor), '0.70 – 1.15'));
    tiles.push(tile('Quote speed', p.quoteDays === null ? '–' : p.quoteDays + ' days', (p.quotes ? p.quotes + ' quotes · ' : 'no quotes · ') + scoreNote(p.quoteScore) + ' · target 3'));
    tiles.push(tile('Pricing accuracy', pct(p.accuracy), (p.accuracyN ? p.accuracyN + ' done projects · ' : 'no done projects with costs · ') + scoreNote(p.accuracyScore) + ' · target 90%'));
    tiles.push(tile('Customer rating', p.satisfaction === null ? '–' : (Math.round(p.satisfaction * 10) / 10) + ' / 5', (p.ratings ? p.ratings + ' ratings · ' : 'no ratings · ') + scoreNote(p.satisfactionScore) + ' · target 4.5'));
    tiles.push(tile('On time', pct(p.onTime), p.onTimeN ? p.onTimeN + ' projects with a committed date' : 'no committed dates yet'));
    if (a) tiles.push(tile('On-track days', a.days ? a.clean + ' / ' + a.days : '–', (a.days ? pct(a.score) + ' of working days' : 'no working day finished yet') + (d.actionsApprox ? ' · approximate' : ''), a.days && a.clean < a.days ? 'neg' : ''));
    // Omar, 13 Dec 2026: a day is off track as soon as one action shows Late ("on track / off track", Omar 23:26)
    if (a && month === thisMonth()) {
      const lateNow = a.lateNow || 0, dueToday = a.dueToday || 0;
      tiles.push(tile('Late now', String(lateNow), lateNow ? 'today is already off track – close or postpone them' : 'nothing late', lateNow ? 'neg' : ''));
      tiles.push(tile('Due today', String(dueToday), dueToday ? 'close or postpone with a reason today, or tomorrow is off track' : 'nothing due today'));
    }
    sec.append(h('div', { class: 'totals' }, tiles));
    if (a && a.unclean && a.unclean.length) {
      const det = h('details', { class: 'unclean' }, h('summary', null, a.unclean.length + ' day' + (a.unclean.length === 1 ? '' : 's') + ' off track – show'),
        h('div', { class: 'list' }, a.unclean.map(u => h('div', { class: 'row' }, h('div', { class: 'main' },
          h('div', { class: 'title' }, fmtDate(u.date)),
          u.actions.map(x => h('a', { class: 'sub', href: '#/a/' + encodeURIComponent(x.n), style: 'display:block' }, (x.action || 'Action ' + x.n) + ' · due ' + fmtDate(x.due))))))));
      sec.append(h('div', { style: 'padding:8px 16px 0' }, det));
    }
    if (p.bonusPerson && p.target) sec.append(h('div', { style: 'padding:8px 16px 0' }, bar(p.converted, p.target), h('div', { class: 'note', style: 'padding:4px 0 0' }, Math.round(p.converted / p.target * 100) + '% of the monthly target')));
    if (p.projects.length) {
      sec.append(h('div', { class: 'list' }, p.projects.map(x => h('a', { class: 'row', href: '#/p/' + encodeURIComponent(x.p) },
        h('div', { class: 'main' }, h('div', { class: 'title' }, x.p + ' · ' + x.name),
          h('div', { class: 'sub' }, [x.company, 'Waiting for Payment ' + fmtDate(x.wfp), x.due ? 'committed ' + fmtDate(x.due) : null, x.rule].filter(Boolean).join(' · '))),
        h('div', { class: 'meta' }, h('span', { class: 'row-price' }, fmtNumber(Math.round(x.counted)))) ))));
    }
    return sec;
  }

  function draw(d) {
    body.innerHTML = '';
    if (d.practice) body.append(h('div', { class: 'banner warn' }, 'Practice view: the bonus starts in January 2027. Nothing is paid for ' + monthLabel(month) + '. Projects before October 2026 have no owner in the app, so they are not shown per person.'));
    body.append(h('div', { class: 'section' }, sectionHead('Company – ' + monthLabel(month)),
      h('div', { class: 'totals' }, tile('Converted to Waiting for Payment', fmtNumber(Math.round(d.companyConverted)) + ' EGP', 'target ' + fmtNumber(d.companyTarget) + ' EGP a month')),
      h('div', { style: 'padding:8px 16px 0' }, bar(d.companyConverted, d.companyTarget))));
    if (!d.people.length) body.append(h('p', { class: 'note' }, 'No KPI activity for you in ' + monthLabel(month) + ' yet.'));
    d.people.forEach(p => body.append(card(p, d)));
    body.append(h('p', { class: 'note' }, 'Converted value = price of your projects that first reached Waiting for Payment this month. Counted value applies the margin rule (≥ 20% → 100%, 10–20% → 50%, under 10% → 25%, Henkel → 100%; loss or rating 2/5 or less → 0). '
      + 'Pricing accuracy = projects done this month whose actual cost (Costs & Suppliers) is ' + (d.accuracyRule === 'overrun' ? 'not more than 5% above' : 'within ±5% of') + ' the quoted cost. '
      + (d.actionsOn ? 'On-track day = a working day (Sun–Thu) on which none of your actions shows Late, not even once: an action due today must be closed or postponed (with a clear reason) today, otherwise tomorrow and every next working day are off track while it stays late. Deleting a late action does not put those days back on track. Official holidays do not count. An action someone else gave you counts as finished when you mark it complete; if they send it back after its due date, it is late again. ' + (d.actionsApprox ? 'Months before January 2027 are approximate: finished actions had no completion date then. ' : '') : '')
      + (d.actualNote ? d.actualNote + ' ' : '') + 'Worked out at ' + d.updatedAt + '. ' + (d.seesAll ? 'You see everyone.' : 'You see your own KPIs' + (d.people.length > 1 ? ' and your team.' : '.'))));
  }
  function fail(e) {
    body.innerHTML = '';
    const offline = e && (e.code === 'NETWORK' || (typeof navigator !== 'undefined' && navigator.onLine === false));
    body.append(h('div', { class: 'banner ' + (offline ? 'warn' : 'error') }, offline ? 'The KPIs for this month need an internet connection the first time. After that the last figures stay on this phone.' : (e && e.message) || 'Could not work out the KPIs.'),
      h('div', { class: 'actions-bar' }, h('button', { class: 'btn primary', onclick: () => load(true) }, iconEl('refresh'), 'Try again')));
  }
  // Omar, 6 Dec 2026 (slow, and not up to date): this month's KPIs now come with every sync
  // (model.kpis), so they show at once and follow every change. Other months show what is in
  // memory at once and are refreshed in the background when older than KPI_FRESH_MS.
  function cached() {
    const who = model.user && model.user.email;
    const m = model.kpis;
    const c = (model.kpiMonths || {})[month];
    const fromSync = m && m.data && m.data.month === month ? m : null;
    const own = c && c.who === who ? c : null;
    if (fromSync && own) return fromSync.at >= own.at ? fromSync : own;
    return fromSync || own;
  }
  function load(force) {
    const c = cached();
    if (c) {
      draw(c.data);
      if (!force && Date.now() - c.at < KPI_FRESH_MS) return;
      body.append(h('p', { class: 'note updating' }, 'Updating…'));
    } else {
      body.innerHTML = ''; body.append(h('p', { class: 'note' }, 'Working out the KPIs…'));
    }
    const who = model.user && model.user.email;
    call('kpis', { month }, model.token).then(d => { model.kpiMonths = Object.assign({}, model.kpiMonths, { [month]: { at: Date.now(), data: d, who } }); store.set('kpiMonths', model.kpiMonths).catch(() => {}); if (node.isConnected || !c) draw(d); },
      e => { if (c) { const u = body.querySelector('.updating'); if (u) u.remove(); } else fail(e); });
  }
  load();
  // the current month redraws after every sync (fresh figures come with it)
  return { title: 'KPIs', node, live: month === thisMonth(), redraw: month === thisMonth() };
}

/* ================= Engagement (Omar, 17 Dec 2026) =================
 * Admins only (Manage Users): how each person uses the app — days they opened it or sent a
 * change, on-track days, late actions, what they worked on, and alerts. Worked out by the
 * server; the last figures per period are kept on the phone so the screen opens at once. */
const ENG_FRESH_MS = 2 * 60 * 1000;
export function engagementScreen(daysParam) {
  const days = [7, 30, 90].includes(Number(daysParam)) ? Number(daysParam) : 30;
  const node = h('div');
  if (!B.PERM.manageUsers(model.user)) {
    node.append(emptyState('Admins only', 'The Engagement dashboard is for users with "Manage Users".'));
    return { title: 'Engagement', node, back: '#/kpis', live: false };
  }
  const href = n => '#/engagement?d=' + n;
  node.append(h('div', { class: 'segmented', role: 'group', 'aria-label': 'Period' },
    [7, 30, 90].map(n => h('button', { 'aria-pressed': String(n === days), onclick: () => { location.hash = href(n); } }, 'Last ' + n + ' days'))));
  const body = h('div', null, h('p', { class: 'note' }, 'Working out engagement…'));
  node.append(body);
  const pct = v => v === null || v === undefined ? '–' : Math.round(v * 100) + '%';
  const tile = (label, value, note, cls) => h('div', { class: 'total' + (cls ? ' ' + cls : '') },
    h('div', { class: 'total-label' }, label), h('div', { class: 'total-value' }, value), note ? h('div', { class: 'total-note' }, note) : null);
  const levelCls = l => l === 'Strong' ? 'pos' : l === 'At risk' ? 'neg' : 'mid';
  const ago = n => n === null || n === undefined ? 'never' : n === 0 ? 'today' : n === 1 ? '1 working day ago' : n + ' working days ago';
  const dayName = iso => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T00:00:00Z').getUTCDay()];

  function ring(score, level) {
    const v = score === null ? 0 : score, r = 26, c = 2 * Math.PI * r;
    const col = level === 'Strong' ? 'var(--green)' : level === 'At risk' ? 'var(--red)' : 'var(--amber)';
    return h('div', { class: 'eng-ring', html:
      '<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="var(--wash)" stroke-width="7"/>'
      + '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (c * v / 100).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 32 32)"/></svg>'
      + '<span>' + (score === null ? '–' : score) + '</span>' });
  }
  function strip(p) { // one square per working day
    return h('div', { class: 'eng-strip', style: 'grid-template-columns:repeat(' + Math.max(1, Math.min(p.days.length, 23)) + ',1fr)', role: 'img', 'aria-label': p.activeDays + ' active and ' + p.onTrackDays + ' on-track days out of ' + p.workDays },
      p.days.map(d => h('i', { class: (d.active ? 'on' : 'off') + (d.off ? ' late' : ''), title: dayName(d.date) + ' ' + fmtDate(d.date) + ': ' + (d.active ? (d.edits ? d.edits + ' change' + (d.edits === 1 ? '' : 's') : 'opened the app') : 'not in the app') + (d.off ? ' · ' + d.off + ' late action' + (d.off === 1 ? '' : 's') : '') })));
  }
  function weekly(p, max) {
    return h('div', { class: 'eng-weeks', 'aria-hidden': 'true' }, p.weekly.map(w => h('div', { class: 'eng-week', title: 'Week of ' + fmtDate(w.week) + ': ' + w.edits + ' changes' },
      h('span', { style: 'height:' + (max ? Math.max(w.edits ? 4 : 0, Math.round(w.edits / max * 100)) : 0) + '%' }))));
  }
  function card(p, max, d) {
    const sec = h('div', { class: 'section eng-card' });
    const trend = p.prevScore === null || p.score === null ? '' : p.score - p.prevScore;
    sec.append(h('div', { class: 'eng-head' }, ring(p.score, p.level),
      h('div', { class: 'eng-who' }, h('div', { class: 'title' }, p.name), h('div', { class: 'sub' }, [p.title, 'last active ' + ago(p.idleWorkdays)].filter(Boolean).join(' · ')),
        h('span', { class: 'badge eng-' + levelCls(p.level) }, p.level || '–'),
        trend !== '' ? h('span', { class: 'eng-trend ' + (trend > 0 ? 'up' : trend < 0 ? 'down' : '') }, (trend > 0 ? '▲ ' : trend < 0 ? '▼ ' : '= ') + Math.abs(trend) + ' vs previous ' + d.days + ' days') : null)));
    sec.append(h('div', { style: 'padding:10px 16px 0' }, strip(p),
      h('div', { class: 'eng-legend' }, h('span', null, h('i', { class: 'on' }), 'in the app'), h('span', null, h('i', { class: 'off' }), 'not in the app'), h('span', null, h('i', { class: 'on late' }), 'off track (late action)'))));
    sec.append(h('div', { class: 'totals' },
      tile('Active days', p.activeDays + ' / ' + p.workDays, pct(p.activeRate) + ' of working days', p.activeRate !== null && p.activeRate < 0.5 ? 'neg' : ''),
      tile('On-track days', p.onTrackDays + ' / ' + p.workDays, pct(p.onTrackRate) + ' with nothing late', p.onTrackRate !== null && p.onTrackRate < 0.8 ? 'neg' : ''),
      tile('Late now', String(p.lateNow), p.openActions + ' open action' + (p.openActions === 1 ? '' : 's') + (p.dueToday ? ' · ' + p.dueToday + ' due today' : ''), p.lateNow ? 'neg' : ''),
      tile('Changes', fmtNumber(p.edits), [p.areas.projects ? p.areas.projects + ' projects' : null, p.areas.items ? p.areas.items + ' items' : null, p.areas.actions ? p.areas.actions + ' actions' : null].filter(Boolean).join(' · ') || 'none'),
      tile('Actions added / done', p.created + ' / ' + p.closed, p.postponed ? p.postponed + ' due dates postponed' : 'no due date postponed'),
      tile('Project moves', String(p.moves), p.uploads ? p.uploads + ' files uploaded' : 'stage changes')));
    if (p.parts) sec.append(h('p', { class: 'note', style: 'padding:6px 16px 0;margin:0' }, 'Score ' + p.score + ' = use ' + p.parts.use + '/50 + on-track ' + p.parts.track + '/35 + late now ' + p.parts.late + '/15'));
    sec.append(h('div', { style: 'padding:8px 16px 0' }, h('div', { class: 'note', style: 'padding:0 0 4px' }, 'Changes per week (last 8 weeks)'), weekly(p, max)));
    if (p.lateNow) sec.append(h('div', { style: 'padding:8px 16px 0' }, h('a', { class: 'btn small', href: '#/actions' }, 'Open actions')));
    return sec;
  }
  function draw(d) {
    body.innerHTML = '';
    const t = d.team;
    body.append(h('div', { class: 'section' }, sectionHead('Team · ' + fmtDate(d.from) + ' – ' + fmtDate(d.to)),
      h('div', { class: 'totals' },
        tile('Team score', t.score === null ? '–' : t.score + ' / 100', 'average of ' + t.people + ' people', t.score !== null && t.score < 60 ? 'neg' : t.score >= 80 ? 'pos' : ''),
        tile('In the app today', t.activeToday + ' / ' + t.people, d.workDays.length + ' working days in the period'),
        tile('Changes', fmtNumber(t.edits), 'sent from phones in the period'),
        tile('Late actions now', String(t.lateNow), t.lateNow ? 'every one makes tomorrow off track' : 'nothing late', t.lateNow ? 'neg' : 'pos'))));
    if (d.alerts.length) body.append(h('div', { class: 'section' }, sectionHead('Needs attention', d.alerts.length),
      h('div', { class: 'list' }, d.alerts.map(a => h('div', { class: 'row' }, h('div', { class: 'main' }, h('div', { class: 'title eng-alert ' + a.level }, a.text)))))));
    // ranking
    body.append(h('div', { class: 'section' }, sectionHead('Ranking'), h('div', { class: 'list' }, d.people.map(p => h('div', { class: 'row' },
      h('div', { class: 'main' }, h('div', { class: 'title' }, p.name), h('div', { class: 'sub' }, pct(p.activeRate) + ' active · ' + pct(p.onTrackRate) + ' on track · ' + p.lateNow + ' late')),
      h('div', { class: 'meta' }, h('span', { class: 'badge eng-' + levelCls(p.level) }, (p.score === null ? '–' : p.score) + ' · ' + (p.level || '–'))))))));
    const max = Math.max(1, ...d.people.map(p => Math.max(...p.weekly.map(w => w.edits))));
    d.people.forEach(p => body.append(card(p, max, d)));
    body.append(h('p', { class: 'note' }, 'Active day = a working day (Sun–Thu, not a holiday) on which the person opened the app or sent a change. '
      + (d.activitySince ? 'Opening the app is recorded since ' + fmtDate(d.activitySince) + '; before that only changes and the last sign-in use count. ' : 'Opening the app is recorded from today; until now only changes and the last sign-in use count. ')
      + 'On-track day = the KPIs rule: none of their actions shows Late that day. Score = 50 × active-day rate + 35 × on-track rate + 15 × late-now health (−3 points for each late action); the action part counts in full only for someone active at least every other working day. ≥ 80 Strong, 60–79 Steady, under 60 At risk. Worked out at ' + d.updatedAt + '.'));
  }
  function fail(e) {
    body.innerHTML = '';
    const offline = e && (e.code === 'NETWORK' || (typeof navigator !== 'undefined' && navigator.onLine === false));
    body.append(h('div', { class: 'banner ' + (offline ? 'warn' : 'error') }, offline ? 'Engagement needs an internet connection the first time. After that the last figures stay on this phone.' : (e && e.message) || 'Could not work out engagement.'),
      h('div', { class: 'actions-bar' }, h('button', { class: 'btn primary', onclick: () => load(true) }, iconEl('refresh'), 'Try again')));
  }
  function load(force) {
    const who = model.user && model.user.email;
    const c = (model.engagement || {})[days];
    const own = c && c.who === who ? c : null;
    if (own) {
      draw(own.data);
      if (!force && Date.now() - own.at < ENG_FRESH_MS) return;
      body.append(h('p', { class: 'note updating' }, 'Updating…'));
    }
    call('engagement', { days }, model.token).then(d => {
      model.engagement = Object.assign({}, model.engagement, { [days]: { at: Date.now(), data: d, who } });
      store.set('engagement', model.engagement).catch(() => {});
      if (node.isConnected || !own) draw(d);
    }, e => { if (own) { const u = body.querySelector('.updating'); if (u) u.remove(); } else fail(e); });
  }
  load();
  return { title: 'Engagement', node, back: '#/kpis', live: false };
}
