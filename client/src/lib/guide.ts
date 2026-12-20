export interface GuideLink {
  to: string;
  label: string;
  permission?: string;
}

export interface GuideFaq {
  question: string;
  answer: string;
}

export interface GuideTopic {
  id: string;
  title: string;
  summary: string;
  /** Routes for which this topic is relevant. A trailing slash means "prefix" (for example detail pages). */
  routes: string[];
  /** Any one of these permissions unlocks the topic. Omit for everyone. */
  permissions?: string[];
  steps: string[];
  tips?: string[];
  avoid?: string[];
  faqs?: GuideFaq[];
  link?: GuideLink;
}

export interface GuideSection {
  id: string;
  title: string;
  topics: GuideTopic[];
}

export interface GuideChecklistItem {
  label: string;
  permission?: string;
  link?: GuideLink;
}

export interface GuideChecklist {
  id: string;
  title: string;
  audience: string;
  visible: (has: (permission: string) => boolean) => boolean;
  items: GuideChecklistItem[];
}

export const GUIDE_CHECKLIST_STORAGE_KEY = 'rec-contribution-guide-checklists-v1';

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    topics: [
      {
        id: 'overview',
        title: 'How the system fits together',
        summary: 'What this system tracks and the order in which to set it up.',
        routes: [],
        steps: [
          'This system manages students, monthly contribution structures, daily collection, receipts, reports and staff access for the school.',
          'Set things up in this order: academic sessions, classes, contribution structure, students, then daily collection.',
          'When a payment is recorded, a receipt is generated automatically and every report updates immediately.',
          'Use the left sidebar to move between pages. You only see the pages your role is allowed to open.',
          'The current academic session drives collection, reports and promotion screens. Confirm it before recording payments.',
        ],
        tips: [
          'Open this guide any time from the Guide button in the header or Help & Guide at the bottom of the sidebar.',
        ],
        link: { to: '/', label: 'Open Dashboard', permission: 'dashboard.view' },
      },
      {
        id: 'dashboard',
        title: 'Reading the Dashboard',
        summary: 'Your daily snapshot of collections, students and class performance.',
        routes: ['/', '/dashboard'],
        permissions: ['dashboard.view'],
        steps: [
          'Open Dashboard from the sidebar Overview section. It is also the home page when you have dashboard access.',
          'Use the date, month and session controls at the top to change the period the figures cover.',
          "Read the headline cards to see today's collection, active students, and this month's expected, collected and outstanding amounts.",
          'Use the Transport students panel to see each active transport student with class, van, and this month\'s transport amount billed, collected and due.',
          'Scroll down for the collection trend, overall lifetime position, class overview, transport collection by van and the latest payments.',
        ],
        tips: [
          'Only posted payments are counted. Voided or reverted receipts are excluded from collection figures.',
        ],
        link: { to: '/', label: 'Open Dashboard', permission: 'dashboard.view' },
      },
      {
        id: 'search-shortcuts',
        title: 'Global search & keyboard shortcuts',
        summary: 'Jump to a student or page without clicking through menus.',
        routes: [],
        steps: [
          'Press Ctrl + K (or Cmd + K on a Mac) to open global search from any page.',
          'On mobile, tap the magnifier icon in the header.',
          'Type a student name, registration number or father name, then choose a result to open the student profile.',
          'Press Esc to close search, dialogs and this guide panel.',
        ],
        tips: ['The search box in the header works the same way as Ctrl + K on larger screens.'],
      },
      {
        id: 'account',
        title: 'Your account & password',
        summary: 'Change your password or sign out safely.',
        routes: [],
        steps: [
          'Select your name or avatar in the top-right corner to open the account menu.',
          'Choose Change password, enter your current password and a new password of at least 12 characters, then select Update password.',
          'Choose Sign out when you finish your shift. On mobile you can also sign out from the bottom of the menu drawer.',
        ],
        tips: [
          'If you forget your password, ask an administrator to reset it. A reset signs you out of all devices.',
          'Never share your login. Every payment and change is recorded against your user in the audit log.',
        ],
      },
    ],
  },
  {
    id: 'setup',
    title: 'Setting up the system',
    topics: [
      {
        id: 'setup-order',
        title: 'Setup order for a new session',
        summary: 'Configure these screens before recording any collection.',
        routes: [],
        steps: [
          'Academic sessions: create the session and activate the current one on the Academic Sessions page.',
          'Classes: create each class and set its sort order on the Classes page.',
          'Contribution structure: set the monthly or per-class-day amount for every class and schedule class days on the Contribution Structure page.',
          'Students: add students one by one or import them from an Excel or CSV file on the Students page.',
          'Staff: create user accounts and assign roles on the Users & Roles page, then start collecting.',
        ],
        avoid: [
          'Do not start collecting payments until the current session, classes and contribution structure are configured. Students may otherwise show zero or incorrect expected amounts.',
        ],
        link: { to: '/sessions', label: 'Open Academic Sessions', permission: 'sessions.view' },
      },
      {
        id: 'sessions',
        title: 'Academic sessions',
        summary: 'Create, activate, edit and close yearly sessions.',
        routes: ['/sessions'],
        permissions: ['sessions.view'],
        steps: [
          'Open Academic Sessions from the sidebar Students section.',
          "Add a session with its name (for example 'Session 2027'), start date, end date and optional notes.",
          'Activate the session students are currently enrolled in. The current session is marked with a Current badge and drives collection and reports.',
          'Close a finished session when the academic year is complete. Closing archives it but keeps all students, payments and reports available.',
          'Open a session to see its detail page, Lifecycle panel (newly admitted, promoted, repeated, graduated, withdrawn and still enrolled students), enrolments and a session report download.',
        ],
        tips: ['Only one session is current at a time.', 'Use Edit session to correct dates or notes.'],
        link: { to: '/sessions', label: 'Open Academic Sessions' },
      },
      {
        id: 'classes',
        title: 'Classes',
        summary: 'Maintain the classes used by students, contribution structures and reports.',
        routes: ['/classes'],
        permissions: ['classes.view'],
        steps: [
          'Open Classes from the sidebar Students section to see every class with this month and today collection and lifetime totals.',
          "Add a class with its name (for example 'Class 5'), optional code, sort order, description and status.",
          'Open a class to view its detail page with enrolled students and month progress.',
          'Deactivate a class you no longer enrol students into. It disappears from new enrolments but all history is preserved, and it can be reactivated later.',
        ],
        tips: ['Lower sort numbers appear first across the system.', 'Renaming a class is safe: reports show the current class name.'],
        avoid: ['Do not create a new class just to rename an old one. Edit the existing class instead.'],
        link: { to: '/classes', label: 'Open Classes' },
      },
      {
        id: 'structure',
        title: 'Contribution structure',
        summary: 'Define how much each class contributes and which days count.',
        routes: ['/contributions', '/fees'],
        permissions: ['fees.view'],
        steps: [
          'Open Contribution Structure from the Finance section.',
          'Pick the month you are configuring at the top of the page.',
          "Set the contribution amount for each class, either a monthly amount or a per-class-day amount, matching your school's model. A class marked Not configured is not ready for collection.",
          'For per-class-day contributions, schedule class days (class, date and optional label) so the system can calculate the expected amount.',
          'Review the summary cards for expected, collected, outstanding and collection rate before collecting.',
        ],
        tips: ['Changes to the structure recalculate expected amounts for the selected month.'],
        avoid: [
          'If a class shows Not configured, fix the structure before recording payments.',
          'Avoid changing amounts mid-month unless the fee genuinely changed.',
        ],
        link: { to: '/contributions', label: 'Open Contribution Structure' },
      },
      {
        id: 'transport-setup',
        title: 'Transport contribution rules',
        summary: 'Transport is charged only to students who opt in.',
        routes: [],
        permissions: ['fees.view', 'settings.manage', 'students.view'],
        steps: [
          'Transport is charged only to students marked as using transport. Students without transport are never billed.',
          'In Settings, Transport contributions tab, set the institution-wide default monthly amount, per-class or per-van rates and exemptions.',
          'Custom fees or exemptions for one student can be set in Settings, Student contributions tab, or from Quick Updates with Update transport.',
          'The Transport Students page lists the students currently using transport with their assigned van.',
        ],
        link: { to: '/transport', label: 'Open Transport Students', permission: 'students.view' },
      },
      {
        id: 'promotions',
        title: 'Student promotions',
        summary: 'Move students to the next class between sessions with a preview and undo.',
        routes: ['/promotions'],
        permissions: ['promotions.manage'],
        steps: [
          'Open Promotions from the sidebar Students section.',
          'Choose the completed source session and the target session students are moving into.',
          'Review the promotion preview. Each student has a proposed decision (promote, repeat, graduate or withdraw) and a destination class, and you can adjust individual decisions or classes.',
          'Select Apply promotions, add an optional note describing the batch, and confirm.',
          'If a batch was applied by mistake, choose Revert on that batch and give a reason. The revert is also recorded and history is preserved.',
        ],
        avoid: [
          'Apply promotions only after the target session exists and results are final.',
          "Do not create a duplicate target session to 'fix' a mistake. Revert the batch instead.",
        ],
        link: { to: '/promotions', label: 'Open Promotions' },
      },
    ],
  },
  {
    id: 'students',
    title: 'Students',
    topics: [
      {
        id: 'students',
        title: 'Students directory',
        summary: 'Search, filter, add, edit and manage student records.',
        routes: ['/students'],
        permissions: ['students.view'],
        steps: [
          'Open Students from the sidebar. Active students are listed by default.',
          'Narrow the list with the search box (name, registration number, father name or contact) and the session, class and status filters. On mobile the Filter button opens the filter panel.',
          'Select Add student to register a student with name, father name, registration number, class, admission date, contact and transport details.',
          'Use the row actions to edit a student or remove them from the active list. Removing only changes status: contribution and payment history is always preserved and the student can be reactivated.',
          'Open a student to see their full profile, contribution obligations, payment history and statement.',
        ],
        tips: [
          'Use Download to export the current filtered list as PDF or Excel, including status, transport usage and van details.',
          'Use Import to add many students at once from Excel or CSV.',
        ],
        link: { to: '/students', label: 'Open Students' },
      },
      {
        id: 'import',
        title: 'Importing students',
        summary: 'Add many students at once from an Excel or CSV file.',
        routes: ['/students'],
        permissions: ['students.manage'],
        steps: [
          'On the Students page, select Import.',
          'Select Template to download the expected columns and format.',
          'Fill one student per row, choose the completed file, and start the import.',
          'Review the per-row result: imported rows, skipped rows and any row errors. Existing registration numbers are skipped automatically.',
          'Fix rejected rows in your file and import again. Already-imported rows are not duplicated.',
        ],
        avoid: [
          'Do not change existing registration numbers in the file to force an update. Import adds missing students and skips existing ones.',
          'Fix error rows before re-uploading to avoid repeated failures.',
        ],
        link: { to: '/students', label: 'Open Students' },
      },
      {
        id: 'student-profile',
        title: 'Student profile & statement',
        summary: "Review a student's expected contributions, payments, history and statement download.",
        routes: ['/students/'],
        permissions: ['students.view'],
        steps: [
          'Select a student from the directory, collection summary or search results to open their profile.',
          'Headline cards show expected to date, total paid and the remaining balance. Below them are profile details, contribution obligations by month and payment history with receipts.',
          'Use Correct or Reverse on a payment row only when a recorded payment is actually wrong. See Quick Updates below.',
          'Use Change status to mark a student inactive, transferred, graduated or withdrawn. History is kept and the student can be reactivated.',
          "Use Download (PDF or Excel) to export the student's contribution statement, or Print.",
        ],
        tips: ['Inactive students keep their obligations and payments, and historical reports still include them.'],
        link: { to: '/students', label: 'Open Students' },
      },
      {
        id: 'transport-students',
        title: 'Transport students',
        summary: 'See and maintain the students who use school transport.',
        routes: ['/transport'],
        permissions: ['students.view'],
        steps: [
          'Open Transport Students from the sidebar Students section. It is the Students page limited to students using transport.',
          'Search and filter the same way as the directory. Download exports the filtered transport list.',
          'To assign a van, set a custom transport fee or stop transport for a student, open Quick Updates, find the student and select Update transport.',
        ],
        tips: [
          'Students without transport are never charged transport contributions.',
          'Leave the custom fee blank to use the configured van, class or default rate.',
        ],
        link: { to: '/transport', label: 'Open Transport Students' },
      },
    ],
  },
  {
    id: 'collection',
    title: 'Collection & receipts',
    topics: [
      {
        id: 'collect',
        title: 'Quick Contribution Collection',
        summary: "Record a student's contribution payment and issue a receipt.",
        routes: ['/collect', '/quick-collect'],
        permissions: ['payments.create'],
        steps: [
          'Open Quick Contribution Collection from the Finance section and confirm the payment date at the top.',
          'Optionally filter the student list by class, then search by student name, registration number or father name and select the student.',
          'Check the student contribution summary: expected to date, already paid, and remaining balance for this month and overall.',
          'Enter Amount received (Rs). Use a shortcut chip such as Use this month due or Use tuition due to fill the exact outstanding amount, or type a partial amount.',
          'Choose the Payment method. Add an optional Reference (cheque or bank transaction number) and Remarks when needed.',
          'Select Record payment. A receipt number is generated and the student and amount fields clear, keeping the class and date ready for the next student.',
        ],
        tips: [
          'Tick Confirm before submitting if you want a review dialog before each payment is saved.',
          'If a possible duplicate payment warning appears, confirm only if this is genuinely a separate payment. Otherwise cancel.',
          'Recent collections are listed on the same page so you can verify what you just entered.',
        ],
        avoid: [
          "Do not type 'Rs', commas or spaces in the amount. Enter digits only.",
          'Do not record a payment under a different student to fix a mistake. Use Correct or Reverse from Quick Updates instead.',
        ],
        link: { to: '/collect', label: 'Open Quick Collection' },
      },
      {
        id: 'receipts',
        title: 'Receipts',
        summary: 'Find, open, print or download any issued receipt, including voided ones.',
        routes: ['/receipts'],
        permissions: ['receipts.view'],
        steps: [
          'Open Receipts from the Finance section. Every receipt issued is listed, newest first.',
          'Search by receipt number, student name, registration number or transaction number, and filter by date range, class and receipt status.',
          'Open a receipt to view its detail page, then use Download or Print to share it with the student.',
          'Voided receipts stay in the list and are clearly marked. They are never deleted.',
        ],
        tips: ['If a payment looks wrong, do not edit the receipt. Correct or reverse the payment so the proper audit trail is kept.'],
        link: { to: '/receipts', label: 'Open Receipts' },
      },
      {
        id: 'quick-updates',
        title: 'Quick Updates, corrections & reversals',
        summary: 'Fix a payment or update transport details from one place.',
        routes: ['/quick-updates'],
        permissions: ['students.view'],
        steps: [
          'Open Quick Updates from the Finance section, search and select the student, and pick the academic session to show their payment records.',
          "To fix a payment's amount, method, date or reference, select Correct on the payment row. The payment is updated and the correction is recorded in the audit log. This requires correction rights.",
          'To cancel a payment that should never have been recorded, select Reverse, give a reason and confirm. Its receipt is voided and it no longer counts in collections or reports. This requires reversal rights.',
          'To change transport, select Update transport: tick or untick Student uses transport, choose the Van, optionally enter a custom monthly fee, add a reason and save. Changes apply from the current month and require permission to manage students.',
        ],
        avoid: [
          'Use Correct for genuine data-entry mistakes and Reverse for payments that should not exist at all.',
          'Correction and reversal rights are assigned by role in Users & Roles. Ask an administrator if the buttons are missing.',
        ],
        link: { to: '/quick-updates', label: 'Open Quick Updates' },
      },
    ],
  },
  {
    id: 'reports',
    title: 'Reports & downloads',
    topics: [
      {
        id: 'reports-overview',
        title: 'Reports overview & downloads',
        summary: 'Understand the three reports and how Download and Print work.',
        routes: ['/reports'],
        permissions: ['reports.view'],
        steps: [
          'Open Reports in the sidebar: Daily Collection, Monthly Report and Class-wise Report.',
          'On each report set the filters at the top (date or month, session, class, student search). The report refreshes immediately.',
          'Select Download to open the download dialog, choose PDF (to print or share) or Excel (to edit in a spreadsheet), then confirm.',
          'The Download button appears only when your role includes Export & print reports. Print uses the browser print dialog for a clean printed layout.',
        ],
        tips: [
          'The export uses the filters currently applied on screen, so set filters first.',
          'Reports update immediately after each payment is saved.',
        ],
        link: { to: '/reports/daily', label: 'Open Daily Collection' },
      },
      {
        id: 'monthly',
        title: 'Monthly report & multi-month downloads',
        summary: "Review a month's performance and export one month or a range of months.",
        routes: ['/reports/monthly'],
        permissions: ['reports.view'],
        steps: [
          'Open Monthly Report from the Reports section and choose the Month, Session, Class or search for a student.',
          'Review the summary cards (collected, expected, outstanding and collection rate) and the class table. Select a student row to see payments recorded in that month.',
          'Select Download, then choose PDF or Excel.',
          'Under Period choose Selected month to export only the month on screen, or Multiple months and set From month and To month for a consecutive range. The end month must follow the start month and a range can cover up to 120 months.',
          'Under Students to include choose All students or Fully paid only, then select Download PDF or Download Excel.',
        ],
        tips: [
          'Multi-month PDF and Excel files contain a monthly summary, student payment details, day-wise collection and class-wise summary for every month in the range.',
          'Excel is best for analysis and PDF is best for printing and sharing.',
        ],
        avoid: [
          'Do not select the same month as both From and To. Pick a later end month.',
          'The export follows the period chosen in the download dialog, not only the month displayed on the page.',
        ],
        link: { to: '/reports/monthly', label: 'Open Monthly Report' },
      },
      {
        id: 'daily-and-class',
        title: 'Daily & class-wise reports',
        summary: "Check a single day's collection or compare classes over a date range.",
        routes: ['/reports/daily', '/reports/class-wise'],
        permissions: ['reports.view'],
        steps: [
          'Daily Collection: choose a Report date, then optionally Session, Class, Method and a student search. Review total collection, students paid, average payment and breakdowns by class and method.',
          'Class-wise Report: choose From date, To date, Session and Class to compare collection, expected and remaining amounts across classes with full student detail.',
          'Select Download on either report to export the displayed data as PDF or Excel.',
        ],
        tips: [
          'Reports count posted payments only. Reversed amounts are not included.',
          'If a day shows no payments, check the date and clear any active filters.',
        ],
        link: { to: '/reports/daily', label: 'Open Daily Collection' },
      },
      {
        id: 'directory-export',
        title: 'Download all students (student directory)',
        summary: 'Export the student list using the current filters, grouped by class.',
        routes: ['/students'],
        permissions: ['reports.export'],
        steps: [
          'Open the Students page (or Transport Students for only transport users) and apply the search, session, class and status filters you want.',
          'Select Download, choose PDF or Excel, and confirm.',
          'The file lists students grouped by class with registration number, name, father name, admission date, status, Transport (Yes/No) and Van (code and name, or Unassigned).',
        ],
        tips: [
          'The Students page export includes all filtered students; the Transport Students page export includes only transport-using students.',
          "Only students matching your current filters are exported, and the file header shows the total and transport-student counts.",
          'The export requires the Export & print reports permission and the Students page permission.',
        ],
        link: { to: '/students', label: 'Open Students', permission: 'students.view' },
      },
    ],
  },
  {
    id: 'administration',
    title: 'Administration',
    topics: [
      {
        id: 'users-roles',
        title: 'Users, roles & login security',
        summary: 'Control who can sign in and exactly what each person can do.',
        routes: ['/users'],
        permissions: ['users.manage'],
        steps: [
          'Open Users & Roles from the Administration section.',
          'Users tab: select Add user and enter full name, username, optional Gmail address for Google Sign-In, an initial password, role and status.',
          'Roles & permissions tab: create or edit custom roles and tick the permissions each role needs. The Administrator role always has full access and cannot be edited.',
          'Correction and reversal rights are separate permissions. Give them only to trusted staff.',
          'Use Reset password on a user to issue a new password (existing sessions are signed out), or Deactivate to block sign-in without deleting history.',
          'Login security tab: review and unlock accounts or networks temporarily blocked after repeated failed sign-in attempts.',
        ],
        tips: [
          'Prefer one role per job (for example Cashier, Accountant, Viewer) instead of giving everyone full access.',
          'Role changes apply the next time the user loads a page.',
        ],
        avoid: ['Do not share accounts. The audit log records which user recorded or changed each payment.'],
        link: { to: '/users', label: 'Open Users & Roles' },
      },
      {
        id: 'audit',
        title: 'Audit logs',
        summary: 'See who did what, when, and what changed.',
        routes: ['/audit'],
        permissions: ['audit.view'],
        steps: [
          'Open Audit Logs from the Administration section.',
          'Filter by action, entity type, user, date range, or search text for an action, entity, reason or user.',
          'Select an entry to view the user, entity, reason and the previous and new values.',
        ],
        tips: ['Use audit logs to investigate a corrected or reversed payment, a promotion batch or a settings change.'],
        link: { to: '/audit', label: 'Open Audit Logs' },
      },
      {
        id: 'settings',
        title: 'Settings',
        summary: 'Organization profile, contribution rules, monthly generation and permissions.',
        routes: ['/settings'],
        permissions: ['settings.manage'],
        steps: [
          'Open Settings from the Administration section and use the tabs across the top.',
          'General: organization name, currency, address and contact shown on receipts and reports; transport default; proration policy; automatic obligation generation; login security; document numbering prefixes; and payment methods for Quick Collection.',
          'Academic sessions, Classes and Promotion: manage sessions, classes and promotion rules without leaving Settings.',
          'Transport contributions and Student contributions: transport rates and individual student overrides.',
          'Monthly generation: generate a month\'s contribution obligations and review generation status.',
          'Permissions: review what each permission allows. Assign permissions to roles in Users & Roles.',
        ],
        tips: [
          'At least one payment method must remain active.',
          'Changes to organization details appear on new receipts and reports.',
        ],
        link: { to: '/settings', label: 'Open Settings' },
      },
    ],
  },
  {
    id: 'faq',
    title: 'Common questions',
    topics: [
      {
        id: 'faq',
        title: 'Troubleshooting common problems',
        summary: 'Quick answers to the problems staff run into most.',
        routes: [],
        steps: [],
        faqs: [
          {
            question: "A class shows 'Not configured' or a student shows no expected amount.",
            answer:
              "The contribution structure for that class and month is missing, or the student has no active class. Open Contribution Structure, set the amount for that class and month, then check the student profile again.",
          },
          {
            question: 'The Download button is missing on a report or the Students page.',
            answer:
              "Downloading requires the Export & print reports permission. Ask an administrator to add it to your role in Users & Roles.",
          },
          {
            question: 'Correct or Reverse buttons are missing in Quick Updates.',
            answer:
              "Those actions need the Correct payments and Reverse payments permissions. Administrator roles have them; custom roles must be granted them explicitly.",
          },
          {
            question: 'I recorded the wrong amount or payment method.',
            answer:
              "Open Quick Updates, find the student and choose Correct on the payment. Use Reverse only when the payment should be cancelled entirely.",
          },
          {
            question: 'A student cannot be found in Quick Collection.',
            answer:
              "Clear the class filter and search by registration number. Inactive students are not offered for new collection; check the student's status on the Students page and reactivate if appropriate.",
          },
          {
            question: 'I see Access denied or pages are missing from the sidebar.',
            answer:
              "Your role does not include the permission for that page. Ask an administrator to review your role in Users & Roles.",
          },
          {
            question: "The monthly download says 'End month must follow the start month' or 'Choose up to 120 months'.",
            answer:
              'Pick a To month later than the From month and keep the range within 120 months.',
          },
          {
            question: 'A payment was entered twice by mistake.',
            answer:
              'A duplicate warning appears while collecting. If the extra payment is already saved, reverse it from Quick Updates with a reason. Never try to edit the receipt.',
          },
        ],
      },
    ],
  },
];

