/* "Email Quotation" (Omar, 2 Dec 2026).
 * In Pricing: choose Tasmim / Generix / Evexia (suggested from the items), check the
 * customer's email, and the server numbers the quotation (#XX-YYMMDD-##), makes the
 * PDF, adds it to the project and puts a ready draft in the user's Outlook Drafts
 * (To the customer, CC Omar and Farida). The user reviews it in Outlook and presses Send.
 * The first time, the user connects their @bgs.llc Outlook: the app goes to the
 * Microsoft sign-in page and comes back here with ?code=...&state=... */
import { h, iconEl, toast, confirmDialog, infoDialog, fmtMoney } from './ui.js';
import { model, syncNow, pendingCount, uuid } from './sync.js';
import { findRecord } from './fields.js';
import { call } from './api.js';

const B = window.BGS;
const PENDING = 'bgs.quotePending';

export function quoteButton(p, items) {
  return h('button', { class: 'btn email-quote', onclick: () => openQuoteDialog(p, items) }, iconEl('send'), 'Email Quotation');
}

async function openQuoteDialog(p, items) {
  const problems = B.quoteProblems(p, items);
  if (problems.length) { infoDialog('Not ready for a quotation', h('ul', null, problems.map(t => h('li', null, t)))); return; }
  if (navigator.onLine === false) { toast('No internet connection. A quotation needs the server.'); return; }
  if (pendingCount()) {
    toast('Sending your changes first…');
    await syncNow();
    if (pendingCount()) { toast('Some changes are not sent yet. Open More, then Sync, and try again.'); return; }
  }
  const suggested = B.suggestQuoteUnit(items);
  const customer = p.Customer ? findRecord('Customers', p.Customer) : null;
  const lines = B.quoteLines(items), totals = B.quoteTotals(lines);
  const today = new Date(), iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const numbers = model.view.Projects.map(x => x.Quotation_No);
  const preview = h('div', { class: 'hint quote-preview' });
  const choices = h('div', { class: 'restore-choices', role: 'radiogroup', 'aria-label': 'Quotation from' },
    B.QUOTE_UNITS.map(u => h('label', { class: 'restore-choice' },
      h('input', { type: 'radio', name: 'quote-unit', value: u.code, checked: u.code === suggested ? true : null, onchange: showNumber }),
      h('span', null, u.name + ' (' + u.code + ')', u.code === suggested ? h('span', { class: 'hint' }, ' suggested from the items') : null))));
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'off', value: (customer && customer.Email) || '', 'aria-label': 'Customer email', placeholder: 'name@company.com' });
  const err = h('div', { class: 'error-text', hidden: true });
  const save = h('input', { type: 'checkbox', checked: true });
  // Omar, 2 Dec 2026: optional payment terms (from the company) and up to 2 extra terms
  const company = p.Company ? findRecord('Lists', p.Company) : null;
  const payment = h('input', { class: 'input', type: 'text', value: B.companyPaymentTerms(company), 'aria-label': 'Payment terms', placeholder: 'e.g. 60 days from invoice date' });
  const extra1 = h('input', { class: 'input', type: 'text', 'aria-label': 'Extra term 1', placeholder: 'Optional' });
  const extra2 = h('input', { class: 'input', type: 'text', 'aria-label': 'Extra term 2', placeholder: 'Optional' });
  function unit() { const c = choices.querySelector('input[name="quote-unit"]:checked'); return c ? c.value : suggested; }
  function showNumber() { preview.textContent = 'Number: ' + B.nextQuotationNo(unit(), iso, numbers) + ' (final number given by the server)  ·  Total incl. 14% VAT: ' + fmtMoney(totals.total); }
  showNumber();
  const extra = h('div', null,
    h('div', { class: 'lbl' }, 'Quotation from'), choices, preview,
    h('div', { class: 'form', style: 'padding:0;margin-top:10px' },
      h('label', { class: 'lbl' }, 'To (' + (p.Customer || 'customer') + ')', h('span', { class: 'req' }, ' *')), email, err,
      customer ? h('label', { class: 'check-line', style: 'display:flex;gap:8px;align-items:center;margin-top:6px' }, save, 'Save as ' + p.Customer + '\'s email') : null,
      h('label', { class: 'lbl', style: 'margin-top:10px' }, 'Payment terms (optional)'), payment,
      h('label', { class: 'lbl', style: 'margin-top:10px' }, 'Extra term 1 (optional)'), extra1,
      h('label', { class: 'lbl', style: 'margin-top:10px' }, 'Extra term 2 (optional)'), extra2),
    h('p', { class: 'hint' }, 'A draft opens in your Outlook with the PDF attached, copying Omar and Farida. Nothing is sent until you press Send there.'));
  let ok = false;
  while (!ok) {
    if (!await confirmDialog({ title: 'Email Quotation', message: 'Check the unit and the customer\'s email, then create the Outlook draft.', extra, confirmText: 'Create draft' })) return;
    ok = B.validEmail(email.value);
    err.hidden = ok; err.textContent = ok ? '' : 'Enter the customer\'s email address.';
  }
  await runQuotation({ key: p['P#'], unit: unit(), to: email.value.trim(), saveEmail: !!(customer && save.checked),
    paymentTerms: payment.value.trim(), extraTerms: [extra1.value.trim(), extra2.value.trim()].filter(Boolean), requestId: uuid() });
}

