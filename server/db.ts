import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TicketPriority, TicketStatus, UserRole } from './types.ts';

const DEFAULT_DB_PATH = process.env.VERCEL ? '/tmp/helpdesk.db' : './data/helpdesk.db';
const DB_PATH = path.resolve(process.env.DATABASE_PATH || DEFAULT_DB_PATH);
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

// Enable WAL and foreign keys for reliability and relational integrity
try {
  db.exec('PRAGMA journal_mode = WAL;');
} catch {
  db.exec('PRAGMA journal_mode = DELETE;');
}
db.exec('PRAGMA foreign_keys = ON;');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer', 'agent', 'admin')),
      avatar_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT NOT NULL UNIQUE,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      status TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'waiting_for_customer', 'resolved')),
      category_id TEXT NOT NULL REFERENCES categories(id),
      customer_id TEXT NOT NULL REFERENCES users(id),
      assigned_agent_id TEXT REFERENCES users(id),
      ai_suggested_category TEXT,
      ai_suggested_priority TEXT CHECK (ai_suggested_priority IN ('low', 'medium', 'high', 'urgent') OR ai_suggested_priority IS NULL),
      ai_summary TEXT,
      ai_status TEXT NOT NULL DEFAULT 'pending' CHECK (ai_status IN ('completed', 'fallback', 'pending')),
      ai_fallback_reason TEXT,
      first_response_at TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id),
      body TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ticket_id TEXT REFERENCES tickets(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_feedback (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES users(id),
      suggestion_type TEXT NOT NULL CHECK (suggestion_type IN ('triage', 'draft')),
      rating TEXT NOT NULL CHECK (rating IN ('helpful', 'not_helpful')),
      comment TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS demo_requests (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      work_email TEXT NOT NULL,
      company TEXT NOT NULL,
      team_size TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS billing_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      credits_added INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'demo_paid',
      payment_ref TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_customer ON tickets(customer_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_agent ON tickets(assigned_agent_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
    CREATE INDEX IF NOT EXISTS idx_tickets_category ON tickets(category_id);
    CREATE INDEX IF NOT EXISTS idx_messages_ticket ON messages(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_billing_user ON billing_transactions(user_id, created_at);

    CREATE TABLE IF NOT EXISTS payment_orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      credits INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      payment_method TEXT NOT NULL,
      payment_detail TEXT,
      otp_hash TEXT NOT NULL,
      otp_attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'otp_pending' CHECK(status IN ('otp_pending', 'paid', 'expired', 'failed')),
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at);
  `);

  // Idempotent migration: add ticket_credits column to existing users tables
  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'ticket_credits')) {
    db.exec(`ALTER TABLE users ADD COLUMN ticket_credits INTEGER NOT NULL DEFAULT 0;`);
  }

  // Idempotent migration: add payment method & refund columns to existing billing_transactions tables
  const txCols = db.prepare(`PRAGMA table_info(billing_transactions)`).all() as Array<{ name: string }>;
  if (!txCols.some((c) => c.name === 'payment_method')) {
    db.exec(`ALTER TABLE billing_transactions ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'upi_qr';`);
  }
  if (!txCols.some((c) => c.name === 'payment_detail')) {
    db.exec(`ALTER TABLE billing_transactions ADD COLUMN payment_detail TEXT;`);
  }
  if (!txCols.some((c) => c.name === 'refund_ref')) {
    db.exec(`ALTER TABLE billing_transactions ADD COLUMN refund_ref TEXT;`);
  }
  if (!txCols.some((c) => c.name === 'refunded_at')) {
    db.exec(`ALTER TABLE billing_transactions ADD COLUMN refunded_at TEXT;`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS company_settings (
      id TEXT PRIMARY KEY CHECK (id = 'default'),
      company_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      support_email TEXT NOT NULL,
      upi_id TEXT NOT NULL,
      show_demo_accounts INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
  `);

  const existingSettings = db.prepare(`SELECT id FROM company_settings WHERE id = 'default'`).get();
  if (!existingSettings) {
    db.prepare(
      `INSERT INTO company_settings (id, company_name, product_name, support_email, upi_id, show_demo_accounts, updated_at)
       VALUES ('default', ?, ?, ?, ?, 1, ?)`
    ).run(
      'From Tech',
      'From Tech HelpDesk Pro',
      'support@fromtech.com',
      'fromtech.support@upi',
      new Date().toISOString()
    );
  }
}

export function getCompanySettings() {
  const row = db
    .prepare(
      `SELECT company_name, product_name, support_email, upi_id, show_demo_accounts, updated_at
       FROM company_settings WHERE id = 'default'`
    )
    .get() as
    | {
        company_name: string;
        product_name: string;
        support_email: string;
        upi_id: string;
        show_demo_accounts: number;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    return {
      companyName: 'From Tech',
      productName: 'From Tech HelpDesk Pro',
      supportEmail: 'support@fromtech.com',
      upiId: 'fromtech.support@upi',
      showDemoAccounts: true,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    companyName: row.company_name,
    productName: row.product_name,
    supportEmail: row.support_email,
    upiId: row.upi_id,
    showDemoAccounts: Boolean(row.show_demo_accounts),
    updatedAt: row.updated_at,
  };
}

export function updateCompanySettings(input: {
  companyName: string;
  productName: string;
  supportEmail: string;
  upiId: string;
  showDemoAccounts: boolean;
}) {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE company_settings
     SET company_name = ?, product_name = ?, support_email = ?, upi_id = ?, show_demo_accounts = ?, updated_at = ?
     WHERE id = 'default'`
  ).run(
    input.companyName.trim(),
    input.productName.trim(),
    input.supportEmail.trim(),
    input.upiId.trim(),
    input.showDemoAccounts ? 1 : 0,
    now
  );
  return getCompanySettings();
}

export const TICKET_PLANS = [
  {
    id: 'single',
    name: 'Single Ticket Pass',
    description: 'Submit 1 additional priority-ready support ticket with full AI triage.',
    credits: 1,
    amountCents: 900,
    priceLabel: '₹9',
    perTicketLabel: '₹9 / ticket',
    highlight: false,
  },
  {
    id: 'growth',
    name: 'Growth Pack (5 Tickets)',
    description: 'Ideal for small companies handling recurring support questions.',
    credits: 5,
    amountCents: 2900,
    priceLabel: '₹29',
    perTicketLabel: '₹5.80 / ticket',
    highlight: true,
  },
  {
    id: 'team',
    name: 'Company Pack (20 Tickets)',
    description: 'Best value for growing organizations with active support teams.',
    credits: 20,
    amountCents: 7900,
    priceLabel: '₹79',
    perTicketLabel: '₹3.95 / ticket',
    highlight: false,
  },
] as const;

export function getNextTicketNumber(): string {
  const row = db
    .prepare(`SELECT MAX(CAST(SUBSTR(ticket_number, 4) AS INTEGER)) AS max_num FROM tickets`)
    .get() as { max_num: number | null } | undefined;
  const next = (row?.max_num ?? 1000) + 1;
  return `HD-${next}`;
}

export function getUncategorizedCategoryId(): string {
  const existing = db
    .prepare(`SELECT id FROM categories WHERE LOWER(name) = 'uncategorized'`)
    .get() as { id: string } | undefined;
  if (existing) return existing.id;

  const id = 'cat-uncategorized';
  db.prepare(
    `INSERT OR IGNORE INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)`
  ).run(id, 'Uncategorized', 'Default fallback category for tickets awaiting manual classification.', new Date().toISOString());
  return id;
}

export function seedDatabase(): void {
  const countRow = db.prepare(`SELECT COUNT(*) AS count FROM users`).get() as { count: number };
  if (countRow.count > 0) {
    // Ensure Uncategorized, extended default categories, and 5th demo customer exist idempotently
    getUncategorizedCategoryId();
    const ensureCats = [
      { id: 'cat-login', name: 'Login Problems', description: 'Sign-in errors, 2FA delivery, and password recovery issues.' },
      { id: 'cat-general', name: 'General Inquiry', description: 'Onboarding, pricing questions, and general product guidance.' },
      { id: 'cat-product', name: 'Product Issues', description: 'Defects, unexpected behavior, and usability concerns.' },
      { id: 'cat-other', name: 'Other', description: 'Requests that fall outside standard support queues.' },
    ];
    const insertMissingCat = db.prepare(
      `INSERT OR IGNORE INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)`
    );
    for (const c of ensureCats) {
      const exists = db.prepare(`SELECT id FROM categories WHERE LOWER(name) = LOWER(?)`).get(c.name);
      if (!exists) insertMissingCat.run(c.id, c.name, c.description, new Date().toISOString());
    }
    const fifthCust = db.prepare(`SELECT id FROM users WHERE email = ?`).get('omar@cobalt.demo');
    if (!fifthCust) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, avatar_url, is_active, created_at)
         VALUES (?, ?, ?, ?, 'customer', NULL, 1, ?)`
      ).run(
        'usr-cust-omar',
        'Omar Farooq',
        'omar@cobalt.demo',
        hashPassword(process.env.DEMO_CUSTOMER_PASSWORD || 'CustomerDemo2026!'),
        new Date().toISOString()
      );
    }
    return;
  }

  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();

  // Categories
  const categories = [
    { id: 'cat-billing', name: 'Billing & Payments', description: 'Invoices, refunds, subscription changes, and payment failures.' },
    { id: 'cat-technical', name: 'Technical Issues', description: 'Bugs, API errors, outages, performance issues, and integrations.' },
    { id: 'cat-account', name: 'Account & Access', description: 'SSO setup, password resets, permissions, and seat provisioning.' },
    { id: 'cat-feature', name: 'Feature Requests', description: 'Product enhancement ideas, roadmap inquiries, and workflow requests.' },
    { id: 'cat-shipping', name: 'Shipping & Delivery', description: 'Hardware dispatch, tracking numbers, and replacement shipments.' },
    { id: 'cat-uncategorized', name: 'Uncategorized', description: 'Default fallback category for tickets awaiting manual classification.' },
  ];

  const insertCat = db.prepare(
    `INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)`
  );
  for (const cat of categories) {
    insertCat.run(cat.id, cat.name, cat.description, hoursAgo(720));
  }

  // Demo users
  const users: Array<{
    id: string;
    name: string;
    email: string;
    password: string;
    role: UserRole;
    avatarUrl: string | null;
    createdAt: string;
  }> = [
    {
      id: 'usr-admin-elena',
      name: 'Elena Rostova',
      email: 'elena@helpdeskpro.demo',
      password: process.env.DEMO_ADMIN_PASSWORD || 'AdminDemo2026!',
      role: 'admin',
      avatarUrl: '/src/assets/images/avatar_admin_elena_1798215948816.jpg',
      createdAt: hoursAgo(900),
    },
    {
      id: 'usr-agent-maya',
      name: 'Maya Chen',
      email: 'maya@helpdeskpro.demo',
      password: process.env.DEMO_AGENT_PASSWORD || 'AgentDemo2026!',
      role: 'agent',
      avatarUrl: '/src/assets/images/avatar_agent_maya_1798215948190.jpg',
      createdAt: hoursAgo(820),
    },
    {
      id: 'usr-agent-marcus',
      name: 'Marcus Rivera',
      email: 'marcus@helpdeskpro.demo',
      password: process.env.DEMO_AGENT_PASSWORD || 'AgentDemo2026!',
      role: 'agent',
      avatarUrl: '/src/assets/images/avatar_agent_marcus_1798215949898.jpg',
      createdAt: hoursAgo(800),
    },
    {
      id: 'usr-agent-priya',
      name: 'Priya Nair',
      email: 'priya@helpdeskpro.demo',
      password: process.env.DEMO_AGENT_PASSWORD || 'AgentDemo2026!',
      role: 'agent',
      avatarUrl: null,
      createdAt: hoursAgo(700),
    },
    {
      id: 'usr-cust-alex',
      name: 'Alex Morgan',
      email: 'alex@acme.demo',
      password: process.env.DEMO_CUSTOMER_PASSWORD || 'CustomerDemo2026!',
      role: 'customer',
      avatarUrl: '/src/assets/images/avatar_customer_alex_1798215948322.jpg',
      createdAt: hoursAgo(650),
    },
    {
      id: 'usr-cust-sofia',
      name: 'Sofia Lindqvist',
      email: 'sofia@northstar.demo',
      password: process.env.DEMO_CUSTOMER_PASSWORD || 'CustomerDemo2026!',
      role: 'customer',
      avatarUrl: null,
      createdAt: hoursAgo(620),
    },
    {
      id: 'usr-cust-david',
      name: 'David Kim',
      email: 'david@harbor.demo',
      password: process.env.DEMO_CUSTOMER_PASSWORD || 'CustomerDemo2026!',
      role: 'customer',
      avatarUrl: null,
      createdAt: hoursAgo(580),
    },
    {
      id: 'usr-cust-rachel',
      name: 'Rachel Okafor',
      email: 'rachel@verve.demo',
      password: process.env.DEMO_CUSTOMER_PASSWORD || 'CustomerDemo2026!',
      role: 'customer',
      avatarUrl: null,
      createdAt: hoursAgo(520),
    },
  ];

  const insertUser = db.prepare(
    `INSERT INTO users (id, name, email, password_hash, role, avatar_url, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  );
  for (const u of users) {
    insertUser.run(u.id, u.name, u.email.toLowerCase(), hashPassword(u.password), u.role, u.avatarUrl, u.createdAt);
  }

  // 34 realistic seeded tickets spanning all categories, statuses, priorities, and dates
  interface SeedTicket {
    num: number;
    subject: string;
    description: string;
    priority: TicketPriority;
    status: TicketStatus;
    categoryId: string;
    customerId: string;
    agentId: string | null;
    aiCategory: string;
    aiPriority: TicketPriority;
    aiSummary: string;
    aiStatus?: 'completed' | 'fallback';
    aiFallbackReason?: string | null;
    createdH: number;
    firstRespH?: number;
    resolvedH?: number;
    messages?: Array<{ sender: string; body: string; internal?: boolean; h: number }>;
  }

  const catNameMap: Record<string, string> = Object.fromEntries(categories.map((c) => [c.id, c.name]));

  const seedTickets: SeedTicket[] = [
    {
      num: 1001,
      subject: 'Duplicate charge on December enterprise invoice',
      description: 'We noticed two identical charges of $1,480 on our corporate Visa ending in 4921 for invoice #INV-8842. Could you please reverse the duplicate charge and send an updated PDF receipt for our finance team?',
      priority: 'urgent',
      status: 'open',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-maya',
      aiCategory: 'Billing & Payments',
      aiPriority: 'urgent',
      aiSummary: 'Customer reports a duplicate $1,480 charge on invoice #INV-8842 and requests a reversal and updated receipt.',
      createdH: 3,
      messages: [
        { sender: 'usr-agent-maya', body: 'Checking Stripe settlement batch for invoice #INV-8842. Both charges show as captured; need finance approval to issue an immediate refund.', internal: true, h: 2 },
      ],
    },
    {
      num: 1002,
      subject: 'Webhook deliveries returning 502 since morning deployment',
      description: 'Our production endpoint https://hooks.acme.example/events started receiving HTTP 502 timeouts from your webhook dispatcher around 06:30 UTC. We have verified our firewall allows your IP ranges and our TLS certificate is valid.',
      priority: 'urgent',
      status: 'in_progress',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-maya',
      aiCategory: 'Technical Issues',
      aiPriority: 'urgent',
      aiSummary: 'Production webhook deliveries are failing with HTTP 502 timeouts starting at 06:30 UTC.',
      createdH: 8,
      firstRespH: 7.4,
      messages: [
        { sender: 'usr-agent-maya', body: 'Hi Alex, we reproduced elevated latency in the EU-West webhook worker pool and escalated it to our infrastructure team. We are rerouting traffic now and will confirm once queued events drain.', h: 7.4 },
        { sender: 'usr-agent-maya', body: 'EU-West pool restart completed. Watching retry queue depth drop from 1,240 to 180.', internal: true, h: 5 },
        { sender: 'usr-cust-alex', body: 'Thanks Maya! We are starting to see delayed events trickling in again. Let me know when the backlog clears.', h: 4 },
      ],
    },
    {
      num: 1003,
      subject: 'Unable to invite new workspace admins via SAML SSO',
      description: 'After enabling Okta SAML provisioning last week, newly invited users receive the error "Provisioned directory mismatch" when accepting their invite link.',
      priority: 'high',
      status: 'waiting_for_customer',
      categoryId: 'cat-account',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Account & Access',
      aiPriority: 'high',
      aiSummary: 'SAML-provisioned workspace admins encounter a directory mismatch error upon accepting invite links.',
      createdH: 20,
      firstRespH: 18.5,
      messages: [
        { sender: 'usr-agent-marcus', body: 'Hi Sofia, could you verify whether the Okta Attribute Statement maps `email` in lowercase? Mixed-case NameID values trigger that mismatch message.', h: 18.5 },
      ],
    },
    {
      num: 1004,
      subject: 'Replacement barcode scanner never arrived',
      description: 'Our tracking number 1Z999AA10123456784 has been stuck on "Label Created" in Memphis for 6 business days. We need the scanner for our Q1 warehouse inventory count.',
      priority: 'high',
      status: 'open',
      categoryId: 'cat-shipping',
      customerId: 'usr-cust-david',
      agentId: null,
      aiCategory: 'Shipping & Delivery',
      aiPriority: 'high',
      aiSummary: 'Replacement barcode scanner shipment has been stalled on Label Created for six business days.',
      createdH: 11,
    },
    {
      num: 1005,
      subject: 'Export CSV report with custom date ranges',
      description: 'Currently the analytics export only allows exporting the last 30 days. Our compliance team needs quarterly CSV exports covering custom start and end dates.',
      priority: 'medium',
      status: 'open',
      categoryId: 'cat-feature',
      customerId: 'usr-cust-rachel',
      agentId: null,
      aiCategory: 'Feature Requests',
      aiPriority: 'low',
      aiSummary: 'Customer requests custom date range filtering for quarterly CSV compliance exports.',
      createdH: 14,
    },
    {
      num: 1006,
      subject: 'Need annual billing transition quote for 45 seats',
      description: 'We are currently on monthly billing with 32 seats and plan to expand to 45 seats next month. Can you share annual discounted pricing and pro-ration details?',
      priority: 'medium',
      status: 'in_progress',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Billing & Payments',
      aiPriority: 'medium',
      aiSummary: 'Customer requests a quote to switch from 32 monthly seats to 45 annual seats.',
      createdH: 28,
      firstRespH: 26.2,
      messages: [
        { sender: 'usr-agent-marcus', body: 'Hi Sofia, happy to put together an annual transition quote. I have looped in our account team to apply the 15% annual tier discount.', h: 26.2 },
      ],
    },
    {
      num: 1007,
      subject: 'API rate limit headers missing on 429 responses',
      description: 'When our sync job hits the 120 req/min limit, the HTTP 429 response body says "Too many requests" but Retry-After is omitted, making backoff logic harder to tune.',
      priority: 'medium',
      status: 'open',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-david',
      agentId: null,
      aiCategory: 'Technical Issues',
      aiPriority: 'medium',
      aiSummary: 'Customer reports missing Retry-After HTTP headers on 429 rate-limit responses.',
      createdH: 17,
    },
    {
      num: 1008,
      subject: 'Password reset link expires immediately',
      description: 'Two contractors on our team clicked their reset emails within 2 minutes of receiving them and both saw "This token has already been used."',
      priority: 'high',
      status: 'resolved',
      categoryId: 'cat-account',
      customerId: 'usr-cust-rachel',
      agentId: 'usr-agent-maya',
      aiCategory: 'Account & Access',
      aiPriority: 'high',
      aiSummary: 'Reset links appear already consumed due to immediate expiration for two contractor accounts.',
      createdH: 52,
      firstRespH: 50.8,
      resolvedH: 46,
      messages: [
        { sender: 'usr-agent-maya', body: 'Hi Rachel, corporate email security scanners often prefetch links in reset emails. We switched your workspace to a two-step POST confirmation link so scanners cannot consume tokens.', h: 50.8 },
        { sender: 'usr-cust-rachel', body: 'Confirmed — both contractors logged in right away. Thank you!', h: 47 },
      ],
    },
    {
      num: 1009,
      subject: 'Requesting dark mode schedule toggle',
      description: 'Would love an option to automatically follow OS appearance settings instead of switching themes manually every evening.',
      priority: 'low',
      status: 'resolved',
      categoryId: 'cat-feature',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-priya',
      aiCategory: 'Feature Requests',
      aiPriority: 'low',
      aiSummary: 'Customer suggests adding automatic OS-synced appearance scheduling.',
      createdH: 120,
      firstRespH: 114,
      resolvedH: 100,
      messages: [
        { sender: 'usr-agent-priya', body: 'Thank you for the suggestion, Alex! I have logged this on our Q2 UI polish backlog for product review.', h: 114 },
      ],
    },
    {
      num: 1010,
      subject: 'Shipment arrived with damaged power adapter',
      description: 'Box #2 of our hardware kit had a cracked USB-C adapter housing. The main terminal unit works fine, we only need a replacement 65W adapter.',
      priority: 'medium',
      status: 'waiting_for_customer',
      categoryId: 'cat-shipping',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-priya',
      aiCategory: 'Shipping & Delivery',
      aiPriority: 'medium',
      aiSummary: 'Customer received a cracked 65W USB-C power adapter and requests a replacement.',
      createdH: 36,
      firstRespH: 33.5,
      messages: [
        { sender: 'usr-agent-priya', body: 'Sorry about that, Alex! Please confirm your preferred shipping address and attach a quick photo of the cracked adapter so we can dispatch a replacement today.', h: 33.5 },
      ],
    },
    {
      num: 1011,
      subject: 'Clarification on VAT exemption certificate upload',
      description: 'Our German subsidiary has a valid EU VAT ID. Where do we submit the exemption certificate so future invoices omit VAT?',
      priority: 'low',
      status: 'resolved',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-maya',
      aiCategory: 'Billing & Payments',
      aiPriority: 'low',
      aiSummary: 'Customer asks where to upload an EU VAT exemption certificate.',
      createdH: 95,
      firstRespH: 92.5,
      resolvedH: 88,
      messages: [
        { sender: 'usr-agent-maya', body: 'Hi Sofia, you can add your VAT ID directly under Settings > Billing > Tax Information. Once verified, it applies automatically to all subsequent invoices.', h: 92.5 },
      ],
    },
    {
      num: 1012,
      subject: 'Mobile dashboard table clips horizontal columns on Safari',
      description: 'On iOS 19 Safari, scrolling sideways inside the order history table resets back to column 1 after tapping any row.',
      priority: 'medium',
      status: 'in_progress',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-rachel',
      agentId: 'usr-agent-priya',
      aiCategory: 'Technical Issues',
      aiPriority: 'medium',
      aiSummary: 'iOS Safari resets horizontal scroll position when tapping rows in the order history table.',
      createdH: 44,
      firstRespH: 41.2,
    },
    {
      num: 1013,
      subject: 'Transfer workspace ownership from departing manager',
      description: 'Our operations lead leaves this Friday. Please guide us through transferring billing ownership and admin rights to sofia@northstar.demo.',
      priority: 'high',
      status: 'resolved',
      categoryId: 'cat-account',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Account & Access',
      aiPriority: 'high',
      aiSummary: 'Request to transfer workspace ownership and billing rights before an employee departure.',
      createdH: 140,
      firstRespH: 137.8,
      resolvedH: 130,
    },
    {
      num: 1014,
      subject: 'Unexpected refund reversal email received',
      description: 'I received an automated email stating our October refund of $240 was reversed by the issuing bank. Can you provide the ARN tracking reference?',
      priority: 'high',
      status: 'open',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-david',
      agentId: 'usr-agent-maya',
      aiCategory: 'Billing & Payments',
      aiPriority: 'high',
      aiSummary: 'Customer asks for the ARN reference after receiving a refund reversal notification for $240.',
      createdH: 19,
    },
    {
      num: 1015,
      subject: 'Need bulk import template for legacy tickets',
      description: 'We are migrating roughly 4,000 historical cases from our previous helpdesk. Could you send a sample JSON or CSV schema accepted by the importer?',
      priority: 'low',
      status: 'resolved',
      categoryId: 'cat-feature',
      customerId: 'usr-cust-david',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Feature Requests',
      aiPriority: 'low',
      aiSummary: 'Customer requests a schema template to migrate 4,000 historical tickets.',
      createdH: 168,
      firstRespH: 163,
      resolvedH: 150,
    },
    {
      num: 1016,
      subject: 'Two-factor authentication SMS delayed by 15 minutes',
      description: 'Our APAC team members are receiving OTP SMS messages long after the 5-minute code window has already expired.',
      priority: 'urgent',
      status: 'in_progress',
      categoryId: 'cat-account',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-maya',
      aiCategory: 'Account & Access',
      aiPriority: 'urgent',
      aiSummary: 'APAC users experience 15-minute delays on SMS two-factor authentication codes.',
      createdH: 6,
      firstRespH: 5.5,
      messages: [
        { sender: 'usr-agent-maya', body: 'We recommend switching affected team members to TOTP authenticator apps temporarily while our SMS carrier investigates regional routing.', h: 5.5 },
      ],
    },
    {
      num: 1017,
      subject: 'Custom domain SSL certificate stuck on pending validation',
      description: 'Added the CNAME record support.harbor.example 18 hours ago, dig shows propagation globally, yet the dashboard still reads Pending DNS.',
      priority: 'high',
      status: 'open',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-david',
      agentId: null,
      aiCategory: 'Technical Issues',
      aiPriority: 'high',
      aiSummary: 'Custom domain SSL verification remains pending 18 hours after CNAME propagation.',
      createdH: 22,
    },
    {
      num: 1018,
      subject: 'Update billing address on past paid receipt',
      description: 'Our company moved offices last month and our accountant needs invoice #INV-8799 reissued with the updated Seattle street address.',
      priority: 'low',
      status: 'resolved',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-rachel',
      agentId: 'usr-agent-priya',
      aiCategory: 'Billing & Payments',
      aiPriority: 'low',
      aiSummary: 'Request to update the billing street address on previously issued invoice #INV-8799.',
      createdH: 192,
      firstRespH: 189,
      resolvedH: 184,
    },
    {
      num: 1019,
      subject: 'Express courier left parcel at wrong loading dock',
      description: 'Carrier proof-of-delivery photo shows Gate B instead of Gate A. We still have not located the 4 tablet stands inside the warehouse complex.',
      priority: 'high',
      status: 'in_progress',
      categoryId: 'cat-shipping',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Shipping & Delivery',
      aiPriority: 'high',
      aiSummary: 'Four tablet stands were delivered to the wrong loading dock according to courier photo.',
      createdH: 30,
      firstRespH: 27.9,
    },
    {
      num: 1020,
      subject: 'Add Slack thread sync for urgent escalations',
      description: 'We would love replies inside a dedicated #escalations Slack thread to mirror automatically as internal notes on the linked ticket.',
      priority: 'medium',
      status: 'open',
      categoryId: 'cat-feature',
      customerId: 'usr-cust-alex',
      agentId: null,
      aiCategory: 'Feature Requests',
      aiPriority: 'low',
      aiSummary: 'Feature idea to mirror Slack escalation thread messages into ticket internal notes.',
      createdH: 48,
    },
    {
      num: 1021,
      subject: 'Search results ignore ticket numbers starting with HD-',
      description: 'Typing HD-1002 into the quick search returns no matches unless I strip the prefix and search only for 1002.',
      priority: 'medium',
      status: 'resolved',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-maya',
      aiCategory: 'Technical Issues',
      aiPriority: 'medium',
      aiSummary: 'Quick search fails to match full HD- prefixed ticket numbers.',
      createdH: 215,
      firstRespH: 213,
      resolvedH: 205,
    },
    {
      num: 1022,
      subject: 'Unclear line item on November usage overage bill',
      description: 'Can someone break down the $92 "Archive Storage Tier B" line item? We only expected standard seat charges.',
      priority: 'medium',
      status: 'resolved',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-david',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Billing & Payments',
      aiPriority: 'medium',
      aiSummary: 'Customer asks for a breakdown of a $92 Archive Storage Tier B overage charge.',
      createdH: 240,
      firstRespH: 237.2,
      resolvedH: 230,
    },
    {
      num: 1023,
      subject: 'Deactivate former contractor account and revoke API keys',
      description: 'Please confirm immediate deactivation for temp-ops@verve.example and verify no active personal access tokens remain.',
      priority: 'urgent',
      status: 'resolved',
      categoryId: 'cat-account',
      customerId: 'usr-cust-rachel',
      agentId: 'usr-agent-maya',
      aiCategory: 'Account & Access',
      aiPriority: 'urgent',
      aiSummary: 'Urgent request to deactivate a former contractor account and revoke all API tokens.',
      createdH: 76,
      firstRespH: 75.3,
      resolvedH: 74,
    },
    {
      num: 1024,
      subject: 'Missing customs commercial invoice for Toronto shipment',
      description: 'UPS emailed requesting a signed commercial invoice before clearing our kiosk mount kit across the Canadian border.',
      priority: 'high',
      status: 'open',
      categoryId: 'cat-shipping',
      customerId: 'usr-cust-rachel',
      agentId: 'usr-agent-priya',
      aiCategory: 'Shipping & Delivery',
      aiPriority: 'high',
      aiSummary: 'Canadian shipment held by customs pending a signed commercial invoice.',
      createdH: 26,
    },
    {
      num: 1025,
      subject: 'Audit log retention beyond 90 days',
      description: 'Our SOC 2 auditor asked whether workspace security audit logs can be exported to S3 or retained for 365 days on Enterprise plans.',
      priority: 'medium',
      status: 'waiting_for_customer',
      categoryId: 'cat-feature',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Feature Requests',
      aiPriority: 'medium',
      aiSummary: 'Inquiry about 365-day audit log retention or S3 export for SOC 2 compliance.',
      createdH: 64,
      firstRespH: 60.5,
    },
    {
      num: 1026,
      subject: 'GraphQL pagination cursor repeats last item',
      description: 'When querying tickets with first: 25 and after: endCursor, the final ticket on page 1 appears again as the first entry on page 2.',
      priority: 'medium',
      status: 'in_progress',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-priya',
      aiCategory: 'Technical Issues',
      aiPriority: 'medium',
      aiSummary: 'GraphQL cursor pagination duplicates the boundary item between consecutive pages.',
      createdH: 56,
      firstRespH: 54.1,
    },
    {
      num: 1027,
      subject: 'General inquiry about onboarding timeline',
      description: 'Just signed up for the pilot and wondering what materials our team should prepare before kickoff call next Tuesday.',
      priority: 'low',
      status: 'open',
      categoryId: 'cat-uncategorized',
      customerId: 'usr-cust-alex',
      agentId: null,
      aiCategory: 'Uncategorized',
      aiPriority: 'low',
      aiSummary: 'Automatic triage unavailable at submission. Review manually.',
      aiStatus: 'fallback',
      aiFallbackReason: 'Simulated initial fallback sample for review queue testing.',
      createdH: 15,
    },
    {
      num: 1028,
      subject: 'Credit card update form rejects AMEX 4-digit CID',
      description: 'Every time I enter the 4-digit security code on the front of our American Express Platinum card, validation says "Enter 3 digits."',
      priority: 'high',
      status: 'resolved',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-alex',
      agentId: 'usr-agent-maya',
      aiCategory: 'Billing & Payments',
      aiPriority: 'high',
      aiSummary: 'Payment card form validation incorrectly rejects 4-digit AMEX security codes.',
      createdH: 265,
      firstRespH: 263.5,
      resolvedH: 252,
    },
    {
      num: 1029,
      subject: 'Role permissions matrix for regional managers',
      description: 'We need regional leads to approve refunds under $200 without granting them full admin billing access.',
      priority: 'medium',
      status: 'resolved',
      categoryId: 'cat-account',
      customerId: 'usr-cust-david',
      agentId: 'usr-agent-marcus',
      aiCategory: 'Account & Access',
      aiPriority: 'medium',
      aiSummary: 'Customer wants granular refund-approval permissions without full admin access.',
      createdH: 288,
      firstRespH: 283.4,
      resolvedH: 270,
    },
    {
      num: 1030,
      subject: 'Requesting expedited Saturday delivery option',
      description: 'For our upcoming trade show in Chicago, can we upgrade order #ORD-4491 to overnight Saturday courier delivery?',
      priority: 'high',
      status: 'resolved',
      categoryId: 'cat-shipping',
      customerId: 'usr-cust-david',
      agentId: 'usr-agent-priya',
      aiCategory: 'Shipping & Delivery',
      aiPriority: 'high',
      aiSummary: 'Request to upgrade trade show order #ORD-4491 to Saturday overnight delivery.',
      createdH: 310,
      firstRespH: 308.1,
      resolvedH: 302,
    },
    {
      num: 1031,
      subject: 'PDF attachment preview renders blank page in Firefox',
      description: 'Opening uploaded invoices in Firefox 135 shows a white frame even though downloading the PDF works fine.',
      priority: 'low',
      status: 'open',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-rachel',
      agentId: null,
      aiCategory: 'Technical Issues',
      aiPriority: 'low',
      aiSummary: 'Inline PDF preview renders blank in Firefox while file download succeeds.',
      createdH: 40,
    },
    {
      num: 1032,
      subject: 'Bulk close duplicate spam tickets',
      description: 'A misconfigured contact form sent 18 identical test submissions. Is there a quick way to mark multiple tickets resolved at once?',
      priority: 'low',
      status: 'resolved',
      categoryId: 'cat-feature',
      customerId: 'usr-cust-rachel',
      agentId: 'usr-agent-maya',
      aiCategory: 'Feature Requests',
      aiPriority: 'low',
      aiSummary: 'Customer asks for bulk ticket resolution after 18 duplicate form submissions.',
      createdH: 332,
      firstRespH: 329.2,
      resolvedH: 322,
    },
    {
      num: 1033,
      subject: 'Cannot connect read-only Snowflake replica',
      description: 'Test connection hangs for 30 seconds before returning "Key pair authentication mismatch" despite uploading the PKCS#8 public key.',
      priority: 'high',
      status: 'waiting_for_customer',
      categoryId: 'cat-technical',
      customerId: 'usr-cust-sofia',
      agentId: 'usr-agent-maya',
      aiCategory: 'Technical Issues',
      aiPriority: 'high',
      aiSummary: 'Snowflake read-only replica connection fails with key pair authentication mismatch.',
      createdH: 82,
      firstRespH: 79.4,
    },
    {
      num: 1034,
      subject: 'Quarterly invoice receipt naming convention',
      description: 'Could we customize PDF invoice filenames to include our internal PO number PO-2026-Q4 automatically?',
      priority: 'low',
      status: 'open',
      categoryId: 'cat-billing',
      customerId: 'usr-cust-sofia',
      agentId: null,
      aiCategory: 'Billing & Payments',
      aiPriority: 'low',
      aiSummary: 'Request to include internal PO numbers in generated PDF invoice filenames.',
      createdH: 70,
    },
  ];

  const insertTicket = db.prepare(`
    INSERT INTO tickets (
      id, ticket_number, subject, description, priority, status,
      category_id, customer_id, assigned_agent_id,
      ai_suggested_category, ai_suggested_priority, ai_summary,
      ai_status, ai_fallback_reason,
      first_response_at, resolved_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMsg = db.prepare(`
    INSERT INTO messages (id, ticket_id, sender_id, body, is_internal, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertFeedback = db.prepare(`
    INSERT INTO ai_feedback (id, ticket_id, agent_id, suggestion_type, rating, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, user_id, ticket_id, title, message, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const t of seedTickets) {
    const id = `tkt-${t.num}`;
    const createdAt = hoursAgo(t.createdH);
    const firstRespAt = t.firstRespH !== undefined ? hoursAgo(t.firstRespH) : null;
    const resolvedAt = t.resolvedH !== undefined ? hoursAgo(t.resolvedH) : null;
    const updatedAt = resolvedAt || (t.messages?.length ? hoursAgo(t.messages[t.messages.length - 1].h) : createdAt);

    insertTicket.run(
      id,
      `HD-${t.num}`,
      t.subject,
      t.description,
      t.priority,
      t.status,
      t.categoryId,
      t.customerId,
      t.agentId,
      t.aiCategory,
      t.aiPriority,
      t.aiSummary,
      t.aiStatus ?? 'completed',
      t.aiFallbackReason ?? null,
      firstRespAt,
      resolvedAt,
      createdAt,
      updatedAt
    );

    if (t.messages) {
      t.messages.forEach((m, idx) => {
        insertMsg.run(
          `msg-${t.num}-${idx + 1}`,
          id,
          m.sender,
          m.body,
          m.internal ? 1 : 0,
          hoursAgo(m.h)
        );
      });
    } else if (t.status === 'resolved' && t.agentId && firstRespAt) {
      insertMsg.run(
        `msg-${t.num}-1`,
        id,
        t.agentId,
        `We have investigated and resolved "${t.subject}" under ${catNameMap[t.categoryId]}. Please reply directly to this thread if anything else comes up and the ticket will reopen automatically.`,
        0,
        firstRespAt
      );
    }
  }

  // Seed sample AI feedback entries
  insertFeedback.run('fb-1', 'tkt-1001', 'usr-agent-maya', 'triage', 'helpful', 'Accurate urgent billing classification.', hoursAgo(2));
  insertFeedback.run('fb-2', 'tkt-1002', 'usr-agent-maya', 'draft', 'helpful', 'Solid initial outage response.', hoursAgo(7));
  insertFeedback.run('fb-3', 'tkt-1003', 'usr-agent-marcus', 'triage', 'helpful', 'Identified SAML access issue correctly.', hoursAgo(18));
  insertFeedback.run('fb-4', 'tkt-1005', 'usr-agent-maya', 'triage', 'not_helpful', 'Should be medium priority for enterprise compliance.', hoursAgo(12));
  insertFeedback.run('fb-5', 'tkt-1008', 'usr-agent-maya', 'draft', 'helpful', 'Saved time explaining scanner prefetch behavior.', hoursAgo(49));
  insertFeedback.run('fb-6', 'tkt-1010', 'usr-agent-priya', 'triage', 'helpful', 'Correctly routed to Shipping & Delivery.', hoursAgo(33));

  // Seed initial notifications
  insertNotif.run(
    'notif-1',
    'usr-cust-alex',
    'tkt-1002',
    'New reply on HD-1002',
    'Maya Chen replied regarding webhook deliveries returning 502.',
    0,
    hoursAgo(7.4)
  );
  insertNotif.run(
    'notif-2',
    'usr-cust-alex',
    'tkt-1010',
    'Status updated on HD-1010',
    'Ticket moved to Waiting for Customer. Please share a photo of the adapter.',
    0,
    hoursAgo(33.5)
  );
  insertNotif.run(
    'notif-3',
    'usr-agent-maya',
    'tkt-1001',
    'Urgent ticket assigned: HD-1001',
    'Duplicate charge on December enterprise invoice requires urgent review.',
    0,
    hoursAgo(3)
  );
  insertNotif.run(
    'notif-4',
    'usr-agent-maya',
    'tkt-1002',
    'Customer replied on HD-1002',
    'Alex Morgan posted a follow-up message.',
    0,
    hoursAgo(4)
  );
}