const CHECKLISTS: GuideChecklist[] = [
  {
    id: 'administrator',
    title: 'Administrator quick start',
    audience: 'For staff who configure the system and manage accounts.',
    visible: (has) => has('settings.manage') || has('users.manage'),
    items: [
      {
        label: 'Create and activate the current academic session',
        permission: 'sessions.manage',
        link: { to: '/sessions', label: 'Academic Sessions', permission: 'sessions.view' },
      },
      {
        label: 'Create classes and set their sort order',
        permission: 'classes.manage',
        link: { to: '/classes', label: 'Classes', permission: 'classes.view' },
      },
      {
        label: 'Configure contribution amounts and class days for each class',
        permission: 'fees.manage',
        link: { to: '/contributions', label: 'Contribution Structure', permission: 'fees.view' },
      },
      {
        label: 'Add staff users and give each role only the permissions they need',
        permission: 'users.manage',
        link: { to: '/users', label: 'Users & Roles' },
      },
      {
        label: 'Review Settings: organization details, payment methods, proration and document numbering',
        permission: 'settings.manage',
        link: { to: '/settings', label: 'Settings' },
      },
      {
        label: 'Check Audit Logs after corrections, reversals or promotions',
        permission: 'audit.view',
        link: { to: '/audit', label: 'Audit Logs' },
      },
    ],
  },
  {
    id: 'collector',
    title: 'Collector quick start',
    audience: 'For staff who record contribution payments at the counter.',
    visible: (has) => has('payments.create'),
    items: [
      {
        label: 'Confirm the payment date and the current session before the first payment',
        permission: 'payments.create',
        link: { to: '/collect', label: 'Quick Collection' },
      },
      {
        label: "Search by name, registration number or father's name and check the remaining balance",
        permission: 'payments.create',
      },
      {
        label: 'Enter the amount, choose the payment method and add a bank or cheque reference for digital payments',
        permission: 'payments.create',
      },
      {
        label: 'Hand the generated receipt to the student. Reprint or download it from Receipts if needed',
        permission: 'receipts.view',
        link: { to: '/receipts', label: 'Receipts' },
      },
      {
        label: "Reconcile the day's entries with the Daily Collection report before closing the counter",
        permission: 'reports.view',
        link: { to: '/reports/daily', label: 'Daily Collection' },
      },
      {
        label: 'Use Quick Updates, not a new payment, to correct a wrong entry',
        permission: 'students.view',
        link: { to: '/quick-updates', label: 'Quick Updates' },
      },
    ],
  },
  {
    id: 'reports',
    title: 'Reports quick start',
    audience: 'For staff who prepare reports and downloads.',
    visible: (has) => has('reports.view') || has('reports.export'),
    items: [
      {
        label: 'Open the report you need: Daily Collection, Monthly Report or Class-wise Report',
        permission: 'reports.view',
        link: { to: '/reports/monthly', label: 'Monthly Report' },
      },
      {
        label: 'Set the date or month, session, class and student filters first, because exports use them',
        permission: 'reports.view',
      },
      {
        label: 'For monthly exports choose Selected month or a consecutive Multiple months range',
        permission: 'reports.export',
        link: { to: '/reports/monthly', label: 'Monthly Report', permission: 'reports.view' },
      },
      {
        label: 'Pick PDF for sharing or Excel for analysis, and choose All students or Fully paid only',
        permission: 'reports.export',
      },
      {
        label: 'Download the student directory from the Students page with your filters applied',
        permission: 'reports.export',
        link: { to: '/students', label: 'Students', permission: 'students.view' },
      },
    ],
  },
];

