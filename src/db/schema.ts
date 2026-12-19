import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('employee'),
  status: text('status').notNull().default('Active'),
  avatarUrl: text('avatar_url'),
  phone: text('phone'),
  jobTitle: text('job_title'),
  employeeId: integer('employee_id').references(() => employees.id, { onDelete: 'set null' }),
  notes: text('notes'),
  invitedBy: text('invited_by'),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const packages = pgTable('packages', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  description: text('description').notNull(),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  price: numeric('price', { precision: 12, scale: 2 }),
  billingCycle: text('billing_cycle').notNull().default('Mensuel'),
  duration: text('duration').notNull().default('À définir'),
  imageUrl: text('image_url'),
  accentColor: text('accent_color').notNull().default('#2563EB'),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  employeeCode: text('employee_code').notNull().unique(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  photoUrl: text('photo_url'),
  email: text('email').notNull().unique(),
  phone: text('phone').notNull(),
  address: text('address'),
  gender: text('gender'),
  dateOfBirth: text('date_of_birth'),
  position: text('position').notNull(),
  department: text('department').notNull(),
  employmentType: text('employment_type').notNull().default('Full-time'),
  hiringDate: text('hiring_date').notNull(),
  monthlySalary: numeric('monthly_salary', { precision: 12, scale: 2 }),
  status: text('status').notNull().default('Active'),
  skills: text('skills'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clients = pgTable('clients', {
  id: serial('id').primaryKey(),
  clientCode: text('client_code').notNull().unique(),
  companyName: text('company_name').notNull(),
  contactPerson: text('contact_person').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  whatsapp: text('whatsapp'),
  address: text('address'),
  city: text('city'),
  country: text('country').default('Maroc'),
  clientType: text('client_type').notNull().default('Company'),
  industry: text('industry'),
  registrationDate: text('registration_date').notNull(),
  packageId: integer('package_id').references(() => packages.id, { onDelete: 'set null' }),
  contractStartDate: text('contract_start_date'),
  contractEndDate: text('contract_end_date'),
  contractAmount: numeric('contract_amount', { precision: 12, scale: 2 }).default('0'),
  paymentStatus: text('payment_status').notNull().default('Pending'),
  status: text('status').notNull().default('Active'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  projectCode: text('project_code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  clientId: integer('client_id')
    .references(() => clients.id, { onDelete: 'cascade' })
    .notNull(),
  packageId: integer('package_id').references(() => packages.id, { onDelete: 'set null' }),
  employeeId: integer('employee_id').references(() => employees.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('Active'),
  budget: numeric('budget', { precision: 12, scale: 2 }).default('0'),
  startDate: text('start_date').notNull(),
  deadline: text('deadline'),
  completedAt: text('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  paymentCode: text('payment_code').notNull().unique(),
  clientId: integer('client_id')
    .references(() => clients.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paymentDate: text('payment_date').notNull(),
  method: text('method').notNull().default('Virement bancaire'),
  status: text('status').notNull().default('Paid'),
  reference: text('reference'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Opérations'),
  vendor: text('vendor'),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  expenseDate: text('expense_date').notNull(),
  paymentMethod: text('payment_method').notNull().default('Virement bancaire'),
  reference: text('reference'),
  status: text('status').notNull().default('Paid'),
  isRecurring: boolean('is_recurring').notNull().default(false),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const revenues = pgTable('revenues', {
  id: serial('id').primaryKey(),
  revenueCode: text('revenue_code').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Autre revenu'),
  source: text('source'),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  revenueDate: text('revenue_date').notNull(),
  paymentMethod: text('payment_method').notNull().default('Virement bancaire'),
  reference: text('reference'),
  status: text('status').notNull().default('Received'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const activities = pgTable('activities', {
  id: serial('id').primaryKey(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  description: text('description').notNull(),
  actorEmail: text('actor_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const companySettings = pgTable('company_settings', {
  id: serial('id').primaryKey(),
  companyName: text('company_name').notNull().default('Expert Digital'),
  logoUrl: text('logo_url'),
  email: text('email'),
  phone: text('phone'),
  address: text('address'),
  website: text('website'),
  description: text('description'),
  currency: text('currency').notNull().default('MAD'),
  dateFormat: text('date_format').notNull().default('DD/MM/YYYY'),
  language: text('language').notNull().default('fr'),
  theme: text('theme').notNull().default('light'),
  notifyNewClients: boolean('notify_new_clients').notNull().default(true),
  notifyPayments: boolean('notify_payments').notNull().default(true),
  notifyDeadlines: boolean('notify_deadlines').notNull().default(true),
  notifyTasks: boolean('notify_tasks').notNull().default(true),
  notifyUnpaidInvoices: boolean('notify_unpaid_invoices').notNull().default(true),
  deadlineAlertDays: integer('deadline_alert_days').notNull().default(7),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  eventCode: text('event_code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  eventType: text('event_type').notNull().default('meeting'),
  status: text('status').notNull().default('Scheduled'),
  priority: text('priority').notNull().default('Normal'),
  startDate: text('start_date').notNull(),
  startTime: text('start_time'),
  endDate: text('end_date'),
  endTime: text('end_time'),
  allDay: boolean('all_day').notNull().default(false),
  location: text('location'),
  meetingUrl: text('meeting_url'),
  clientId: integer('client_id').references(() => clients.id, { onDelete: 'set null' }),
  employeeId: integer('employee_id').references(() => employees.id, { onDelete: 'set null' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  color: text('color').notNull().default('#2563EB'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const quotes = pgTable('quotes', {
  id: serial('id').primaryKey(),
  quoteCode: text('quote_code').notNull().unique(),
  title: text('title').notNull(),
  clientId: integer('client_id').references(() => clients.id, { onDelete: 'set null' }),
  recipientName: text('recipient_name').notNull(),
  recipientContact: text('recipient_contact'),
  recipientEmail: text('recipient_email'),
  recipientPhone: text('recipient_phone'),
  recipientAddress: text('recipient_address'),
  issueDate: text('issue_date').notNull(),
  validUntil: text('valid_until'),
  status: text('status').notNull().default('Draft'),
  currency: text('currency').notNull().default('MAD'),
  discountType: text('discount_type').notNull().default('percent'),
  discountValue: numeric('discount_value', { precision: 12, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('20'),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  taxableAmount: numeric('taxable_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  paymentTerms: text('payment_terms'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const quoteItems = pgTable('quote_items', {
  id: serial('id').primaryKey(),
  quoteId: integer('quote_id')
    .references(() => quotes.id, { onDelete: 'cascade' })
    .notNull(),
  packageId: integer('package_id').references(() => packages.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  details: text('details'),
  quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull().default('1'),
  unit: text('unit').notNull().default('Forfait'),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull().default('0'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const aiConversations = pgTable('ai_conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiMessages = pgTable('ai_messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => aiConversations.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown> | null>().default(null),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketingContents = pgTable('marketing_contents', {
  id: serial('id').primaryKey(),
  contentCode: text('content_code').notNull().unique(),
  contentType: text('content_type').notNull(), // 'social' | 'seo' | 'campaign'
  title: text('title').notNull(),
  platform: text('platform'), // e.g. 'LinkedIn', 'Instagram', 'Google Ads', 'Blog'
  tone: text('tone').notNull().default('Professionnel'),
  language: text('language').notNull().default('fr'),
  objective: text('objective'),
  targetAudience: text('target_audience'),
  brief: text('brief').notNull(),
  keywords: text('keywords'),
  status: text('status').notNull().default('Draft'), // 'Draft' | 'Review' | 'Approved' | 'Published'
  clientId: integer('client_id').references(() => clients.id, { onDelete: 'set null' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdByEmail: text('created_by_email'),
  generatedData: jsonb('generated_data').$type<Record<string, unknown>>().notNull(),
  fullText: text('full_text').notNull(),
  modelUsed: text('model_used').notNull().default('gemini-helium'),
  scheduledDate: text('scheduled_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documentFolders = pgTable('document_folders', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull().default('general'),
  color: text('color').notNull().default('#2563EB'),
  parentId: integer('parent_id'),
  clientId: integer('client_id').references(() => clients.id, { onDelete: 'set null' }),
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  documentCode: text('document_code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  category: text('category').notNull().default('clients'),
  status: text('status').notNull().default('Active'),
  folderId: integer('folder_id').references(() => documentFolders.id, { onDelete: 'set null' }),
  clientId: integer('client_id').references(() => clients.id, { onDelete: 'set null' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  quoteId: integer('quote_id').references(() => quotes.id, { onDelete: 'set null' }),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
  fileName: text('file_name').notNull(),
  fileExtension: text('file_extension').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  expiresAt: text('expires_at'),
  uploadedBy: text('uploaded_by'),
  isStarred: boolean('is_starred').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documentBlobs = pgTable('document_blobs', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  contentBase64: text('content_base64').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documentFoldersRelations = relations(documentFolders, ({ one, many }) => ({
  client: one(clients, {
    fields: [documentFolders.clientId],
    references: [clients.id],
  }),
  documents: many(documents),
}));

export const documentsRelations = relations(documents, ({ one }) => ({
  folder: one(documentFolders, {
    fields: [documents.folderId],
    references: [documentFolders.id],
  }),
  client: one(clients, {
    fields: [documents.clientId],
    references: [clients.id],
  }),
  project: one(projects, {
    fields: [documents.projectId],
    references: [projects.id],
  }),
  quote: one(quotes, {
    fields: [documents.quoteId],
    references: [quotes.id],
  }),
  invoice: one(invoices, {
    fields: [documents.invoiceId],
    references: [invoices.id],
  }),
  blob: one(documentBlobs, {
    fields: [documents.id],
    references: [documentBlobs.documentId],
  }),
}));

export const documentBlobsRelations = relations(documentBlobs, ({ one }) => ({
  document: one(documents, {
    fields: [documentBlobs.documentId],
    references: [documents.id],
  }),
}));

export const quotesRelations = relations(quotes, ({ one, many }) => ({
  client: one(clients, {
    fields: [quotes.clientId],
    references: [clients.id],
  }),
  items: many(quoteItems),
  invoices: many(invoices),
  documents: many(documents),
}));

export const quoteItemsRelations = relations(quoteItems, ({ one }) => ({
  quote: one(quotes, {
    fields: [quoteItems.quoteId],
    references: [quotes.id],
  }),
  servicePackage: one(packages, {
    fields: [quoteItems.packageId],
    references: [packages.id],
  }),
}));

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceCode: text('invoice_code').notNull().unique(),
  quoteId: integer('quote_id').references(() => quotes.id, { onDelete: 'set null' }),
  clientId: integer('client_id').references(() => clients.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  recipientName: text('recipient_name').notNull(),
  recipientContact: text('recipient_contact'),
  recipientEmail: text('recipient_email'),
  recipientPhone: text('recipient_phone'),
  recipientAddress: text('recipient_address'),
  recipientTaxId: text('recipient_tax_id'),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date'),
  paidAt: text('paid_at'),
  paymentMethod: text('payment_method').default('Virement bancaire'),
  status: text('status').notNull().default('Draft'),
  currency: text('currency').notNull().default('MAD'),
  discountType: text('discount_type').notNull().default('percent'),
  discountValue: numeric('discount_value', { precision: 12, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('20'),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  taxableAmount: numeric('taxable_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0'),
  balanceDue: numeric('balance_due', { precision: 12, scale: 2 }).notNull().default('0'),
  paymentTerms: text('payment_terms'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const invoiceItems = pgTable('invoice_items', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id, { onDelete: 'cascade' })
    .notNull(),
  packageId: integer('package_id').references(() => packages.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  details: text('details'),
  quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull().default('1'),
  unit: text('unit').notNull().default('Forfait'),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull().default('0'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  client: one(clients, {
    fields: [invoices.clientId],
    references: [clients.id],
  }),
  quote: one(quotes, {
    fields: [invoices.quoteId],
    references: [quotes.id],
  }),
  items: many(invoiceItems),
  payments: many(payments),
  documents: many(documents),
}));

export const invoiceItemsRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoiceItems.invoiceId],
    references: [invoices.id],
  }),
  servicePackage: one(packages, {
    fields: [invoiceItems.packageId],
    references: [packages.id],
  }),
}));

export const eventsRelations = relations(events, ({ one }) => ({
  client: one(clients, {
    fields: [events.clientId],
    references: [clients.id],
  }),
  employee: one(employees, {
    fields: [events.employeeId],
    references: [employees.id],
  }),
  project: one(projects, {
    fields: [events.projectId],
    references: [projects.id],
  }),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  servicePackage: one(packages, {
    fields: [clients.packageId],
    references: [packages.id],
  }),
  projects: many(projects),
  payments: many(payments),
  events: many(events),
  quotes: many(quotes),
  invoices: many(invoices),
  documents: many(documents),
  folders: many(documentFolders),
  marketingContents: many(marketingContents),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  client: one(clients, {
    fields: [projects.clientId],
    references: [clients.id],
  }),
  servicePackage: one(packages, {
    fields: [projects.packageId],
    references: [packages.id],
  }),
  assignee: one(employees, {
    fields: [projects.employeeId],
    references: [employees.id],
  }),
  payments: many(payments),
  events: many(events),
  documents: many(documents),
  marketingContents: many(marketingContents),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  client: one(clients, {
    fields: [payments.clientId],
    references: [clients.id],
  }),
  project: one(projects, {
    fields: [payments.projectId],
    references: [projects.id],
  }),
  invoice: one(invoices, {
    fields: [payments.invoiceId],
    references: [invoices.id],
  }),
}));

export const packagesRelations = relations(packages, ({ many }) => ({
  clients: many(clients),
  projects: many(projects),
  quoteItems: many(quoteItems),
  invoiceItems: many(invoiceItems),
}));

export const aiConversationsRelations = relations(aiConversations, ({ one, many }) => ({
  user: one(users, {
    fields: [aiConversations.userId],
    references: [users.id],
  }),
  messages: many(aiMessages),
}));

export const aiMessagesRelations = relations(aiMessages, ({ one }) => ({
  conversation: one(aiConversations, {
    fields: [aiMessages.conversationId],
    references: [aiConversations.id],
  }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  employee: one(employees, {
    fields: [users.employeeId],
    references: [employees.id],
  }),
  aiConversations: many(aiConversations),
  marketingContents: many(marketingContents),
}));

export const marketingContentsRelations = relations(marketingContents, ({ one }) => ({
  client: one(clients, {
    fields: [marketingContents.clientId],
    references: [clients.id],
  }),
  project: one(projects, {
    fields: [marketingContents.projectId],
    references: [projects.id],
  }),
  createdBy: one(users, {
    fields: [marketingContents.createdByUserId],
    references: [users.id],
  }),
}));

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  notifKey: text('notif_key').unique(),
  category: text('category').notNull(), // 'new_client' | 'deadline' | 'task' | 'invoice_unpaid'
  severity: text('severity').notNull().default('info'), // 'info' | 'warning' | 'critical' | 'success'
  title: text('title').notNull(),
  message: text('message').notNull(),
  targetRole: text('target_role').notNull().default('all'), // 'all' | 'admin_manager' | 'admin'
  assignedUserId: integer('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
  entityType: text('entity_type'),
  entityId: integer('entity_id'),
  route: text('route').notNull().default('dashboard'),
  dueDate: text('due_date'),
  isCompleted: boolean('is_completed').notNull().default(false),
  createdByEmail: text('created_by_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notificationReads = pgTable(
  'notification_reads',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    notifKey: text('notif_key').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    isDismissed: boolean('is_dismissed').notNull().default(false),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('notification_reads_user_key_idx').on(table.userId, table.notifKey)],
);

export const notificationsRelations = relations(notifications, ({ one }) => ({
  assignedUser: one(users, {
    fields: [notifications.assignedUserId],
    references: [users.id],
  }),
}));

export const notificationReadsRelations = relations(notificationReads, ({ one }) => ({
  user: one(users, {
    fields: [notificationReads.userId],
    references: [users.id],
  }),
}));

export const employeesRelations = relations(employees, ({ many }) => ({
  projects: many(projects),
  events: many(events),
  userAccounts: many(users),
}));
