import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Eye,
  EyeOff,
  Globe,
  Headphones,
  Lock,
  MessageSquare,
  Ticket,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { CompanySettings, UserPublic } from '../types';
import { ErrorBanner } from './ui';

const DEMO_ACCOUNTS = [
  {
    role: 'Customer',
    name: 'Alex Morgan',
    email: 'alex@acme.demo',
    password: 'CustomerDemo2026!',
    workspace: 'acme',
  },
  {
    role: 'Agent',
    name: 'Maya Chen',
    email: 'maya@helpdeskpro.demo',
    password: 'AgentDemo2026!',
    workspace: 'fromtech',
  },
  {
    role: 'Admin',
    name: 'Elena Rostova',
    email: 'elena@helpdeskpro.demo',
    password: 'AdminDemo2026!',
    workspace: 'fromtech',
  },
];

const FEATURE_ITEMS = [
  {
    icon: Ticket,
    title: 'Raise & track tickets',
    description: 'Get quick support, all in one place',
    iconClass: 'bg-blue-50 text-blue-700',
  },
  {
    icon: MessageSquare,
    title: 'Stay updated',
    description: 'Real-time updates and notifications',
    iconClass: 'bg-violet-50 text-violet-700',
  },
  {
    icon: BookOpen,
    title: 'AI triage & reply drafts',
    description: 'Faster sorting with human-reviewed replies',
    iconClass: 'bg-emerald-50 text-emerald-700',
  },
  {
    icon: Users,
    title: 'Collaborate easily',
    description: 'For clients and internal teams',
    iconClass: 'bg-amber-50 text-amber-700',
  },
] as const;

const TAGLINE_SLIDES = [
  'Calm. Clear. Connected. Intelligent service, calmly delivered.',
  'First ticket free for every company — simple ₹ INR credits after.',
  'Private internal notes keep team troubleshooting strictly confidential.',
] as const;

function normalizeWorkspaceLabel(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return cleaned || fallback;
}

