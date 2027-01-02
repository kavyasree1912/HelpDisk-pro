import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  canAccessTicket,
  mapUserRow,
  requireAuth,
  requireRole,
  signAuthToken,
} from './server/auth.ts';
import {
  db,
  getCompanySettings,
  getNextTicketNumber,
  getUncategorizedCategoryId,
  hashPassword,
  initSchema,
  seedDatabase,
  TICKET_PLANS,
  updateCompanySettings,
  verifyPassword,
} from './server/db.ts';
import { generateTicketReplyDraft, runTicketTriage } from './server/gemini.ts';
import type {
  AdminReports,
  BillingStatus,
  PresenceViewer,
  TicketPriority,
  TicketStatus,
  TicketSummary,
  UserRole,
} from './server/types.ts';

let dbInitialized = false;
function ensureDatabaseReady(): void {
  if (dbInitialized) return;
  initSchema();
  seedDatabase();
  dbInitialized = true;
}

const DEFAULT_UPLOAD_DIR = process.env.VERCEL ? '/tmp/uploads' : './data/uploads';
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || DEFAULT_UPLOAD_DIR);
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/csv',
  'application/octet-stream',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.pdf',
  '.txt',
  '.csv',
  '.log',
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Unsupported file type. Allowed: PNG, JPG, GIF, WEBP, PDF, TXT, CSV, LOG.'));
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Unsupported file MIME type.'));
      return;
    }
    cb(null, true);
  },
});

// In-memory presence tracker for concurrent agent collision detection
const ticketPresence = new Map<string, Map<string, PresenceViewer>>();
const PRESENCE_TTL_MS = 45_000;

function recordPresence(ticketId: string, viewer: Omit<PresenceViewer, 'lastSeen'>): PresenceViewer[] {
  const now = Date.now();
  let map = ticketPresence.get(ticketId);
  if (!map) {
    map = new Map();
    ticketPresence.set(ticketId, map);
  }
  map.set(viewer.userId, { ...viewer, lastSeen: now });
  for (const [uid, entry] of map.entries()) {
    if (now - entry.lastSeen > PRESENCE_TTL_MS) {
      map.delete(uid);
    }
  }
  return Array.from(map.values()).filter((v) => v.userId !== viewer.userId);
}

function clearPresence(ticketId: string, userId: string): void {
  const map = ticketPresence.get(ticketId);
  if (map) {
    map.delete(userId);
    if (map.size === 0) ticketPresence.delete(ticketId);
  }
}

function clearAllPresenceForUser(userId: string): void {
  for (const [ticketId, map] of ticketPresence.entries()) {
    map.delete(userId);
    if (map.size === 0) ticketPresence.delete(ticketId);
  }
}

function getBillingStatusForUser(userId: string): BillingStatus {
  const countRow = db
    .prepare(`SELECT COUNT(*) AS count FROM tickets WHERE customer_id = ?`)
    .get(userId) as { count: number };
  const userRow = db
    .prepare(`SELECT ticket_credits FROM users WHERE id = ?`)
    .get(userId) as { ticket_credits: number } | undefined;
  const txRows = db
    .prepare(
      `SELECT id, plan_id, plan_name, credits_added, amount_cents, currency, status, payment_ref,
              payment_method, payment_detail, refund_ref, refunded_at, created_at
       FROM billing_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`
    )
    .all(userId) as Array<Record<string, unknown>>;
  const ticketsSubmitted = Number(countRow?.count ?? 0);
  const paidCredits = Number(userRow?.ticket_credits ?? 0);
  const freeTicketAvailable = ticketsSubmitted === 0;
  return {
    freeTicketAvailable,
    ticketsSubmitted,
    paidCredits,
    totalAvailableToSubmit: (freeTicketAvailable ? 1 : 0) + paidCredits,
    plans: TICKET_PLANS.map((p) => ({ ...p })),
    transactions: txRows.map((t) => ({
      id: String(t.id),
      planId: String(t.plan_id),
      planName: String(t.plan_name),
      creditsAdded: Number(t.credits_added),
      amountCents: Number(t.amount_cents),
      currency: String(t.currency),
      status: String(t.status),
      paymentRef: String(t.payment_ref),
      paymentMethod: (String(t.payment_method || 'upi_qr') as 'upi_qr' | 'net_banking' | 'sandbox_card'),
      paymentDetail: t.payment_detail ? String(t.payment_detail) : null,
      refundRef: t.refund_ref ? String(t.refund_ref) : null,
      refundedAt: t.refunded_at ? String(t.refunded_at) : null,
      createdAt: String(t.created_at),
    })),
  };
}

function createNotification(userId: string, ticketId: string | null, title: string, message: string): void {
  db.prepare(
    `INSERT INTO notifications (id, user_id, ticket_id, title, message, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(`notif-${crypto.randomUUID()}`, userId, ticketId, title, message, new Date().toISOString());
}

function mapTicketSummaryRow(row: Record<string, unknown>): TicketSummary {
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    subject: String(row.subject),
    description: String(row.description),
    priority: row.priority as TicketPriority,
    status: row.status as TicketStatus,
    categoryId: String(row.category_id),
    categoryName: String(row.category_name),
    customerId: String(row.customer_id),
    customerName: String(row.customer_name),
    customerEmail: String(row.customer_email),
    customerAvatarUrl: row.customer_avatar_url ? String(row.customer_avatar_url) : null,
    assignedAgentId: row.assigned_agent_id ? String(row.assigned_agent_id) : null,
    assignedAgentName: row.assigned_agent_name ? String(row.assigned_agent_name) : null,
    assignedAgentAvatarUrl: row.assigned_agent_avatar_url ? String(row.assigned_agent_avatar_url) : null,
    aiSuggestedCategory: row.ai_suggested_category ? String(row.ai_suggested_category) : null,
    aiSuggestedPriority: (row.ai_suggested_priority as TicketPriority | null) ?? null,
    aiSummary: row.ai_summary ? String(row.ai_summary) : null,
    aiStatus: (row.ai_status as 'completed' | 'fallback' | 'pending') ?? 'pending',
    aiFallbackReason: row.ai_fallback_reason ? String(row.ai_fallback_reason) : null,
    messageCount: Number(row.message_count ?? 0),
    attachmentCount: Number(row.attachment_count ?? 0),
    firstResponseAt: row.first_response_at ? String(row.first_response_at) : null,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function fetchTicketSummaryRowById(id: string): Record<string, unknown> | undefined {
  return db
    .prepare(
      `SELECT
        t.*,
        c.name AS category_name,
        cu.name AS customer_name,
        cu.email AS customer_email,
        cu.avatar_url AS customer_avatar_url,
        ag.name AS assigned_agent_name,
        ag.avatar_url AS assigned_agent_avatar_url,
        (SELECT COUNT(*) FROM messages m WHERE m.ticket_id = t.id AND m.is_internal = 0) AS message_count,
        (SELECT COUNT(*) FROM attachments a WHERE a.ticket_id = t.id) AS attachment_count
      FROM tickets t
      JOIN categories c ON c.id = t.category_id
      JOIN users cu ON cu.id = t.customer_id
      LEFT JOIN users ag ON ag.id = t.assigned_agent_id
      WHERE t.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
}

// Zod Validation Schemas
const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please enter a valid email address.').max(120),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128),
});

const LoginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

const CreateTicketSchema = z.object({
  subject: z.string().trim().min(5, 'Subject must be at least 5 characters.').max(200),
  description: z.string().trim().min(10, 'Description must be at least 10 characters.').max(10000),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  categoryId: z.string().trim().optional(),
});

const ForgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
});

const ProfileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80).optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long.').max(128).optional(),
});

const UpdateTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'waiting_for_customer', 'resolved']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  categoryId: z.string().min(1).optional(),
  assignedAgentId: z.string().nullable().optional(),
});

const CreateMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty.').max(10000),
  isInternal: z.boolean().optional().default(false),
});

const AiFeedbackSchema = z.object({
  suggestionType: z.enum(['triage', 'draft']),
  rating: z.enum(['helpful', 'not_helpful']),
  comment: z.string().trim().max(500).optional(),
});

const CreateUserSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
  role: z.enum(['agent', 'admin', 'customer']),
});

const UpdateUserSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(['agent', 'admin', 'customer']).optional(),
  isActive: z.boolean().optional(),
});

const CategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters.').max(60),
  description: z.string().trim().max(240).optional().default(''),
});