export async function runQuotation(req) {
  toast('Making the quotation…', { ms: 15000 });
  let r;
  try {
    r = await call('quotation', req, model.token);
  } catch (e) {
    toast('Quotation not made.', { error: true });
    infoDialog('Quotation not made', h('p', null, e.message));
    return;
  }
  toast(r.needsOutlook ? 'Outlook is not connected yet.' : 'Quotation ' + r.number + ' made.');
  if (r.needsOutlook) {
    const go = await confirmDialog({ title: 'Connect your Outlook (one time)', message: 'Sign in with your @bgs.llc Microsoft account so the app can put quotation drafts in your Outlook. You come back here and the quotation is made straight away.', confirmText: 'Connect Outlook' });
    if (!go) return;
    try { sessionStorage.setItem(PENDING, JSON.stringify(req)); localStorage.setItem(PENDING, JSON.stringify(req)); } catch (e) { /* the user presses the button again */ }
    location.href = r.authUrl;
    return;
  }
  syncNow();
  const body = h('div', null,
    h('p', null, h('strong', null, r.number), ' saved on the project (Quotation Number and Quotation file). Total incl. VAT: ' + fmtMoney(r.total) + '.'),
    r.draft
      ? h('p', null, 'The draft is in your Outlook Drafts (from ' + r.draft.from + (r.draft.cc.length ? ', CC ' + r.draft.cc.join(', ') : '') + '). Check it and press Send.')
      : h('p', { class: 'error-text' }, r.draftError || 'The Outlook draft was not made.'),
    r.draft && r.draft.webLink ? h('a', { class: 'btn primary', href: r.draft.webLink, target: '_blank', rel: 'noopener' }, 'Open the draft in Outlook') : null);
  infoDialog(r.duplicate ? 'Quotation already made' : 'Quotation ready', body);
}

/* Back from the Microsoft sign-in page: finish connecting, then make the waiting quotation. */
export async function handleOutlookReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return;
  const code = q.get('code'), state = q.get('state'), error = q.get('error_description') || q.get('error');
  history.replaceState(null, '', location.pathname + location.hash);
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(PENDING) || localStorage.getItem(PENDING) || 'null'); sessionStorage.removeItem(PENDING); localStorage.removeItem(PENDING); } catch (e) { /* none */ }
  if (error) { infoDialog('Outlook not connected', h('p', null, 'Microsoft said: ' + error)); return; }
  if (!model.token) return;
  try {
    const r = await call('outlookConnect', { code, state }, model.token);
    toast('Outlook connected (' + r.mailbox + ').');
  } catch (e) {
    infoDialog('Outlook not connected', h('p', null, e.message));
    return;
  }
  if (pending) {
    if (pending.key) location.hash = '#/p/' + encodeURIComponent(pending.key);
    await runQuotation(pending);
  }
}
