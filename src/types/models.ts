export type UserRole = 'admin' | 'manager' | 'employee';
export type UserStatus = 'Active' | 'Suspended';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  status?: UserStatus;
  avatarUrl: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  employeeId?: number | null;
}

export interface ManagedUser extends UserProfile {
  status: UserStatus;
  notes: string | null;
  invitedBy: string | null;
  isPendingInvite: boolean;
  employeeName?: string | null;
  employeeCode?: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServicePackage {
  id: number;
  code: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  features: string[];
  price: string | null;
  billingCycle: string;
  duration: string;
  imageUrl: string | null;
  accentColor: string;
  isActive: boolean;
  sortOrder: number;
  clientCount?: number;
  projectCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Employee {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  email: string;
  phone: string;
  address: string | null;
  gender: string | null;
  dateOfBirth: string | null;
  position: string;
  department: string;
  employmentType: 'Full-time' | 'Part-time' | 'Freelance' | 'Internship';
  hiringDate: string;
  monthlySalary: string | null;
  status: 'Active' | 'Inactive' | 'On Leave';
  skills: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Client {
  id: number;
  clientCode: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  whatsapp: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  clientType: 'Individual' | 'Company';
  industry: string | null;
  registrationDate: string;
  packageId: number | null;
  packageTitle?: string | null;
  packageCode?: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  contractAmount: string | null;
  paymentStatus: 'Paid' | 'Pending' | 'Partially Paid';
  status: 'Active' | 'Inactive' | 'Prospect';
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: number;
  projectCode: string;
  title: string;
  description: string | null;
  clientId: number;
  clientName?: string | null;
  packageId: number | null;
  packageTitle?: string | null;
  employeeId: number | null;
  employeeName?: string | null;
  status: 'Active' | 'Completed' | 'Pending' | 'Cancelled';
  budget: string | null;
  startDate: string;
  deadline: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: number;
  paymentCode: string;
  clientId: number;
  clientName?: string | null;
  projectId: number | null;
  projectTitle?: string | null;
  invoiceId?: number | null;
  invoiceCode?: string | null;
  clientCode?: string | null;
  amount: string;
  paymentDate: string;
  method: string;
  status: 'Paid' | 'Pending' | 'Partially Paid';
  reference: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  id: number;
  title: string;
  category: string;
  vendor?: string | null;
  amount: string;
  expenseDate: string;
  paymentMethod?: string | null;
  reference?: string | null;
  status?: 'Paid' | 'Pending';
  isRecurring?: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Revenue {
  id: number;
  revenueCode: string;
  title: string;
  category: string;
  source: string | null;
  amount: string;
  revenueDate: string;
  paymentMethod: string;
  reference: string | null;
  status: 'Received' | 'Pending';
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Activity {
  id: number;
  action: string;
  entityType: string;
  entityId: number | null;
  description: string;
  actorEmail: string | null;
  createdAt: string;
}

export interface CompanySettings {
  id: number;
  companyName: string;
  logoUrl: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  description: string | null;
  currency: string;
  dateFormat: string;
  language: 'fr' | 'en';
  theme: 'light' | 'dark';
  notifyNewClients: boolean;
  notifyPayments: boolean;
  notifyDeadlines: boolean;
  notifyTasks?: boolean;
  notifyUnpaidInvoices?: boolean;
  deadlineAlertDays?: number;
  updatedAt: string;
}

export interface DashboardData {
  kpis: {
    totalClients: number;
    clientsDelta: number | null;
    totalEmployees: number;
    employeesDelta: number | null;
    activeProjects: number;
    totalRevenue: number;
    revenueDelta: number | null;
    monthlyRevenue: number;
    monthlyRevenueDelta: number | null;
    pendingPayments: number;
    pendingPaymentsCount: number;
    completedProjects: number;
    activePackages: number;
  };
  revenueEvolution: { month: string; current: number; previous: number }[];
  clientGrowth: { month: string; clients: number; newClients: number }[];
  serviceDistribution: { name: string; code: string; value: number; percentage: number; color: string }[];
  projectStatus: { name: string; key: string; value: number; color: string }[];
  monthlyPerformance: { month: string; revenue: number; expenses: number; profit: number }[];
  recentClients: Client[];
  recentEmployees: Employee[];
  latestProjects: Project[];
  recentPayments: Payment[];
  upcomingDeadlines: Project[];
  activities: Activity[];
}

export interface ReportsData {
  summary: {
    totalRevenue: number;
    paidAmount: number;
    pendingAmount: number;
    totalContracts: number;
    totalClients: number;
    totalEmployees: number;
    activeEmployees: number;
    totalPayroll: number;
    completedProjects: number;
    activeProjects: number;
    totalProjects: number;
    completionRate: number;
    totalExpenses: number;
    netProfit: number;
  };
  clients: Client[];
  employees: Employee[];
  projects: Project[];
  payments: Payment[];
  packagePerformance: {
    id: number;
    code: string;
    title: string;
    clientCount: number;
    projectCount: number;
    revenue: number;
    active: boolean;
  }[];
  monthlyRevenue: { month: string; revenue: number; expenses: number; profit: number; clients: number }[];
}

export interface CalendarEvent {
  id: number;
  eventCode: string;
  title: string;
  description: string | null;
  eventType: 'appointment' | 'meeting' | 'deadline';
  status: 'Scheduled' | 'Completed' | 'Cancelled';
  priority: 'Low' | 'Normal' | 'High';
  startDate: string;
  startTime: string | null;
  endDate: string | null;
  endTime: string | null;
  allDay: boolean;
  location: string | null;
  meetingUrl: string | null;
  clientId: number | null;
  clientName?: string | null;
  employeeId: number | null;
  employeeName?: string | null;
  projectId: number | null;
  projectTitle?: string | null;
  color: string;
  source?: 'event' | 'project';
  createdAt: string;
  updatedAt: string;
}

export interface QuoteItem {
  id?: number;
  quoteId?: number;
  packageId: number | null;
  description: string;
  details: string | null;
  quantity: number | string;
  unit: string;
  unitPrice: number | string;
  lineTotal: number | string;
  sortOrder?: number;
}

export interface Quote {
  id: number;
  quoteCode: string;
  title: string;
  clientId: number | null;
  clientName?: string | null;
  recipientName: string;
  recipientContact: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  recipientAddress: string | null;
  issueDate: string;
  validUntil: string | null;
  status: 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired';
  currency: string;
  discountType: 'percent' | 'fixed';
  discountValue: string;
  taxRate: string;
  subtotal: string;
  discountAmount: string;
  taxableAmount: string;
  taxAmount: string;
  totalAmount: string;
  paymentTerms: string | null;
  notes: string | null;
  items: QuoteItem[];
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  id?: number;
  invoiceId?: number;
  packageId: number | null;
  description: string;
  details: string | null;
  quantity: number | string;
  unit: string;
  unitPrice: number | string;
  lineTotal: number | string;
  sortOrder?: number;
}

export interface Invoice {
  id: number;
  invoiceCode: string;
  quoteId: number | null;
  quoteCode?: string | null;
  clientId: number | null;
  clientName?: string | null;
  title: string;
  recipientName: string;
  recipientContact: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  recipientAddress: string | null;
  recipientTaxId: string | null;
  issueDate: string;
  dueDate: string | null;
  paidAt: string | null;
  paymentMethod: string | null;
  status: 'Draft' | 'Sent' | 'Paid' | 'Partially Paid' | 'Overdue' | 'Cancelled';
  currency: string;
  discountType: 'percent' | 'fixed';
  discountValue: string;
  taxRate: string;
  subtotal: string;
  discountAmount: string;
  taxableAmount: string;
  taxAmount: string;
  totalAmount: string;
  amountPaid: string;
  balanceDue: string;
  paymentTerms: string | null;
  notes: string | null;
  items: InvoiceItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ClientDetailResponse {
  client: Client;
  servicePackage: ServicePackage | null;
  projects: Project[];
  payments: Payment[];
}

export interface SearchResults {
  clients: { id: number; label: string; sub: string }[];
  employees: { id: number; label: string; sub: string }[];
  projects: { id: number; label: string; sub: string }[];
  packages: { id: number; label: string; sub: string }[];
  events: { id: number; label: string; sub: string }[];
  quotes: { id: number; label: string; sub: string }[];
  invoices: { id: number; label: string; sub: string }[];
  documents?: { id: number; label: string; sub: string }[];
}

export interface ClientPaymentSummary {
  clientId: number;
  clientCode: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  contractAmount: number;
  invoicedAmount: number;
  totalDue: number;
  totalPaid: number;
  pendingAmount: number;
  balanceDue: number;
  collectionRate: number;
  paymentStatus: 'Paid' | 'Partially Paid' | 'Pending';
  invoiceCount: number;
  openInvoicesCount: number;
  overdueInvoicesCount: number;
  paymentCount: number;
  lastPaymentDate: string | null;
}

export interface PaymentsSummaryResponse {
  kpis: {
    totalDue: number;
    totalCollected: number;
    totalPending: number;
    totalBalance: number;
    partialClientsCount: number;
    overdueInvoicesCount: number;
    paymentsCount: number;
  };
  clients: ClientPaymentSummary[];
  openInvoices: Invoice[];
}

export interface FinanceOverviewResponse {
  year: number;
  availableYears: number[];
  includePayroll: boolean;
  kpis: {
    totalRevenue: number;
    clientPaymentsTotal: number;
    directRevenuesTotal: number;
    pendingRevenue: number;
    totalExpenses: number;
    recordedExpensesTotal: number;
    payrollAnnualized: number;
    payrollMonthly: number;
    pendingExpenses: number;
    netProfit: number;
    profitMargin: number;
    bestMonth: { label: string; profit: number } | null;
    avgMonthlyRevenue: number;
    avgMonthlyExpenses: number;
  };
  monthly: {
    month: string;
    label: string;
    clientPayments: number;
    directRevenues: number;
    revenue: number;
    recordedExpenses: number;
    payroll: number;
    expenses: number;
    profit: number;
    margin: number;
  }[];
  revenueBreakdown: { name: string; value: number; percentage: number; color: string }[];
  expenseBreakdown: { name: string; count: number; value: number; percentage: number; color: string }[];
  topClients: { clientId: number; clientName: string; totalPaid: number; count: number }[];
  ledger: {
    id: string;
    date: string;
    type: 'inflow' | 'outflow';
    origin: 'payment' | 'revenue' | 'expense';
    code: string;
    title: string;
    category: string;
    counterparty: string;
    method: string;
    status: string;
    amount: number;
  }[];
}

export type DocumentCategory = 'contracts' | 'quotes' | 'invoices' | 'clients';
export type DocumentStatus = 'Draft' | 'Active' | 'Signed' | 'Archived' | 'Expired';
export type FolderCategory = DocumentCategory | 'general';

export interface DocumentFolder {
  id: number;
  name: string;
  category: FolderCategory;
  color: string;
  parentId: number | null;
  clientId: number | null;
  clientName?: string | null;
  description: string | null;
  documentCount?: number;
  totalBytes?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredDocument {
  id: number;
  documentCode: string;
  title: string;
  description: string | null;
  category: DocumentCategory;
  status: DocumentStatus;
  folderId: number | null;
  folderName?: string | null;
  folderColor?: string | null;
  clientId: number | null;
  clientName?: string | null;
  projectId: number | null;
  projectTitle?: string | null;
  quoteId: number | null;
  quoteCode?: string | null;
  invoiceId: number | null;
  invoiceCode?: string | null;
  fileName: string;
  fileExtension: string;
  mimeType: string;
  sizeBytes: number;
  tags: string[];
  expiresAt: string | null;
  uploadedBy: string | null;
  isStarred: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StorageSummary {
  totalFiles: number;
  totalBytes: number;
  starredCount: number;
  activeContractsCount: number;
  expiringSoonCount: number;
  linkedQuotesCount: number;
  linkedInvoicesCount: number;
  byCategory: {
    category: DocumentCategory;
    count: number;
    bytes: number;
  }[];
}

export interface AiConversation {
  id: number;
  userId: number;
  title: string;
  messageCount?: number;
  lastMessagePreview?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface AiSnapshotSummary {
  generatedAt: string;
  currency: string;
  role: UserRole;
  clientsCount: number;
  activeProjectsCount: number;
  upcomingEventsCount: number;
  expiringContractsCount: number;
  documentsCount: number;
  // Admin & Manager only
  revenueThisYear?: number;
  expensesThisYear?: number;
  netProfitThisYear?: number;
  profitMargin?: number;
  pendingPayments?: number;
  overdueInvoicesCount?: number;
  // Admin only
  activeEmployeesCount?: number;
  monthlyPayroll?: number;
}

export type MarketingContentType = 'social' | 'seo' | 'campaign';
export type MarketingContentStatus = 'Draft' | 'Review' | 'Approved' | 'Published';

export interface SocialGeneratedData {
  title: string;
  hook: string;
  caption: string;
  callToAction: string;
  hashtags: string[];
  visualBrief: string;
  bestTimeToPost: string;
  formatIdea: string;
  carouselSlides?: { slide: number; title: string; text: string }[];
  variations?: { label: string; text: string }[];
}

export interface SeoGeneratedData {
  title: string;
  metaTitle: string;
  metaDescription: string;
  slug: string;
  searchIntent: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  outline: { level: string; heading: string; notes: string }[];
  articleMarkdown: string;
  faq: { question: string; answer: string }[];
  internalLinkIdeas: string[];
  wordCountEstimate: number;
}

export interface CampaignGeneratedData {
  title: string;
  campaignName: string;
  platform: string;
  objective: string;
  targetAudience: string;
  keyAngles: string[];
  adVariations: {
    variant: string;
    headlines: string[];
    descriptions: string[];
    callToAction: string;
    visualDirection: string;
  }[];
  targetingKeywords: string[];
  negativeKeywords: string[];
  budgetRecommendation: string;
  kpiTargets: string[];
  abTestIdeas: string[];
}

export interface MarketingContent {
  id: number;
  contentCode: string;
  contentType: MarketingContentType;
  title: string;
  platform: string | null;
  tone: string;
  language: string;
  objective: string | null;
  targetAudience: string | null;
  brief: string;
  keywords: string | null;
  status: MarketingContentStatus;
  clientId: number | null;
  clientName?: string | null;
  projectId: number | null;
  projectTitle?: string | null;
  createdByUserId: number | null;
  createdByEmail: string | null;
  generatedData: SocialGeneratedData | SeoGeneratedData | CampaignGeneratedData | Record<string, unknown>;
  fullText: string;
  modelUsed: string;
  scheduledDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ExportEntityType =
  | 'clients'
  | 'employees'
  | 'projects'
  | 'payments'
  | 'expenses'
  | 'revenues'
  | 'quotes'
  | 'invoices'
  | 'events'
  | 'packages'
  | 'marketing_contents';

export type ImportEntityType = 'clients' | 'employees' | 'projects' | 'payments' | 'expenses' | 'revenues';

export interface DataOverviewItem {
  entity: ExportEntityType;
  count: number;
  canImport: boolean;
}

export interface ImportRowError {
  row: number;
  message: string;
}

export interface ImportResultResponse {
  dryRun: boolean;
  entity: ImportEntityType;
  total: number;
  valid: number;
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: ImportRowError[];
}

export type NotificationCategory = 'new_client' | 'deadline' | 'task' | 'invoice_unpaid';
export type NotificationSeverity = 'info' | 'warning' | 'critical' | 'success';

export interface NotificationItem {
  key: string;
  id?: number;
  source: 'auto' | 'custom';
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  entityType: string | null;
  entityId: number | null;
  route: AppRoute;
  dueDate: string | null;
  amount: number | null;
  isRead: boolean;
  isDismissed: boolean;
  isCompleted: boolean;
  createdAt: string;
}

export interface NotificationsSummary {
  total: number;
  unread: number;
  critical: number;
  dismissed: number;
  byCategory: {
    new_client: number;
    deadline: number;
    task: number;
    invoice_unpaid: number;
  };
  unreadByCategory: {
    new_client: number;
    deadline: number;
    task: number;
    invoice_unpaid: number;
  };
}

export interface NotificationsPreferences {
  notifyNewClients: boolean;
  notifyPayments: boolean;
  notifyDeadlines: boolean;
  notifyTasks: boolean;
  notifyUnpaidInvoices: boolean;
  deadlineAlertDays: number;
}

export interface NotificationsResponse {
  notifications: NotificationItem[];
  summary: NotificationsSummary;
  preferences: NotificationsPreferences;
}

export type AppRoute =
  | 'dashboard'
  | 'employees'
  | 'clients'
  | 'quotes'
  | 'invoices'
  | 'payments'
  | 'finances'
  | 'storage'
  | 'calendar'
  | 'packages'
  | 'reports'
  | 'notifications'
  | 'data'
  | 'assistant'
  | 'studio'
  | 'users'
  | 'settings';