export function createApiApp(): express.Express {
  ensureDatabaseReady();
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '1mb' }));

  // Baseline security headers (avoid X-Frame-Options so preview iframe functions cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Rate limiters on auth and AI endpoints
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again in 15 minutes.' },
  });

  const aiLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many AI requests. Please wait a minute before trying again.' },
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Public non-sensitive company branding settings
  const CompanySettingsSchema = z.object({
    companyName: z.string().trim().min(2, 'Company name must be at least 2 characters.').max(80),
    productName: z.string().trim().min(2, 'Portal name must be at least 2 characters.').max(100),
    supportEmail: z.string().trim().email('Please enter a valid support email.').max(140),
    upiId: z
      .string()
      .trim()
      .min(3, 'Please enter a valid UPI ID.')
      .max(100)
      .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/, 'UPI ID should look like name@upi'),
    showDemoAccounts: z.boolean(),
  });

  app.get('/api/public/settings', (_req, res) => {
    res.json({ settings: getCompanySettings() });
  });

  app.put('/api/admin/settings', requireAuth, requireRole('admin'), (req, res) => {
    const parsed = CompanySettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid company settings.' });
      return;
    }
    const updated = updateCompanySettings(parsed.data);
    res.json({ settings: updated });
  });

  // Public landing-page demo request endpoint (rate-limited, validated, stored in SQLite)
  const DemoRequestSchema = z.object({
    fullName: z.string().trim().min(2, 'Please enter your full name.').max(100),
    workEmail: z.string().trim().email('Please enter a valid work email address.').max(140),
    company: z.string().trim().min(2, 'Please enter your company name.').max(120),
    teamSize: z.enum(['1-10', '11-50', '51-200', '200+']),
  });

  const demoLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many demo requests. Please try again shortly.' },
  });

  app.post('/api/demo-requests', demoLimiter, (req, res) => {
    const parsed = DemoRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please check your details and try again.' });
      return;
    }
    const id = `demo-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO demo_requests (id, full_name, work_email, company, team_size, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, parsed.data.fullName, parsed.data.workEmail.toLowerCase(), parsed.data.company, parsed.data.teamSize, createdAt);
    res.status(201).json({
      ok: true,
      id,
      message: 'Thanks! Your demo request has been recorded. You can also launch the interactive workspace right now.',
    });
  });

  app.get('/api/admin/demo-requests', requireAuth, requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(`SELECT id, full_name, work_email, company, team_size, created_at FROM demo_requests ORDER BY created_at DESC LIMIT 50`)
      .all() as Array<Record<string, unknown>>;
    res.json({
      requests: rows.map((r) => ({
        id: String(r.id),
        fullName: String(r.full_name),
        workEmail: String(r.work_email),
        company: String(r.company),
        teamSize: String(r.team_size),
        createdAt: String(r.created_at),
      })),
    });
  });

  // ==================== BILLING & TICKET CREDITS (INR + OTP + REFUND) ====================
  const ALLOWED_BANKS = [
    'State Bank of India (SBI)',
    'HDFC Bank',
    'ICICI Bank',
    'Axis Bank',
    'Kotak Mahindra Bank',
    'Punjab National Bank (PNB)',
  ] as const;

  const PurchasePlanSchema = z.object({
    planId: z.enum(['single', 'growth', 'team']),
  });

  const InitiateCheckoutSchema = z.object({
    planId: z.enum(['single', 'growth', 'team']),
    paymentMethod: z.enum(['upi_qr', 'net_banking', 'sandbox_card']),
    bankName: z.enum(ALLOWED_BANKS).optional(),
    upiId: z
      .string()
      .trim()
      .max(64)
      .regex(/^[a-zA-Z0-9._-]{2,32}@[a-zA-Z0-9.-]{2,30}$/, 'Enter a valid UPI ID (e.g. name@upi).')
      .optional(),
  });

  const VerifyOtpSchema = z.object({
    orderId: z.string().min(5).max(80),
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP.'),
  });

  app.get('/api/billing/status', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ billing: getBillingStatusForUser(req.user!.id) });
  });

  // Step 1: Initiate INR sandbox payment session & generate hashed 6-digit OTP
  app.post('/api/billing/checkout/initiate', authLimiter, requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = InitiateCheckoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment selection.' });
      return;
    }

    const plan = TICKET_PLANS.find((p) => p.id === parsed.data.planId);
    if (!plan) {
      res.status(400).json({ error: 'Selected ticket pack not found.' });
      return;
    }

    if (parsed.data.paymentMethod === 'net_banking' && !parsed.data.bankName) {
      res.status(400).json({ error: 'Please select your bank for Net Banking.' });
      return;
    }

    const activeSettings = getCompanySettings();
    const paymentDetail =
      parsed.data.paymentMethod === 'upi_qr'
        ? parsed.data.upiId || activeSettings.upiId
        : parsed.data.paymentMethod === 'net_banking'
          ? parsed.data.bankName || 'HDFC Bank'
          : 'Sandbox Card •••• 4242';

    const orderId = `ord-${crypto.randomUUID()}`;
    const sandboxOtp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashPassword(sandboxOtp);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO payment_orders (
        id, user_id, plan_id, plan_name, credits, amount_cents, currency,
        payment_method, payment_detail, otp_hash, otp_attempts, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, 0, 'otp_pending', ?, ?)`
    ).run(
      orderId,
      req.user!.id,
      plan.id,
      plan.name,
      plan.credits,
      plan.amountCents,
      parsed.data.paymentMethod,
      paymentDetail,
      otpHash,
      expiresAt,
      now.toISOString()
    );

    res.status(201).json({
      order: {
        orderId,
        planId: plan.id,
        planName: plan.name,
        credits: plan.credits,
        amountCents: plan.amountCents,
        currency: 'INR',
        priceLabel: plan.priceLabel,
        paymentMethod: parsed.data.paymentMethod,
        paymentDetail,
        expiresAt,
        // Clearly labeled sandbox OTP for demo testing (no real SMS gateway connected)
        sandboxOtp,
      },
    });
  });

  // Step 2: Verify hashed OTP (max 5 attempts, 5 min expiry) and atomically credit account
  app.post('/api/billing/checkout/verify', authLimiter, requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = VerifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP.' });
      return;
    }

    const order = db
      .prepare(`SELECT * FROM payment_orders WHERE id = ?`)
      .get(parsed.data.orderId) as Record<string, unknown> | undefined;

    if (!order) {
      res.status(404).json({ error: 'Payment session not found. Please start checkout again.' });
      return;
    }

    if (String(order.user_id) !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    if (String(order.status) === 'paid') {
      res.status(409).json({ error: 'This payment session has already been completed.' });
      return;
    }

    if (String(order.status) !== 'otp_pending') {
      res.status(400).json({ error: 'This payment session is no longer active. Please restart checkout.' });
      return;
    }

    if (new Date(String(order.expires_at)).getTime() < Date.now()) {
      db.prepare(`UPDATE payment_orders SET status = 'expired' WHERE id = ?`).run(parsed.data.orderId);
      res.status(400).json({ error: 'OTP expired after 5 minutes. Please start a new payment.' });
      return;
    }

    const attempts = Number(order.otp_attempts ?? 0);
    if (attempts >= 5) {
      db.prepare(`UPDATE payment_orders SET status = 'failed' WHERE id = ?`).run(parsed.data.orderId);
      res.status(429).json({ error: 'Too many invalid OTP attempts. Please start a new payment.' });
      return;
    }

    const isValid = verifyPassword(parsed.data.otp, String(order.otp_hash));
    if (!isValid) {
      const nextAttempts = attempts + 1;
      const nextStatus = nextAttempts >= 5 ? 'failed' : 'otp_pending';
      db.prepare(`UPDATE payment_orders SET otp_attempts = ?, status = ? WHERE id = ?`).run(
        nextAttempts,
        nextStatus,
        parsed.data.orderId
      );
      const remaining = Math.max(0, 5 - nextAttempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Maximum OTP attempts exceeded. Please restart checkout.',
      });
      return;
    }

    const userId = req.user!.id;
    const txId = `tx-${crypto.randomUUID()}`;
    const paymentRef = `TXN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const credits = Number(order.credits);
    const amountCents = Number(order.amount_cents);
    const planId = String(order.plan_id);
    const planName = String(order.plan_name);
    const paymentMethod = String(order.payment_method) as 'upi_qr' | 'net_banking' | 'sandbox_card';
    const paymentDetail = order.payment_detail ? String(order.payment_detail) : null;

    db.exec('BEGIN');
    try {
      const updatedOrder = db
        .prepare(`UPDATE payment_orders SET status = 'paid' WHERE id = ? AND status = 'otp_pending'`)
        .run(parsed.data.orderId);
      if (Number(updatedOrder.changes) !== 1) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'This payment session was already processed.' });
        return;
      }

      db.prepare(
        `INSERT INTO billing_transactions (
          id, user_id, plan_id, plan_name, credits_added, amount_cents, currency,
          status, payment_ref, payment_method, payment_detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'INR', 'demo_paid', ?, ?, ?, ?)`
      ).run(txId, userId, planId, planName, credits, amountCents, paymentRef, paymentMethod, paymentDetail, now);

      db.prepare(`UPDATE users SET ticket_credits = ticket_credits + ? WHERE id = ?`).run(credits, userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const methodLabel =
      paymentMethod === 'upi_qr'
        ? 'UPI QR Scanner'
        : paymentMethod === 'net_banking'
          ? `Net Banking (${paymentDetail || 'Bank'})`
          : 'Sandbox Card';

    const rupeeLabel = `₹${(amountCents / 100).toFixed(amountCents % 100 === 0 ? 0 : 2)}`;
    createNotification(
      userId,
      null,
      `Payment verified · +${credits} credit${credits === 1 ? '' : 's'}`,
      `${rupeeLabel} paid via ${methodLabel} (Ref: ${paymentRef}). OTP verified in sandbox mode.`
    );

    res.status(201).json({
      ok: true,
      paymentRef,
      transaction: {
        id: txId,
        planId,
        planName,
        creditsAdded: credits,
        amountCents,
        currency: 'INR',
        status: 'demo_paid',
        paymentRef,
        paymentMethod,
        paymentDetail,
        refundRef: null,
        refundedAt: null,
        createdAt: now,
      },
      message: `OTP verified! ${rupeeLabel} sandbox payment completed (${paymentRef}) and ${credits} credit${credits === 1 ? '' : 's'} added.`,
      billing: getBillingStatusForUser(userId),
    });
  });

  // Refund / return unused credits from a paid transaction
  app.post('/api/billing/transactions/:id/refund', authLimiter, requireAuth, (req: AuthenticatedRequest, res) => {
    const txId = req.params.id;
    const tx = db
      .prepare(`SELECT * FROM billing_transactions WHERE id = ?`)
      .get(txId) as Record<string, unknown> | undefined;

    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }

    if (String(tx.user_id) !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    if (String(tx.status) !== 'demo_paid') {
      res.status(409).json({ error: 'This transaction has already been refunded.' });
      return;
    }

    const creditsToReturn = Number(tx.credits_added);
    const amountCents = Number(tx.amount_cents);
    const refundRef = `REF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      const userRow = db
        .prepare(`SELECT ticket_credits FROM users WHERE id = ?`)
        .get(req.user!.id) as { ticket_credits: number } | undefined;
      const available = Number(userRow?.ticket_credits ?? 0);
      if (available < creditsToReturn) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: `Only unused credits can be returned. This pack added ${creditsToReturn} credits, and you currently have ${available} remaining.`,
        });
        return;
      }

      const updatedTx = db
        .prepare(
          `UPDATE billing_transactions
           SET status = 'demo_refunded', refund_ref = ?, refunded_at = ?
           WHERE id = ? AND status = 'demo_paid'`
        )
        .run(refundRef, now, txId);

      if (Number(updatedTx.changes) !== 1) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Refund already processed.' });
        return;
      }

      db.prepare(`UPDATE users SET ticket_credits = ticket_credits - ? WHERE id = ?`).run(
        creditsToReturn,
        req.user!.id
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const rupeeLabel = `₹${(amountCents / 100).toFixed(amountCents % 100 === 0 ? 0 : 2)}`;
    createNotification(
      req.user!.id,
      null,
      `Refund issued (${rupeeLabel})`,
      `Sandbox return processed (${refundRef}) for ${String(tx.payment_ref)}. ${creditsToReturn} unused credit${creditsToReturn === 1 ? '' : 's'} deducted.`
    );

    res.json({
      ok: true,
      refundRef,
      message: `Sandbox refund of ${rupeeLabel} processed (${refundRef}). ${creditsToReturn} unused credit${creditsToReturn === 1 ? '' : 's'} returned.`,
      billing: getBillingStatusForUser(req.user!.id),
    });
  });

  // Backward-compatible direct sandbox purchase endpoint (strictly INR)
  app.post('/api/billing/purchase', authLimiter, requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = PurchasePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a valid ticket pack.' });
      return;
    }

    const plan = TICKET_PLANS.find((p) => p.id === parsed.data.planId);
    if (!plan) {
      res.status(400).json({ error: 'Selected ticket pack not found.' });
      return;
    }

    const userId = req.user!.id;
    const txId = `tx-${crypto.randomUUID()}`;
    const paymentRef = `TXN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    const activeUpi = getCompanySettings().upiId;
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO billing_transactions (
          id, user_id, plan_id, plan_name, credits_added, amount_cents, currency,
          status, payment_ref, payment_method, payment_detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'INR', 'demo_paid', ?, 'upi_qr', ?, ?)`
      ).run(txId, userId, plan.id, plan.name, plan.credits, plan.amountCents, paymentRef, activeUpi, now);

      db.prepare(`UPDATE users SET ticket_credits = ticket_credits + ? WHERE id = ?`).run(plan.credits, userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    createNotification(
      userId,
      null,
      `Added ${plan.credits} ticket credit${plan.credits === 1 ? '' : 's'}`,
      `Sandbox checkout completed (${paymentRef}): ${plan.name} (${plan.priceLabel}).`
    );

    res.status(201).json({
      ok: true,
      paymentRef,
      message: `Added ${plan.credits} ticket credit${plan.credits === 1 ? '' : 's'} via INR sandbox checkout (${paymentRef}).`,
      billing: getBillingStatusForUser(userId),
    });
  });

  // ==================== AUTH ROUTES ====================
  app.post('/api/auth/register', authLimiter, (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const id = `usr-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    const hash = hashPassword(parsed.data.password);

    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, avatar_url, is_active, created_at)
       VALUES (?, ?, ?, ?, 'customer', NULL, 1, ?)`
    ).run(id, parsed.data.name, email, hash, createdAt);

    const token = signAuthToken(id, 'customer');
    res.status(201).json({
      token,
      user: {
        id,
        name: parsed.data.name,
        email,
        role: 'customer',
        avatarUrl: null,
        isActive: true,
        createdAt,
      },
    });
  });

  app.post('/api/auth/login', authLimiter, (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const row = db
      .prepare(
        `SELECT id, name, email, password_hash, role, avatar_url, is_active, created_at
         FROM users WHERE email = ?`
      )
      .get(email) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(parsed.data.password, String(row.password_hash))) {
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    if (Number(row.is_active) !== 1) {
      res.status(403).json({ error: 'This account has been deactivated. Contact an administrator.' });
      return;
    }

    const user = mapUserRow(row);
    const token = signAuthToken(user.id, user.role);
    res.json({ token, user });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.user) {
      clearAllPresenceForUser(req.user.id);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/forgot-password', authLimiter, (req, res) => {
    const parsed = ForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter a valid email address.' });
      return;
    }
    // Always return a generic confirmation so account existence is never leaked
    res.json({
      ok: true,
      message:
        'If an account matches that email address, password reset instructions have been queued. For demo accounts, please use the demo credentials or contact your workspace admin.',
    });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const parsed = ProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      return;
    }

    const row = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(user.id) as { password_hash: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const updates: string[] = [];
    const vals: string[] = [];

    if (parsed.data.name) {
      updates.push('name = ?');
      vals.push(parsed.data.name);
    }

    if (parsed.data.newPassword) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      updates.push('password_hash = ?');
      vals.push(hashPassword(parsed.data.newPassword));
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No changes provided.' });
      return;
    }

    vals.push(user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...vals);

    const fresh = db
      .prepare(`SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = ?`)
      .get(user.id) as Record<string, unknown>;
    res.json({ user: mapUserRow(fresh) });
  });

  // Role-scoped Dashboard Summary stats
  app.get('/api/dashboard/summary', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'customer') {
      const rows = db
        .prepare(`SELECT status, COUNT(*) AS count FROM tickets WHERE customer_id = ? GROUP BY status`)
        .all(user.id) as Array<{ status: string; count: number }>;
      const m: Record<string, number> = {};
      let total = 0;
      for (const r of rows) {
        m[r.status] = Number(r.count);
        total += Number(r.count);
      }
      res.json({
        summary: {
          totalTickets: total,
          openTickets: m.open ?? 0,
          inProgressTickets: m.in_progress ?? 0,
          waitingTickets: m.waiting_for_customer ?? 0,
          resolvedTickets: m.resolved ?? 0,
        },
      });
      return;
    }

    // Agent / Admin summary
    const isAdmin = user.role === 'admin';
    const whereScope = isAdmin ? '' : 'WHERE (assigned_agent_id = ? OR assigned_agent_id IS NULL)';
    const scopeArgs = isAdmin ? [] : [user.id];

    const rows = db
      .prepare(`SELECT status, COUNT(*) AS count FROM tickets ${whereScope} GROUP BY status`)
      .all(...scopeArgs) as Array<{ status: string; count: number }>;
    const m: Record<string, number> = {};
    let total = 0;
    for (const r of rows) {
      m[r.status] = Number(r.count);
      total += Number(r.count);
    }

    const assignedRow = db
      .prepare(`SELECT COUNT(*) AS count FROM tickets WHERE assigned_agent_id = ? AND status != 'resolved'`)
      .get(user.id) as { count: number };
    const unassignedRow = db
      .prepare(`SELECT COUNT(*) AS count FROM tickets WHERE assigned_agent_id IS NULL AND status != 'resolved'`)
      .get() as { count: number };

    res.json({
      summary: {
        totalTickets: total,
        openTickets: m.open ?? 0,
        inProgressTickets: m.in_progress ?? 0,
        waitingTickets: m.waiting_for_customer ?? 0,
        resolvedTickets: m.resolved ?? 0,
        assignedTickets: Number(assignedRow.count),
        unassignedTickets: Number(unassignedRow.count),
      },
    });
  });

  // ==================== CATEGORIES & AGENTS ====================
  app.get('/api/categories', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.description, c.created_at,
                (SELECT COUNT(*) FROM tickets t WHERE t.category_id = c.id) AS ticket_count
         FROM categories c
         ORDER BY CASE WHEN LOWER(c.name) = 'uncategorized' THEN 1 ELSE 0 END, c.name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      categories: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        description: String(r.description),
        ticketCount: Number(r.ticket_count ?? 0),
        createdAt: String(r.created_at),
      })),
    });
  });

  app.get('/api/agents', requireAuth, requireRole('agent', 'admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, name, email, role, avatar_url, is_active, created_at
         FROM users
         WHERE role IN ('agent', 'admin') AND is_active = 1
         ORDER BY name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({ agents: rows.map(mapUserRow) });
  });

  // ==================== TICKETS ====================
  app.get('/api/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    // Strict role-based authorization scoping
    if (user.role === 'customer') {
      conditions.push('t.customer_id = ?');
      params.push(user.id);
    } else if (user.role === 'agent') {
      conditions.push('(t.assigned_agent_id = ? OR t.assigned_agent_id IS NULL)');
      params.push(user.id);
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        '(t.ticket_number LIKE ? OR t.subject LIKE ? OR t.description LIKE ? OR cu.name LIKE ? OR cu.email LIKE ?)'
      );
      params.push(like, like, like, like, like);
    }

    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (status && ['open', 'in_progress', 'waiting_for_customer', 'resolved'].includes(status)) {
      conditions.push('t.status = ?');
      params.push(status);
    }

    const priority = typeof req.query.priority === 'string' ? req.query.priority.trim() : '';
    if (priority && ['low', 'medium', 'high', 'urgent'].includes(priority)) {
      conditions.push('t.priority = ?');
      params.push(priority);
    }

    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
    if (categoryId) {
      conditions.push('t.category_id = ?');
      params.push(categoryId);
    }

    const agentFilter = typeof req.query.agentId === 'string' ? req.query.agentId.trim() : '';
    if (agentFilter && user.role !== 'customer') {
      if (agentFilter === 'unassigned') {
        conditions.push('t.assigned_agent_id IS NULL');
      } else if (agentFilter === 'me') {
        conditions.push('t.assigned_agent_id = ?');
        params.push(user.id);
      } else {
        conditions.push('t.assigned_agent_id = ?');
        params.push(agentFilter);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sortParam = typeof req.query.sort === 'string' ? req.query.sort : 'updated_desc';
    let orderClause = 't.updated_at DESC';
    switch (sortParam) {
      case 'created_desc':
        orderClause = 't.created_at DESC';
        break;
      case 'created_asc':
        orderClause = 't.created_at ASC';
        break;
      case 'priority_desc':
        orderClause = `CASE t.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC, t.updated_at DESC`;
        break;
      case 'status_asc':
        orderClause = `CASE t.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'waiting_for_customer' THEN 3 ELSE 4 END ASC, t.updated_at DESC`;
        break;
      default:
        orderClause = 't.updated_at DESC';
    }

    const pageRaw = Number(req.query.page ?? 1);
    const pageSizeRaw = Number(req.query.pageSize ?? 50);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const pageSize = Number.isFinite(pageSizeRaw) && pageSizeRaw >= 1 && pageSizeRaw <= 200 ? Math.floor(pageSizeRaw) : 50;
    const offset = (page - 1) * pageSize;

    const countSql = `
      SELECT COUNT(*) AS total
      FROM tickets t
      JOIN users cu ON cu.id = t.customer_id
      ${whereClause}
    `;
    const countRow = db.prepare(countSql).get(...params) as { total: number };
    const total = Number(countRow?.total ?? 0);

    const sql = `
      SELECT
        t.*,
        c.name AS category_name,
        cu.name AS customer_name,
        cu.email AS customer_email,
        cu.avatar_url AS customer_avatar_url,
        ag.name AS assigned_agent_name,
        ag.avatar_url AS assigned_agent_avatar_url,
        (SELECT COUNT(*) FROM messages m WHERE m.ticket_id = t.id AND m.is_internal = 0) AS message_count,
        (SELECT COUNT(*) FROM attachments a WHERE a.ticket_id = t.id) AS attachment_count
      FROM tickets t
      JOIN categories c ON c.id = t.category_id
      JOIN users cu ON cu.id = t.customer_id
      LEFT JOIN users ag ON ag.id = t.assigned_agent_id
      ${whereClause}
      ORDER BY ${orderClause}
      LIMIT ? OFFSET ?
    `;

    const rows = db.prepare(sql).all(...params, pageSize, offset) as Array<Record<string, unknown>>;
    const tickets = rows.map((row) => {
      const mapped = mapTicketSummaryRow(row);
      if (req.user!.role === 'customer') {
        return {
          ...mapped,
          aiSuggestedCategory: null,
          aiSuggestedPriority: null,
          aiSummary: null,
          aiFallbackReason: null,
        };
      }
      return mapped;
    });
    res.json({
      tickets,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  });

  app.post(
    '/api/tickets',
    requireAuth,
    (req, res, next) => {
      // Handle optional multipart file upload gracefully with clear errors
      if (req.is('multipart/form-data')) {
        upload.single('attachment')(req, res, (err: unknown) => {
          if (err) {
            if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
              res.status(400).json({ error: 'Attachment exceeds the 5 MB file size limit.' });
              return;
            }
            const message = err instanceof Error ? err.message : 'File upload failed.';
            res.status(400).json({ error: message });
            return;
          }
          next();
        });
      } else {
        next();
      }
    },
    async (req: AuthenticatedRequest, res) => {
      const user = req.user!;
      const parsed = CreateTicketSchema.safeParse({
        subject: req.body?.subject,
        description: req.body?.description,
        priority: req.body?.priority || 'medium',
        categoryId: req.body?.categoryId || undefined,
      });

      if (!parsed.success) {
        if (req.file) fs.unlink(req.file.path, () => {});
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ticket details.' });
        return;
      }

      // Duplicate submission protection: reject identical ticket from same customer within 20 seconds
      const duplicateCheck = db
        .prepare(
          `SELECT id, ticket_number FROM tickets
           WHERE customer_id = ? AND LOWER(TRIM(subject)) = LOWER(?) AND created_at >= ?
           LIMIT 1`
        )
        .get(user.id, parsed.data.subject, new Date(Date.now() - 20_000).toISOString()) as
        | { id: string; ticket_number: string }
        | undefined;
      if (duplicateCheck) {
        if (req.file) fs.unlink(req.file.path, () => {});
        res.status(409).json({
          error: `A duplicate ticket (${duplicateCheck.ticket_number}) was just submitted. Please check My Tickets.`,
        });
        return;
      }

      // First ticket is FREE per customer account; subsequent tickets require 1 paid ticket credit
      let consumesPaidCredit = false;
      if (user.role === 'customer') {
        const custCountRow = db
          .prepare(`SELECT COUNT(*) AS count FROM tickets WHERE customer_id = ?`)
          .get(user.id) as { count: number };
        const userCreditsRow = db
          .prepare(`SELECT ticket_credits FROM users WHERE id = ?`)
          .get(user.id) as { ticket_credits: number } | undefined;

        const submittedCount = Number(custCountRow?.count ?? 0);
        const currentCredits = Number(userCreditsRow?.ticket_credits ?? 0);

        if (submittedCount >= 1) {
          if (currentCredits <= 0) {
            if (req.file) fs.unlink(req.file.path, () => {});
            res.status(402).json({
              error: 'Your free first ticket has already been used. Purchase a ticket credit to submit another support request.',
              code: 'PAYMENT_REQUIRED',
            });
            return;
          }
          consumesPaidCredit = true;
        }
      }

      const categoryRows = db
        .prepare(`SELECT id, name FROM categories`)
        .all() as Array<{ id: string; name: string }>;
      const categoryNames = categoryRows.map((c) => c.name);
      const uncategorizedId = getUncategorizedCategoryId();

      // Run AI triage with timeout & safe fallback so ticket creation NEVER fails
      const triage = await runTicketTriage({
        subject: parsed.data.subject,
        description: parsed.data.description,
        requestedPriority: parsed.data.priority,
        availableCategories: categoryNames,
        companyName: getCompanySettings().companyName,
      });

      // Respect explicit customer-selected category if valid; otherwise use AI suggestion or Uncategorized fallback
      const explicitCat = parsed.data.categoryId
        ? categoryRows.find((c) => c.id === parsed.data.categoryId)
        : undefined;
      const matchedCatRow = categoryRows.find(
        (c) => c.name.toLowerCase() === triage.category.toLowerCase()
      );
      const assignedCategoryId = explicitCat
        ? explicitCat.id
        : matchedCatRow
          ? matchedCatRow.id
          : uncategorizedId;

      const ticketId = `tkt-${crypto.randomUUID()}`;
      const ticketNumber = getNextTicketNumber();
      const now = new Date().toISOString();

      db.exec('BEGIN');
      try {
        if (consumesPaidCredit) {
          const dec = db
            .prepare(`UPDATE users SET ticket_credits = ticket_credits - 1 WHERE id = ? AND ticket_credits > 0`)
            .run(user.id);
          if (Number(dec.changes ?? 0) === 0) {
            db.exec('ROLLBACK');
            if (req.file) fs.unlink(req.file.path, () => {});
            res.status(402).json({
              error: 'Your free first ticket has already been used. Purchase a ticket credit to submit another support request.',
              code: 'PAYMENT_REQUIRED',
            });
            return;
          }
        }

        db.prepare(
          `INSERT INTO tickets (
            id, ticket_number, subject, description, priority, status,
            category_id, customer_id, assigned_agent_id,
            ai_suggested_category, ai_suggested_priority, ai_summary,
            ai_status, ai_fallback_reason,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          ticketId,
          ticketNumber,
          parsed.data.subject,
          parsed.data.description,
          parsed.data.priority,
          assignedCategoryId,
          user.id,
          triage.category,
          triage.priority,
          triage.summary,
          triage.status,
          triage.fallbackReason,
          now,
          now
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        if (req.file) fs.unlink(req.file.path, () => {});
        throw err;
      }

      if (req.file) {
        db.prepare(
          `INSERT INTO attachments (
            id, ticket_id, message_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, created_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
        ).run(
          `att-${crypto.randomUUID()}`,
          ticketId,
          path.basename(req.file.originalname).slice(0, 180),
          req.file.filename,
          req.file.mimetype,
          req.file.size,
          user.id,
          now
        );
      }

      // Notify active agents/admins about new ticket
      const staff = db
        .prepare(`SELECT id FROM users WHERE role IN ('agent', 'admin') AND is_active = 1 AND id != ?`)
        .all(user.id) as Array<{ id: string }>;
      for (const s of staff) {
        createNotification(
          s.id,
          ticketId,
          `New ticket ${ticketNumber}`,
          `${user.name} submitted "${parsed.data.subject.slice(0, 70)}".`
        );
      }

      const fullRow = fetchTicketSummaryRowById(ticketId);
      res.status(201).json({
        ticket: fullRow ? mapTicketSummaryRow(fullRow) : null,
        triage,
      });
    }
  );

  app.get('/api/tickets/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const id = req.params.id;
    const row = fetchTicketSummaryRowById(id);

    if (!row) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }

    if (
      !canAccessTicket(user, {
        customer_id: String(row.customer_id),
        assigned_agent_id: row.assigned_agent_id ? String(row.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied. You do not have permission to view this ticket.' });
      return;
    }

    // Customers must NEVER receive internal notes
    const messageSql =
      user.role === 'customer'
        ? `SELECT m.*, u.name AS sender_name, u.role AS sender_role, u.avatar_url AS sender_avatar_url
           FROM messages m JOIN users u ON u.id = m.sender_id
           WHERE m.ticket_id = ? AND m.is_internal = 0
           ORDER BY m.created_at ASC`
        : `SELECT m.*, u.name AS sender_name, u.role AS sender_role, u.avatar_url AS sender_avatar_url
           FROM messages m JOIN users u ON u.id = m.sender_id
           WHERE m.ticket_id = ?
           ORDER BY m.created_at ASC`;

    const msgRows = db.prepare(messageSql).all(id) as Array<Record<string, unknown>>;

    const attRows = db
      .prepare(
        `SELECT id, ticket_id, message_id, original_name, mime_type, size_bytes, uploaded_by, created_at
         FROM attachments WHERE ticket_id = ? ORDER BY created_at ASC`
      )
      .all(id) as Array<Record<string, unknown>>;

    const feedbackRows =
      user.role === 'customer'
        ? []
        : (db
            .prepare(
              `SELECT f.*, u.name AS agent_name
               FROM ai_feedback f JOIN users u ON u.id = f.agent_id
               WHERE f.ticket_id = ?
               ORDER BY f.created_at DESC`
            )
            .all(id) as Array<Record<string, unknown>>);

    const summary = mapTicketSummaryRow(row);
    // Strip internal AI metadata fields if desired, though summary/category are fine for agents; keep customer clean
    res.json({
      ticket: {
        ...summary,
        aiSuggestedCategory: user.role === 'customer' ? null : summary.aiSuggestedCategory,
        aiSuggestedPriority: user.role === 'customer' ? null : summary.aiSuggestedPriority,
        aiSummary: user.role === 'customer' ? null : summary.aiSummary,
        aiFallbackReason: user.role === 'customer' ? null : summary.aiFallbackReason,
        messages: msgRows.map((m) => ({
          id: String(m.id),
          ticketId: String(m.ticket_id),
          senderId: String(m.sender_id),
          senderName: String(m.sender_name),
          senderRole: m.sender_role as UserRole,
          senderAvatarUrl: m.sender_avatar_url ? String(m.sender_avatar_url) : null,
          body: String(m.body),
          isInternal: Number(m.is_internal) === 1,
          createdAt: String(m.created_at),
        })),
        attachments: attRows.map((a) => ({
          id: String(a.id),
          ticketId: String(a.ticket_id),
          messageId: a.message_id ? String(a.message_id) : null,
          originalName: String(a.original_name),
          mimeType: String(a.mime_type),
          sizeBytes: Number(a.size_bytes),
          uploadedBy: String(a.uploaded_by),
          createdAt: String(a.created_at),
        })),
        aiFeedback: feedbackRows.map((f) => ({
          id: String(f.id),
          ticketId: String(f.ticket_id),
          agentId: String(f.agent_id),
          agentName: f.agent_name ? String(f.agent_name) : undefined,
          suggestionType: f.suggestion_type as 'triage' | 'draft',
          rating: f.rating as 'helpful' | 'not_helpful',
          comment: f.comment ? String(f.comment) : null,
          createdAt: String(f.created_at),
        })),
      },
    });
  });

  const handleUpdateTicket = (req: AuthenticatedRequest, res: express.Response) => {
    const user = req.user!;
    const id = req.params.id;
    const existing = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }

    if (
      !canAccessTicket(user, {
        customer_id: String(existing.customer_id),
        assigned_agent_id: existing.assigned_agent_id ? String(existing.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied. Ticket is assigned to another agent.' });
      return;
    }

    const parsed = UpdateTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update fields.' });
      return;
    }

    const updates: string[] = [];
    const values: (string | null)[] = [];
    const now = new Date().toISOString();

    const prevStatus = String(existing.status);
    const prevAgent = existing.assigned_agent_id ? String(existing.assigned_agent_id) : null;

    if (parsed.data.status !== undefined) {
      updates.push('status = ?');
      values.push(parsed.data.status);
      if (parsed.data.status === 'resolved' && prevStatus !== 'resolved') {
        updates.push('resolved_at = ?');
        values.push(now);
      } else if (parsed.data.status !== 'resolved' && prevStatus === 'resolved') {
        updates.push('resolved_at = NULL');
      }
    }

    if (parsed.data.priority !== undefined) {
      updates.push('priority = ?');
      values.push(parsed.data.priority);
    }

    if (parsed.data.categoryId !== undefined) {
      const cat = db.prepare(`SELECT id FROM categories WHERE id = ?`).get(parsed.data.categoryId);
      if (!cat) {
        res.status(400).json({ error: 'Selected category does not exist.' });
        return;
      }
      updates.push('category_id = ?');
      values.push(parsed.data.categoryId);
    }

    if (parsed.data.assignedAgentId !== undefined) {
      if (parsed.data.assignedAgentId !== null) {
        const agent = db
          .prepare(`SELECT id, role FROM users WHERE id = ? AND is_active = 1 AND role IN ('agent', 'admin')`)
          .get(parsed.data.assignedAgentId);
        if (!agent) {
          res.status(400).json({ error: 'Selected agent is invalid or inactive.' });
          return;
        }
      }
      updates.push('assigned_agent_id = ?');
      values.push(parsed.data.assignedAgentId);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No valid update fields provided.' });
      return;
    }

    updates.push('updated_at = ?');
    values.push(now);
    values.push(id);

    db.prepare(`UPDATE tickets SET ${updates.join(', ')} WHERE id = ?`).run(...values);

    const ticketNumber = String(existing.ticket_number);
    if (parsed.data.status && parsed.data.status !== prevStatus) {
      const label = parsed.data.status.replace(/_/g, ' ');
      createNotification(
        String(existing.customer_id),
        id,
        `Status updated on ${ticketNumber}`,
        `Your ticket status is now "${label}".`
      );
    }

    if (
      parsed.data.assignedAgentId &&
      parsed.data.assignedAgentId !== prevAgent &&
      parsed.data.assignedAgentId !== user.id
    ) {
      createNotification(
        parsed.data.assignedAgentId,
        id,
        `Assigned ticket ${ticketNumber}`,
        `${user.name} assigned "${String(existing.subject).slice(0, 60)}" to you.`
      );
    }

    const updatedRow = fetchTicketSummaryRowById(id);
    res.json({ ticket: updatedRow ? mapTicketSummaryRow(updatedRow) : null });
  };

  app.patch('/api/tickets/:id', requireAuth, requireRole('agent', 'admin'), handleUpdateTicket);
  app.put('/api/tickets/:id', requireAuth, requireRole('agent', 'admin'), handleUpdateTicket);

  // ==================== MESSAGES ====================
  app.post('/api/tickets/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const id = req.params.id;
    const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;

    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }

    if (
      !canAccessTicket(user, {
        customer_id: String(ticket.customer_id),
        assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const parsed = CreateMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message.' });
      return;
    }

    if (parsed.data.isInternal && user.role === 'customer') {
      res.status(403).json({ error: 'Customers cannot create internal notes.' });
      return;
    }

    const msgId = `msg-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const isInternal = parsed.data.isInternal && user.role !== 'customer';

    db.prepare(
      `INSERT INTO messages (id, ticket_id, sender_id, body, is_internal, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(msgId, id, user.id, parsed.data.body, isInternal ? 1 : 0, now);

    // Edge case handling: customer replying to a resolved ticket automatically reopens it
    let reopened = false;
    const ticketStatus = String(ticket.status);
    if (user.role === 'customer' && ticketStatus === 'resolved') {
      db.prepare(`UPDATE tickets SET status = 'open', resolved_at = NULL, updated_at = ? WHERE id = ?`).run(now, id);
      reopened = true;
    } else if (user.role !== 'customer' && !isInternal && !ticket.first_response_at) {
      db.prepare(`UPDATE tickets SET first_response_at = ?, updated_at = ? WHERE id = ?`).run(now, now, id);
    } else {
      db.prepare(`UPDATE tickets SET updated_at = ? WHERE id = ?`).run(now, id);
    }

    const ticketNumber = String(ticket.ticket_number);
    // Notify the other party (never notify customer about internal notes)
    if (!isInternal) {
      if (user.role === 'customer') {
        const notifyTarget = ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null;
        if (notifyTarget) {
          createNotification(
            notifyTarget,
            id,
            reopened ? `Ticket ${ticketNumber} reopened` : `New reply on ${ticketNumber}`,
            `${user.name} replied${reopened ? ' and automatically reopened the ticket' : ''}.`
          );
        } else {
          const admins = db
            .prepare(`SELECT id FROM users WHERE role = 'admin' AND is_active = 1`)
            .all() as Array<{ id: string }>;
          for (const admin of admins) {
            createNotification(
              admin.id,
              id,
              reopened
                ? `Unassigned ticket ${ticketNumber} reopened`
                : `New reply on unassigned ${ticketNumber}`,
              `${user.name} replied${reopened ? ' and reopened the ticket' : ''}.`
            );
          }
        }
      } else {
        createNotification(
          String(ticket.customer_id),
          id,
          `New reply on ${ticketNumber}`,
          `${user.name} responded to your support request.`
        );
      }
    }

    res.status(201).json({
      reopened,
      message: {
        id: msgId,
        ticketId: id,
        senderId: user.id,
        senderName: user.name,
        senderRole: user.role,
        senderAvatarUrl: user.avatarUrl,
        body: parsed.data.body,
        isInternal,
        createdAt: now,
      },
    });
  });

  // ==================== ATTACHMENTS ====================
  app.post(
    '/api/tickets/:id/attachments',
    requireAuth,
    (req, res, next) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err) {
          if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
            res.status(400).json({ error: 'Attachment exceeds the 5 MB file size limit.' });
            return;
          }
          res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
          return;
        }
        next();
      });
    },
    (req: AuthenticatedRequest, res) => {
      const user = req.user!;
      const ticketId = req.params.id;
      const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(ticketId) as Record<string, unknown> | undefined;

      if (!ticket) {
        if (req.file) fs.unlink(req.file.path, () => {});
        res.status(404).json({ error: 'Ticket not found.' });
        return;
      }

      if (
        !canAccessTicket(user, {
          customer_id: String(ticket.customer_id),
          assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null,
        })
      ) {
        if (req.file) fs.unlink(req.file.path, () => {});
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Please select a file to upload.' });
        return;
      }

      const id = `att-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const origName = path.basename(req.file.originalname).slice(0, 180);

      db.prepare(
        `INSERT INTO attachments (
          id, ticket_id, message_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
      ).run(id, ticketId, origName, req.file.filename, req.file.mimetype, req.file.size, user.id, now);

      res.status(201).json({
        attachment: {
          id,
          ticketId,
          messageId: null,
          originalName: origName,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          uploadedBy: user.id,
          createdAt: now,
        },
      });
    }
  );

  app.get('/api/attachments/:id/download', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const att = db
      .prepare(
        `SELECT a.*, t.customer_id, t.assigned_agent_id
         FROM attachments a
         JOIN tickets t ON t.id = a.ticket_id
         WHERE a.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!att) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }

    if (
      !canAccessTicket(user, {
        customer_id: String(att.customer_id),
        assigned_agent_id: att.assigned_agent_id ? String(att.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    // Strict path confinement check
    const resolved = path.resolve(UPLOAD_DIR, path.basename(String(att.stored_name)));
    if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File no longer exists on server.' });
      return;
    }

    const safeDownloadName = String(att.original_name).replace(/["\r\n]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('Content-Type', String(att.mime_type));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  });

  // ==================== AGENT COLLISION PRESENCE ====================
  app.post('/api/tickets/:id/presence', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const otherViewers = recordPresence(req.params.id, {
      userId: user.id,
      userName: user.name,
      avatarUrl: user.avatarUrl,
    });
    res.json({ otherViewers });
  });

  app.delete('/api/tickets/:id/presence', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    if (req.user) {
      clearPresence(req.params.id, req.user.id);
    }
    res.json({ ok: true });
  });

  // ==================== AI TRIAGE, DRAFT & FEEDBACK ====================
  app.post('/api/tickets/:id/ai-triage', aiLimiter, requireAuth, requireRole('agent', 'admin'), async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const id = req.params.id;
    const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (
      !canAccessTicket(user, {
        customer_id: String(ticket.customer_id),
        assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const categories = db.prepare(`SELECT name FROM categories`).all() as Array<{ name: string }>;
    const triage = await runTicketTriage({
      subject: String(ticket.subject),
      description: String(ticket.description),
      requestedPriority: ticket.priority as TicketPriority,
      availableCategories: categories.map((c) => c.name),
      companyName: getCompanySettings().companyName,
    });

    db.prepare(
      `UPDATE tickets
       SET ai_suggested_category = ?, ai_suggested_priority = ?, ai_summary = ?,
           ai_status = ?, ai_fallback_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      triage.category,
      triage.priority,
      triage.summary,
      triage.status,
      triage.fallbackReason,
      new Date().toISOString(),
      id
    );

    res.json({ triage });
  });

  app.post('/api/tickets/:id/ai-draft', aiLimiter, requireAuth, requireRole('agent', 'admin'), async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const id = req.params.id;
    const row = fetchTicketSummaryRowById(id);
    if (!row) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (
      !canAccessTicket(user, {
        customer_id: String(row.customer_id),
        assigned_agent_id: row.assigned_agent_id ? String(row.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    // Strictly fetch ONLY public (non-internal) messages for THIS ticket
    const publicMessages = db
      .prepare(
        `SELECT m.body, u.name AS sender_name, u.role AS sender_role
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.ticket_id = ? AND m.is_internal = 0
         ORDER BY m.created_at ASC`
      )
      .all(id) as Array<{ body: string; sender_name: string; sender_role: string }>;

    const customerFirstName = String(row.customer_name).split(' ')[0] || 'there';

    try {
      const result = await generateTicketReplyDraft({
        ticketNumber: String(row.ticket_number),
        subject: String(row.subject),
        description: String(row.description),
        categoryName: String(row.category_name),
        status: String(row.status),
        priority: String(row.priority),
        customerFirstName,
        agentName: user.name,
        publicMessages: publicMessages.map((m) => ({
          body: m.body,
          senderName: m.sender_name,
          senderRole: m.sender_role,
        })),
      });
      res.json(result);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'AI draft service unavailable.';
      const cleanMsg = rawMsg.replace(/^AI_UNAVAILABLE:\s*/, '');
      res.status(503).json({ error: cleanMsg, code: 'AI_UNAVAILABLE' });
    }
  });

  app.post('/api/tickets/:id/ai-feedback', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const ticketId = req.params.id;
    const ticket = db.prepare(`SELECT id, customer_id, assigned_agent_id FROM tickets WHERE id = ?`).get(ticketId) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (
      !canAccessTicket(user, {
        customer_id: String(ticket.customer_id),
        assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const parsed = AiFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid feedback data.' });
      return;
    }

    const id = `fb-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO ai_feedback (id, ticket_id, agent_id, suggestion_type, rating, comment, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ticketId,
      user.id,
      parsed.data.suggestionType,
      parsed.data.rating,
      parsed.data.comment || null,
      now
    );

    res.status(201).json({
      feedback: {
        id,
        ticketId,
        agentId: user.id,
        agentName: user.name,
        suggestionType: parsed.data.suggestionType,
        rating: parsed.data.rating,
        comment: parsed.data.comment || null,
        createdAt: now,
      },
    });
  });

  // ==================== NOTIFICATIONS ====================
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT n.*, t.ticket_number
         FROM notifications n
         LEFT JOIN tickets t ON t.id = n.ticket_id
         WHERE n.user_id = ?
         ORDER BY n.created_at DESC
         LIMIT 40`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      notifications: rows.map((n) => ({
        id: String(n.id),
        userId: String(n.user_id),
        ticketId: n.ticket_id ? String(n.ticket_id) : null,
        ticketNumber: n.ticket_number ? String(n.ticket_number) : null,
        title: String(n.title),
        message: String(n.message),
        isRead: Number(n.is_read) === 1,
        createdAt: String(n.created_at),
      })),
    });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(
      req.params.id,
      req.user!.id
    );
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.user!.id);
    res.json({ ok: true });
  });

  // ==================== ADMIN REPORTS & MANAGEMENT ====================
  const buildAdminReport = (fromDate?: string | null, toDate?: string | null): AdminReports => {
    const conds: string[] = [];
    const args: string[] = [];
    if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      conds.push('created_at >= ?');
      args.push(`${fromDate}T00:00:00.000Z`);
    }
    if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      conds.push('created_at <= ?');
      args.push(`${toDate}T23:59:59.999Z`);
    }
    const whereT = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const andT = conds.length ? `AND ${conds.join(' AND ')}` : '';

    const statusCounts = db
      .prepare(`SELECT status, COUNT(*) AS count FROM tickets ${whereT} GROUP BY status`)
      .all(...args) as Array<{ status: string; count: number }>;

    const statusMap: Record<string, number> = {};
    for (const s of statusCounts) statusMap[s.status] = Number(s.count);

    const totalRow = db.prepare(`SELECT COUNT(*) AS count FROM tickets ${whereT}`).get(...args) as { count: number };
    const unassignedRow = db
      .prepare(`SELECT COUNT(*) AS count FROM tickets WHERE assigned_agent_id IS NULL AND status != 'resolved' ${andT}`)
      .get(...args) as { count: number };
    const fallbackRow = db
      .prepare(`SELECT COUNT(*) AS count FROM tickets WHERE ai_status = 'fallback' ${andT}`)
      .get(...args) as { count: number };

    const customerCountRow = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'customer'`).get() as { count: number };
    const agentCountRow = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'agent' AND is_active = 1`).get() as { count: number };

    const responseTimes = db
      .prepare(`SELECT created_at, first_response_at FROM tickets WHERE first_response_at IS NOT NULL ${andT}`)
      .all(...args) as Array<{ created_at: string; first_response_at: string }>;

    let avgFirstResponseHours: number | null = null;
    if (responseTimes.length > 0) {
      const totalHours = responseTimes.reduce((acc, r) => {
        const diffMs = new Date(r.first_response_at).getTime() - new Date(r.created_at).getTime();
        return acc + Math.max(0, diffMs / (1000 * 60 * 60));
      }, 0);
      avgFirstResponseHours = Number((totalHours / responseTimes.length).toFixed(1));
    }

    const totalTickets = Number(totalRow.count);
    const resolvedTickets = statusMap.resolved ?? 0;
    const pendingTickets = totalTickets - resolvedTickets;

    const fbRows = db
      .prepare(`SELECT rating, COUNT(*) AS count FROM ai_feedback GROUP BY rating`)
      .all() as Array<{ rating: string; count: number }>;
    const fbMap: Record<string, number> = {};
    for (const f of fbRows) fbMap[f.rating] = Number(f.count);

    const catJoinCond = conds.length ? `AND ${conds.map((c) => `t.${c}`).join(' AND ')}` : '';
    const catRows = db
      .prepare(
        `SELECT c.name,
                COUNT(t.id) AS count,
                SUM(CASE WHEN t.id IS NOT NULL AND t.status != 'resolved' THEN 1 ELSE 0 END) AS open_count
         FROM categories c
         LEFT JOIN tickets t ON t.category_id = c.id ${catJoinCond}
         GROUP BY c.id
         ORDER BY count DESC, c.name ASC`
      )
      .all(...args) as Array<{ name: string; count: number; open_count: number }>;

    const prioRows = db
      .prepare(`SELECT priority, COUNT(*) AS count FROM tickets ${whereT} GROUP BY priority`)
      .all(...args) as Array<{ priority: string; count: number }>;
    const prioMap: Record<string, number> = {};
    for (const p of prioRows) prioMap[p.priority] = Number(p.count);

    const workloadRows = db
      .prepare(
        `SELECT u.id AS agent_id, u.name, u.email,
                SUM(CASE WHEN t.status = 'open' THEN 1 ELSE 0 END) AS open_count,
                SUM(CASE WHEN t.status IN ('in_progress', 'waiting_for_customer') THEN 1 ELSE 0 END) AS in_progress_count,
                SUM(CASE WHEN t.status = 'resolved' THEN 1 ELSE 0 END) AS resolved_count,
                COUNT(t.id) AS total_assigned
         FROM users u
         LEFT JOIN tickets t ON t.assigned_agent_id = u.id ${catJoinCond}
         WHERE u.role = 'agent'
         GROUP BY u.id
         ORDER BY total_assigned DESC, u.name ASC`
      )
      .all(...args) as Array<Record<string, unknown>>;

    // 14-day daily created vs resolved trend
    const dailyVolume: Array<{ date: string; created: number; resolved: number }> = [];
    const allTicketDates = db
      .prepare(`SELECT created_at, resolved_at FROM tickets ${whereT}`)
      .all(...args) as Array<{ created_at: string; resolved_at: string | null }>;

    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const dayKey = d.toISOString().slice(0, 10);
      const created = allTicketDates.filter((t) => t.created_at.slice(0, 10) === dayKey).length;
      const resolved = allTicketDates.filter((t) => t.resolved_at?.slice(0, 10) === dayKey).length;
      dailyVolume.push({
        date: dayKey.slice(5),
        created,
        resolved,
      });
    }

    return {
      summary: {
        totalTickets,
        openTickets: statusMap.open ?? 0,
        inProgressTickets: statusMap.in_progress ?? 0,
        waitingTickets: statusMap.waiting_for_customer ?? 0,
        resolvedTickets,
        pendingTickets,
        unassignedTickets: Number(unassignedRow.count),
        totalCustomers: Number(customerCountRow.count),
        totalAgents: Number(agentCountRow.count),
        avgFirstResponseHours,
        resolutionRatePercent: totalTickets > 0 ? Math.round((resolvedTickets / totalTickets) * 100) : 0,
        aiFallbackCount: Number(fallbackRow.count),
        aiHelpfulCount: fbMap.helpful ?? 0,
        aiNotHelpfulCount: fbMap.not_helpful ?? 0,
      },
      ticketsByCategory: catRows.map((c) => ({
        name: c.name,
        count: Number(c.count),
        openCount: Number(c.open_count ?? 0),
      })),
      ticketsByStatus: [
        { status: 'open', label: 'Open', count: statusMap.open ?? 0 },
        { status: 'in_progress', label: 'In Progress', count: statusMap.in_progress ?? 0 },
        { status: 'waiting_for_customer', label: 'Waiting', count: statusMap.waiting_for_customer ?? 0 },
        { status: 'resolved', label: 'Resolved', count: statusMap.resolved ?? 0 },
      ],
      ticketsByPriority: [
        { priority: 'urgent', label: 'Urgent', count: prioMap.urgent ?? 0 },
        { priority: 'high', label: 'High', count: prioMap.high ?? 0 },
        { priority: 'medium', label: 'Medium', count: prioMap.medium ?? 0 },
        { priority: 'low', label: 'Low', count: prioMap.low ?? 0 },
      ],
      agentWorkload: workloadRows.map((w) => ({
        agentId: String(w.agent_id),
        name: String(w.name),
        email: String(w.email),
        openCount: Number(w.open_count ?? 0),
        inProgressCount: Number(w.in_progress_count ?? 0),
        resolvedCount: Number(w.resolved_count ?? 0),
        totalAssigned: Number(w.total_assigned ?? 0),
      })),
      dailyVolume,
      dateRange: { from: fromDate || null, to: toDate || null },
    };
  };

  app.get('/api/admin/reports', requireAuth, requireRole('admin'), (req, res) => {
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : null;
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : null;
    res.json({ report: buildAdminReport(from, to) });
  });

  app.get('/api/admin/dashboard', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ report: buildAdminReport() });
  });

  app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.avatar_url, u.is_active, u.created_at,
                (SELECT COUNT(*) FROM tickets t WHERE t.assigned_agent_id = u.id AND t.status != 'resolved') AS active_tickets,
                (SELECT COUNT(*) FROM tickets t WHERE t.assigned_agent_id = u.id AND t.status = 'resolved') AS resolved_tickets
         FROM users u
         ORDER BY CASE u.role WHEN 'admin' THEN 1 WHEN 'agent' THEN 2 ELSE 3 END, u.name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      users: rows.map((r) => ({
        ...mapUserRow(r),
        activeTickets: Number(r.active_tickets ?? 0),
        resolvedTickets: Number(r.resolved_tickets ?? 0),
      })),
    });
  });

  app.post('/api/admin/users', requireAuth, requireRole('admin'), (req, res) => {
    const parsed = CreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user details.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    if (db.prepare(`SELECT id FROM users WHERE email = ?`).get(email)) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }

    const id = `usr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, avatar_url, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 1, ?)`
    ).run(id, parsed.data.name, email, hashPassword(parsed.data.password), parsed.data.role, now);

    res.status(201).json({
      user: {
        id,
        name: parsed.data.name,
        email,
        role: parsed.data.role,
        avatarUrl: null,
        isActive: true,
        createdAt: now,
        activeTickets: 0,
        resolvedTickets: 0,
      },
    });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    const existing = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const parsed = UpdateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
      return;
    }

    if (targetId === req.user!.id && parsed.data.isActive === false) {
      res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      return;
    }

    const updates: string[] = [];
    const params: (string | number)[] = [];
    if (parsed.data.name !== undefined) {
      updates.push('name = ?');
      params.push(parsed.data.name);
    }
    if (parsed.data.role !== undefined) {
      updates.push('role = ?');
      params.push(parsed.data.role);
    }
    if (parsed.data.isActive !== undefined) {
      updates.push('is_active = ?');
      params.push(parsed.data.isActive ? 1 : 0);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No changes provided.' });
      return;
    }

    params.push(targetId);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    const updated = db.prepare(`SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = ?`).get(targetId) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });

  app.post('/api/admin/categories', requireAuth, requireRole('admin'), (req, res) => {
    const parsed = CategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
      return;
    }

    const exists = db.prepare(`SELECT id FROM categories WHERE LOWER(name) = LOWER(?)`).get(parsed.data.name);
    if (exists) {
      res.status(409).json({ error: 'Category name already exists.' });
      return;
    }

    const id = `cat-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)`).run(
      id,
      parsed.data.name,
      parsed.data.description,
      now
    );

    res.status(201).json({
      category: { id, name: parsed.data.name, description: parsed.data.description, ticketCount: 0, createdAt: now },
    });
  });

  app.patch('/api/admin/categories/:id', requireAuth, requireRole('admin'), (req, res) => {
    const id = req.params.id;
    const existing = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }

    const parsed = CategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
      return;
    }

    if (String(existing.name).toLowerCase() === 'uncategorized' && parsed.data.name.toLowerCase() !== 'uncategorized') {
      res.status(400).json({ error: 'The default Uncategorized category cannot be renamed.' });
      return;
    }

    const conflict = db
      .prepare(`SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?`)
      .get(parsed.data.name, id);
    if (conflict) {
      res.status(409).json({ error: 'Another category already uses that name.' });
      return;
    }

    db.prepare(`UPDATE categories SET name = ?, description = ? WHERE id = ?`).run(
      parsed.data.name,
      parsed.data.description,
      id
    );

    res.json({
      category: {
        id,
        name: parsed.data.name,
        description: parsed.data.description,
        createdAt: String(existing.created_at),
      },
    });
  });

  app.delete('/api/admin/categories/:id', requireAuth, requireRole('admin'), (req, res) => {
    const id = req.params.id;
    const existing = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    if (String(existing.name).toLowerCase() === 'uncategorized') {
      res.status(400).json({ error: 'The default Uncategorized category cannot be deleted.' });
      return;
    }

    const uncategorizedId = getUncategorizedCategoryId();
    db.prepare(`UPDATE tickets SET category_id = ? WHERE category_id = ?`).run(uncategorizedId, id);
    db.prepare(`DELETE FROM categories WHERE id = ?`).run(id);

    res.json({ ok: true, reassignedTo: uncategorizedId });
  });

  // Canonical route aliases matching §11 API specification
  app.patch('/api/tickets/:id/status', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    const id = req.params.id;
    const status = typeof req.body?.status === 'string' ? req.body.status : '';
    if (!['open', 'in_progress', 'waiting_for_customer', 'resolved'].includes(status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }
    const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!canAccessTicket(req.user!, { customer_id: String(ticket.customer_id), assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null })) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const now = new Date().toISOString();
    const prevStatus = String(ticket.status);
    const resolvedAt =
      status === 'resolved'
        ? prevStatus === 'resolved' && ticket.resolved_at
          ? String(ticket.resolved_at)
          : now
        : null;
    db.prepare(`UPDATE tickets SET status = ?, resolved_at = ?, updated_at = ? WHERE id = ?`).run(status, resolvedAt, now, id);
    if (status !== prevStatus) {
      createNotification(String(ticket.customer_id), id, `Status updated on ${String(ticket.ticket_number)}`, `Your ticket status is now "${status.replace(/_/g, ' ')}".`);
    }
    const updated = fetchTicketSummaryRowById(id);
    res.json({ ticket: updated ? mapTicketSummaryRow(updated) : null });
  });

  app.patch('/api/tickets/:id/assign', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    const id = req.params.id;
    const assignedAgentId = req.body?.assignedAgentId === null ? null : String(req.body?.assignedAgentId || '');
    const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!canAccessTicket(req.user!, { customer_id: String(ticket.customer_id), assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null })) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (assignedAgentId) {
      const ag = db.prepare(`SELECT id FROM users WHERE id = ? AND is_active = 1 AND role IN ('agent','admin')`).get(assignedAgentId);
      if (!ag) {
        res.status(400).json({ error: 'Invalid or inactive agent.' });
        return;
      }
    }
    const now = new Date().toISOString();
    db.prepare(`UPDATE tickets SET assigned_agent_id = ?, updated_at = ? WHERE id = ?`).run(assignedAgentId || null, now, id);
    if (assignedAgentId && assignedAgentId !== req.user!.id) {
      createNotification(assignedAgentId, id, `Assigned ticket ${String(ticket.ticket_number)}`, `${req.user!.name} assigned this ticket to you.`);
    }
    const updated = fetchTicketSummaryRowById(id);
    res.json({ ticket: updated ? mapTicketSummaryRow(updated) : null });
  });

  app.get('/api/tickets/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = req.params.id;
    const ticket = db.prepare(`SELECT customer_id, assigned_agent_id FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!canAccessTicket(req.user!, { customer_id: String(ticket.customer_id), assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null })) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const sql = req.user!.role === 'customer'
      ? `SELECT m.*, u.name AS sender_name, u.role AS sender_role, u.avatar_url AS sender_avatar_url FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.ticket_id = ? AND m.is_internal = 0 ORDER BY m.created_at ASC`
      : `SELECT m.*, u.name AS sender_name, u.role AS sender_role, u.avatar_url AS sender_avatar_url FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.ticket_id = ? ORDER BY m.created_at ASC`;
    const rows = db.prepare(sql).all(id) as Array<Record<string, unknown>>;
    res.json({
      messages: rows.map((m) => ({
        id: String(m.id),
        ticketId: String(m.ticket_id),
        senderId: String(m.sender_id),
        senderName: String(m.sender_name),
        senderRole: m.sender_role as UserRole,
        senderAvatarUrl: m.sender_avatar_url ? String(m.sender_avatar_url) : null,
        body: String(m.body),
        isInternal: Number(m.is_internal) === 1,
        createdAt: String(m.created_at),
      })),
    });
  });

  app.post('/api/tickets/:id/notes', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    const id = req.params.id;
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!body || body.length > 10000) {
      res.status(400).json({ error: 'Internal note must be between 1 and 10,000 characters.' });
      return;
    }
    const ticket = db.prepare(`SELECT customer_id, assigned_agent_id FROM tickets WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!canAccessTicket(req.user!, { customer_id: String(ticket.customer_id), assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null })) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const msgId = `msg-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO messages (id, ticket_id, sender_id, body, is_internal, created_at) VALUES (?, ?, ?, ?, 1, ?)`).run(msgId, id, req.user!.id, body, now);
    db.prepare(`UPDATE tickets SET updated_at = ? WHERE id = ?`).run(now, id);
    res.status(201).json({
      note: {
        id: msgId,
        ticketId: id,
        senderId: req.user!.id,
        senderName: req.user!.name,
        senderRole: req.user!.role,
        senderAvatarUrl: req.user!.avatarUrl,
        body,
        isInternal: true,
        createdAt: now,
      },
    });
  });

  app.post('/api/ai/triage', aiLimiter, requireAuth, requireRole('agent', 'admin'), async (req, res) => {
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const requestedPriority = ['low', 'medium', 'high', 'urgent'].includes(req.body?.priority) ? req.body.priority : 'medium';
    if (subject.length < 5 || description.length < 10) {
      res.status(400).json({ error: 'Subject and description are required for AI triage.' });
      return;
    }
    const cats = db.prepare(`SELECT name FROM categories`).all() as Array<{ name: string }>;
    const triage = await runTicketTriage({
      subject,
      description,
      requestedPriority: requestedPriority as TicketPriority,
      availableCategories: cats.map((c) => c.name),
      companyName: getCompanySettings().companyName,
    });
    res.json({ triage });
  });

  app.post('/api/ai/reply-draft', aiLimiter, requireAuth, requireRole('agent', 'admin'), async (req: AuthenticatedRequest, res) => {
    const ticketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId : '';
    const row = fetchTicketSummaryRowById(ticketId);
    if (!row) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!canAccessTicket(req.user!, { customer_id: String(row.customer_id), assigned_agent_id: row.assigned_agent_id ? String(row.assigned_agent_id) : null })) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const publicMessages = db
      .prepare(`SELECT m.body, u.name AS sender_name, u.role AS sender_role FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.ticket_id = ? AND m.is_internal = 0 ORDER BY m.created_at ASC`)
      .all(ticketId) as Array<{ body: string; sender_name: string; sender_role: string }>;
    try {
      const result = await generateTicketReplyDraft({
        ticketNumber: String(row.ticket_number),
        subject: String(row.subject),
        description: String(row.description),
        categoryName: String(row.category_name),
        status: String(row.status),
        priority: String(row.priority),
        customerFirstName: String(row.customer_name).split(' ')[0] || 'there',
        agentName: req.user!.name,
        publicMessages: publicMessages.map((m) => ({ body: m.body, senderName: m.sender_name, senderRole: m.sender_role })),
      });
      res.json(result);
    } catch (err) {
      res.status(503).json({ error: (err instanceof Error ? err.message : 'AI unavailable').replace(/^AI_UNAVAILABLE:\s*/, ''), code: 'AI_UNAVAILABLE' });
    }
  });

  app.post('/api/ai/feedback', requireAuth, requireRole('agent', 'admin'), (req: AuthenticatedRequest, res) => {
    const ticketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId : '';
    const parsed = AiFeedbackSchema.safeParse(req.body);
    if (!ticketId || !parsed.success) {
      res.status(400).json({ error: 'ticketId, suggestionType, and rating are required.' });
      return;
    }
    const ticket = db.prepare(`SELECT id, customer_id, assigned_agent_id FROM tickets WHERE id = ?`).get(ticketId) as Record<string, unknown> | undefined;
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!canAccessTicket(req.user!, { customer_id: String(ticket.customer_id), assigned_agent_id: ticket.assigned_agent_id ? String(ticket.assigned_agent_id) : null })) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const id = `fb-${crypto.randomUUID()}`;
    db.prepare(`INSERT INTO ai_feedback (id, ticket_id, agent_id, suggestion_type, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      id, ticketId, req.user!.id, parsed.data.suggestionType, parsed.data.rating, parsed.data.comment || null, new Date().toISOString()
    );
    res.status(201).json({ ok: true, id });
  });

  app.get('/api/admin/agents', requireAuth, requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.avatar_url, u.is_active, u.created_at,
                (SELECT COUNT(*) FROM tickets t WHERE t.assigned_agent_id = u.id AND t.status != 'resolved') AS active_tickets,
                (SELECT COUNT(*) FROM tickets t WHERE t.assigned_agent_id = u.id AND t.status = 'resolved') AS resolved_tickets
         FROM users u WHERE u.role = 'agent' ORDER BY u.name ASC`
      )
      .all() as Array<Record<string, unknown>>;
    res.json({
      agents: rows.map((r) => ({ ...mapUserRow(r), activeTickets: Number(r.active_tickets ?? 0), resolvedTickets: Number(r.resolved_tickets ?? 0) })),
    });
  });

  app.post('/api/admin/agents', requireAuth, requireRole('admin'), (req, res) => {
    const parsed = CreateUserSchema.safeParse({ ...req.body, role: req.body?.role || 'agent' });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agent details.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    if (db.prepare(`SELECT id FROM users WHERE email = ?`).get(email)) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }
    const id = `usr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const role: UserRole = parsed.data.role === 'admin' ? 'admin' : 'agent';
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, avatar_url, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 1, ?)`
    ).run(id, parsed.data.name, email, hashPassword(parsed.data.password), role, now);
    res.status(201).json({
      agent: { id, name: parsed.data.name, email, role, avatarUrl: null, isActive: true, createdAt: now, activeTickets: 0, resolvedTickets: 0 },
    });
  });

  app.put('/api/admin/agents/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    const existing = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    const parsed = UpdateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
      return;
    }
    if (targetId === req.user!.id && parsed.data.isActive === false) {
      res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      return;
    }
    const updates: string[] = [];
    const params: (string | number)[] = [];
    if (parsed.data.name !== undefined) { updates.push('name = ?'); params.push(parsed.data.name); }
    if (parsed.data.role !== undefined) { updates.push('role = ?'); params.push(parsed.data.role); }
    if (parsed.data.isActive !== undefined) { updates.push('is_active = ?'); params.push(parsed.data.isActive ? 1 : 0); }
    if (updates.length === 0) {
      res.status(400).json({ error: 'No changes provided.' });
      return;
    }
    params.push(targetId);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    const updated = db.prepare(`SELECT id, name, email, role, avatar_url, is_active, created_at FROM users WHERE id = ?`).get(targetId) as Record<string, unknown>;
    res.json({ agent: mapUserRow(updated) });
  });

  app.get('/api/admin/categories', requireAuth, requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.description, c.created_at,
                (SELECT COUNT(*) FROM tickets t WHERE t.category_id = c.id) AS ticket_count
         FROM categories c ORDER BY c.name ASC`
      )
      .all() as Array<Record<string, unknown>>;
    res.json({
      categories: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        description: String(r.description),
        ticketCount: Number(r.ticket_count ?? 0),
        createdAt: String(r.created_at),
      })),
    });
  });

  app.put('/api/admin/categories/:id', requireAuth, requireRole('admin'), (req, res) => {
    const id = req.params.id;
    const existing = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const parsed = CategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
      return;
    }
    if (String(existing.name).toLowerCase() === 'uncategorized' && parsed.data.name.toLowerCase() !== 'uncategorized') {
      res.status(400).json({ error: 'The default Uncategorized category cannot be renamed.' });
      return;
    }
    const conflict = db.prepare(`SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?`).get(parsed.data.name, id);
    if (conflict) {
      res.status(409).json({ error: 'Another category already uses that name.' });
      return;
    }
    db.prepare(`UPDATE categories SET name = ?, description = ? WHERE id = ?`).run(parsed.data.name, parsed.data.description, id);
    res.json({
      category: { id, name: parsed.data.name, description: parsed.data.description, createdAt: String(existing.created_at) },
    });
  });

  // Catch unknown /api routes with JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer(): Promise<void> {
  const app = createApiApp();

  // Vite integration in development, static dist/ in production
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`From Tech HelpDesk Pro listening on port ${port}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start From Tech HelpDesk Pro server:', err);
    process.exit(1);
  });
}
