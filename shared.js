/* =====================================================================
 * BGS Operations — SHARED BUSINESS RULES
 *
 * This ONE file is used in two places and must stay identical:
 *   1. app/js/shared.js      (the web app, to show/hide buttons and fields)
 *   2. backend/Shared.gs     (the Google Apps Script API, to enforce them)
 * The test "npm test" fails if the two copies differ.
 * To change a rule: edit app/js/shared.js, then run tools/copy-shared
 * (or paste the same text into backend/Shared.gs).
 *
 * Every rule below is copied from the AppSheet documentation
 * ("Application Documentation 003"). Lines marked DECISION record a
 * change Omar approved on 5 Oct 2026.
 * ===================================================================== */

var BGS = (function () {
  'use strict';

  var VERSION = '1.0.0';

  /* ---------- Project stages (SOURCE: Projects.Stage enum) ---------- */
  var S1 = '1- Approaching', S2 = '2- Pricing', S3 = '3- Waiting for Approval',
      S4 = '4- Executing', S5 = '5- Waiting for Payment', S6 = '6- Done', S7 = '7- Rejected';
  var STAGES = [S1, S2, S3, S4, S5, S6, S7];

  /* ---------- Departments and roles (SOURCE: Users sheet) ---------- */
  var DEPT = { MGMT: 'Management', OPS: 'Operations', BD: 'Business Development', IT: 'IT' };
  var ROLE = { ADMIN: 'Admin', CS: 'Customer Satisfaction', CSS: 'Customer Satisfaction Specialist' };

  /* ---------- Tables and columns (SOURCE: AppSheet schemas) ----------
   * type: text | longtext | number | price | decimal | date | datetime |
   *       bool | enum | ref | email | file | image
   * auto: the API fills it in; the user never types it.            */
  var SCHEMA = {
    'Projects': {
      sheet: 'Projects', key: 'P#', keyType: 'number', label: 'BD Project Name', canDelete: false,
      columns: [
        { name: 'P#', type: 'number', label: 'P#', auto: true },
        { name: 'Project Name', type: 'text' },
        { name: 'BD Project Name', type: 'text', auto: true },
        { name: 'Company', type: 'ref', ref: 'Lists' },
        { name: 'Customer', type: 'ref', ref: 'Customers' },
        { name: 'Stage', type: 'enum', values: STAGES, auto: true },
        { name: 'Execution_Started_At', type: 'date', label: 'Execution Started At', auto: true },
        { name: 'Criticality', type: 'text' },
        { name: 'Contract#', type: 'text', label: 'Contract #' },
        // Omar, 6 Dec 2026: Quotation Number and Quotation file keep only the latest version;
        // older quotation PDFs stay in the project's Drive folder
        { name: 'Quotation_No', type: 'text', label: 'Quotation Number', latestOnly: true },
        { name: 'PO_No', type: 'text', label: 'PO Number' },
        { name: 'Invoice#', type: 'text', label: 'Invoice Number' },
        { name: 'Expected Cash In', type: 'date' },
        { name: 'Documentation_Verified', type: 'bool', label: 'Documentation Verified' },
        { name: 'Satisfaction_Completed', type: 'text', label: 'Satisfaction Completed' },
        { name: 'Created_By', type: 'email', label: 'Created By', auto: true },
        { name: 'Rejection Reason', type: 'text' },
        { name: 'Quotation', type: 'file', latestOnly: true },
        { name: 'PO', type: 'file' },
        { name: 'Invoice', type: 'file' },
        // Omar, 14 Oct 2026: a SUMIF of the project's items, or a number typed by hand
        { name: 'Total_Cost', type: 'price', label: 'Total Cost', optional: true },
        { name: 'Total_Price', type: 'price', label: 'Total Price', optional: true },
        // Omar, 6 Nov 2026: who looks after the project (the creator unless changed)
        { name: 'Project Owner', type: 'ref', ref: 'Users', optional: true },
        // R013 (Omar, 1 Dec 2026, APR-001): data for the 2027 KPIs and monthly bonus, filled in
        // by the server at the stage moves, never typed. Committed Due Date = the latest item
        // promised date (execution date + lead time), set when the project starts executing.
        { name: 'Committed_Due_Date', type: 'date', label: 'Committed Due Date', auto: true, optional: true },
        { name: 'Quoted_Cost', type: 'price', label: 'Quoted Cost (frozen at approval)', auto: true, optional: true },
        { name: 'Quoted_Price', type: 'price', label: 'Quoted Price (frozen at approval)', auto: true, optional: true },
        { name: 'Quoted_Margin', type: 'decimal', label: 'Quoted Margin %', auto: true, optional: true },
        { name: 'WfP_Date', type: 'date', label: 'Delivered (Waiting for Payment) on', auto: true, optional: true }
      ]
    },
    'Items': {
      sheet: 'Items', key: 'Item_ID', keyType: 'text', label: 'Item_Name', parent: { table: 'Projects', column: 'Project_ID' },
      columns: [
        { name: 'Project_ID', type: 'ref', ref: 'Projects', label: 'Project #', auto: true },
        { name: 'BD Project Name', type: 'text', auto: true },
        { name: 'Item_ID', type: 'text', label: 'Item #', auto: true },
        { name: 'Item_Name', type: 'text', label: 'Item Description' },
        { name: 'Item_Type', type: 'ref', ref: 'Item Type', label: 'Item Category' },
        { name: 'Specification', type: 'longtext' }, // Omar, 6 Dec 2026: several lines allowed
        { name: 'Qty', type: 'number' },
        { name: 'Lead_Time_Days', type: 'number', label: 'Lead Time in Days' },
        { name: 'Estimated_Cost', type: 'price', label: 'Estimated Cost (per unit)' }, // Omar, 15 Oct 2026: per unit, not the line total
        { name: 'Selling_Price', type: 'price', label: 'Selling Price (per unit)' },
        { name: 'Delivered', type: 'bool' },
        { name: 'Delivery_Date', type: 'date', label: 'Promised Date' },
        { name: 'Execution_Photos', type: 'image', label: 'Execution Photo' }
      ]
    },
    'Users': {
      sheet: 'Users', key: 'Name', keyType: 'text', label: 'Name',
      columns: [
        { name: 'Email', type: 'email' },
        { name: 'Name', type: 'text' },
        { name: 'Role', type: 'text' },
        { name: 'Active', type: 'bool' },
        { name: 'Departement', type: 'text', label: 'Department' },
        // DECISION (Omar, 14 Oct 2026): access is given per app function, ticked here
        { name: 'All Projects', type: 'bool', optional: true },
        { name: 'Satisfaction Menu', type: 'bool', optional: true },
        { name: 'See Contract', type: 'bool', optional: true },
        { name: 'See Finance', type: 'bool', optional: true },
        { name: 'Verify Docs', type: 'bool', optional: true },
        { name: 'Manage Users', type: 'bool', optional: true },
        { name: 'Move to Pricing', type: 'bool', optional: true },
        { name: 'Move to Approval', type: 'bool', optional: true },
        { name: 'Move to Executing', type: 'bool', optional: true },
        { name: 'Move to Payment', type: 'bool', optional: true },
        { name: 'Move to Done', type: 'bool', optional: true },
        // Omar, 24 Nov 2026: Taxes dashboard (legal ETA figures) – only people ticked here
        { name: 'Taxes Dashboard', type: 'bool', optional: true },
        // KPIs tab (Omar, 30 Nov 2026): a manager sees the KPIs of the people who report to them
        { name: 'Reports To', type: 'ref', ref: 'Users', optional: true },
        // Omar, 26 Nov 2026: who may bring a rejected project back
        { name: 'Restore Rejected', type: 'bool', optional: true },
        // Omar, 2 Dec 2026: the contact line at the bottom of a quotation ("Omar Barghash: 0122...")
        { name: 'Full Name', type: 'text', optional: true },
        { name: 'Phone', type: 'text', optional: true },
        // Omar, 2 Dec 2026: the title under the name in email signatures
        { name: 'Job Title', type: 'text', optional: true }
      ]
    },
    // Omar, 29 Nov 2026: every change of an action's Due Date, with the reason given
    'Due_Date_Changes': {
      sheet: 'Due_Date_Changes', key: 'Change_ID', keyType: 'text', label: 'Change_ID', parent: { table: 'Action Tracker', column: 'Action #' },
      optionalSheet: true, // created by the server on the first change
      columns: [
        { name: 'Change_ID', type: 'text', label: 'Change ID', auto: true },
        { name: 'Action #', type: 'ref', ref: 'Action Tracker', label: 'Action #', auto: true },
        { name: 'Project #', type: 'text', label: 'Project #', auto: true },
        { name: 'Old_Due_Date', type: 'date', label: 'Old due date', auto: true },
        { name: 'New_Due_Date', type: 'date', label: 'New due date', auto: true },
        { name: 'Justification', type: 'longtext', label: 'Reason', auto: true },
        { name: 'Changed_By', type: 'text', label: 'Changed by', auto: true },
        { name: 'Changed_At', type: 'datetime', label: 'Changed at', auto: true }
      ]
    },
    // R018 (Omar, 13 Dec 2026, APR-002): every "Mark as complete" of an action, and the
    // assigner's check of it. An action someone else gave you waits for that person to verify;
    // your own actions close at once. Written only by the server; the tab is created on first use.
    'Action_Verifications': {
      sheet: 'Action_Verifications', key: 'Verification_ID', keyType: 'text', label: 'Verification_ID', parent: { table: 'Action Tracker', column: 'Action #' },
      optionalSheet: true,
      columns: [
        { name: 'Verification_ID', type: 'text', label: 'Verification ID', auto: true },
        { name: 'Action #', type: 'ref', ref: 'Action Tracker', label: 'Action #', auto: true },
        { name: 'Project #', type: 'text', label: 'Project #', auto: true },
        { name: 'Action', type: 'text', auto: true },
        { name: 'Owner', type: 'text', auto: true },
        { name: 'Verifier', type: 'text', label: 'To be verified by', auto: true },
        { name: 'Completed_At', type: 'datetime', label: 'Marked complete at', auto: true },
        { name: 'Result', type: 'text', auto: true },
        { name: 'Reason', type: 'longtext', label: 'Reason (not verified)', auto: true },
        { name: 'Decided_By', type: 'text', label: 'Checked by', auto: true },
        { name: 'Decided_At', type: 'datetime', label: 'Checked at', auto: true }
      ]
    },
    // Omar, 13 Dec 2026: a deleted action is kept here, so deleting a late action never makes
    // the days it was late clean again. Written only by the server; created on first use.
    'Deleted_Actions': {
      sheet: 'Deleted_Actions', key: 'Deletion_ID', keyType: 'text', label: 'Deletion_ID',
      optionalSheet: true,
      columns: [
        { name: 'Deletion_ID', type: 'text', label: 'Deletion ID', auto: true },
        { name: 'Action #', type: 'text', label: 'Action #', auto: true },
        { name: 'Project #', type: 'text', label: 'Project #', auto: true },
        { name: 'Action', type: 'text', auto: true },
        { name: 'Owner', type: 'text', auto: true },
        { name: 'Created at', type: 'date', auto: true },
        { name: 'Due Date', type: 'date', auto: true },
        { name: 'Status', type: 'text', auto: true },
        { name: 'Created By', type: 'text', auto: true },
        { name: 'Deleted_By', type: 'text', label: 'Deleted by', auto: true },
        { name: 'Deleted_At', type: 'datetime', label: 'Deleted at', auto: true }
      ]
    },
    // Omar, 6 Nov 2026: notes written inside a project, shown at the bottom of it
    'Project_Notes': {
      sheet: 'Project_Notes', key: 'Note_ID', keyType: 'text', label: 'Note_ID', parent: { table: 'Projects', column: 'Project_ID' },
      optionalSheet: true, // the app keeps working (without notes) until the tab exists
      columns: [
        { name: 'Note_ID', type: 'text', label: 'Note ID', auto: true },
        { name: 'Project_ID', type: 'ref', ref: 'Projects', label: 'Project #' },
        { name: 'Note', type: 'longtext' },
        { name: 'Created_By', type: 'text', label: 'Written by', auto: true },
        { name: 'Created_At', type: 'datetime', label: 'Written at', auto: true }
      ]
    },
    'Stage_History': {
      sheet: 'Stage_History', key: 'History_ID', keyType: 'text', label: 'History_ID', parent: { table: 'Projects', column: 'Project_ID' },
      columns: [
        { name: 'History_ID', type: 'text', label: 'History ID', auto: true },
        { name: 'Project_ID', type: 'ref', ref: 'Projects', label: 'Project #' },
        { name: 'From_Stage', type: 'text', label: 'From Stage' },
        { name: 'To_Stage', type: 'text', label: 'To Stage' },
        { name: 'Changed_By', type: 'text', label: 'Changed By', auto: true },
        { name: 'Changed_At', type: 'datetime', label: 'Changed At', auto: true },
        { name: 'Comment', type: 'longtext' },
        // R013: who owned the project when it moved (the bonus follows the owner at the move)
        { name: 'Owner_At_Move', type: 'text', label: 'Project owner at the move', auto: true, optional: true }
      ]
    },
    // R013 (Omar, 1 Dec 2026): every change of Project Owner is kept (old, new, by, when).
    // Written only by the server; the tab is created on the first change.
    'Owner_Changes': {
      sheet: 'Owner_Changes', key: 'Change_ID', keyType: 'text', label: 'Change_ID', parent: { table: 'Projects', column: 'Project_ID' },
      optionalSheet: true,
      columns: [
        { name: 'Change_ID', type: 'text', label: 'Change ID', auto: true },
        { name: 'Project_ID', type: 'ref', ref: 'Projects', label: 'Project #', auto: true },
        { name: 'Old_Owner', type: 'text', label: 'Old owner', auto: true },
        { name: 'New_Owner', type: 'text', label: 'New owner', auto: true },
        { name: 'Changed_By', type: 'text', label: 'Changed by', auto: true },
        { name: 'Changed_At', type: 'datetime', label: 'Changed at', auto: true }
      ]
    },
    'Quality_Checks': {
      sheet: 'Quality_Checks', key: 'Check_ID', keyType: 'text', label: 'Check_ID',
      columns: [
        { name: 'Check_ID', type: 'text', label: 'Check ID', auto: true },
        { name: 'Item_ID', type: 'text', label: 'Item #' },
        { name: 'Check', type: 'text' },
        { name: 'Result', type: 'text' },
        { name: 'Comment', type: 'longtext' },
        { name: 'Checked_By', type: 'text', label: 'Checked By' },
        { name: 'Checked_At', type: 'text', label: 'Checked At' }
      ]
    },
    'Customer_Satisfaction': {
      sheet: 'Customer_Satisfaction', key: 'Satisfaction_ID', keyType: 'text', label: 'Satisfaction_ID', parent: { table: 'Projects', column: 'Project_ID' },
      columns: [
        { name: 'Satisfaction_ID', type: 'text', label: 'Satisfaction ID', auto: true },
        { name: 'Project_ID', type: 'ref', ref: 'Projects', label: 'Project #' },
        { name: 'Overall_Rating', type: 'text', label: 'Overall Rating', rating: true },
        { name: 'Delivery_Rating', type: 'text', label: 'Delivery Rating', rating: true },
        { name: 'Quality_Rating', type: 'text', label: 'Quality Rating', rating: true },
        { name: 'Communication_Rating', type: 'text', label: 'Communication Rating', rating: true },
        { name: 'Comments', type: 'longtext' },
        { name: 'Submitted_By', type: 'email', label: 'Submitted By', auto: true },
        { name: 'Submitted_At', type: 'datetime', label: 'Submitted At', auto: true }
      ]
    },
    'Lists': {
      // Omar, 2 Dec 2026: the tab is renamed "Companies"; "Lists" is still read until then
      sheet: 'Companies', oldSheet: 'Lists', key: 'Company', keyType: 'text', label: 'Company',
      columns: [
        { name: 'Company', type: 'text' },
        { name: 'Company Code', type: 'text' },
        // Omar, 2 Dec 2026: payment terms belong to the company (days), not to each customer
        { name: 'Payment Terms', type: 'number', label: 'Payment Terms (days)', optional: true },
        // Omar, 2 Dec 2026: shown on quotations
        { name: 'BGS Vendor Code', type: 'text', optional: true },
        { name: 'Payment Terms in Letters', type: 'text', label: 'Payment Terms (words)', optional: true },
        { name: 'Item_Type', type: 'text', label: 'Item Type', optional: true }
      ]
    },
    'Customers': {
      sheet: 'Customers', key: 'Customer', keyType: 'text', label: 'Customer',
      columns: [
        { name: 'Customer', type: 'text' },
        { name: 'Company', type: 'ref', ref: 'Lists' },
        { name: 'Active', type: 'bool' },
        // Omar, 2 Dec 2026: where "Email Quotation" sends the quotation
        { name: 'Email', type: 'email', optional: true }
      ]
    },
    'Action Tracker': {
      sheet: 'Action Tracker', key: 'Action #', keyType: 'number', label: 'Action', parent: { table: 'Projects', column: 'Project #' },
      columns: [
        { name: 'Action #', type: 'number', auto: true },
        // DECISION (5 Oct 2026, Omar): the project can be chosen when creating an
        // action (AppSheet: read-only, set only from the project screen).
        { name: 'Project #', type: 'ref', ref: 'Projects', label: 'Project' },
        { name: 'BD Project Name', type: 'text', auto: true },
        { name: 'Criticality', type: 'text', auto: true },
        { name: 'Action', type: 'text' },
        // SOURCE: Owner is editable, starting as the signed-in user's name.
        { name: 'Owner', type: 'ref', ref: 'Users' },
        { name: 'Created at', type: 'date' },
        { name: 'Due Date', type: 'date' },
        { name: 'Status', type: 'text', auto: true },
        { name: 'Estimated Time', type: 'decimal', label: 'Estimated Time (hours)' },
        { name: 'Location', type: 'ref', ref: 'Locations' },
        // Omar, 20 Oct 2026: who added the action (filled in by the API, never typed)
        { name: 'Created By', type: 'text', auto: true, optional: true }
      ]
    },
    'Locations': {
      sheet: 'Locations', key: 'Location', keyType: 'text', label: 'Location',
      columns: [{ name: 'Location', type: 'text' }]
    },
    'Item Type': {
      sheet: 'Item Type', key: 'Item_Type', keyType: 'text', label: 'Item_Type',
      columns: [{ name: 'Item_Type', type: 'text', label: 'Item Category' }]
    }
  };

  /* ---------- small helpers ---------- */
  function norm(v) { return v === null || v === undefined ? '' : String(v).trim(); }
  function same(a, b) { return norm(a).toLowerCase() === norm(b).toLowerCase(); }
  function isBlank(v) { return norm(v) === ''; }
  function inList(v, list) { for (var i = 0; i < list.length; i++) { if (same(v, list[i])) return true; } return false; }
  function isTrue(v) { return v === true || inList(v, ['TRUE', 'Yes', 'Y']); }
  function column(table, name) {
    var cols = SCHEMA[table].columns;
    for (var i = 0; i < cols.length; i++) { if (cols[i].name === name) return cols[i]; }
    return null;
  }
  function labelOf(table, name) { var c = column(table, name); return (c && c.label) || name; }
  function stageIndex(stage) { for (var i = 0; i < STAGES.length; i++) { if (same(stage, STAGES[i])) return i + 1; } return 0; }
  function stageIn(stage, list) { return inList(stage, list); }

  /* ---------- who may do what ---------- */
  function deptIn(user, list) { return !!user && inList(user.dept, list); }
  function roleIn(user, list) { return !!user && inList(user.role, list); }

  /* ---------- access by app function (Farida & Omar, 14 Oct 2026) ----------
   * DECISION: each person's access is ticked per function in the Users sheet
   * (one tick column per function below), instead of being worked out from
   * their Role / Department. A blank cell means no.
   * "legacy" is the old Role / Department rule. It is used only while a
   * column does not exist yet in the Users sheet (and it was used once to
   * pre-tick the columns, so nobody's access changed on the day of the switch). */
  var ACCESS = [
    // SOURCE: "Projects" view Show_If; DECISION (F1): Done projects for Department = Management
    { key: 'allProjects', column: 'All Projects', label: 'All Projects menu (incl. Done projects)', legacy: function (u) { return deptIn(u, [DEPT.MGMT]); } },
    // SOURCE: "Customer Satisfaction" view Show_If; DECISION (F2): also the Specialist
    { key: 'satisfactionMenu', column: 'Satisfaction Menu', label: 'Customer Satisfaction menu', legacy: function (u) { return roleIn(u, [ROLE.CS, ROLE.CSS]); } },
    // SOURCE: Contract# Show_If
    { key: 'seeContract', column: 'See Contract', label: 'See Contract #', legacy: function (u) { return deptIn(u, [DEPT.IT, DEPT.MGMT]); } },
    // SOURCE: Invoice#, Invoice, Expected Cash In, Documentation_Verified, Satisfaction_Completed Show_If
    { key: 'seeFinance', column: 'See Finance', label: 'See invoices and cash-in', legacy: function (u) { return deptIn(u, [DEPT.BD, DEPT.MGMT]); } },
    // SOURCE: Documentation_Verified Editable_If
    { key: 'verifyDocs', column: 'Verify Docs', label: 'Verify documentation', legacy: function (u) { return roleIn(u, [ROLE.ADMIN, ROLE.CSS]); } },
    // NEW (security): only these people may change the Users sheet from the app
    { key: 'manageUsers', column: 'Manage Users', label: 'Manage users', legacy: function (u) { return deptIn(u, [DEPT.MGMT]); } },
    // SOURCE: stage actions (Operations / Management; Done: Business Development / Management)
    { key: 'moveToPricing', column: 'Move to Pricing', label: 'Move projects to Pricing', legacy: function (u) { return deptIn(u, [DEPT.OPS, DEPT.MGMT]); } },
    { key: 'moveToApproval', column: 'Move to Approval', label: 'Move projects to Waiting for Approval', legacy: function (u) { return deptIn(u, [DEPT.OPS, DEPT.MGMT]); } },
    { key: 'moveToExecuting', column: 'Move to Executing', label: 'Move projects to Executing', legacy: function (u) { return deptIn(u, [DEPT.OPS, DEPT.MGMT]); } },
    { key: 'moveToPayment', column: 'Move to Payment', label: 'Move projects to Waiting for Payment', legacy: function (u) { return deptIn(u, [DEPT.OPS, DEPT.MGMT]); } },
    { key: 'moveToDone', column: 'Move to Done', label: 'Move projects to Done', legacy: function (u) { return deptIn(u, [DEPT.BD, DEPT.MGMT]); } },
    // Omar, 24 Nov 2026: Taxes tab (this month's profit from ETA invoices, tax gap). Nobody sees it unless ticked.
    { key: 'taxesDashboard', column: 'Taxes Dashboard', label: 'Taxes dashboard', legacy: function () { return false; } },
    // Omar, 26 Nov 2026: "Bring back" on rejected projects. Pre-ticked for Management (Omar, Farida).
    { key: 'restoreRejected', column: 'Restore Rejected', label: 'Bring back rejected projects', legacy: function (u) { return deptIn(u, [DEPT.MGMT]); } }
  ];
  function accessDef(key) { for (var i = 0; i < ACCESS.length; i++) { if (ACCESS[i].key === key) return ACCESS[i]; } return null; }
  /* user.access = { key: true/false } for every tick column present in the Users sheet */
  function can(user, key) {
    if (!user) return false;
    var a = accessDef(key);
    if (!a) return false;
    if (user.access && Object.prototype.hasOwnProperty.call(user.access, key)) return !!user.access[key];
    return a.legacy(user);
  }
  /* The ticks of one Users row (only columns that exist in the sheet). */
  function accessFromRow(row) {
    var out = {};
    ACCESS.forEach(function (a) { if (row && Object.prototype.hasOwnProperty.call(row, a.column)) out[a.key] = isTrue(row[a.column]); });
    return out;
  }

  var PERM = {
    seeDoneProjects: function (u) { return can(u, 'allProjects'); },
    seeAllProjectsMenu: function (u) { return can(u, 'allProjects'); },
    seeSatisfactionMenu: function (u) { return can(u, 'satisfactionMenu'); },
    seeContract: function (u) { return can(u, 'seeContract'); },
    seeFinance: function (u) { return can(u, 'seeFinance'); },
    verifyDocs: function (u) { return can(u, 'verifyDocs'); },
    manageUsers: function (u) { return can(u, 'manageUsers'); },
    seeTaxes: function (u) { return can(u, 'taxesDashboard'); }
  };

  /* Columns the API never sends to a user who may not see them. */
  function hiddenColumnsFor(table, user) {
    var out = [];
    if (table === 'Projects') {
      if (!PERM.seeContract(user)) out.push('Contract#');
      if (!PERM.seeFinance(user)) out.push('Invoice#', 'Invoice', 'Expected Cash In', 'Documentation_Verified', 'Satisfaction_Completed');
    }
    return out;
  }

  /* SOURCE: Projects security filter, with DECISION F1. */
  function canSeeProject(project, user) {
    return PERM.seeDoneProjects(user) || !same(project.Stage, S6);
  }

  /* ---------- field rules: visible / editable / required ----------
   * row      = the record (for a new record: its starting values)
   * user     = {email, name, role, dept}
   * ctx      = { parent: parent project row (Items), isNew: bool }
   * returns {visible, editable, required}                           */
  function fieldRule(table, col, row, user, ctx) {
    ctx = ctx || {};
    row = row || {};
    var r = { visible: true, editable: true, required: false };
    var def = column(table, col);
    if (def && def.auto) r.editable = false;
    var st = row.Stage;
    // Omar, 14 Oct 2026: a stage's details stay on view in the later stages
    // (quotation in Executing, PO in Waiting for Payment, ...). They can be
    // changed only in their own stage. In Rejected they show when filled in.
    function fromStage(stage) {
      var i = stageIndex(st), n = stageIndex(stage);
      return (i >= n && i <= stageIndex(S6)) || (same(st, S7) && !isBlank(row[col]));
    }

    if (table === 'Projects') {
      switch (col) {
        case 'P#': case 'Created_By': case 'Execution_Started_At':
          r.visible = false; r.editable = false; break;
        case 'Project Name': case 'Customer':
          r.visible = same(st, S1); break;
        case 'Company':
          r.editable = same(st, S1); break;
        case 'Contract#':
          r.visible = PERM.seeContract(user) && fromStage(S4); r.editable = same(st, S4); break;
        case 'Quotation_No': case 'Quotation':
          r.visible = fromStage(S2); r.editable = same(st, S2); break;
        case 'PO_No': case 'PO':
          // Omar, 29 Nov 2026: PO Number and PO file can also be changed in
          // Executing and Waiting for Payment (the PO often arrives late)
          r.visible = fromStage(S3); r.editable = stageIn(st, [S3, S4, S5]); break;
        case 'Invoice#': case 'Invoice': case 'Expected Cash In': case 'Satisfaction_Completed':
          r.visible = PERM.seeFinance(user) && fromStage(S5); r.editable = same(st, S5); break;
        case 'Documentation_Verified':
          r.visible = PERM.seeFinance(user) && fromStage(S5);
          r.editable = PERM.verifyDocs(user) && same(st, S5); break;
        case 'Total_Price':
          r.visible = fromStage(S2); break; // like the items' Selling Price
        // R013: the promise to the client is set before execution and then kept fixed,
        // so on-time delivery is measured against what was promised
        case 'Committed_Due_Date':
          r.visible = fromStage(S4) && !isBlank(row[col]); r.editable = false; break;
        case 'Quoted_Cost': case 'Quoted_Price': case 'Quoted_Margin':
          r.visible = fromStage(S4) && !isBlank(row[col]); break;
        case 'WfP_Date':
          r.visible = fromStage(S5) && !isBlank(row[col]); break;
        case 'Rejection Reason':
          r.visible = same(st, S7) || !isBlank(row['Rejection Reason']);
          r.required = same(st, S7); break;
      }
    } else if (table === 'Items') {
      var ps = ctx.parent ? ctx.parent.Stage : '';
      var early = stageIn(ps, [S1, S2]);
      var fromPricing = stageIn(ps, [S2, S3, S4, S5, S6, S7]);
      var fromExec = stageIn(ps, [S4, S5, S6, S7]);
      switch (col) {
        case 'Item_Name': case 'Item_Type': case 'Specification': case 'Qty':
          r.editable = early; break;
        case 'Lead_Time_Days':
          r.visible = fromPricing; r.editable = early; break;
        case 'Estimated_Cost':
          r.editable = same(ps, S2); break;
        case 'Selling_Price':
          r.visible = fromPricing; r.editable = same(ps, S2); break;
        case 'Delivered': case 'Execution_Photos':
          r.visible = fromExec; break;
        case 'Delivery_Date':
          // Omar, 1 Dec 2026: promised date = execution date + lead time, set by the server
          r.visible = fromExec; r.editable = false; break;
      }
    } else if (table === 'Action Tracker') {
      if (col === 'Action #') { r.visible = false; r.editable = false; }
      if (col === 'Project #') { r.visible = !!ctx.isNew; r.editable = !!ctx.isNew; }
    } else if (table === 'Users') {
      r.editable = PERM.manageUsers(user);
    } else if (table === 'Lists') {
      // R013: payment terms are a finance setting (kept per company, Omar 2 Dec 2026)
      if (col === 'Payment Terms' || col === 'Payment Terms in Letters') r.editable = PERM.seeFinance(user);
    }
    // a key that the user types (e.g. a new Company) can be set only when creating
    var sch = SCHEMA[table];
    if (sch && col === sch.key && !(def && def.auto)) r.editable = !!ctx.isNew && (table !== 'Users' || PERM.manageUsers(user));
    if (!r.visible) r.editable = false;
    return r;
  }

  /* Can this user add / delete records in this table? */
  function canAdd(table, user) {
    if (table === 'Users') return PERM.manageUsers(user);
    if (table === 'Due_Date_Changes') return false; // written only by the server, when a due date changes
    if (table === 'Owner_Changes') return false; // written only by the server, when the owner changes (R013)
    if (table === 'Action_Verifications') return false; // written only by the server (R018)
    if (table === 'Deleted_Actions') return false; // written only by the server (Omar, 13 Dec 2026)
    return true; // SOURCE: every table has an unrestricted "Add" action
  }
  function canDelete(table, user, row) {
    if (table === 'Due_Date_Changes') return false; // the log is kept (Omar, 29 Nov 2026)
    if (table === 'Owner_Changes') return false; // the log is kept (R013)
    if (table === 'Action_Verifications') return false; // the log is kept (R018)
    if (table === 'Deleted_Actions') return false; // the log is kept (Omar, 13 Dec 2026)
    if (table === 'Projects') return false; // SOURCE: ADDS_AND_UPDATES only
    // Omar, 6 Nov 2026: a note can be removed by the person who wrote it (or a user manager)
    if (table === 'Project_Notes') return !row || same(row.Created_By, user && user.name) || PERM.manageUsers(user);
    if (table === 'Users') return PERM.manageUsers(user);
    return true; // SOURCE: Delete actions have no condition
  }

  /* ---------- Customer choices (SOURCE: Customer Valid_If) ---------- */
  function customersForCompany(company, customers) {
    var out = [];
    for (var i = 0; i < customers.length; i++) {
      var c = customers[i];
      if (same(c.Company, company) && !same(c.Active, 'Inactive')) out.push(c);
    }
    return out;
  }

  /* ---------- Stage moves (SOURCE: the six "Move to …" actions) ----------
   * data = { items: [items of this project], satisfactions: [records of this project] }
   * Each check returns a list of reasons; an empty list means "allowed".   */
  /* List what each item still needs, e.g. "Item 563-01: Lead Time, Selling Price".
   * At most 5 items are named; the rest are counted. */
  function itemNeeds(items, needsOf) {
    var out = [], more = 0;
    for (var i = 0; i < items.length; i++) {
      var need = needsOf(items[i]);
      if (!need.length) continue;
      if (out.length < 5) out.push('Item ' + (norm(items[i].Item_ID) || 'not yet numbered') + ' (' + (norm(items[i].Item_Name) || 'no description') + '): ' + need.join(', '));
      else more++;
    }
    if (more) out.push('and ' + more + ' more item(s)');
    return out;
  }

  var MOVES = [
    { name: 'Move to Pricing', from: S1, to: S2, access: 'moveToPricing',
      check: function (p, d) {
        var out = [];
        if (isBlank(p.Company)) out.push('Company is empty');
        if (isBlank(p.Customer)) out.push('Customer is empty');
        if (d.items.length === 0) out.push('No items yet: add at least one item');
        return out;
      } },
    { name: 'Move to Waiting for Approval', from: S2, to: S3, access: 'moveToApproval',
      check: function (p, d) {
        var out = [];
        if (isBlank(p.Quotation_No)) out.push('Quotation Number is empty');
        return out.concat(itemNeeds(d.items, function (it) {
          var n = [];
          if (isBlank(it.Lead_Time_Days)) n.push('Lead Time');
          if (isBlank(it.Estimated_Cost)) n.push('Estimated Cost');
          if (isBlank(it.Selling_Price)) n.push('Selling Price');
          return n;
        }));
      } },
    { name: 'Move to Executing', from: S3, to: S4, access: 'moveToExecuting',
      sets: { 'Execution_Started_At': 'today' },
      check: function (p, d) {
        return isBlank(p.PO_No) ? ['PO Number is empty'] : [];
      } },
    { name: 'Move to Waiting for Payment', from: S4, to: S5, access: 'moveToPayment',
      check: function (p, d) {
        return itemNeeds(d.items, function (it) {
          var n = [];
          if (!isTrue(it.Delivered)) n.push('mark as Delivered');
          // Omar, 20 Oct 2026: Logistics items (delivery, transport) need no photo
          if (isBlank(it.Execution_Photos) && !photoOptional(it)) n.push('add an execution photo');
          return n;
        });
      } },
    { name: 'Move to Done', from: S5, to: S6, access: 'moveToDone',
      check: function (p, d) {
        var out = [];
        if (isBlank(p['Invoice#'])) out.push('Invoice Number is empty');
        if (!isTrue(p.Documentation_Verified)) out.push('Documentation is not verified');
        if (d.satisfactions.length === 0) out.push('No customer satisfaction record yet');
        return out;
      } }
  ];

  /* Note shown when this user may not do a move. */
  function moveAccessNote(move) { var a = accessDef(move.access); return 'You need the "' + (a ? a.column : move.name) + '" tick in the Users sheet for this step. Ask Omar.'; }

  /* The next move for a project, with whether this user may do it now. */
  function nextMove(project, user, data) {
    for (var i = 0; i < MOVES.length; i++) {
      var m = MOVES[i];
      if (same(project.Stage, m.from)) {
        var allowedUser = can(user, m.access);
        var reasons = m.check(project, data || { items: [], satisfactions: [] });
        return { move: m, userAllowed: allowedUser, reasons: reasons, ok: allowedUser && reasons.length === 0 };
      }
    }
    return null;
  }
  function moveTo(target) {
    for (var i = 0; i < MOVES.length; i++) { if (same(MOVES[i].to, target)) return MOVES[i]; }
    return null;
  }

  /* Step back one stage (e.g. Pricing -> Approaching).
   * DECISION (Omar, 9 Oct 2026): anyone may do it, from stages 2-6, no reason
   * asked; Stage_History records it. Rejected projects cannot step back. */
  function previousStage(project) {
    var i = stageIndex(project.Stage);
    return (i >= 2 && i <= 6) ? STAGES[i - 2] : null;
  }

  /* SOURCE: "Move to Rejected" — anyone, unless stage is 5, 6 or 7. */
  function canReject(project) { return !stageIn(project.Stage, [S5, S6, S7]); }

  /* Bring a rejected project back (Omar, 26 Nov 2026).
   * DECISIONS: the user picks the stage (1-4, the stages a project can be
   * rejected from); only users with the "Restore Rejected" tick; the
   * Rejection Reason stays on the project. Stage_History records it.
   * rejectedFrom = the stage it was rejected from (from Stage_History), used
   * as the suggested choice; old AppSheet rejections have none -> Approaching. */
  var RESTORE_STAGES = [S1, S2, S3, S4];
  function canRestore(project, user) { return same(project.Stage, S7) && can(user, 'restoreRejected'); }
  function rejectedFrom(projectKey, history) {
    var best = null, bestT = -1;
    var when = function (v) {
      if (v && typeof v.getTime === 'function') return v.getTime();
      var t = Date.parse(norm(v).replace(' ', 'T'));
      return isNaN(t) ? 0 : t;
    };
    (history || []).forEach(function (h) {
      if (norm(h.Project_ID) !== norm(projectKey) || !same(h.To_Stage, S7)) return;
      var t = when(h.Changed_At);
      if (!best || t >= bestT) { best = h; bestT = t; }   // later rows win ties
    });
    var from = best ? norm(best.From_Stage) : '';
    for (var i = 0; i < RESTORE_STAGES.length; i++) { if (same(RESTORE_STAGES[i], from)) return RESTORE_STAGES[i]; }
    return S1;
  }

  /* Due date changes (Omar, 29 Nov 2026): changing the Due Date of an existing
   * action needs a reason; every change is kept in Due_Date_Changes. */
  // R018 (Omar, 13 Dec 2026): a clear reason, in any words; empty, very short or meaningless
  // text (one letter repeated, no real words) is refused. No list of reasons, no extra step.
  var JUSTIFICATION_MIN = 10;
  function dueDateChanged(before, after) {
    return !isBlank(before) && norm(before).slice(0, 10) !== norm(after).slice(0, 10);
  }
  function justificationError(text) {
    var t = isBlank(text) ? '' : String(text).trim().replace(/\s+/g, ' ');
    var ask = 'Write a clear reason for changing the due date (at least ' + JUSTIFICATION_MIN + ' letters, in real words).';
    if (t.length < JUSTIFICATION_MIN) return ask;
    var compact = t.replace(/[\s.,;:!?\-_*#'"()\/\\]+/g, '');
    if (/^(.)\1*$/.test(compact) || /^(..)\1+$/.test(compact) || /^(...)\1+$/.test(compact)) return ask;
    var words = t.match(/[A-Za-z\u0600-\u06FF]{2,}/g) || [];
    if (words.length < 2) return ask;
    var distinct = {}; for (var i = 0; i < compact.length; i++) distinct[compact.charAt(i).toLowerCase()] = true;
    if (Object.keys(distinct).length < 4) return ask;
    return '';
  }

  /* ---------- Action Tracker status (SOURCE: Status initial value + Reset_If) ---------- */
  // R018 (Omar, 13 Dec 2026): an action given by someone else waits for that person's check
  // after "Mark as complete"; while it waits it is no longer open (it cannot be late).
  var WAITING_VERIFICATION = 'Waiting for Verification';
  function isOpenAction(a) { return !inList(a.Status, ['Completed', 'Closed', WAITING_VERIFICATION]); }
  function isWaitingVerification(a) { return same(a && a.Status, WAITING_VERIFICATION); }
  /* Who checks this action when it is marked complete: the person who added it, when that is
   * someone else than the owner and an active user. Your own actions (and old actions with no
   * "Created By") close at once. users = the Users records (optional: no check when missing). */
  function verifierFor(a, users) {
    var by = a ? norm(a['Created By']) : '';
    if (!by || same(by, a.Owner)) return '';
    if (!users) return by;
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      if ((same(u.Name, by) || same(u.Email, by)) && !same(u.Active, false) && !same(u.Active, 'FALSE') && !same(u.Active, 'Inactive')) return norm(u.Name) || by;
    }
    return '';
  }
  function statusForNewAction(due, today) { return (!isBlank(due) && norm(due) < today) ? 'Late' : 'In Progress'; }
  function statusAfterEdit(action, today) {
    var due = norm(action['Due Date']);
    if (isOpenAction(action) && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
      if (due < today) return 'Late';
      // due date moved to today or later: no longer late (SOURCE: Status initial value formula)
      if (same(action.Status, 'Late')) return 'In Progress';
    }
    return action.Status;
  }
  /* "Not verified": back to the owner, open again with its own due date (late if it has passed). */
  function statusAfterReturn(action, today) { return statusForNewAction(norm(action['Due Date']).slice(0, 10), today); }

  /* ---------- Items: selling price (SOURCE: Selling_Price initial + Reset_If) ---------- */
  function photoOptional(item) { return /^logistic/i.test(norm(item && item.Item_Type)); }

  function sellingPriceRule(item) {
    var sp = item.Selling_Price;
    if (isBlank(sp) || Number(sp) === 0) {
      var cost = Number(item.Estimated_Cost);
      if (!isBlank(item.Estimated_Cost) && !isNaN(cost)) return Math.round(cost * 1.5 * 100) / 100;
    }
    return sp;
  }

  /* ---------- several files in one cell (Farida, 14 Oct 2026) ----------
   * DECISION (Omar): a file column keeps every file, one path per line in the
   * same cell. Adding a file appends a line; nothing is replaced. */
  var MAX_FILES = 30;
  function fileList(v) {
    if (isBlank(v)) return [];
    return String(v).split(/\r?\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
  }
  function fileJoin(list) { return list.join('\n'); }
  /* Omar, 6 Dec 2026: columns marked latestOnly show (and keep) only their newest entry,
   * the last line of the cell. Older cells may hold several numbers on one line
   * ("#EX-261202-02 #EX-261206-01"): then the last quotation number on that line. */
  function isLatestOnly(table, col) { var c = column(table, col); return !!(c && c.latestOnly); }
  function latestOf(v) {
    var list = fileList(v);
    if (!list.length) return '';
    var last = list[list.length - 1];
    var re = /#\s*[A-Z]{2}-\d{6}-\d+/gi, nums = last.match(re);
    if (nums && nums.length > 1 && last.replace(re, '').replace(/[\s,;&\/+-]+/g, '') === '') return nums[nums.length - 1];
    return last;
  }

  /* ---------- Email Quotation (Omar, 2 Dec 2026, R0xx) ----------
   * Quotation number = #XX-YYMMDD-## : XX = the BGS unit (TS Tasmim, GX Generix,
   * EX Evexia), ## = that unit's serial on that day (01, 02 ...), counted from every
   * number already in the Projects "Quotation Number" column (one cell can hold several). */
  var QUOTE_UNITS = [
    { code: 'TS', name: 'Tasmim', full: 'Tasmim Advertising Solutions' },
    { code: 'GX', name: 'Generix', full: 'Generix for Trading and Contracting' },
    { code: 'EX', name: 'Evexίa', full: 'Evexίa' }
  ];
  function quoteUnit(code) { for (var i = 0; i < QUOTE_UNITS.length; i++) { if (same(QUOTE_UNITS[i].code, code)) return QUOTE_UNITS[i]; } return null; }
  /* Which unit usually quotes each item category (Decided by Omar, 2 Dec 2026: Tasmim
   * prints and signs, Generix fabricates and supplies uniforms, Evexia runs events and gifts). */
  var QUOTE_UNIT_BY_TYPE = {
    'acrylic': 'TS', 'vinyl': 'TS', 'banner': 'TS', 'rollups': 'TS', 'paper printouts': 'TS', 'shadow board': 'TS',
    'metal work': 'GX', 'stainless steel': 'GX', 'polycarbonate': 'GX', 'wood': 'GX', 'uniform': 'GX', // Omar, 2 Dec 2026
    'giveaways': 'EX', 'rentals': 'EX'
  };
  var EVENT_WORDS = /(lunch|dinner|breakfast|catering|cake|flower|trophy|workshop|visit|tour|ticket|celebration|farewell|massage|juice|coffee|sweets|event|team ?building|moderator)/i;
  function itemQuoteUnit(item) {
    var t = norm(item && item.Item_Type).toLowerCase();
    if (QUOTE_UNIT_BY_TYPE[t]) return QUOTE_UNIT_BY_TYPE[t];
    if (t === 'others' || t === '') return EVENT_WORDS.test(norm(item && item.Item_Name)) ? 'EX' : null;
    return null; // Logistics (delivery) follows the rest of the quotation
  }
  /* Suggested unit: the one with the largest quoted value (qty x selling price);
   * items without a price count 1 each. Tasmim when nothing points anywhere. */
  function suggestQuoteUnit(items) {
    var score = { TS: 0, GX: 0, EX: 0 }, any = false;
    (items || []).forEach(function (it) {
      var u = itemQuoteUnit(it);
      if (!u) return;
      var v = Number(it.Qty) * Number(it.Selling_Price);
      score[u] += (isNaN(v) || v <= 0) ? 1 : v + 1; any = true;
    });
    if (!any) return 'TS';
    return ['TS', 'GX', 'EX'].reduce(function (best, u) { return score[u] > score[best] ? u : best; }, 'TS');
  }
  /* dateIso = 'yyyy-MM-dd'; existing = list of Quotation Number cells. */
  function nextQuotationNo(unit, dateIso, existing) {
    var code = norm(unit).toUpperCase();
    var ymd = norm(dateIso).replace(/-/g, '').slice(2, 8);
    var re = new RegExp('#\\s*' + code + '-' + ymd + '-(\\d+)', 'gi'), max = 0;
    (existing || []).forEach(function (cell) {
      var s = norm(cell), m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) { var n = parseInt(m[1], 10); if (n > max) max = n; }
    });
    var next = String(max + 1); if (next.length < 2) next = '0' + next;
    return '#' + code + '-' + ymd + '-' + next;
  }
  /* Quotation lines: every item, quantity x selling price (per unit). */
  function quoteLines(items) {
    return (items || []).slice().sort(function (a, b) { return norm(a.Item_ID).localeCompare(norm(b.Item_ID)); }).map(function (it) {
      var qty = Number(it.Qty), price = Number(it.Selling_Price);
      qty = isNaN(qty) ? 0 : qty; price = isNaN(price) ? 0 : price;
      return { id: norm(it.Item_ID), name: norm(it.Item_Name), spec: norm(it.Specification), qty: qty, price: price, total: Math.round(qty * price * 100) / 100 };
    });
  }
  function quoteTotals(lines) {
    var sub = 0; lines.forEach(function (l) { sub += l.total; });
    sub = Math.round(sub * 100) / 100;
    var vat = Math.round(sub * 0.14 * 100) / 100;
    return { subtotal: sub, vat: vat, total: Math.round((sub + vat) * 100) / 100 };
  }
  /* What still blocks a quotation (empty list = ready). */
  function quoteProblems(project, items) {
    var out = [];
    if (!same(project && project.Stage, S2)) out.push('The project must be in Pricing.');
    if (!items || !items.length) out.push('The project has no items.');
    itemNeeds(items || [], function (it) {
      var n = [], q = Number(it.Qty), sp = Number(it.Selling_Price);
      if (isBlank(it.Qty) || isNaN(q) || q <= 0) n.push('Qty');
      if (isBlank(it.Selling_Price) || isNaN(sp) || sp <= 0) n.push('Selling Price');
      return n;
    }).forEach(function (x) { out.push(x); });
    return out;
  }
  /* Terms (Omar, 2 Dec 2026: automatic). Lead times are calendar days. */
  function quoteTerms(items, opts) {
    opts = opts || {};
    var lead = 0;
    (items || []).forEach(function (it) { var d = Number(it.Lead_Time_Days); if (!isNaN(d) && d > lead) lead = d; });
    var out = ['Time of delivery: ' + (lead > 0 ? lead + ' days' : 'to be agreed') + ' after receiving the PO.'];
    var pay = norm(opts.payment);
    if (pay) out.push('Payment terms: ' + pay.replace(/\.$/, '') + '.');
    out.push('Any change in quantities may affect the price.');
    (opts.extra || []).forEach(function (t) { t = norm(t); if (t) out.push(/[.!?]$/.test(t) ? t : t + '.'); });
    return out;
  }
  /* Suggested payment terms for the quotation: the company's own wording, else its days. */
  function companyPaymentTerms(company) {
    if (!company) return '';
    var words = norm(company['Payment Terms in Letters']);
    if (words) return words;
    var d = Number(company['Payment Terms']);
    return (!isBlank(company['Payment Terms']) && !isNaN(d) && d > 0) ? d + ' days from invoice date' : '';
  }
  /* 2 Dec 2026 -> "02-Dec.-2026" (Omar's date style on quotations) */
  function quoteDate(iso) {
    var p = norm(iso).split('-'), m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1];
    return p.length === 3 && m ? p[2] + '-' + m + '.-' + p[0] : norm(iso);
  }
  function validEmail(v) { return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(norm(v)); }

  /* SOURCE: BD Project Name initial value */
  function bdProjectName(pnum, companyCode, projectName) {
    return pnum + '. ' + norm(companyCode) + ' - ' + norm(projectName);
  }

  return {
    VERSION: VERSION, STAGES: STAGES, S: { S1: S1, S2: S2, S3: S3, S4: S4, S5: S5, S6: S6, S7: S7 },
    DEPT: DEPT, ROLE: ROLE, SCHEMA: SCHEMA, PERM: PERM, MOVES: MOVES,
    norm: norm, same: same, isBlank: isBlank, isTrue: isTrue, inList: inList,
    column: column, labelOf: labelOf, stageIndex: stageIndex,
    hiddenColumnsFor: hiddenColumnsFor, canSeeProject: canSeeProject,
    fileList: fileList, fileJoin: fileJoin, MAX_FILES: MAX_FILES, isLatestOnly: isLatestOnly, latestOf: latestOf,
    fieldRule: fieldRule, canAdd: canAdd, canDelete: canDelete,
    customersForCompany: customersForCompany, nextMove: nextMove, moveAccessNote: moveAccessNote, ACCESS: ACCESS, can: can, accessFromRow: accessFromRow, previousStage: previousStage, moveTo: moveTo, canReject: canReject, dueDateChanged: dueDateChanged, justificationError: justificationError, JUSTIFICATION_MIN: JUSTIFICATION_MIN, RESTORE_STAGES: RESTORE_STAGES, canRestore: canRestore, rejectedFrom: rejectedFrom,
    isOpenAction: isOpenAction, statusForNewAction: statusForNewAction, statusAfterEdit: statusAfterEdit,
    WAITING_VERIFICATION: WAITING_VERIFICATION, isWaitingVerification: isWaitingVerification, verifierFor: verifierFor, statusAfterReturn: statusAfterReturn,
    sellingPriceRule: sellingPriceRule, photoOptional: photoOptional, bdProjectName: bdProjectName,
    QUOTE_UNITS: QUOTE_UNITS, quoteUnit: quoteUnit, itemQuoteUnit: itemQuoteUnit, suggestQuoteUnit: suggestQuoteUnit, nextQuotationNo: nextQuotationNo,
    quoteLines: quoteLines, quoteTotals: quoteTotals, quoteProblems: quoteProblems, quoteTerms: quoteTerms, companyPaymentTerms: companyPaymentTerms, quoteDate: quoteDate, validEmail: validEmail
  };
})();
