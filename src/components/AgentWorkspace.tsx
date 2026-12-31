import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Lock,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
  Users,
  Wand2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  Category,
  PresenceViewer,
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
  PRIORITY_LABELS,
  PriorityText,
  STATUS_LABELS,
  StatusText,
} from './ui';

export function AgentWorkspace({
  user,
  selectedTicketId,
  defaultAgentFilter = '',
  onSelectTicket,
  onTicketsChanged,
}: {
  user: UserPublic;
  selectedTicketId: string | null;
  defaultAgentFilter?: string;
  onSelectTicket: (id: string | null) => void;
  onTicketsChanged: () => void;
}) {
  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [agents, setAgents] = useState<UserPublic[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Filters & pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState(defaultAgentFilter);
  const [sort, setSort] = useState('updated_desc');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    setAgentFilter(defaultAgentFilter);
    setPage(1);
  }, [defaultAgentFilter]);

  // Detail state
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailErrorStatus, setDetailErrorStatus] = useState<number | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);

  // Collision presence state
  const [otherViewers, setOtherViewers] = useState<PresenceViewer[]>([]);

  // Composer state
  const [composerMode, setComposerMode] = useState<'public' | 'internal'>('public');
  const [composerBody, setComposerBody] = useState('');
  const [sending, setSending] = useState(false);

  // AI state
  const [rerunningTriage, setRerunningTriage] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [draftUsedOnCurrentTicket, setDraftUsedOnCurrentTicket] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState<{
    triage?: 'helpful' | 'not_helpful';
    draft?: 'helpful' | 'not_helpful';
  }>({});

  // Load reference catalogs
  useEffect(() => {
    Promise.all([api.categories(), api.agents()])
      .then(([catRes, agRes]) => {
        setCategories(catRes.categories);
        setAgents(agRes.agents);
      })
      .catch(() => {
        // Non-blocking; individual actions show errors if needed
      });
  }, []);

  const loadTickets = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const res = await api.listTickets({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        categoryId: categoryFilter || undefined,
        agentId: agentFilter || undefined,
        sort,
        page,
        pageSize: 15,
      });
      setTickets(res.tickets);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total ?? res.tickets.length);
    } catch (err) {
      setListError(err instanceof ApiError ? err.message : 'Unable to load ticket inbox.');
    } finally {
      setListLoading(false);
    }
  }, [search, statusFilter, priorityFilter, categoryFilter, agentFilter, sort, page]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    setDetailErrorStatus(null);
    setAiError(null);
    setDraftUsedOnCurrentTicket(false);
    try {
      const res = await api.getTicket(id);
      setDetail(res.ticket);
      // Pre-populate agent's existing feedback on this ticket if any
      const myTriageFb = res.ticket.aiFeedback.find(
        (f) => f.agentId === user.id && f.suggestionType === 'triage'
      );
      const myDraftFb = res.ticket.aiFeedback.find(
        (f) => f.agentId === user.id && f.suggestionType === 'draft'
      );
      setFeedbackSent({
        triage: myTriageFb?.rating,
        draft: myDraftFb?.rating,
      });
    } catch (err) {
      setDetail(null);
      if (err instanceof ApiError) {
        setDetailErrorStatus(err.status);
        setDetailError(err.message);
      } else {
        setDetailErrorStatus(null);
        setDetailError('Unable to load ticket details.');
      }
    } finally {
      setDetailLoading(false);
    }
  }, [user.id]);

  // Load ticket detail + collision presence heartbeat
  useEffect(() => {
    if (!selectedTicketId) {
      setDetail(null);
      setOtherViewers([]);
      return;
    }

    loadDetail(selectedTicketId);
    setComposerBody('');
    setComposerMode('public');

    let active = true;
    const ping = () => {
      api
        .pingPresence(selectedTicketId)
        .then((res) => {
          if (active) setOtherViewers(res.otherViewers);
        })
        .catch(() => {});
    };

    ping();
    const interval = setInterval(ping, 12000);

    return () => {
      active = false;
      clearInterval(interval);
      api.leavePresence(selectedTicketId).catch(() => {});
    };
  }, [selectedTicketId, loadDetail]);

  const handleMetaUpdate = async (patch: {
    status?: TicketStatus;
    priority?: TicketPriority;
    categoryId?: string;
    assignedAgentId?: string | null;
  }) => {
    if (!detail) return;
    setSavingMeta(true);
    setDetailError(null);
    try {
      const res = await api.updateTicket(detail.id, patch);
      if (res.ticket) {
        setDetail((prev) => (prev ? { ...prev, ...res.ticket } : prev));
        setTickets((prev) => prev.map((t) => (t.id === detail.id ? res.ticket : t)));
      }
      onTicketsChanged();
      // If an agent reassigned a ticket to someone else, refresh queue scope
      if (
        user.role === 'agent' &&
        patch.assignedAgentId !== undefined &&
        patch.assignedAgentId !== null &&
        patch.assignedAgentId !== user.id
      ) {
        onSelectTicket(null);
        await loadTickets();
      }
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Could not update ticket.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (!composerBody.trim()) {
      setDetailError('Please enter a message before sending.');
      return;
    }
    setSending(true);
    setDetailError(null);
    try {
      await api.addMessage(detail.id, composerBody.trim(), composerMode === 'internal');
      setComposerBody('');
      await loadDetail(detail.id);
      await loadTickets();
      onTicketsChanged();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleRerunTriage = async () => {
    if (!detail) return;
    setRerunningTriage(true);
    setAiError(null);
    try {
      const res = await api.rerunTriage(detail.id);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              aiSuggestedCategory: res.triage.category,
              aiSuggestedPriority: res.triage.priority,
              aiSummary: res.triage.summary,
              aiStatus: res.triage.status,
              aiFallbackReason: res.triage.fallbackReason,
            }
          : prev
      );
      if (res.triage.status === 'fallback') {
        setAiError(res.triage.fallbackReason || 'AI triage is currently unavailable.');
      }
    } catch (err) {
      setAiError(err instanceof ApiError ? err.message : 'Unable to run AI triage right now.');
    } finally {
      setRerunningTriage(false);
    }
  };

  const handleApplyTriageSuggestion = async () => {
    if (!detail || !detail.aiSuggestedCategory) return;
    const matchedCat = categories.find(
      (c) => c.name.toLowerCase() === detail.aiSuggestedCategory!.toLowerCase()
    );
    await handleMetaUpdate({
      categoryId: matchedCat?.id,
      priority: detail.aiSuggestedPriority || undefined,
    });
  };

  const handleGenerateDraft = async () => {
    if (!detail) return;
    setGeneratingDraft(true);
    setAiError(null);
    setComposerMode('public');
    try {
      const res = await api.generateDraft(detail.id);
      setComposerBody(res.draft);
      setDraftUsedOnCurrentTicket(true);
    } catch (err) {
      setAiError(
        err instanceof ApiError
          ? err.message
          : 'AI reply draft is unavailable right now. Please write a reply manually.'
      );
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleAiFeedback = async (
    suggestionType: 'triage' | 'draft',
    rating: 'helpful' | 'not_helpful'
  ) => {
    if (!detail) return;
    try {
      await api.submitAiFeedback(detail.id, { suggestionType, rating });
      setFeedbackSent((prev) => ({ ...prev, [suggestionType]: rating }));
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Could not save feedback.');
    }
  };

  const handleUploadAttachment = async (selected: File | null) => {
    if (!selected || !detail) return;
    setDetailError(null);
    try {
      await api.uploadAttachment(detail.id, selected);
      await loadDetail(detail.id);
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'File upload failed.');
    }
  };

  const hasFilters = Boolean(search || statusFilter || priorityFilter || categoryFilter || agentFilter);

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
    setAgentFilter('');
    setPage(1);
  };

  return (
    <div className="h-[calc(100vh-56px)] flex flex-col lg:grid lg:grid-cols-12 overflow-hidden bg-transparent">
      {/* Left Queue Pane */}
      <section
        className={`lg:col-span-4 xl:col-span-4 flex flex-col border-r border-slate-200 bg-white overflow-hidden ${
          selectedTicketId ? 'hidden lg:flex' : 'flex flex-1'
        }`}
      >
        {/* Filter bar */}
        <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-semibold text-slate-900">
              Ticket inbox
              <span className="ml-2 text-xs font-mono tabular-nums font-normal text-slate-500">
                {totalCount}
              </span>
            </h1>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search subject, ticket #, customer..."
              aria-label="Search tickets"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting_for_customer">Waiting</option>
              <option value="resolved">Resolved</option>
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by priority"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
            >
              <option value="">All priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
            >
              <option value="">All categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            <select
              value={agentFilter}
              onChange={(e) => {
                setAgentFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by assignee"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:border-blue-700 focus:outline-none"
            >
              <option value="">All queues</option>
              <option value="me">Assigned to me</option>
              <option value="unassigned">Unassigned</option>
              {user.role === 'admin' &&
                agents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Sort order</span>
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label="Sort queue"
              className="text-xs font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="updated_desc">Recently updated</option>
              <option value="priority_desc">Highest priority</option>
              <option value="created_desc">Newest first</option>
              <option value="created_asc">Oldest first</option>
              <option value="status_asc">By status</option>
            </select>
          </div>
        </div>

        {/* Queue list */}
        <div className="flex-1 overflow-y-auto desk-scroll divide-y divide-slate-100">
          {listError ? (
            <div className="p-4">
              <ErrorBanner message={listError} />
            </div>
          ) : listLoading ? (
            <div className="divide-y divide-slate-100">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="p-4 animate-pulse space-y-2">
                  <div className="h-3 bg-slate-100 rounded w-1/3" />
                  <div className="h-4 bg-slate-200 rounded w-5/6" />
                  <div className="h-3 bg-slate-100 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : tickets.length === 0 ? (
            <EmptyState
              title={hasFilters ? 'No matching tickets' : 'Queue is clear'}
              description={
                hasFilters
                  ? 'No tickets match your current search or filters.'
                  : 'There are no assigned or unassigned tickets waiting in your inbox.'
              }
              actionLabel={hasFilters ? 'Clear filters' : undefined}
              onAction={hasFilters ? clearFilters : undefined}
            />
          ) : (
            tickets.map((t) => {
              const selected = t.id === selectedTicketId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTicket(t.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    selected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="font-mono font-medium text-slate-700">
                        {t.ticketNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <PriorityText priority={t.priority} />
                      <span aria-hidden="true">·</span>
                      <StatusText status={t.status} />
                    </div>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatRelativeTime(t.updatedAt)}
                    </span>
                  </div>

                  <p className="mt-1 text-sm font-semibold text-slate-900 line-clamp-1">
                    {t.subject}
                  </p>

                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate">
                      {t.customerName} · {t.categoryName}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {t.assignedAgentName ? t.assignedAgentName.split(' ')[0] : 'Unassigned'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
        {totalPages > 1 && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] text-slate-600 shrink-0">
            <span className="font-mono tabular-nums">
              {page}/{totalPages} ({totalCount})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2 py-1 bg-white border border-slate-200 rounded disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2 py-1 bg-white border border-slate-200 rounded disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Right Detail Pane */}
      <section
        className={`lg:col-span-8 xl:col-span-8 flex flex-col overflow-hidden bg-slate-50/65 ${
          selectedTicketId ? 'flex flex-1' : 'hidden lg:flex'
        }`}
      >
        {!selectedTicketId ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <EmptyState
              title="Select a ticket to inspect"
              description="Choose a ticket from the inbox to review AI triage suggestions, leave internal notes, and draft replies."
            />
          </div>
        ) : detailLoading ? (
          <div className="p-8 space-y-5 animate-pulse">
            <div className="h-6 bg-slate-200 rounded w-1/2" />
            <div className="h-24 bg-slate-100 rounded w-full" />
            <div className="h-40 bg-slate-100 rounded w-full" />
          </div>
        ) : detailError && !detail ? (
          <div className="p-6 max-w-xl mx-auto flex flex-col justify-center">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2.5 text-slate-900">
                <Lock className="h-5 w-5 text-red-700 shrink-0" />
                <h2 className="text-base font-semibold">
                  {detailErrorStatus === 403 ? 'Access denied' : 'Unable to open ticket'}
                </h2>
              </div>
              <ErrorBanner message={detailError} />
              <button
                type="button"
                onClick={() => onSelectTicket(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to inbox
              </button>
            </div>
          </div>
        ) : detail ? (
          <div className="flex-1 overflow-y-auto desk-scroll p-2.5 sm:p-3 lg:p-4 space-y-4">
            <div className="w-full space-y-4 animate-fade-up">
              {/* Mobile back button */}
              <button
                type="button"
                onClick={() => onSelectTicket(null)}
                className="lg:hidden inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to inbox
              </button>

              {/* Agent collision warning */}
              {otherViewers.length > 0 && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-md"
                >
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-amber-700 shrink-0" />
                    <span>
                      {otherViewers.map((v) => v.userName).join(', ')}{' '}
                      {otherViewers.length === 1 ? 'is' : 'are'} also viewing this ticket right now.
                    </span>
                  </div>
                </div>
              )}

              {/* Clear claim action for unassigned tickets */}
              {!detail.assignedAgentId ? (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs bg-blue-50 border border-blue-200 rounded-md">
                  <span className="text-blue-900 font-medium">
                    This ticket is currently unassigned. Claim it to prevent duplicate replies.
                  </span>
                  <button
                    type="button"
                    disabled={savingMeta}
                    onClick={() => handleMetaUpdate({ assignedAgentId: user.id })}
                    className="px-3 py-1 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer whitespace-nowrap"
                  >
                    Claim ticket
                  </button>
                </div>
              ) : detail.assignedAgentId !== user.id && detail.assignedAgentName ? (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs bg-slate-100 border border-slate-200 rounded-md">
                  <span className="text-slate-700 font-medium">
                    Currently assigned to <strong className="text-slate-900">{detail.assignedAgentName}</strong>.
                  </span>
                </div>
              ) : null}

              {detailError && (
                <ErrorBanner message={detailError} onDismiss={() => setDetailError(null)} />
              )}

              {/* Ticket Header & Metadata Controls */}
              <div className="bg-white border border-slate-200 rounded-lg p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-800">
                      {detail.ticketNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Created {formatDateTime(detail.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Avatar
                      name={detail.customerName}
                      src={detail.customerAvatarUrl}
                      size="sm"
                    />
                    <span className="font-medium text-slate-700">{detail.customerName}</span>
                    <span className="text-slate-400">({detail.customerEmail})</span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900 break-words flex-1 min-w-0">
                    {detail.subject}
                  </h2>
                  {detail.status !== 'resolved' && (
                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={() => handleMetaUpdate({ status: 'resolved' })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark resolved
                    </button>
                  )}
                </div>

                <div className="mt-4 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                  {detail.description}
                </div>

                {/* Attachments */}
                {detail.attachments.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-2">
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
                        <span className="truncate max-w-[180px]">{att.originalName}</span>
                        <span className="font-mono text-slate-400">
                          {formatFileSize(att.sizeBytes)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Ticket properties control row */}
                <div className="mt-5 pt-5 border-t border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="meta-status"
                      className="block text-[11px] font-medium text-slate-500 mb-1"
                    >
                      Status
                    </label>
                    <select
                      id="meta-status"
                      disabled={savingMeta}
                      value={detail.status}
                      onChange={(e) =>
                        handleMetaUpdate({ status: e.target.value as TicketStatus })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                    >
                      {Object.entries(STATUS_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="meta-priority"
                      className="block text-[11px] font-medium text-slate-500 mb-1"
                    >
                      Priority
                    </label>
                    <select
                      id="meta-priority"
                      disabled={savingMeta}
                      value={detail.priority}
                      onChange={(e) =>
                        handleMetaUpdate({ priority: e.target.value as TicketPriority })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                    >
                      {Object.entries(PRIORITY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="meta-category"
                      className="block text-[11px] font-medium text-slate-500 mb-1"
                    >
                      Category
                    </label>
                    <select
                      id="meta-category"
                      disabled={savingMeta}
                      value={detail.categoryId}
                      onChange={(e) => handleMetaUpdate({ categoryId: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="meta-assignee"
                      className="block text-[11px] font-medium text-slate-500 mb-1"
                    >
                      Assigned agent
                    </label>
                    <select
                      id="meta-assignee"
                      disabled={savingMeta}
                      value={detail.assignedAgentId || ''}
                      onChange={(e) =>
                        handleMetaUpdate({
                          assignedAgentId: e.target.value || null,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                    >
                      <option value="">Unassigned</option>
                      {agents.map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          {ag.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* AI Triage Insight Panel */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">AI triage suggestion</h3>
                    <span className="text-xs text-slate-500">
                      ·{' '}
                      {detail.aiStatus === 'fallback'
                        ? 'Unavailable (manual review needed)'
                        : 'Advisory only'}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    {detail.aiStatus === 'completed' && (
                      <button
                        type="button"
                        onClick={handleApplyTriageSuggestion}
                        disabled={savingMeta}
                        className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer whitespace-nowrap"
                      >
                        Apply category & priority
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleRerunTriage}
                      disabled={rerunningTriage}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${rerunningTriage ? 'animate-spin' : ''}`}
                      />
                      {rerunningTriage ? 'Analyzing...' : 'Re-run'}
                    </button>
                  </div>
                </div>

                {detail.aiStatus === 'fallback' ? (
                  <div className="mt-3 flex items-start gap-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-slate-900">
                        Ticket defaulted to Uncategorized
                      </p>
                      <p className="mt-0.5 text-slate-600">
                        {detail.aiFallbackReason ||
                          'Automatic triage was unavailable when this ticket was created. Assign a category manually above or click Re-run.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>
                        Suggested category:{' '}
                        <strong className="font-semibold text-slate-900">
                          {detail.aiSuggestedCategory || 'Uncategorized'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Suggested priority:{' '}
                        <PriorityText priority={detail.aiSuggestedPriority || detail.priority} />
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {detail.aiSummary || 'No summary generated yet.'}
                    </p>

                    <div className="pt-2 flex items-center gap-3 text-xs text-slate-500">
                      <span>Was this triage helpful?</span>
                      <button
                        type="button"
                        onClick={() => handleAiFeedback('triage', 'helpful')}
                        className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                          feedbackSent.triage === 'helpful'
                            ? 'text-emerald-700'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        Helpful
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAiFeedback('triage', 'not_helpful')}
                        className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                          feedbackSent.triage === 'not_helpful'
                            ? 'text-red-700'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                        Not helpful
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Conversation Thread */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Activity & conversation ({detail.messages.length})
                </h3>

                {detail.messages.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-lg px-5 py-7 text-center text-sm text-slate-500">
                    No messages or internal notes yet. Start the conversation below.
                  </div>
                ) : (
                  detail.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`border rounded-lg p-5 ${
                        msg.isInternal
                          ? 'bg-amber-50/60 border-amber-200'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={msg.senderName} src={msg.senderAvatarUrl} size="sm" />
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-semibold text-slate-900">{msg.senderName}</span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            {msg.isInternal ? (
                              <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                                <Lock className="h-3 w-3" />
                                Internal note (hidden from customer)
                              </span>
                            ) : (
                              <span className="text-slate-500 capitalize">{msg.senderRole}</span>
                            )}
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
                  ))
                )}
              </div>

              {/* Agent Reply & Internal Note Composer */}
              <form
                onSubmit={handleSendMessage}
                className={`border rounded-lg p-5 space-y-3 ${
                  composerMode === 'internal'
                    ? 'bg-amber-50/40 border-amber-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                    <button
                      type="button"
                      onClick={() => setComposerMode('public')}
                      className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        composerMode === 'public'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Public reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('internal')}
                      className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        composerMode === 'internal'
                          ? 'bg-white text-amber-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Lock className="h-3 w-3" />
                      Internal note
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleGenerateDraft}
                    disabled={generatingDraft}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-violet-700 hover:text-violet-900 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {generatingDraft
                      ? 'Drafting reply...'
                      : draftUsedOnCurrentTicket
                        ? 'Regenerate AI Reply'
                        : 'Generate AI Reply'}
                  </button>
                </div>

                {aiError && (
                  <ErrorBanner message={aiError} onDismiss={() => setAiError(null)} />
                )}

                {draftUsedOnCurrentTicket && composerMode === 'public' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>AI draft inserted. Review and edit before sending.</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleAiFeedback('draft', 'helpful')}
                        className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                          feedbackSent.draft === 'helpful'
                            ? 'text-emerald-700'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <ThumbsUp className="h-3 w-3" />
                        Helpful
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAiFeedback('draft', 'not_helpful')}
                        className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                          feedbackSent.draft === 'not_helpful'
                            ? 'text-red-700'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <ThumbsDown className="h-3 w-3" />
                        Not helpful
                      </button>
                    </div>
                  </div>
                )}

                <textarea
                  rows={5}
                  maxLength={10000}
                  value={composerBody}
                  onChange={(e) => setComposerBody(e.target.value)}
                  placeholder={
                    composerMode === 'internal'
                      ? 'Add a private note visible only to agents and admins...'
                      : 'Write a reply to the customer (AI drafts are never sent automatically)...'
                  }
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
                        handleUploadAttachment(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={sending}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-md transition-colors cursor-pointer ${
                      composerMode === 'internal'
                        ? 'bg-amber-700 hover:bg-amber-800 disabled:bg-amber-400'
                        : 'bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400'
                    }`}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sending
                      ? 'Saving...'
                      : composerMode === 'internal'
                        ? 'Save internal note'
                        : 'Send reply'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