export function AuthScreen({
  onAuthenticated,
  initialMode = 'login',
  initialEmail,
  onBackToHome,
  settings,
}: {
  onAuthenticated: (token: string, user: UserPublic) => void;
  initialMode?: 'login' | 'register';
  initialEmail?: string;
  onBackToHome?: () => void;
  settings?: CompanySettings | null;
}) {
  const companyName = settings?.companyName || 'From Tech';
  const productName = settings?.productName || 'From Tech HelpDesk Pro';
  const supportEmail = settings?.supportEmail || 'support@fromtech.com';
  const showDemoAccounts = settings?.showDemoAccounts ?? true;
  const defaultSlug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'fromtech';

  const matchedDemo = initialEmail
    ? DEMO_ACCOUNTS.find((a) => a.email.toLowerCase() === initialEmail.toLowerCase())
    : undefined;

  // Show "Find your workspace" step first when signing in without a prefilled email
  const [mode, setMode] = useState<'workspace' | 'login' | 'register' | 'forgot'>(
    initialMode === 'register' ? 'register' : initialEmail ? 'login' : 'workspace'
  );
  const [workspaceInput, setWorkspaceInput] = useState(
    matchedDemo?.workspace || defaultSlug
  );
  const [activeWorkspace, setActiveWorkspace] = useState(
    matchedDemo?.workspace || defaultSlug
  );
  const [slideIndex, setSlideIndex] = useState(0);

  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail || '');
  const [password, setPassword] = useState(matchedDemo?.password || '');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);

  const handleWorkspaceContinue = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = workspaceInput.trim();
    if (cleaned.length < 2) {
      setError(`Please enter your workspace address (for example ${defaultSlug} or support.${defaultSlug}.com).`);
      return;
    }
    setActiveWorkspace(normalizeWorkspaceLabel(cleaned, defaultSlug));
    setMode('login');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      setSubmitting(true);
      try {
        const res = await api.forgotPassword(trimmedEmail);
        setForgotMessage(res.message);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to process request right now.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
    } else if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const result =
        mode === 'login'
          ? await api.login(trimmedEmail, password)
          : await api.register(name.trim(), trimmedEmail, password);
      onAuthenticated(result.token, result.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const applyDemo = (acct: (typeof DEMO_ACCOUNTS)[number]) => {
    setActiveWorkspace(acct.workspace);
    setWorkspaceInput(acct.workspace);
    setMode('login');
    setEmail(acct.email);
    setPassword(acct.password);
    setError(null);
    setForgotMessage(null);
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-white text-slate-900">
      {/* Left Column: Editorial Headline + Feature List + Rotating Quote */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-3 flex-col justify-between px-7 xl:px-9 py-8 bg-white z-10">
        <div>
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0a1d4d] transition-colors mb-8 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to overview
            </button>
          )}

          <h1 className="text-3xl xl:text-[34px] font-bold tracking-tight leading-[1.12] text-[#0a1d4d]">
            Find your
            <br />
            support portal
          </h1>
          <p className="mt-4 text-sm text-slate-600 leading-relaxed">
            Every company on {companyName} has its own workspace address. Enter yours and we will take you to its sign-in page.
          </p>

          <ul className="mt-8 space-y-5">
            {FEATURE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3.5">
                  <span
                    className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${item.iconClass}`}
                    aria-hidden="true"
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-sm font-semibold text-slate-900 leading-snug">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="pt-8">
          {/* Interactive slide indicator */}
          <div className="flex items-center gap-2 mb-5" role="tablist" aria-label="Portal highlights">
            {TAGLINE_SLIDES.map((slide, i) => (
              <button
                key={slide}
                type="button"
                role="tab"
                aria-selected={slideIndex === i}
                aria-label={`Highlight ${i + 1}`}
                onClick={() => setSlideIndex(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  slideIndex === i ? 'w-8 bg-[#0a1d4d]' : 'w-3 bg-slate-200 hover:bg-slate-300'
                }`}
              />
            ))}
          </div>

          <p
            key={slideIndex}
            className="text-xs italic text-slate-600 leading-relaxed animate-fade-in flex items-start gap-2"
          >
            <span className="text-2xl leading-none text-sky-400 not-italic font-serif select-none">
              “
            </span>
            <span>{TAGLINE_SLIDES[slideIndex]}</span>
          </p>
        </div>
      </div>

      {/* Center Column: Clean Floating Laptop & Mobile Support Preview */}
      <div className="hidden xl:flex xl:col-span-4 relative items-center justify-center overflow-hidden bg-gradient-to-b from-white via-sky-50/35 to-blue-50/55 px-4 py-10">
        {/* Soft decorative geometry */}
        <div
          className="absolute -bottom-16 -left-12 h-64 w-64 rounded-full bg-sky-100/75"
          aria-hidden="true"
        />
        <div
          className="absolute top-12 right-6 h-24 w-24 rounded-full bg-blue-100/60"
          aria-hidden="true"
        />
        <div
          className="absolute top-28 left-8 h-3 w-3 rounded-full bg-sky-400"
          aria-hidden="true"
        />
        <div
          className="absolute top-14 right-14 h-2.5 w-2.5 rounded-full bg-blue-700"
          aria-hidden="true"
        />
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-80 w-80 rounded-full bg-sky-100/50 blur-xl"
          aria-hidden="true"
        />

        {/* Mocked Desktop + Mobile Device Stack */}
        <div className="relative w-full max-w-[440px] h-[420px] select-none">
          {/* Laptop Screen Mockup */}
          <div className="w-[88%] rounded-xl border-[6px] border-[#0a1d4d] bg-white shadow-2xl shadow-slate-900/15 overflow-hidden animate-fade-up">
            {/* Browser/App Top Bar */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border-b border-slate-100">
              <div className="flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-blue-700" />
                <span className="text-[10px] font-bold text-[#0a1d4d] truncate max-w-[90px]">
                  {companyName}
                </span>
              </div>
              <div className="h-4 flex-1 mx-3 rounded bg-white border border-slate-200 px-2 flex items-center text-[8px] text-slate-400">
                Search tickets, status, agent...
              </div>
              <span className="h-4 w-4 rounded-full bg-blue-100 text-blue-700 text-[8px] font-bold flex items-center justify-center">
                AM
              </span>
            </div>

            {/* Laptop Content */}
            <div className="grid grid-cols-12 min-h-[220px]">
              <div className="col-span-3 border-r border-slate-100 bg-slate-50/60 p-2 space-y-1.5 text-[8px] text-slate-500">
                <div className="px-1.5 py-1 rounded bg-[#0a1d4d] text-white font-medium">
                  Dashboard
                </div>
                <div className="px-1.5 py-0.5">Tickets</div>
                <div className="px-1.5 py-0.5">Customers</div>
                <div className="px-1.5 py-0.5">Categories</div>
                <div className="px-1.5 py-0.5">Reports</div>
                <div className="px-1.5 py-0.5">Billing</div>
              </div>
              <div className="col-span-9 p-3 space-y-2.5">
                <div>
                  <p className="text-[11px] font-bold text-[#0a1d4d]">Good morning, Alex!</p>
                  <p className="text-[8px] text-slate-400">
                    Here is what is happening with your support desk today.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded-lg border border-slate-100 bg-blue-50/60 p-2">
                    <p className="text-xs font-bold font-mono text-slate-900">7</p>
                    <p className="text-[7px] text-slate-500">Open</p>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-amber-50/60 p-2">
                    <p className="text-xs font-bold font-mono text-slate-900">9</p>
                    <p className="text-[7px] text-slate-500">In Progress</p>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-emerald-50/60 p-2">
                    <p className="text-xs font-bold font-mono text-slate-900">32</p>
                    <p className="text-[7px] text-slate-500">Resolved</p>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-100 p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[7px] text-slate-500 font-medium">
                    <span>Ticket Trends</span>
                    <span className="font-mono text-blue-700">68.9% SLA</span>
                  </div>
                  <div className="flex items-end gap-1.5 h-10 pt-1">
                    {[42, 68, 54, 85, 62, 74, 92].map((h, idx) => (
                      <div
                        key={idx}
                        className="flex-1 rounded-t bg-gradient-to-t from-blue-700 to-sky-400"
                        style={{ height: `${h}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Phone Mockup */}
          <div className="absolute right-0 bottom-4 w-[166px] rounded-[24px] border-[5px] border-[#0a1d4d] bg-white shadow-2xl shadow-slate-900/25 overflow-hidden animate-float-slow">
            <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-1">
                <BarChart3 className="h-3 w-3 text-blue-700" />
                <span className="text-[8px] font-bold text-[#0a1d4d]">Portal</span>
              </div>
              <span className="h-4 w-4 rounded-full bg-rose-100 text-rose-700 text-[7px] font-bold flex items-center justify-center">
                MC
              </span>
            </div>
            <div className="p-3 space-y-2.5">
              <div>
                <p className="text-[11px] font-bold text-[#0a1d4d]">Good evening, Maya!</p>
                <p className="text-[8px] text-slate-400 leading-tight mt-0.5">
                  Live status across your assigned queue.
                </p>
              </div>
              <div className="py-1.5 px-2.5 rounded-md bg-[#0a1d4d] text-white text-[9px] font-semibold text-center">
                + Create Ticket
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 p-2 rounded-lg border border-slate-100 bg-slate-50/70">
                  <span className="h-6 w-6 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <Ticket className="h-3 w-3" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold font-mono text-slate-900 leading-none">2</p>
                    <p className="text-[7px] text-slate-500 mt-0.5">Open Tickets</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-lg border border-slate-100 bg-slate-50/70">
                  <span className="h-6 w-6 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <MessageSquare className="h-3 w-3" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold font-mono text-slate-900 leading-none">3</p>
                    <p className="text-[7px] text-slate-500 mt-0.5">In Progress</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-lg border border-slate-100 bg-slate-50/70">
                  <span className="h-6 w-6 rounded-md bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
                    <Lock className="h-3 w-3" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold font-mono text-slate-900 leading-none">1</p>
                    <p className="text-[7px] text-slate-500 mt-0.5">Awaiting Reply</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Floating "Need help?" Badge */}
          <div className="absolute left-0 bottom-10 bg-white border border-slate-200/80 shadow-xl shadow-slate-900/10 rounded-xl px-4 py-3 flex items-center gap-3 animate-scale-in">
            <span className="h-9 w-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Headphones className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="text-xs font-bold text-[#0a1d4d]">Need help?</p>
              <p className="text-[11px] text-slate-500">We are here for you.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Soft Gray-Blue Canvas with Centered Auth Card */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-4 py-8 sm:px-8 bg-[#f4f7fb]">
        {/* Mobile header brand + back button */}
        <div className="flex items-center justify-between lg:hidden mb-6 max-w-md w-full mx-auto">
          <span className="inline-flex items-center gap-2 text-base font-bold text-[#0a1d4d]">
            <BarChart3 className="h-5 w-5 text-blue-700" />
            {companyName}
          </span>
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#0a1d4d] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          )}
        </div>

        {/* Crisp Centered White Card */}
        <div className="w-full max-w-[440px] mx-auto bg-white border border-slate-200/80 shadow-xl shadow-slate-900/6 rounded-2xl p-7 sm:p-9 animate-scale-in">
          {/* Brand Lockup */}
          <div className="flex flex-col items-center text-center mb-6">
            <div className="inline-flex items-center gap-2">
              <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#0a1d4d] via-blue-700 to-sky-500 text-white flex items-center justify-center shadow-sm">
                <BarChart3 className="h-5 w-5" />
              </span>
              <div className="text-left leading-none">
                <span className="block text-xl font-bold tracking-tight text-[#0a1d4d]">
                  {companyName}
                </span>
                <span className="block text-[10px] font-medium text-sky-600 mt-0.5 tracking-wide">
                  Calm. Clear. Connected.
                </span>
              </div>
            </div>
          </div>

          {mode === 'workspace' ? (
            <form onSubmit={handleWorkspaceContinue} className="space-y-4" noValidate>
              <div className="text-center mb-5">
                <h2 className="text-2xl font-bold tracking-tight text-[#0a1d4d]">
                  Find your workspace
                </h2>
                <p className="mt-2 text-xs sm:text-sm text-slate-500 leading-relaxed">
                  Enter your workspace address (for example{' '}
                  <strong className="font-semibold text-slate-700">{defaultSlug}</strong> or{' '}
                  <strong className="font-semibold text-slate-700">support.{defaultSlug}.com</strong>)
                  or your company name.
                </p>
              </div>

              {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

              <div>
                <label
                  htmlFor="workspace-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Workspace
                </label>
                <div className="relative">
                  <Globe className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="workspace-input"
                    type="text"
                    value={workspaceInput}
                    onChange={(e) => setWorkspaceInput(e.target.value)}
                    placeholder={defaultSlug}
                    autoFocus
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 bg-white border-2 border-sky-400/80 focus:border-[#0a1d4d] rounded-lg placeholder:text-slate-400 focus:outline-none transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn-premium w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0a1d4d] hover:bg-[#102b6d] rounded-lg transition-colors cursor-pointer shadow-sm"
              >
                Continue
              </button>

              <p className="text-xs text-slate-600 text-center pt-1">
                New to {companyName}?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('register');
                  }}
                  className="font-semibold text-[#0a1d4d] hover:text-blue-700 underline underline-offset-2 cursor-pointer"
                >
                  Create your account
                </button>
              </p>

              <p className="text-[11px] text-slate-500 text-center leading-relaxed pt-1">
                Can&apos;t find it? The address is in your invitation e-mail, or ask your company&apos;s support administrator.
              </p>
            </form>
          ) : (
            <>
              <div className="text-center">
                <h2 className="text-2xl font-bold tracking-tight text-[#0a1d4d]">
                  {mode === 'login'
                    ? 'Sign in to your workspace'
                    : mode === 'register'
                      ? 'Create a customer account'
                      : 'Reset your password'}
                </h2>
                <p className="mt-1.5 text-xs sm:text-sm text-slate-500">
                  {mode === 'login' ? (
                    <>
                      Workspace:{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setMode('workspace');
                        }}
                        className="font-mono font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        {activeWorkspace}
                      </button>
                    </>
                  ) : mode === 'register' ? (
                    'Submit support requests, attach files, and track replies.'
                  ) : (
                    'Enter your account email to queue reset instructions.'
                  )}
                </p>
              </div>

              {/* Segmented Sign in / Register Switcher */}
              {mode !== 'forgot' && (
                <div className="mt-5 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setForgotMessage(null);
                    }}
                    className={`py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'login'
                        ? 'bg-white text-[#0a1d4d] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                      setForgotMessage(null);
                    }}
                    className={`py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'register'
                        ? 'bg-white text-[#0a1d4d] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Register
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
                {forgotMessage && (
                  <div className="px-4 py-3 text-xs sm:text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-lg leading-relaxed">
                    {forgotMessage}
                  </div>
                )}

                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-name"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Full name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Jordan Lee"
                      className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:border-[#0a1d4d] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={`you@${defaultSlug}.com`}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:border-[#0a1d4d] focus:outline-none"
                  />
                </div>

                {mode !== 'forgot' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Password
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('forgot');
                            setError(null);
                            setForgotMessage(null);
                          }}
                          className="text-xs font-medium text-blue-700 hover:text-[#0a1d4d] cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'
                        }
                        className="w-full px-3.5 py-2.5 pr-10 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:border-[#0a1d4d] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-premium w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#0a1d4d] hover:bg-[#102b6d] disabled:bg-slate-400 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting
                    ? mode === 'login'
                      ? 'Signing in...'
                      : mode === 'register'
                        ? 'Creating account...'
                        : 'Sending request...'
                    : mode === 'login'
                      ? 'Sign in'
                      : mode === 'register'
                        ? 'Create account'
                        : 'Send reset link'}
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setForgotMessage(null);
                    setMode(mode === 'forgot' ? 'login' : 'workspace');
                  }}
                  className="w-full text-center text-xs font-medium text-slate-500 hover:text-[#0a1d4d] py-0.5 cursor-pointer"
                >
                  {mode === 'forgot' ? 'Back to sign in' : '← Change workspace address'}
                </button>
              </form>
            </>
          )}

          {/* Demo account quick-fill section (hideable in Admin → Company Settings) */}
          {showDemoAccounts && (
            <div className="mt-6 pt-5 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2.5">
                <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                  <Lock className="h-3 w-3 text-slate-400" />
                  Demo workspace accounts
                </p>
                <span className="text-[10px] text-slate-400">Click to autofill</span>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {DEMO_ACCOUNTS.map((acct) => (
                  <button
                    key={acct.email}
                    type="button"
                    onClick={() => applyDemo(acct)}
                    className="w-full flex items-center justify-between px-3 py-2 text-left bg-slate-50/60 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-slate-900">
                        {acct.role} · {acct.name}
                      </p>
                      <p className="text-[10px] font-mono text-slate-500 truncate">{acct.email}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#0a1d4d] shrink-0 ml-2">
                      Use
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Quiet Legal & Version Footer */}
        <div className="mt-6 text-center text-[11px] text-slate-500 space-y-1">
          <p>
            © 2026 {companyName} · {productName}
          </p>
          <p className="flex flex-wrap items-center justify-center gap-2">
            <span>{supportEmail}</span>
            {onBackToHome && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onBackToHome}
                  className="hover:text-[#0a1d4d] underline cursor-pointer"
                >
                  Overview
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
