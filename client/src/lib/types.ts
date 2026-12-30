export interface User {
  id: number;
  username: string;
  fullName: string;
  email?: string | null;
  authProvider?: 'local' | 'google' | 'both' | string;
  superAdminApproved?: boolean;
  isSuperAdmin?: boolean;
  roleId: number;
  role: string;
  roleLabel: string;
  permissions: string[];
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PermissionInfo {
  key: string;
  label: string;
  group: string;
}

export interface ClassInfo {
  id: number;
  name: string;
  code?: string | null;
  description?: string | null;
  active: boolean;
  sortOrder: number;
  totalStudents?: number;
  allStudents?: number;
  monthCollectionPaisa?: number;
  todayCollectionPaisa?: number;
  overallCollectionPaisa?: number;
  overallExpectedPaisa?: number;
  outstandingPaisa?: number;
  nextClassId?: number | null;
  isFinal?: boolean;
  createdAt?: string;
}

export interface AcademicSession {
  id: number;
  name: string;
  startDate: string;
  endDate: string;
  status: 'planned' | 'active' | 'closed';
  isCurrent: boolean;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
  closedAt?: string | null;
  closedBy?: number | null;
  enrolledStudents?: number;
  activeStudents?: number;
  expectedPaisa?: number;
  collectedPaisa?: number;
  outstandingPaisa?: number;
  promotedOut?: number;
  promotedIn?: number;
}

export interface VanInfo {
  id: number;
  code: string;
  name: string;
  driverName?: string | null;
  driverPhone?: string | null;
  monthlyFeePaisa: number;
  capacity?: number | null;
  active: boolean;
  sortOrder: number;
  studentCount?: number;
}

export interface DashboardTransportStudent {
  studentId: number;
  name: string;
  fatherName?: string | null;
  registrationNo: string;
  classId: number | null;
  className: string | null;
  vanId: number | null;
  vanCode: string | null;
  vanName: string | null;
  customTransportFeePaisa?: number | null;
  monthExpectedPaisa: number;
  monthCollectedPaisa: number;
  monthOutstandingPaisa: number;
}

export interface VanCard {
  vanId: number | null;
  code: string;
  name: string;
  driverName?: string | null;
  driverPhone?: string | null;
  monthlyFeePaisa: number;
  capacity?: number | null;
  active: boolean;
  studentCount: number;
  monthExpectedPaisa: number;
  monthCollectedPaisa: number;
  monthOutstandingPaisa: number;
}

export interface PaymentMethodConfig {
  value: string;
  label: string;
  active: boolean;
}

export interface Bootstrap {
  orgName: string;
  currency: string;
  tuitionFeeEnabled?: boolean;
  otherFeeEnabled?: boolean;
  paymentMethods: { value: string; label: string }[];
  allPaymentMethods?: PaymentMethodConfig[];
  defaultPaymentMethod?: string;
  vans?: VanInfo[];
  permissions: PermissionInfo[];
  classes: ClassInfo[];
  sessions: AcademicSession[];
  currentSession: AcademicSession | null;
  today: string;
  currentPeriod: string;
}

export interface Obligation {
  id?: number;
  period: string;
  sessionId?: number | null;
  classId: number;
  className: string;
  method: 'monthly' | 'class_day';
  amountPaisa: number;
  tuitionPaisa?: number;
  transportPaisa?: number;
  otherPaisa?: number;
  discountPaisa?: number;
  proration?: { policy?: string; ratio?: number; label?: string } | null;
  detail?: {
    classDays?: number | null;
    ratePaisa?: number;
    source?: string;
    method?: string;
    feeStructureId?: number | null;
  } | null;
}

export interface Financials {
  asOfDate: string;
  asOfPeriod: string;
  expectedPaisa: number;
  paidPaisa: number;
  outstandingPaisa: number;
  overpaidPaisa: number;
  currentMonthExpectedPaisa: number;
  currentMonthPaidPaisa?: number;
  currentMonthOverpaidPaisa?: number;
  currentMonthRemainingPaisa?: number;
  currentMonthTuitionPaisa?: number;
  currentMonthTransportPaisa?: number;
  currentMonthOtherPaisa?: number;
  currentMonthTuitionRemainingPaisa?: number;
  currentMonthTransportRemainingPaisa?: number;
  tuitionPaisa?: number;
  transportPaisa?: number;
  otherPaisa?: number;
  discountPaisa?: number;
  tuitionPaidPaisa?: number;
  transportPaidPaisa?: number;
  otherPaidPaisa?: number;
  tuitionRemainingPaisa?: number;
  transportRemainingPaisa?: number;
  otherRemainingPaisa?: number;
  currentMonthStatus?: FeeStatus;
  currentMonthObligation: Obligation | null;
  transportConfig?: {
    enabled: boolean;
    appliesToAll?: boolean;
    vanId?: number | null;
    vanCode?: string | null;
    vanName?: string | null;
    vanRatePaisa?: number | null;
    customFeePaisa: number | null;
    effectiveRatePaisa: number;
    defaultRatePaisa: number;
    isExempt: boolean;
    source: string;
  };
  status: FeeStatus;
  obligations: Obligation[];
}

export type FeeStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERPAID' | 'NO_DUES';

export interface Student {
  id: number;
  registrationNo: string;
  name: string;
  fatherName: string;
  contact?: string | null;
  admissionDate: string;
  classId: number | null;
  className?: string | null;
  feeMethod?: 'monthly' | 'class_day';
  monthlyFeePaisa?: number | null;
  classDayRatePaisa?: number | null;
  transportFeePaisa?: number | null;
  transportEnabled?: boolean;
  vanId?: number | null;
  vanCode?: string | null;
  vanName?: string | null;
  status: 'active' | 'inactive' | 'transferred' | 'graduated' | 'withdrawn';
  statusDate?: string | null;
  notes?: string | null;
  expectedPaisa?: number;
  paidPaisa?: number;
  outstandingPaisa?: number;
  overpaidPaisa?: number;
  paymentCount?: number;
  feeStatus?: FeeStatus;
}

export interface ClassHistoryRow {
  classId: number;
  className: string;
  startDate: string;
  endDate: string | null;
  reason: string | null;
}

export interface Enrollment {
  id: number;
  sessionId: number;
  sessionName: string;
  sessionStartDate: string;
  sessionEndDate: string;
  classId: number;
  className: string;
  status: string;
  enrolledOn: string;
  completedOn: string | null;
  outcome: string | null;
}

export interface PromotionRecord {
  id: number;
  batchId: number;
  batchStatus: string;
  studentId: number;
  studentName: string;
  registrationNo: string;
  fromSessionId: number;
  fromSessionName: string;
  toSessionId: number;
  toSessionName: string;
  fromClassId: number | null;
  fromClassName: string | null;
  toClassId: number | null;
  toClassName: string | null;
  decision: string;
  status: string;
  reason: string | null;
  appliedAt: string | null;
  appliedByName: string | null;
  revertedAt?: string | null;
}

export interface StudentDetail {
  student: Student;
  financials: {
    expectedPaisa: number;
    paidPaisa: number;
    outstandingPaisa: number;
    overpaidPaisa: number;
    status: FeeStatus;
  };
  obligations: Obligation[];
  classHistory: ClassHistoryRow[];
  enrollments: Enrollment[];
  promotions: PromotionRecord[];
  payments: Payment[];
  paymentTotal: number;
  paymentPages: number;
  paymentSumPaisa: number;
  currentPeriod: string;
  today: string;
}

export interface Payment {
  id: number;
  transactionNo: string;
  studentId: number;
  studentName: string;
  registrationNo: string;
  fatherName: string;
  classId: number;
  className: string;
  sessionId?: number | null;
  sessionName?: string | null;
  paymentDate: string;
  amountPaisa: number;
  amount: string;
  method: string;
  methodLabel: string;
  reference?: string | null;
  remarks?: string | null;
  status: 'posted' | 'reversed' | 'corrected';
  enteredBy: number;
  enteredByName: string;
  createdAt: string;
  reversedAt?: string | null;
  reversalReason?: string | null;
  reversalCreatedAt?: string | null;
  reversedByName?: string | null;
  replacesPaymentId?: number | null;
  replacementId?: number | null;
  replacementTransactionNo?: string | null;
  receiptId?: number | null;
  receiptNo?: string | null;
  receiptStatus?: string | null;
}

export interface ReceiptSnapshot {
  organizationName: string;
  receiptNo: string;
  transactionNo: string;
  studentName: string;
  registrationNo: string;
  fatherName: string;
  className: string;
  paymentDate: string;
  amountPaisa: number;
  method: string;
  methodLabel: string;
  reference: string | null;
  remarks: string | null;
  previousBalancePaisa: number;
  remainingBalancePaisa: number;
  expectedToDatePaisa: number;
  totalPaidToDatePaisa: number;
  accountantName: string;
  generatedAt: string;
  status: string;
  voidReason: string | null;
  voidedAt: string | null;
  voidedBy?: string | null;
}

export interface Receipt {
  id: number;
  receiptNo: string;
  paymentId: number;
  transactionNo: string;
  status: string;
  paymentStatus: string;
  createdAt: string;
  snapshot: ReceiptSnapshot;
  studentName: string;
  registrationNo: string;
  fatherName: string;
  className: string;
  enteredByName: string;
}

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface DashboardClassCard {
  classId: number;
  className: string;
  active: boolean;
  sortOrder: number;
  totalStudents: number;
  studentsPaid: number;
  studentsPartial: number;
  studentsPending: number;
  todayCollectionPaisa: number;
  monthCollectionPaisa: number;
  overallCollectionPaisa: number;
  monthExpectedPaisa: number;
  overallExpectedPaisa: number;
  outstandingPaisa: number;
  monthTransactions: number;
}

export interface DashboardData {
  date: string;
  month: string;
  monthLabel: string;
  session: AcademicSession | null;
  kpis: {
    todayCollectionPaisa: number;
    todayTransactions: number;
    todayStudents: number;
    monthCollectionPaisa: number;
    monthTransactions: number;
    monthStudents: number;
    yearCollectionPaisa: number;
    yearTransactions: number;
    totalCollectionPaisa: number;
    totalTransactions: number;
    totalPaidStudents: number;
    monthExpectedPaisa?: number;
    totalExpectedPaisa: number;
    outstandingPaisa: number;
    overpaidPaisa: number;
    netOutstandingPaisa: number;
    totalStudents: number;
    activeStudents: number;
    activeTransportStudents: number;
    inactiveStudents: number;
    transferredStudents: number;
    graduatedStudents: number;
    withdrawnStudents: number;
    newlyRegistered: number;
    promotedStudents: number;
    totalClasses: number;
    activeReceipts: number;
    monthTuitionPaisa: number;
    monthTransportPaisa: number;
    monthOtherPaisa: number;
    monthDiscountPaisa: number;
    monthTuitionCollectedPaisa: number;
    monthTransportCollectedPaisa: number;
    monthOtherCollectedPaisa: number;
  };
  last14Days: { date: string; totalPaisa: number; transactions: number }[];
  monthDaily: { date: string; totalPaisa: number; transactions: number }[];
  classCards: DashboardClassCard[];
  vanCards?: VanCard[];
  transportStudents?: DashboardTransportStudent[];
  recentPayments: {
    id: number;
    transactionNo: string;
    paymentDate: string;
    amountPaisa: number;
    method: string;
    methodLabel: string;
    studentName: string;
    registrationNo: string;
    className: string;
    receiptNo: string | null;
    receiptStatus: string | null;
  }[];
}

export interface FinancialsResponse {
  student: {
    id: number;
    registrationNo: string;
    name: string;
    fatherName: string;
    contact: string | null;
    admissionDate: string;
    classId: number | null;
    className: string | null;
    feeMethod: 'monthly' | 'class_day';
    monthlyFeePaisa: number | null;
    classDayRatePaisa: number | null;
    transportFeePaisa?: number | null;
    transportEnabled?: boolean;
    vanId?: number | null;
    vanCode?: string | null;
    vanName?: string | null;
    status: string;
    statusDate: string | null;
  };
  classOnDate: { id: number; name: string } | null;
  session?: AcademicSession | null;
  financials: Financials;
  recentPayments: Payment[];
  today: string;
  currentPeriod: string;
}

export interface PaymentCreateResult {
  duplicate: boolean;
  payment: Payment;
  receipt: Receipt;
}

export interface ClassDetailStudent {
  id: number;
  registrationNo: string;
  name: string;
  fatherName: string;
  contact: string | null;
  status: string;
  admissionDate: string;
  monthExpectedPaisa: number;
  monthPaidPaisa: number;
  expectedPaisa: number;
  paidPaisa: number;
  outstandingPaisa: number;
  paymentStatus: FeeStatus;
}

export interface ClassDetail {
  class: { id: number; name: string; active: boolean; code: string | null };
  card: DashboardClassCard | null;
  students: ClassDetailStudent[];
  recentPayments: DashboardData['recentPayments'];
  monthPayments: ClassWisePaymentRow[];
  monthLabel: string;
  date: string;
  month: string;
}

export interface DailyReport {
  kind: 'daily';
  title: string;
  date: string;
  filters: {
    date: string;
    classId: number | null;
    className: string;
    method: string | null;
    methodLabel: string;
    studentId: number | null;
    search: string | null;
    sessionId: number | null;
  };
  summary: {
    totalStudents: number;
    totalTransactions: number;
    totalCollectionPaisa: number;
    totalCollection: string;
    excludedTransactions: number;
    excludedAmountPaisa: number;
  };
  rows: {
    srNo: number;
    paymentId: number;
    transactionNo: string;
    receiptNo: string | null;
    studentName: string;
    registrationNo: string;
    fatherName: string;
    classId: number;
    className: string;
    paymentDate: string;
    amountPaisa: number;
    method: string;
    methodLabel: string;
    reference: string | null;
    remarks: string | null;
    enteredByName: string;
    createdAt: string;
  }[];
  classBreakdown: {
    classId: number;
    className: string;
    students: number;
    transactions: number;
    totalPaisa: number;
  }[];
  methodBreakdown: {
    method: string;
    methodLabel: string;
    transactions: number;
    totalPaisa: number;
  }[];
  grandTotalPaisa: number;
}

export interface MonthlyRow {
  studentId: number;
  studentName: string;
  registrationNo: string;
  fatherName: string;
  studentStatus: string;
  duesEligible: boolean;
  classId: number;
  className: string;
  monthExpectedPaisa: number;
  monthPaidPaisa: number;
  monthOverpaidPaisa: number;
  monthPaymentBasisPaisa: number;
  monthOutstandingPaisa: number;
  tuitionExpectedPaisa: number;
  transportExpectedPaisa: number;
  otherExpectedPaisa: number;
  discountPaisa: number;
  paymentDates: {
    date: string;
    amountPaisa: number;
    method: string;
    methodLabel: string;
    transactionNo: string;
    receiptNo: string | null;
  }[];
  paymentCount: number;
  overallExpectedPaisa: number;
  overallPaidPaisa: number;
  outstandingPaisa: number;
  status: FeeStatus;
  feeMethod: string | null;
}

export interface MonthlyClassSummary {
  classId: number;
  className: string;
  active: boolean;
  totalStudents: number;
  activeStudents: number;
  studentsPaid: number;
  studentsPartial: number;
  studentsNoPayment: number;
  transactions: number;
  collectionPaisa: number;
  expectedPaisa: number;
  outstandingPaisa: number;
  overpaidPaisa: number;
}

export interface MonthlyReport {
  kind: 'monthly';
  title: string;
  month: string;
  monthLabel: string;
  reconciliation: { dayWiseDifferencePaisa: number; classWiseDifferencePaisa: number };
  from: string;
  to: string;
  filters: { month: string; classId: number | null; className: string; search: string | null; sessionId?: number | null };
  summary: {
    totalStudents: number;
    activeStudents: number;
    activeTransportStudents: number;
    studentsPaid: number;
    studentsPartial: number;
    studentsNoPayment: number;
    totalTransactions: number;
    totalCollectionPaisa: number;
    totalCollection: string;
    totalExpectedPaisa: number;
    totalExpected: string;
    monthOutstandingPaisa: number;
    totalOutstandingPaisa: number;
    totalOutstanding: string;
    totalOverpaidPaisa: number;
    collectionRate: number;
    tuitionExpectedPaisa: number;
    transportExpectedPaisa: number;
    otherExpectedPaisa: number;
    discountPaisa: number;
    tuitionCollectedPaisa: number;
    transportCollectedPaisa: number;
    otherCollectedPaisa: number;
  };
  rows: MonthlyRow[];
  classSummary: MonthlyClassSummary[];
  grandTotalPaisa: number;
}

export interface ClassWiseReport {
  kind: 'class-wise';
  title: string;
  from: string;
  to: string;
  filters: { from: string; to: string; classId: number | null; className: string; sessionId?: number | null };
  classes: {
    classId: number;
    className: string;
    active: boolean;
    totalStudents: number;
    studentsPaid: number;
    transactions: number;
    collectionPaisa: number;
    expectedPaisa: number;
    outstandingPaisa: number;
    lifetimeExpectedPaisa?: number;
    lifetimePaidPaisa?: number;
    studentsWithOutstanding: number;
    detail: {
      studentId: number;
      studentName: string;
      registrationNo: string;
      fatherName: string;
      studentStatus: string;
      expectedPaisa: number;
      paidPaisa: number;
      outstandingPaisa: number;
      lifetimeExpectedPaisa?: number;
      lifetimePaidPaisa?: number;
      payments?: ClassWisePaymentRow[];
      status: FeeStatus;
    }[];
  }[];
  totals: {
    totalStudents: number;
    studentsPaid: number;
    transactions: number;
    collectionPaisa: number;
    expectedPaisa: number;
    outstandingPaisa: number;
    lifetimeExpectedPaisa?: number;
    lifetimePaidPaisa?: number;
    studentsWithOutstanding: number;
  };
  paymentGroups?: {
    byDay: ClassWisePaymentGroup[];
    byMonth: ClassWisePaymentGroup[];
  };
  grandTotalPaisa: number;
}

export interface ClassWisePaymentGroup {
  key: string;
  label: string;
  students: number;
  transactions: number;
  amountPaisa: number;
  rows: (ClassWisePaymentRow & { groupLabel: string; className: string })[];
}

export interface ClassWisePaymentRow {
  id: number;
  paymentDate: string;
  amountPaisa: number;
  method: string;
  methodLabel: string;
  receiptNo: string | null;
  transactionNo: string;
  reference: string | null;
  remarks: string | null;
  studentName?: string;
  registrationNo?: string;
}

export interface FeeStructure {
  id: number;
  scope: 'class' | 'student';
  classId: number | null;
  className: string | null;
  studentId: number | null;
  studentName: string | null;
  registrationNo: string | null;
  category: 'tuition' | 'transport' | 'other';
  method: 'monthly' | 'class_day';
  amountPaisa: number;
  discountPaisa: number;
  isExempt: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
  createdAt: string;
}

export interface FeeSummaryClass extends MonthlyClassSummary {
  feeStructure: {
    id: number;
    method: 'monthly' | 'class_day';
    amountPaisa: number;
    effectiveFrom: string;
    effectiveTo: string | null;
  } | null;
  studentOverrides: number;
  classDays: number;
}

export interface AuditRow {
  id: number;
  userId: number | null;
  userName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

export interface Role {
  id: number;
  name: string;
  label: string;
  description: string | null;
  permissions: string[];
  userCount: number;
  immutable: boolean;
}

export interface SearchResults {
  query: string;
  students: {
    id: number;
    registrationNo: string;
    name: string;
    fatherName: string;
    className: string | null;
    status: string;
  }[];
  payments: {
    id: number;
    transactionNo: string;
    receiptNo: string | null;
    paymentDate: string;
    amountPaisa: number;
    studentName: string;
    registrationNo: string;
    status: string;
  }[];
  classes: { id: number; name: string; active: number }[];
}

export interface SessionMonthRow {
  period: string;
  monthLabel: string;
  expectedPaisa: number;
  collectedPaisa: number;
  outstandingPaisa: number;
  transactions: number;
  tuitionPaisa: number;
  transportPaisa: number;
  otherPaisa: number;
  discountPaisa: number;
}

export interface SessionClassRow {
  classId: number;
  className: string;
  sortOrder: number;
  students: number;
  expectedPaisa: number;
  collectedPaisa: number;
  outstandingPaisa: number;
  transactions: number;
  tuitionPaisa: number;
  transportPaisa: number;
  otherPaisa: number;
  discountPaisa: number;
}

export interface SessionReport {
  session: AcademicSession;
  counts: {
    total: number;
    enrolled: number;
    admitted: number;
    promoted: number;
    repeated: number;
    graduated: number;
    withdrawn: number;
  };
  money: {
    expectedPaisa: number;
    collectedPaisa: number;
    outstandingPaisa: number;
    tuitionPaisa: number;
    transportPaisa: number;
    otherPaisa: number;
    discountPaisa: number;
    netExpectedPaisa: number;
    tuitionCollectedPaisa: number;
    transportCollectedPaisa: number;
    otherCollectedPaisa: number;
  };
  months: SessionMonthRow[];
  classes: SessionClassRow[];
  generatedAt: string;
}

export interface SessionStudent {
  studentId: number;
  registrationNo: string;
  name: string;
  fatherName: string;
  contact: string | null;
  studentStatus: string;
  admissionDate: string;
  classId: number;
  className: string;
  enrollmentStatus: string;
  enrolledOn: string;
  completedOn: string | null;
  outcome: string | null;
}

export interface PromotionPreviewRow {
  studentId: number;
  registrationNo: string;
  studentName: string;
  fatherName: string;
  studentStatus: string;
  fromClassId: number;
  fromClassName: string;
  fromClassSort: number;
  toClassId: number | null;
  toClassName: string | null;
  decision: 'promote' | 'repeat' | 'graduate' | 'withdraw';
  isFinal: boolean;
  alreadyPromoted: boolean;
  alreadyEnrolled: boolean;
  warning: string | null;
}

export interface PromotionPreview {
  fromSession: AcademicSession;
  toSession: AcademicSession;
  rows: PromotionPreviewRow[];
  summary: {
    total: number;
    promote: number;
    graduate: number;
    alreadyPromoted: number;
    alreadyEnrolled: number;
  };
}

export interface PromotionBatch {
  id: number;
  fromSessionId: number;
  fromSessionName: string;
  toSessionId: number;
  toSessionName: string;
  status: 'applied' | 'reverted';
  notes: string | null;
  createdAt: string;
  appliedAt: string | null;
  appliedByName: string | null;
  createdByName: string | null;
  revertedAt: string | null;
  revertedByName: string | null;
}

export interface PromotionApplyResult {
  batch: PromotionBatch;
  records: {
    recordId: number;
    studentId: number;
    studentName: string;
    decision: string;
    fromClassId: number;
    fromClassName: string | null;
    toClassId: number | null;
    toClassName: string | null;
  }[];
  summary: {
    total: number;
    promoted: number;
    repeated: number;
    graduated: number;
    withdrawn: number;
  };
}