function permissionList(topic: GuideTopic): string[] {
  return topic.permissions ?? [];
}

export function isTopicVisible(topic: GuideTopic, has: (permission: string) => boolean): boolean {
  const required = permissionList(topic);
  return required.length === 0 || required.some((permission) => has(permission));
}

export function visibleGuideSections(has: (permission: string) => boolean): GuideSection[] {
  return GUIDE_SECTIONS.map((section) => ({
    ...section,
    topics: section.topics.filter((topic) => isTopicVisible(topic, has)),
  })).filter((section) => section.topics.length > 0);
}

function routeScore(route: string, pathname: string): number {
  if (route === '/') return pathname === '/' ? 1000 : 0;
  if (route.endsWith('/')) return pathname.startsWith(route) ? route.length + 200 : 0;
  if (pathname === route) return 1000 + route.length;
  return pathname.startsWith(`${route}/`) ? route.length : 0;
}

export function topicRouteScore(topic: GuideTopic, pathname: string): number {
  return topic.routes.reduce((best, route) => Math.max(best, routeScore(route, pathname)), 0);
}

/** Topics relevant to the current route, most specific first. */
export function contextTopics(sections: GuideSection[], pathname: string): GuideTopic[] {
  return sections
    .flatMap((section) => section.topics)
    .map((topic) => ({ topic, score: topicRouteScore(topic, pathname) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.topic);
}

export function topicSearchText(topic: GuideTopic): string {
  return [
    topic.title,
    topic.summary,
    ...topic.steps,
    ...(topic.tips ?? []),
    ...(topic.avoid ?? []),
    ...(topic.faqs ?? []).flatMap((faq) => [faq.question, faq.answer]),
  ]
    .join(' ')
    .toLowerCase();
}

export function filterGuideSections(sections: GuideSection[], rawQuery: string): GuideSection[] {
  const terms = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return sections;
  return sections
    .map((section) => ({
      ...section,
      topics: section.topics.filter((topic) => {
        const text = `${section.title} ${topicSearchText(topic)}`.toLowerCase();
        return terms.every((term) => text.includes(term));
      }),
    }))
    .filter((section) => section.topics.length > 0);
}

export function countTopics(sections: GuideSection[]): number {
  return sections.reduce((total, section) => total + section.topics.length, 0);
}

export function buildChecklists(has: (permission: string) => boolean): GuideChecklist[] {
  return CHECKLISTS.filter((checklist) => checklist.visible(has)).map((checklist) => ({
    ...checklist,
    items: checklist.items.filter((item) => !item.permission || has(item.permission)),
  }));
}
