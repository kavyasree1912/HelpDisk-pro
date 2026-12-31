export type UserRole = 'customer' | 'agent' | 'admin';

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TicketStatus = 'open' | 'in_progress' | 'waiting_for_customer' | 'resolved';

export type AiStatus = 'completed' | 'fallback' | 'pending';

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
  activeTickets?: number;
  resolvedTickets?: number;
}

export interface Category {
  id: string;
  name: string;
  description: string;
  ticketCount?: number;
  createdAt: string;
}

export interface Attachment {
  id: string;
  ticketId: string;
  messageId: string | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  senderAvatarUrl: string | null;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

export interface AiFeedbackEntry {
  id: string;
  ticketId: string;
  agentId: string;
  agentName?: string;
  suggestionType: 'triage' | 'draft';
  rating: 'helpful' | 'not_helpful';
  comment: string | null;
  createdAt: string;
}

export interface TicketSummary {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  categoryId: string;
  categoryName: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerAvatarUrl: string | null;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  assignedAgentAvatarUrl: string | null;
  aiSuggestedCategory: string | null;
  aiSuggestedPriority: TicketPriority | null;
  aiSummary: string | null;
  aiStatus: AiStatus;
  aiFallbackReason: string | null;
  messageCount: number;
  attachmentCount: number;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketDetail extends TicketSummary {
  messages: TicketMessage[];
  attachments: Attachment[];
  aiFeedback: AiFeedbackEntry[];
}

export interface AppNotification {
  id: string;
  userId: string;
  ticketId: string | null;
  ticketNumber: string | null;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface PresenceViewer {
  userId: string;
  userName: string;
  avatarUrl: string | null;
  lastSeen: number;
}

export interface TriageResult {
  category: string;
  priority: TicketPriority;
  summary: string;
  status: 'completed' | 'fallback';
  fallbackReason: string | null;
}

export interface AdminReports {
  summary: {
    totalTickets: number;
    openTickets: number;
    inProgressTickets: number;
    waitingTickets: number;
    resolvedTickets: number;
    pendingTickets: number;
    unassignedTickets: number;
    totalCustomers: number;
    totalAgents: number;
    avgFirstResponseHours: number | null;
    resolutionRatePercent: number;
    aiFallbackCount: number;
    aiHelpfulCount: number;
    aiNotHelpfulCount: number;
  };
  ticketsByCategory: Array<{ name: string; count: number; openCount: number }>;
  ticketsByStatus: Array<{ status: string; label: string; count: number }>;
  ticketsByPriority: Array<{ priority: string; label: string; count: number }>;
  agentWorkload: Array<{
    agentId: string;
    name: string;
    email: string;
    openCount: number;
    inProgressCount: number;
    resolvedCount: number;
    totalAssigned: number;
  }>;
  dailyVolume: Array<{ date: string; created: number; resolved: number }>;
  dateRange?: { from: string | null; to: string | null };
}

export interface DashboardSummary {
  totalTickets: number;
  openTickets: number;
  inProgressTickets: number;
  waitingTickets: number;
  resolvedTickets: number;
  assignedTickets?: number;
  unassignedTickets?: number;
}

export interface PaginatedTicketsResponse {
  tickets: TicketSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface TicketPlan {
  id: 'single' | 'growth' | 'team';
  name: string;
  description: string;
  credits: number;
  amountCents: number;
  priceLabel: string;
  perTicketLabel: string;
  highlight: boolean;
}

export type PaymentMethod = 'upi_qr' | 'net_banking' | 'sandbox_card';

export interface BillingTransaction {
  id: string;
  planId: string;
  planName: string;
  creditsAdded: number;
  amountCents: number;
  currency: string;
  status: string;
  paymentRef: string;
  paymentMethod: PaymentMethod;
  paymentDetail: string | null;
  refundRef: string | null;
  refundedAt: string | null;
  createdAt: string;
}

export interface PaymentOrderPreview {
  orderId: string;
  planId: 'single' | 'growth' | 'team';
  planName: string;
  credits: number;
  amountCents: number;
  currency: string;
  priceLabel: string;
  paymentMethod: PaymentMethod;
  paymentDetail: string | null;
  expiresAt: string;
  sandboxOtp: string;
}

export interface BillingStatus {
  freeTicketAvailable: boolean;
  ticketsSubmitted: number;
  paidCredits: number;
  totalAvailableToSubmit: number;
  plans: TicketPlan[];
  transactions: BillingTransaction[];
}

export interface CompanySettings {
  companyName: string;
  productName: string;
  supportEmail: string;
  upiId: string;
  showDemoAccounts: boolean;
  updatedAt: string;
}
