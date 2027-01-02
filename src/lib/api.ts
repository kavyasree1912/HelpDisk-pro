import type {
  AdminReports,
  AppNotification,
  Attachment,
  BillingStatus,
  BillingTransaction,
  Category,
  CompanySettings,
  DashboardSummary,
  PaginatedTicketsResponse,
  PaymentMethod,
  PaymentOrderPreview,
  PresenceViewer,
  TicketDetail,
  TicketMessage,
  TicketPriority,
  TicketStatus,
  TicketSummary,
  TriageResult,
  UserPublic,
  UserRole,
} from '../types';

// Hold Bearer token strictly in memory (never written to localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const fallbackMessage =
      res.status === 405
        ? 'Backend API is not reachable on this deployment (405). Push the latest code with api/index.ts and vercel.json to redeploy, or proxy /api/* to your backend.'
        : `Request failed with status ${res.status}`;
    throw new ApiError(data?.error || fallbackMessage, res.status, data?.code);
  }
  return data as T;
}

export const api = {
  // Public company branding settings
  getPublicSettings: () => request<{ settings: CompanySettings }>('/api/public/settings'),

  // Public demo lead form
  requestDemo: (payload: {
    fullName: string;
    workEmail: string;
    company: string;
    teamSize: '1-10' | '11-50' | '51-200' | '200+';
  }) =>
    request<{ ok: boolean; id: string; message: string }>('/api/demo-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Auth
  login: (email: string, password: string) =>
    request<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: UserPublic }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserPublic }>('/api/auth/me'),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  updateProfile: (payload: { name?: string; currentPassword?: string; newPassword?: string }) =>
    request<{ user: UserPublic }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  dashboardSummary: () => request<{ summary: DashboardSummary }>('/api/dashboard/summary'),

  // Billing (first ticket free, then INR paid credits with OTP & refund support)
  billingStatus: () => request<{ billing: BillingStatus }>('/api/billing/status'),
  initiateCheckout: (payload: {
    planId: 'single' | 'growth' | 'team';
    paymentMethod: PaymentMethod;
    bankName?: string;
    upiId?: string;
  }) =>
    request<{ order: PaymentOrderPreview }>('/api/billing/checkout/initiate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyCheckoutOtp: (orderId: string, otp: string) =>
    request<{
      ok: boolean;
      paymentRef: string;
      transaction: BillingTransaction;
      message: string;
      billing: BillingStatus;
    }>('/api/billing/checkout/verify', {
      method: 'POST',
      body: JSON.stringify({ orderId, otp }),
    }),
  requestRefund: (transactionId: string) =>
    request<{
      ok: boolean;
      refundRef: string;
      message: string;
      billing: BillingStatus;
    }>(`/api/billing/transactions/${encodeURIComponent(transactionId)}/refund`, {
      method: 'POST',
    }),
  purchaseTicketPlan: (planId: 'single' | 'growth' | 'team') =>
    request<{ ok: boolean; paymentRef: string; message: string; billing: BillingStatus }>(
      '/api/billing/purchase',
      {
        method: 'POST',
        body: JSON.stringify({ planId }),
      }
    ),

  // Catalog
  categories: () => request<{ categories: Category[] }>('/api/categories'),
  agents: () => request<{ agents: UserPublic[] }>('/api/agents'),

  // Tickets
  listTickets: (filters: {
    search?: string;
    status?: string;
    priority?: string;
    categoryId?: string;
    agentId?: string;
    sort?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PaginatedTicketsResponse>(`/api/tickets${suffix}`);
  },
  getTicket: (id: string) => request<{ ticket: TicketDetail }>(`/api/tickets/${encodeURIComponent(id)}`),
  createTicket: (payload: {
    subject: string;
    description: string;
    priority: TicketPriority;
    categoryId?: string;
    attachment?: File | null;
  }) => {
    const fd = new FormData();
    fd.append('subject', payload.subject);
    fd.append('description', payload.description);
    fd.append('priority', payload.priority);
    if (payload.categoryId) {
      fd.append('categoryId', payload.categoryId);
    }
    if (payload.attachment) {
      fd.append('attachment', payload.attachment);
    }
    return request<{ ticket: TicketSummary; triage: TriageResult }>('/api/tickets', {
      method: 'POST',
      body: fd,
    });
  },
  updateTicket: (
    id: string,
    payload: {
      status?: TicketStatus;
      priority?: TicketPriority;
      categoryId?: string;
      assignedAgentId?: string | null;
    }
  ) =>
    request<{ ticket: TicketSummary }>(`/api/tickets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addMessage: (id: string, body: string, isInternal = false) =>
    request<{ message: TicketMessage; reopened: boolean }>(
      `/api/tickets/${encodeURIComponent(id)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ body, isInternal }),
      }
    ),
  uploadAttachment: (ticketId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ attachment: Attachment }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/attachments`,
      {
        method: 'POST',
        body: fd,
      }
    );
  },
  downloadAttachment: async (attachment: Attachment): Promise<void> => {
    const headers = new Headers();
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    const res = await fetch(`/api/attachments/${encodeURIComponent(attachment.id)}/download`, {
      headers,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new ApiError(errData?.error || 'Could not download attachment.', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = attachment.originalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  // Presence
  pingPresence: (ticketId: string) =>
    request<{ otherViewers: PresenceViewer[] }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/presence`,
      { method: 'POST' }
    ),
  leavePresence: (ticketId: string) =>
    request<{ ok: boolean }>(`/api/tickets/${encodeURIComponent(ticketId)}/presence`, {
      method: 'DELETE',
    }),

  // AI
  rerunTriage: (ticketId: string) =>
    request<{ triage: TriageResult }>(`/api/tickets/${encodeURIComponent(ticketId)}/ai-triage`, {
      method: 'POST',
    }),
  generateDraft: (ticketId: string) =>
    request<{ draft: string }>(`/api/tickets/${encodeURIComponent(ticketId)}/ai-draft`, {
      method: 'POST',
    }),
  submitAiFeedback: (
    ticketId: string,
    payload: { suggestionType: 'triage' | 'draft'; rating: 'helpful' | 'not_helpful'; comment?: string }
  ) =>
    request<{ ok?: boolean }>(`/api/tickets/${encodeURIComponent(ticketId)}/ai-feedback`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Notifications
  notifications: () => request<{ notifications: AppNotification[] }>('/api/notifications'),
  markNotificationRead: (id: string) =>
    request<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    }),
  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  // Admin
  adminReports: (range?: { from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (range?.from) qs.set('from', range.from);
    if (range?.to) qs.set('to', range.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ report: AdminReports }>(`/api/admin/reports${suffix}`);
  },
  adminUsers: () => request<{ users: UserPublic[] }>('/api/admin/users'),
  adminCreateUser: (payload: { name: string; email: string; password: string; role: UserRole }) =>
    request<{ user: UserPublic }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateUser: (id: string, payload: { name?: string; role?: UserRole; isActive?: boolean }) =>
    request<{ user: UserPublic }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminCreateCategory: (payload: { name: string; description: string }) =>
    request<{ category: Category }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateCategory: (id: string, payload: { name: string; description: string }) =>
    request<{ category: Category }>(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminDeleteCategory: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminUpdateSettings: (payload: {
    companyName: string;
    productName: string;
    supportEmail: string;
    upiId: string;
    showDemoAccounts: boolean;
  }) =>
    request<{ settings: CompanySettings }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
