import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Download,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  BillingStatus,
  TicketDetail,
  TicketPriority,
  TicketStatus,
  TicketSummary,
  UserPublic,
} from '../types';
import {
  Avatar,
  EmptyState,
  ErrorBanner,
  formatDateTime,
  formatFileSize,
  formatRelativeTime,
  PriorityText,
  STATUS_LABELS,
  StatusText,
} from './ui';

const ALLOWED_EXT_HINT = '.png, .jpg, .jpeg, .gif, .webp, .pdf, .txt, .csv, .log (max 5 MB)';
const ALLOWED_EXT_SET = new Set([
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

export function CustomerPortal({
  user,
  selectedTicketId,
  initialView = 'list',
  onSelectTicket,
  onTicketsChanged,
  onOpenBilling,
}: {
  user: UserPublic;
  selectedTicketId: string | null;
  initialView?: 'list' | 'new';
  onSelectTicket: (id: string | null) => void;
  onTicketsChanged: () => void;
  onOpenBilling?: () => void;
}) {
  const [view, setView] = useState<'list' | 'new'>(initialView);
  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Detail state
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [replyNotice, setReplyNotice] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);

  // New ticket form state
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [categoryId, setCategoryId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [paymentRequired, setPaymentRequired] = useState(false);
  const [creating, setCreating] = useState(false);
  const [billing, setBilling] = useState<BillingStatus | null>(null);

  const loadBilling = useCallback(async () => {
    if (user.role !== 'customer') return;
    try {
      const res = await api.billingStatus();
      setBilling(res.billing);
    } catch {
      // Ignore silent billing banner fetch error
    }
  }, [user.role]);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  useEffect(() => {
    api.categories().then((res) => setCategories(res.categories)).catch(() => {});
    loadBilling();
  }, [loadBilling]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTickets({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        sort,
        page,
        pageSize: 10,
      });
      setTickets(res.tickets);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total ?? res.tickets.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load your tickets.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, priorityFilter, sort, page]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    setReplyNotice(null);
    try {
      const res = await api.getTicket(id);
      setDetail(res.ticket);
    } catch (err) {
      setDetail(null);
      setDetailError(err instanceof ApiError ? err.message : 'Unable to open this ticket.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedTicketId) {
      setView('list');
      loadDetail(selectedTicketId);
    } else {
      setDetail(null);
    }
  }, [selectedTicketId, loadDetail]);

  const handleFileChange = (selected: File | null) => {
    setFormError(null);
    if (!selected) {
      setFile(null);
      return;
    }
    const extMatch = selected.name.toLowerCase().match(/\.[a-z0-9]+$/);
    const ext = extMatch ? extMatch[0] : '';
    if (!ALLOWED_EXT_SET.has(ext)) {
      setFormError(`Unsupported file type "${ext || 'unknown'}". Allowed: ${ALLOWED_EXT_HINT}`);
      setFile(null);
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setFormError('File exceeds the 5 MB maximum upload size.');
      setFile(null);
      return;
    }
    setFile(selected);
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setPaymentRequired(false);

    if (subject.trim().length < 5) {
      setFormError('Please enter a subject of at least 5 characters.');
      return;
    }
    if (description.trim().length < 10) {
      setFormError('Please describe your issue in at least 10 characters.');
      return;
    }

    setCreating(true);
    try {
      const res = await api.createTicket({
        subject: subject.trim(),
        description: description.trim(),
        priority,
        categoryId: categoryId || undefined,
        attachment: file,
      });
      setSubject('');
      setDescription('');
      setPriority('medium');
      setCategoryId('');
      setFile(null);
      setView('list');
      setPage(1);
      await Promise.all([loadTickets(), loadBilling()]);
      onTicketsChanged();
      if (res.ticket) {
        const fallbackNote =
          res.triage?.status === 'fallback'
            ? ' Automatic AI triage was unavailable, so it was filed under Uncategorized for manual review.'
            : '';
        setCreatedNotice(`Ticket ${res.ticket.ticketNumber} created successfully.${fallbackNote}`);
        onSelectTicket(res.ticket.id);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 402 || err.code === 'PAYMENT_REQUIRED')) {
        setPaymentRequired(true);
        setFormError(
          err.message ||
            'Your free first ticket has been used. Purchase a ticket credit pack to submit another ticket.'
        );
        loadBilling();
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Failed to create ticket.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleReplySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (!replyBody.trim()) {
      setDetailError('Please enter a message before sending.');
      return;
    }
    setReplySending(true);
    setDetailError(null);
    setReplyNotice(null);
    try {
      const res = await api.addMessage(detail.id, replyBody.trim(), false);
      setReplyBody('');
      if (res.reopened) {
        setReplyNotice('Your reply reopened this resolved ticket so our team can assist you again.');
      }
      await loadDetail(detail.id);
      await loadTickets();
      onTicketsChanged();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Failed to send reply.');
    } finally {
      setReplySending(false);
    }
  };

  const handleUploadMore = async (selected: File | null) => {
    if (!selected || !detail) return;
    setDetailError(null);
    try {
      await api.uploadAttachment(detail.id, selected);
      await loadDetail(detail.id);
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Failed to attach file.');
    }
  };

  // New Ticket Screen
  if (view === 'new') {
    const needsPayment = billing ? !billing.freeTicketAvailable && billing.paidCredits <= 0 : false;
    return (
      <div className="w-full px-2 sm:px-3 lg:px-4 py-4">
        <button
          type="button"
          onClick={() => {
            setView('list');
            setFormError(null);
            setPaymentRequired(false);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-4 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to my tickets
        </button>

        <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl overflow-hidden banner-premium animate-fade-up">
          <div className="relative bg-slate-950 text-white px-5 py-6 sm:px-7 sm:py-7 overflow-hidden">
            <img
              src="/src/assets/images/bg_customer_support_create_1798372110287.jpg"
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full object-cover opacity-50 img-kenburns"
            />
            <div
              className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-blue-950/60"
              aria-hidden="true"
            />
            <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
                  New Support Request
                </p>
                <h1 className="mt-1 text-xl sm:text-2xl font-semibold text-white">
                  Submit a support ticket
                </h1>
                <p className="mt-1.5 text-sm text-slate-200 max-w-2xl">
                  Our team automatically routes each request to the right specialist. Include reproduction steps or screenshots if helpful.
                </p>
              </div>
              {billing && onOpenBilling && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CreditCard className="h-3.5 w-3.5 text-sky-300" />
                  {billing.freeTicketAvailable
                    ? '1st ticket free'
                    : `${billing.paidCredits} credit${billing.paidCredits === 1 ? '' : 's'} left`}
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleCreateTicket} className="p-5 sm:p-7 space-y-5" noValidate>
            {billing && (
              <div
                className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
                  billing.freeTicketAvailable
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : billing.paidCredits > 0
                      ? 'bg-blue-50 border-blue-200 text-blue-950'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {billing.freeTicketAvailable ? (
                    <Sparkles className="h-4 w-4 text-emerald-600 shrink-0" />
                  ) : (
                    <CreditCard
                      className={`h-4 w-4 shrink-0 ${
                        billing.paidCredits > 0 ? 'text-blue-700' : 'text-amber-700'
                      }`}
                    />
                  )}
                  <span>
                    {billing.freeTicketAvailable
                      ? 'Your first ticket is free — no payment required.'
                      : billing.paidCredits > 0
                        ? `${billing.paidCredits} paid ticket credit${billing.paidCredits === 1 ? '' : 's'} remaining. Submitting this ticket uses 1 credit.`
                        : 'Your free first ticket has been used. Purchase a ticket credit pack to submit another ticket.'}
                  </span>
                </div>
                {onOpenBilling && (
                  <button
                    type="button"
                    onClick={onOpenBilling}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      needsPayment
                        ? 'bg-slate-950 text-white hover:bg-slate-800'
                        : 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {needsPayment ? 'Add ticket credits' : 'Manage credits'}
                  </button>
                )}
              </div>
            )}

            {formError && (
              <div className="space-y-3">
                <ErrorBanner
                  message={formError}
                  onDismiss={() => {
                    setFormError(null);
                    setPaymentRequired(false);
                  }}
                />
                {paymentRequired && onOpenBilling && (
                  <button
                    type="button"
                    onClick={onOpenBilling}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                  >
                    <CreditCard className="h-4 w-4" />
                    Purchase ticket credits
                  </button>
                )}
              </div>
            )}

            <div>
              <label htmlFor="tkt-subject" className="block text-sm font-medium text-slate-700 mb-1.5">
                Subject
              </label>
              <input
                id="tkt-subject"
                type="text"
                maxLength={200}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of the issue"
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tkt-priority" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Priority
                </label>
                <select
                  id="tkt-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TicketPriority)}
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                >
                  <option value="low">Low — General question or idea</option>
                  <option value="medium">Medium — Standard issue</option>
                  <option value="high">High — Blocking workflow</option>
                  <option value="urgent">Urgent — Production outage or billing error</option>
                </select>
              </div>
              <div>
                <label htmlFor="tkt-category" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Category (optional)
                </label>
                <select
                  id="tkt-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                >
                  <option value="">Let AI suggest a category</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="tkt-description" className="block text-sm font-medium text-slate-700 mb-1.5">
                Description
              </label>
              <textarea
                id="tkt-description"
                rows={6}
                maxLength={10000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share what happened, any error messages, and when it started..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none resize-y"
              />
              <p className="mt-1 text-xs text-slate-500 text-right font-mono tabular-nums">
                {description.length.toLocaleString()} / 10,000
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Attachment (optional)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                  <Paperclip className="h-4 w-4 text-slate-500" />
                  <span>Choose file</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.log"
                    className="sr-only"
                    onChange={(e) => {
                      handleFileChange(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                </label>
                {file ? (
                  <div className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <span className="truncate max-w-[220px] font-medium">{file.name}</span>
                    <span className="text-xs font-mono text-slate-500">
                      ({formatFileSize(file.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setFile(null)}
                      aria-label="Remove attachment"
                      className="text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">{ALLOWED_EXT_HINT}</span>
                )}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setView('list')}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="btn-premium px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                {creating ? 'Submitting & triaging...' : 'Submit ticket'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Detail Conversation View
  if (selectedTicketId) {
    return (
      <div className="w-full px-2 sm:px-3 lg:px-4 py-4 animate-fade-up">
        <button
          type="button"
          onClick={() => {
            setCreatedNotice(null);
            onSelectTicket(null);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-5 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to my tickets
        </button>

        {detailLoading ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 animate-pulse">
            <div className="h-6 bg-slate-200 rounded w-2/3" />
            <div className="h-4 bg-slate-100 rounded w-1/3" />
            <div className="h-24 bg-slate-100 rounded w-full" />
          </div>
        ) : detailError && !detail ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6">
            <ErrorBanner message={detailError} />
          </div>
        ) : detail ? (
          <div className="space-y-6">
            {createdNotice && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
                <span>{createdNotice}</span>
                <button
                  type="button"
                  onClick={() => setCreatedNotice(null)}
                  aria-label="Dismiss notice"
                  className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                <span className="font-mono font-medium text-slate-700">{detail.ticketNumber}</span>
                <span aria-hidden="true">·</span>
                <StatusText status={detail.status} />
                <span aria-hidden="true">·</span>
                <PriorityText priority={detail.priority} />
                <span aria-hidden="true">·</span>
                <span>{detail.categoryName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Opened {formatDateTime(detail.createdAt)}
                </span>
              </div>

              <h1 className="mt-2.5 text-xl font-semibold text-slate-900 break-words">
                {detail.subject}
              </h1>

              <div className="mt-4 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                {detail.description}
              </div>

              {detail.attachments.length > 0 && (
                <div className="mt-5 pt-4 border-t border-slate-100">
                  <p className="text-xs font-medium text-slate-500 mb-2">Attachments</p>
                  <div className="flex flex-wrap gap-3">
                    {detail.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() =>
                          api.downloadAttachment(att).catch((err) => {
                            setDetailError(err instanceof Error ? err.message : 'Download failed.');
                          })
                        }
                        className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5 text-slate-500" />
                        <span className="truncate max-w-[200px]">{att.originalName}</span>
                        <span className="text-slate-400 font-mono">
                          {formatFileSize(att.sizeBytes)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {replyNotice && (
              <div className="flex items-center gap-2 px-4 py-3 text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-md">
                <RotateCcw className="h-4 w-4 text-blue-700 shrink-0" />
                <span>{replyNotice}</span>
              </div>
            )}

            {detailError && <ErrorBanner message={detailError} onDismiss={() => setDetailError(null)} />}

            {/* Conversation thread */}
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Conversation ({detail.messages.length})
              </h2>

              {detail.messages.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-lg px-6 py-8 text-center text-sm text-slate-500">
                  No replies yet. A support specialist will respond shortly.
                </div>
              ) : (
                <div className="space-y-3">
                  {detail.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`border rounded-lg p-5 ${
                        msg.senderRole === 'customer'
                          ? 'bg-white border-slate-200'
                          : 'bg-slate-50/80 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={msg.senderName} src={msg.senderAvatarUrl} size="sm" />
                          <div className="flex items-center gap-2 text-xs min-w-0">
                            <span className="font-semibold text-slate-900 truncate">
                              {msg.senderName}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-500">
                              {msg.senderRole === 'customer' ? 'You' : 'Support team'}
                            </span>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                          {formatDateTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="mt-3 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                        {msg.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Customer reply composer */}
            <form
              onSubmit={handleReplySubmit}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <label htmlFor="cust-reply" className="text-sm font-medium text-slate-900">
                  Add a reply
                </label>
                {detail.status === 'resolved' && (
                  <span className="text-xs text-slate-500">
                    Replying will reopen this ticket
                  </span>
                )}
              </div>
              <textarea
                id="cust-reply"
                rows={4}
                maxLength={10000}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a message to support..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer">
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach file
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.log"
                    className="sr-only"
                    onChange={(e) => {
                      handleUploadMore(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={replySending}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {replySending ? 'Sending...' : 'Send reply'}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>
    );
  }

  // Ticket List View
  const statusTabs: Array<{ value: string; label: string }> = [
    { value: '', label: 'All' },
    { value: 'open', label: STATUS_LABELS.open },
    { value: 'in_progress', label: STATUS_LABELS.in_progress },
    { value: 'waiting_for_customer', label: STATUS_LABELS.waiting_for_customer },
    { value: 'resolved', label: STATUS_LABELS.resolved },
  ];

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-4">
      <div className="relative overflow-hidden rounded-xl bg-slate-950 text-white banner-premium mb-5 animate-fade-up">
        <img
          src="/src/assets/images/bg_tickets_queue_archive_1798372109766.jpg"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-50 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-blue-950/60"
          aria-hidden="true"
        />
        <div className="relative z-10 px-5 py-6 sm:px-7 sm:py-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              Ticket History
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              My tickets
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              Welcome back, {user.name.split(' ')[0]}. Track active requests and follow conversations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {billing && onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CreditCard className="h-4 w-4 text-sky-300" />
                {billing.freeTicketAvailable
                  ? 'Free 1st ticket ready'
                  : billing.paidCredits > 0
                    ? `${billing.paidCredits} credit${billing.paidCredits === 1 ? '' : 's'} left`
                    : '0 credits · Buy pack'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setView('new')}
              className="btn-premium inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              <Plus className="h-4 w-4" />
              New ticket
            </button>
          </div>
        </div>
      </div>

      {/* Filters & search toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {statusTabs.map((tab) => (
            <button
              key={tab.value || 'all'}
              type="button"
              onClick={() => {
                setStatusFilter(tab.value);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === tab.value
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search tickets..."
              aria-label="Search tickets"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
            />
          </div>
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by priority"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
          >
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            aria-label="Sort tickets"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
          >
            <option value="updated_desc">Recently updated</option>
            <option value="created_desc">Newest first</option>
            <option value="created_asc">Oldest first</option>
            <option value="priority_desc">Highest priority</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="p-5 animate-pulse space-y-2">
                <div className="h-4 bg-slate-200 rounded w-1/2" />
                <div className="h-3 bg-slate-100 rounded w-1/3" />
              </div>
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <EmptyState
            title={search || statusFilter || priorityFilter ? 'No matching tickets' : 'No tickets yet'}
            description={
              search || statusFilter || priorityFilter
                ? 'Try clearing your search query or adjusting your status and priority filters.'
                : 'Submit your first support ticket and our team will assist you right away.'
            }
            actionLabel={search || statusFilter || priorityFilter ? 'Clear filters' : 'Create first ticket'}
            onAction={() => {
              if (search || statusFilter || priorityFilter) {
                setSearch('');
                setStatusFilter('');
                setPriorityFilter('');
                setPage(1);
              } else {
                setView('new');
              }
            }}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setCreatedNotice(null);
                  onSelectTicket(t.id);
                }}
                className="w-full text-left px-5 py-4 hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">{t.ticketNumber}</span>
                    <span aria-hidden="true">·</span>
                    <StatusText status={t.status as TicketStatus} />
                    <span aria-hidden="true">·</span>
                    <PriorityText priority={t.priority} />
                    <span aria-hidden="true">·</span>
                    <span>{t.categoryName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t.assignedAgentName ? `Agent: ${t.assignedAgentName}` : 'Unassigned'}</span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900 truncate">
                    {t.subject}
                  </p>
                </div>

                <div className="flex items-center gap-4 text-xs text-slate-500 shrink-0 font-mono tabular-nums">
                  <span>{t.messageCount} replies</span>
                  <span>{formatRelativeTime(t.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
          <span className="font-mono tabular-nums">
            Page {page} of {totalPages} · {totalCount} tickets
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 font-medium bg-white border border-slate-200 rounded-md disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 font-medium bg-white border border-slate-200 rounded-md disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
