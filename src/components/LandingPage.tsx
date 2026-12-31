import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Inbox,
  Lock,
  Menu,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { CompanySettings } from '../types';
import { ErrorBanner } from './ui';
import { Reveal } from './Reveal';

const HERO_OPERATIONS_IMG = '/src/assets/images/hero_ticketing_operations_1798360277526.jpg';
const TEAM_COLLAB_IMG = '/src/assets/images/omnichannel_team_collab_1798360275492.jpg';
const BG_NAVY_ATRIUM = '/src/assets/images/bg_abstract_navy_data_1798360607756.jpg';
const BG_LIGHT_OFFICE = '/src/assets/images/bg_light_office_minimal_1798360608276.jpg';
const BG_SECURITY_CORRIDOR = '/src/assets/images/bg_security_datacenter_1798360608366.jpg';
const BG_STUDIO_BACKDROP = '/src/assets/images/login_studio_backdrop_1798215949583.jpg';

type PreviewTab = 'triage' | 'inbox' | 'drafts' | 'analytics';
type RolePreview = 'customer' | 'agent' | 'admin';

const PREVIEW_TABS: Array<{
  id: PreviewTab;
  index: string;
  label: string;
  heading: string;
  description: string;
  bullets: string[];
}> = [
  {
    id: 'triage',
    index: '01',
    label: 'AI Ticket Triage',
    heading: 'Every new ticket arrives classified and summarized',
    description:
      'As soon as a customer submits a request, backend AI extracts the category, priority, and a one-line summary in validated JSON. If AI times out or is unavailable, the ticket still saves cleanly under Uncategorized.',
    bullets: [
      'Strict JSON schema validation before database writes',
      'Prompt-injection isolation separates customer text from system rules',
      'Safe Uncategorized fallback with manual agent override',
    ],
  },
  {
    id: 'inbox',
    index: '02',
    label: 'Unified Agent Inbox',
    heading: 'One collaborative queue with collision alerts',
    description:
      'Agents filter assigned and unassigned tickets by status, priority, category, and search—while live presence alerts warn when a teammate already has the same ticket open.',
    bullets: [
      'One-click Claim Ticket prevents duplicate customer replies',
      'Server-side pagination across high-volume support queues',
      'Customer replies to resolved tickets automatically reopen them',
    ],
  },
  {
    id: 'drafts',
    index: '03',
    label: 'Notes & Reply Drafts',
    heading: 'Human-reviewed AI replies, private internal notes',
    description:
      'Switch seamlessly between public customer responses and private internal notes. Generate an editable reply draft from public ticket context only, refine it, and send manually.',
    bullets: [
      'Internal notes never reach customers or AI prompt context',
      'AI never sends a reply automatically without agent review',
      'Helpful / Not Helpful feedback stored for quality reporting',
    ],
  },
  {
    id: 'analytics',
    index: '04',
    label: 'Admin Analytics',
    heading: 'Live operational visibility and CSV reports',
    description:
      'Track total volume, open queues, first-response time, agent workload, priority mix, and AI helpfulness directly from actual database records—filterable by date range.',
    bullets: [
      '8 live KPIs and 5 interactive Recharts visualizations',
      'Manage agents, role permissions, and queue categories',
      'Export filtered operational reports to CSV in one click',
    ],
  },
];

const ROLE_SHOWCASE: Record<
  RolePreview,
  {
    title: string;
    subtitle: string;
    demoEmail: string;
    demoLabel: string;
    features: string[];
  }
> = {
  customer: {
    title: 'Customer Portal',
    subtitle: 'Self-service ticket creation, clear tracking, and fast thread updates.',
    demoEmail: 'alex@acme.demo',
    demoLabel: 'Try Customer Portal',
    features: [
      'Dashboard showing Total, Open, In Progress, and Resolved counts',
      'Submit tickets with priority, optional category, and validated file attachments',
      'Search, filter by status and priority, sort, and paginate My Tickets',
      'Reply to resolved tickets to automatically reopen conversations',
    ],
  },
  agent: {
    title: 'Agent Workspace',
    subtitle: 'Split-pane triage queue built for focused resolution without collisions.',
    demoEmail: 'maya@helpdeskpro.demo',
    demoLabel: 'Try Agent Workspace',
    features: [
      'View only assigned and unassigned queues with multi-attribute filters',
      'Live teammate presence alerts and one-click Claim Ticket button',
      'Generate, regenerate, edit, and manually approve AI reply drafts',
      'Private internal notes completely isolated from customer threads',
    ],
  },
  admin: {
    title: 'Admin Console',
    subtitle: 'Real-time reporting, team administration, and category governance.',
    demoEmail: 'elena@helpdeskpro.demo',
    demoLabel: 'Try Admin Console',
    features: [
      '8 KPIs and 5 Recharts views built strictly from live database records',
      'Create, edit, activate, or deactivate agent and admin accounts',
      'Manage default and custom categories with safe ticket reassignment',
      'Date-range-filtered Reports screen with one-click CSV export',
    ],
  },
};

export function LandingPage({
  onOpenAuth,
  settings,
}: {
  onOpenAuth: (mode: 'login' | 'register', prefillEmail?: string) => void;
  settings?: CompanySettings | null;
}) {
  const companyName = settings?.companyName || 'From Tech';
  const productName = settings?.productName || 'From Tech HelpDesk Pro';
  const supportEmail = settings?.supportEmail || 'support@fromtech.com';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PreviewTab>('triage');
  const [roleView, setRoleView] = useState<RolePreview>('agent');
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [collabImgOk, setCollabImgOk] = useState(true);

  // Lead-capture / Personalized Demo form
  const [fullName, setFullName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [company, setCompany] = useState('');
  const [teamSize, setTeamSize] = useState<'1-10' | '11-50' | '51-200' | '200+'>('11-50');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const handleDemoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmittedMsg(null);

    if (fullName.trim().length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!workEmail.trim().includes('@')) {
      setFormError('Please enter a valid work email address.');
      return;
    }
    if (company.trim().length < 2) {
      setFormError('Please enter your company name.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.requestDemo({
        fullName: fullName.trim(),
        workEmail: workEmail.trim(),
        company: company.trim(),
        teamSize,
      });
      setSubmittedMsg(res.message);
      setFullName('');
      setWorkEmail('');
      setCompany('');
      setTeamSize('11-50');
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Could not submit your request right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const scrollTo = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const currentPreview = PREVIEW_TABS.find((t) => t.id === activeTab) || PREVIEW_TABS[0];
  const currentRole = ROLE_SHOWCASE[roleView];

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="w-full px-3 sm:px-4 lg:px-5 h-16 flex items-center justify-between gap-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 text-slate-950 font-semibold tracking-tight text-lg whitespace-nowrap shrink-0"
          >
            <BarChart3 className="h-5 w-5 text-blue-700 shrink-0" />
            <span className="flex flex-col leading-none">
              <span className="text-base font-semibold tracking-tight text-slate-950">{companyName}</span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-blue-700 mt-0.5">HelpDesk Pro</span>
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => scrollTo('platform')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Platform
            </button>
            <button
              type="button"
              onClick={() => scrollTo('capabilities')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Capabilities
            </button>
            <button
              type="button"
              onClick={() => scrollTo('portals')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Role Portals
            </button>
            <button
              type="button"
              onClick={() => scrollTo('pricing')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Pricing
            </button>
            <button
              type="button"
              onClick={() => scrollTo('security')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Security
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-3.5 py-2 text-sm font-medium text-slate-700 hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Launch Live App
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            className="md:hidden p-2 -mr-2 text-slate-700 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-3">
            <div className="flex flex-col gap-2 text-sm font-medium text-slate-700">
              <button
                type="button"
                onClick={() => scrollTo('platform')}
                className="text-left py-1.5 cursor-pointer"
              >
                Platform
              </button>
              <button
                type="button"
                onClick={() => scrollTo('capabilities')}
                className="text-left py-1.5 cursor-pointer"
              >
                Capabilities
              </button>
              <button
                type="button"
                onClick={() => scrollTo('portals')}
                className="text-left py-1.5 cursor-pointer"
              >
                Role Portals
              </button>
              <button
                type="button"
                onClick={() => scrollTo('pricing')}
                className="text-left py-1.5 cursor-pointer"
              >
                Pricing
              </button>
              <button
                type="button"
                onClick={() => scrollTo('security')}
                className="text-left py-1.5 cursor-pointer"
              >
                Security
              </button>
            </div>
            <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 rounded-md cursor-pointer"
              >
                Launch Live App
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="w-full py-2.5 text-sm font-medium text-slate-800 border border-slate-300 rounded-md cursor-pointer"
              >
                Create Customer Account
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Split Hero with Embedded Demo Request Card (Kapture-style LP structure) */}
      <section id="top" className="relative bg-slate-950 text-white overflow-hidden">
        <img
          src={BG_NAVY_ATRIUM}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-55 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-br from-slate-950/90 via-slate-950/75 to-blue-950/80"
          aria-hidden="true"
        />
        <div
          className="ambient-orb -top-24 -left-24 h-80 w-80 bg-blue-600/25"
          aria-hidden="true"
        />
        <div
          className="ambient-orb ambient-orb-slow -bottom-28 right-8 h-96 w-96 bg-sky-400/20"
          aria-hidden="true"
        />
        <div className="relative w-full px-3 sm:px-4 lg:px-5 py-10 lg:py-14">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left Value Proposition */}
            <div className="lg:col-span-7 space-y-6 animate-fade-up">
              <p className="text-xs font-mono uppercase tracking-widest text-sky-400">
                AI-Native Support Ticketing · First Ticket Free
              </p>

              <h1
                className="font-semibold tracking-tight leading-[1.08] text-balance text-white"
                style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.6rem)' }}
              >
                Turn every customer request into a resolved ticket, faster.
              </h1>

              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
                Centralize support requests, classify tickets automatically with structured AI triage, collaborate privately with internal notes, and let agents edit AI reply drafts before sending.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="btn-premium inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  Open Live Workspace
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-100 border border-slate-600 hover:border-slate-400 hover:bg-white/5 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  Create Customer Account
                </button>
              </div>

              {/* Crisp outcome strip */}
              <div className="pt-6 border-t border-white/15 grid grid-cols-3 gap-6 max-w-xl">
                <div>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-white">2.4h</p>
                  <p className="mt-1 text-xs text-slate-400">Avg. first response in demo</p>
                </div>
                <div>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-white">100%</p>
                  <p className="mt-1 text-xs text-slate-400">Human-approved AI replies</p>
                </div>
                <div>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-white">3 Roles</p>
                  <p className="mt-1 text-xs text-slate-400">Customer, Agent & Admin</p>
                </div>
              </div>
            </div>

            {/* Right Embedded Demo Request Card */}
            <div id="demo-form" className="lg:col-span-5 animate-scale-in">
              <div className="bg-white/95 backdrop-blur-md text-slate-900 rounded-2xl p-6 sm:p-7 border border-white/80 shadow-2xl shadow-black/35 animate-float-slow">
                <h2 className="text-lg font-semibold text-slate-900">
                  Request a personalized demo
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Tell us about your support team, or sign in right away with demo accounts.
                </p>

                {submittedMsg ? (
                  <div className="mt-5 p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-3">
                    <div className="flex items-start gap-2.5 text-sm text-emerald-900">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{submittedMsg}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('login')}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                    >
                      Launch Interactive Demo
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleDemoSubmit} className="mt-5 space-y-3.5" noValidate>
                    {formError && (
                      <ErrorBanner message={formError} onDismiss={() => setFormError(null)} />
                    )}

                    <div>
                      <label htmlFor="lp-name" className="block text-xs font-medium text-slate-700 mb-1">
                        Full name
                      </label>
                      <input
                        id="lp-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Priya Sharma"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="lp-email" className="block text-xs font-medium text-slate-700 mb-1">
                        Work email
                      </label>
                      <input
                        id="lp-email"
                        type="email"
                        value={workEmail}
                        onChange={(e) => setWorkEmail(e.target.value)}
                        placeholder="you@company.com"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                      />
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="lp-company" className="block text-xs font-medium text-slate-700 mb-1">
                          Company
                        </label>
                        <input
                          id="lp-company"
                          type="text"
                          value={company}
                          onChange={(e) => setCompany(e.target.value)}
                          placeholder="Northstar Ops"
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="lp-size" className="block text-xs font-medium text-slate-700 mb-1">
                          Support team size
                        </label>
                        <select
                          id="lp-size"
                          value={teamSize}
                          onChange={(e) =>
                            setTeamSize(e.target.value as '1-10' | '11-50' | '51-200' | '200+')
                          }
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                        >
                          <option value="1-10">1–10 agents</option>
                          <option value="11-50">11–50 agents</option>
                          <option value="51-200">51–200 agents</option>
                          <option value="200+">200+ agents</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="btn-premium w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors cursor-pointer"
                    >
                      {submitting ? 'Submitting request...' : 'Schedule Discovery Demo'}
                    </button>

                    <p className="text-[11px] text-slate-500 text-center">
                      Want to explore right now?{' '}
                      <button
                        type="button"
                        onClick={() => onOpenAuth('login')}
                        className="font-medium text-blue-700 hover:text-blue-900 underline cursor-pointer"
                      >
                        Sign in with demo accounts
                      </button>
                    </p>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Hero Editorial Visual Band */}
      <section className="bg-slate-50 border-b border-slate-200">
        <div className="w-full px-3 sm:px-4 lg:px-5 py-8 lg:py-12">
          <Reveal>
            <div className="img-frame img-shine aspect-[16/7] max-h-[480px] w-full bg-slate-900">
              {heroImgOk ? (
                <img
                  src={HERO_OPERATIONS_IMG}
                  alt="Modern enterprise customer support operations floor"
                  onError={() => setHeroImgOk(false)}
                  className="w-full h-full object-cover img-zoom"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/15 to-transparent pointer-events-none" />
              <div className="glass-caption absolute bottom-3 left-3 right-3 sm:bottom-5 sm:left-5 sm:right-5 rounded-xl px-4 py-3.5 sm:px-6 sm:py-4 flex flex-wrap items-center justify-between gap-4 text-white z-10">
                <div className="max-w-xl">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-sky-300">
                    Unified Support Operations
                  </p>
                  <p className="mt-1 text-base sm:text-xl font-semibold tracking-tight">
                    Designed for high-volume teams that need speed without losing human judgment.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login', 'maya@helpdeskpro.demo')}
                  className="btn-premium px-4 py-2 text-xs font-semibold text-slate-950 bg-white hover:bg-slate-100 rounded-md whitespace-nowrap cursor-pointer"
                >
                  Open Agent Inbox
                </button>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Interactive Tabbed Platform Showcase */}
      <section id="platform" className="relative overflow-hidden">
        <img
          src={BG_LIGHT_OFFICE}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-30 img-kenburns"
        />
        <div className="absolute inset-0 bg-white/85" aria-hidden="true" />
        <div className="relative w-full px-3 sm:px-4 lg:px-5 py-12 lg:py-16">
        <Reveal>
        <div className="max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-widest text-blue-700">
            Inside {productName}
          </p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-slate-950">
            One platform from intake to resolution
          </h2>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">
            Inspect how tickets flow from structured submission through automated AI triage, collaborative resolution, and live admin analytics.
          </p>
        </div>

        {/* Clean underline/segmented tab switcher */}
        <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-2 border-b border-slate-200 pb-4">
          {PREVIEW_TABS.map((tab) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-slate-950 border-slate-950 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`text-[11px] font-mono ${
                    isActive ? 'text-sky-400' : 'text-slate-400'
                  }`}
                >
                  {tab.index}
                </span>
                <p className="mt-0.5 text-sm font-semibold">{tab.label}</p>
              </button>
            );
          })}
        </div>

        <div className="mt-8 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-5">
            <h3 className="text-2xl font-semibold tracking-tight text-slate-950">
              {currentPreview.heading}
            </h3>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {currentPreview.description}
            </p>
            <ul className="space-y-3 pt-1">
              {currentPreview.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2.5 text-sm text-slate-700">
                  <Check className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                See it in the live workspace
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div
              key={activeTab}
              className="tab-panel-enter bg-slate-50/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 sm:p-7 shadow-lg shadow-slate-900/5"
            >
              {activeTab === 'triage' && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-lg p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-800">HD-1035</span>
                      <span>Incoming customer ticket</span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900">
                      SSO redirect loop after rotating SAML certificate
                    </p>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Our team cannot complete sign-in since updating the IdP metadata file this morning.
                    </p>
                  </div>
                  <div className="bg-slate-950 text-slate-100 rounded-lg p-5 font-mono text-xs leading-relaxed">
                    <div className="flex items-center gap-2 text-violet-400 mb-2">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Validated AI Triage Output</span>
                    </div>
                    <pre className="whitespace-pre-wrap break-words text-slate-200">{`{
  "category": "Account & Access",
  "priority": "urgent",
  "summary": "Customers are blocked by an SSO redirect loop after a SAML certificate rotation."
}`}</pre>
                  </div>
                </div>
              )}

              {activeTab === 'inbox' && (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-medium text-slate-600">
                    <span>Ticket Inbox · Filtered</span>
                    <span className="font-mono tabular-nums">34 tickets</span>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {[
                      { num: 'HD-1034', subj: 'Duplicate charge on annual invoice', prio: 'Urgent', agent: 'Unassigned', color: 'text-red-700' },
                      { num: 'HD-1032', subj: 'API webhook timeout on EU region', prio: 'High', agent: 'Maya Chen', color: 'text-orange-700' },
                      { num: 'HD-1029', subj: 'How to export quarterly SLA report', prio: 'Low', agent: 'Marcus Rivera', color: 'text-slate-600' },
                      { num: 'HD-1027', subj: '2FA SMS code delayed for UK carrier', prio: 'Medium', agent: 'Priya Nair', color: 'text-blue-700' },
                    ].map((row) => (
                      <div key={row.num} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-slate-500">{row.num}</span>
                            <span className={`font-medium ${row.color}`}>{row.prio}</span>
                          </div>
                          <p className="mt-0.5 text-sm font-medium text-slate-900 truncate">
                            {row.subj}
                          </p>
                        </div>
                        <span className="shrink-0 text-slate-500 font-medium">{row.agent}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'drafts' && (
                <div className="space-y-3">
                  <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4">
                    <p className="text-xs font-medium text-amber-900 flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5" />
                      Internal Note — Hidden from customer & AI
                    </p>
                    <p className="mt-1 text-xs text-amber-900/90 leading-relaxed">
                      Confirmed with billing ops that duplicate authorization clears automatically within 24 hours.
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-violet-700 flex items-center gap-1.5">
                        <Wand2 className="h-3.5 w-3.5" />
                        Editable AI Reply Draft
                      </span>
                      <span className="text-[11px] text-slate-500">Review before sending</span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed border border-slate-200 bg-slate-50 rounded-md p-3">
                      Hi Alex, thank you for flagging this duplicate invoice charge on HD-1034. I have reviewed your account and verified the second entry is a pending authorization hold that should reverse shortly. Please let me know if it remains visible after 24 hours.
                    </p>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Feedback: Helpful · Not Helpful</span>
                      <span className="font-medium text-blue-700">Agent sends manually →</span>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'analytics' && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-slate-50 rounded-md">
                      <p className="text-[11px] text-slate-500">Total tickets</p>
                      <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">34</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-md">
                      <p className="text-[11px] text-slate-500">First response</p>
                      <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-blue-700">2.4h</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-md">
                      <p className="text-[11px] text-slate-500">AI helpful</p>
                      <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700">83%</p>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-slate-600">Volume by category</p>
                    {[
                      { label: 'Technical Issues', pct: '78%', color: 'bg-blue-800' },
                      { label: 'Billing & Payments', pct: '62%', color: 'bg-violet-700' },
                      { label: 'Account & Access', pct: '50%', color: 'bg-sky-600' },
                      { label: 'Feature Requests', pct: '36%', color: 'bg-slate-600' },
                    ].map((bar) => (
                      <div key={bar.label} className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-600">
                          <span>{bar.label}</span>
                          <span className="font-mono tabular-nums">{bar.pct}</span>
                        </div>
                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full bar-animate ${bar.color}`} style={{ width: bar.pct }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        </Reveal>
        </div>
      </section>

      {/* Asymmetric Capabilities Bento Grid */}
      <section id="capabilities" className="relative overflow-hidden bg-slate-50 border-y border-slate-200 py-16 lg:py-24">
        <img
          src={BG_STUDIO_BACKDROP}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-20"
        />
        <div className="absolute inset-0 bg-slate-50/88" aria-hidden="true" />
        <div className="relative w-full px-3 sm:px-4 lg:px-5">
          <Reveal>
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-mono uppercase tracking-widest text-blue-700">
              Core Capabilities
            </p>
            <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              Built to remove repetitive sorting and drafting
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5 stagger-grid">
            <div className="md:col-span-2 bg-white border border-slate-200 rounded-xl p-7 flex flex-col justify-between gap-5 card-lift">
              <div>
                <span className="text-xs font-mono text-slate-400">01</span>
                <h3 className="mt-2 text-xl font-semibold text-slate-950 flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-violet-700" />
                  Structured AI triage with safe fallbacks
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed max-w-xl">
                  Every incoming ticket is analyzed server-side for category, priority, and a concise summary. If the AI provider times out or returns malformed JSON, ticket creation still completes under Uncategorized so customers are never blocked.
                </p>
              </div>
              <div className="text-xs font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                <span>JSON schema validation</span>
                <span>·</span>
                <span>Prompt-injection delimiters</span>
                <span>·</span>
                <span>Rate-limited endpoints</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-7 flex flex-col justify-between gap-5 card-lift">
              <div>
                <span className="text-xs font-mono text-slate-400">02</span>
                <h3 className="mt-2 text-xl font-semibold text-slate-950 flex items-center gap-2">
                  <Inbox className="h-5 w-5 text-blue-700" />
                  Collision-safe inbox
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                  Filter by status, priority, category, or owner with server-side pagination. Live viewer notices warn teammates before duplicate replies happen.
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-7 flex flex-col justify-between gap-5 card-lift">
              <div>
                <span className="text-xs font-mono text-slate-400">03</span>
                <h3 className="mt-2 text-xl font-semibold text-slate-950 flex items-center gap-2">
                  <MessageSquare className="h-5 w-5 text-amber-700" />
                  Private internal notes
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                  Keep troubleshooting context and billing escalations strictly inside your team—filtered out from customer APIs and AI reply generation.
                </p>
              </div>
            </div>

            <div className="md:col-span-2 bg-white border border-slate-200 rounded-xl p-7 flex flex-col justify-between gap-5 card-lift">
              <div>
                <span className="text-xs font-mono text-slate-400">04</span>
                <h3 className="mt-2 text-xl font-semibold text-slate-950 flex items-center gap-2">
                  <SlidersHorizontal className="h-5 w-5 text-blue-700" />
                  Editable AI reply drafts & agent feedback loops
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed max-w-xl">
                  Agents generate and regenerate helpful replies using only the current ticket's public conversation. Every draft lands in an editable composer—never auto-sent—with Helpful and Not Helpful ratings tracked in the admin dashboard.
                </p>
              </div>
              <div className="text-xs font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                <span>Zero cross-ticket leakage</span>
                <span>·</span>
                <span>Manual approval required</span>
                <span>·</span>
                <span>Feedback persisted in DB</span>
              </div>
            </div>
          </div>
          </Reveal>
        </div>
      </section>

      {/* Role Portals Section with Team Photo */}
      <section id="portals" className="relative overflow-hidden">
        <img
          src={BG_LIGHT_OFFICE}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-white/88" aria-hidden="true" />
        <div className="relative w-full px-3 sm:px-4 lg:px-5 py-12 lg:py-16">
        <Reveal>
        <div className="grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div>
              <p className="text-xs font-mono uppercase tracking-widest text-blue-700">
                Role-Based Portals
              </p>
              <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-slate-950">
                Tailored workspaces for customers, agents, and admins
              </h2>
            </div>

            <div className="inline-flex p-1 bg-slate-100 rounded-md gap-1">
              {(
                [
                  { id: 'customer', label: 'Customer' },
                  { id: 'agent', label: 'Agent' },
                  { id: 'admin', label: 'Admin' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoleView(item.id)}
                  className={`px-4 py-1.5 text-sm font-medium rounded transition-colors cursor-pointer ${
                    roleView === item.id
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div key={roleView} className="space-y-4 tab-panel-enter">
              <div>
                <h3 className="text-xl font-semibold text-slate-950">{currentRole.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{currentRole.subtitle}</p>
              </div>
              <ul className="space-y-2.5">
                {currentRole.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <CheckCircle2 className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onOpenAuth('login', currentRole.demoEmail)}
                  className="btn-premium inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-950 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                >
                  {currentRole.demoLabel}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="img-frame img-shine aspect-[4/3] bg-slate-900">
              {collabImgOk ? (
                <img
                  src={TEAM_COLLAB_IMG}
                  alt="Support specialists collaborating over customer tickets"
                  onError={() => setCollabImgOk(false)}
                  className="w-full h-full object-cover img-zoom"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-400">
                  <Users className="h-12 w-12" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent pointer-events-none" />
              <div className="glass-caption absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 rounded-xl px-4 py-3 text-white z-10">
                <p className="text-[11px] font-mono uppercase tracking-wider text-sky-300">
                  Collaborative Support
                </p>
                <p className="text-xs sm:text-sm text-slate-100 mt-0.5">
                  Collision-safe inbox & private internal notes across every shift.
                </p>
              </div>
            </div>
          </div>
        </div>
        </Reveal>
        </div>
      </section>

      {/* Pricing & First-Ticket-Free Section */}
      <section id="pricing" className="relative overflow-hidden bg-slate-50 border-t border-slate-200 py-14 lg:py-20">
        <img
          src={BG_STUDIO_BACKDROP}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-20"
        />
        <div className="absolute inset-0 bg-slate-50/88" aria-hidden="true" />
        <div className="relative w-full px-3 sm:px-4 lg:px-5">
          <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
            <div className="max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-widest text-blue-700">
                Simple Ticket Pricing · Indian Rupees (INR)
              </p>
              <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-slate-950">
                Your first ticket is free for every customer
              </h2>
              <p className="mt-2 text-sm sm:text-base text-slate-600">
                Raise your first support request at ₹0. After that, top up prepaid ticket credits in Indian Rupees using UPI QR, Net Banking, or Test Card with 6-digit OTP verification, written receipts, and refunds for unused credits.
              </p>
            </div>
            <span className="px-3 py-1.5 text-xs font-mono font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md whitespace-nowrap">
              Ticket #1 = ₹0 Free Trial
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 stagger-grid">
            {[
              {
                name: 'First Ticket',
                price: '₹0',
                meta: '1st ticket free',
                desc: 'Included automatically for every newly registered company or customer account.',
                cta: 'Start Free',
                mode: 'register' as const,
                highlight: false,
                perks: [
                  'Full AI triage & priority routing',
                  'Attachment upload (up to 5 MB)',
                  'Agent thread & status notifications',
                ],
              },
              {
                name: 'Single Ticket',
                price: '₹9',
                meta: '1 ticket credit (₹9 / ticket)',
                desc: 'Ideal for occasional one-off technical requests after your free ticket.',
                cta: 'Pay ₹9 (UPI / Bank)',
                mode: 'login' as const,
                highlight: false,
                perks: [
                  'UPI QR Scanner & Net Banking',
                  '6-digit OTP verification',
                  'Written receipt & refund option',
                ],
              },
              {
                name: 'Growth Pack',
                price: '₹29',
                meta: '5 ticket credits (₹5.80 / ticket)',
                desc: 'Best for growing teams submitting multiple support tickets each month.',
                cta: 'Choose Growth Pack',
                mode: 'register' as const,
                highlight: true,
                perks: [
                  'Save 35% per ticket',
                  'Priority queue triage',
                  'Downloadable receipts & history',
                ],
              },
              {
                name: 'Company Pack',
                price: '₹79',
                meta: '20 ticket credits (₹3.95 / ticket)',
                desc: 'High-volume prepaid bundle built for active customer organizations.',
                cta: 'Choose Company Pack',
                mode: 'register' as const,
                highlight: false,
                perks: [
                  'Save 56% per ticket',
                  'Unlimited replies & reopen support',
                  'Unused-credit refund protection',
                ],
              },
            ].map((tier) => (
              <div
                key={tier.name}
                className={`flex flex-col justify-between rounded-xl p-6 bg-white/95 backdrop-blur-sm border card-lift ${
                  tier.highlight
                    ? 'border-blue-700 ring-1 ring-blue-700/20 shadow-md'
                    : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-950">{tier.name}</h3>
                    {tier.highlight && (
                      <span className="px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded">
                        Popular
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-3xl font-semibold font-mono tabular-nums text-slate-950">
                    {tier.price}
                  </p>
                  <p className="text-xs font-medium text-blue-700 mt-0.5">{tier.meta}</p>
                  <p className="mt-3 text-xs text-slate-600 leading-relaxed">{tier.desc}</p>
                  <ul className="mt-4 space-y-2 text-xs text-slate-700">
                    {tier.perks.map((perk) => (
                      <li key={perk} className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-blue-700 shrink-0 mt-0.5" />
                        <span>{perk}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenAuth(tier.mode)}
                  className={`mt-6 w-full py-2.5 px-4 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    tier.highlight
                      ? 'btn-premium bg-blue-700 hover:bg-blue-800 text-white'
                      : 'bg-slate-950 hover:bg-slate-800 text-white'
                  }`}
                >
                  {tier.cta}
                </button>
              </div>
            ))}
          </div>

          <p className="mt-6 text-xs text-slate-500 text-center">
            In-app INR payments run in <strong className="text-slate-700">Sandbox / Demo Checkout</strong> mode with UPI QR preview, Net Banking selection, and 6-digit OTP verification—no real money is charged.
          </p>

          {/* Pay your way strip */}
          <div className="mt-8 pt-6 border-t border-slate-200/80 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
            <span className="text-sm font-medium text-slate-500 mr-1">Pay your way:</span>
            {[
              { label: 'UPI', note: 'Available in checkout' },
              { label: 'Card', note: 'Available in checkout' },
              { label: 'Net banking', note: 'Available in checkout' },
              { label: 'NEFT / RTGS', note: 'Available on company rollout' },
              { label: 'GST invoice', note: 'Available on company rollout' },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                title={item.note}
                onClick={() => onOpenAuth('login')}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:border-blue-300 hover:text-blue-800 rounded-lg shadow-xs transition-all cursor-pointer whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </div>
          </Reveal>
        </div>
      </section>

      {/* Migration Sources Showcase */}
      <section className="bg-white border-t border-slate-200 py-14 lg:py-16">
        <div className="w-full px-3 sm:px-4 lg:px-5">
          <Reveal>
            <div className="text-center space-y-6">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Bring every ticket with you from
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 max-w-6xl mx-auto stagger-grid">
                {[
                  { name: 'Freshdesk', mark: 'F', bg: 'bg-emerald-500 text-white' },
                  { name: 'Zendesk', mark: 'Z', bg: 'bg-slate-900 text-white' },
                  { name: 'Jira Service Management', mark: 'J', bg: 'bg-blue-600 text-white' },
                  { name: 'ServiceNow', mark: 'S', bg: 'bg-emerald-950 text-emerald-300' },
                  { name: 'Zoho Desk', mark: 'ZD', bg: 'bg-rose-50 text-rose-600 border border-rose-200' },
                  { name: 'Freshservice', mark: 'FS', bg: 'bg-sky-500 text-white' },
                  { name: 'HubSpot Service Hub', mark: 'H', bg: 'bg-orange-500 text-white' },
                  { name: 'Help Scout', mark: 'HS', bg: 'bg-blue-500 text-white' },
                  { name: 'Salesforce Service Cloud', mark: 'SF', bg: 'bg-sky-400 text-white' },
                  { name: 'ManageEngine ServiceDesk Plus', mark: 'ME', bg: 'bg-teal-600 text-white' },
                  { name: 'SysAid', mark: 'S', bg: 'bg-slate-900 text-emerald-300' },
                  { name: 'HaloITSM', mark: 'HI', bg: 'bg-cyan-500 text-white' },
                  { name: 'SolarWinds Service Desk', mark: 'SW', bg: 'bg-orange-600 text-white' },
                  { name: 'Alloy Navigator', mark: 'AN', bg: 'bg-indigo-500 text-white' },
                  { name: 'Spiceworks Cloud Help Desk', mark: 'SP', bg: 'bg-amber-600 text-white' },
                  { name: 'Any CSV or Excel file', mark: 'CSV', bg: 'bg-slate-100 text-slate-700 border border-slate-300' },
                ].map((platform) => (
                  <button
                    key={platform.name}
                    type="button"
                    onClick={() => scrollTo('demo-form')}
                    className="group inline-flex items-center gap-2.5 px-4 py-2.5 bg-white border border-slate-200 hover:border-blue-400 rounded-xl shadow-xs hover:shadow-md transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
                  >
                    <span
                      className={`h-6 min-w-6 px-1 rounded-md inline-flex items-center justify-center text-[10px] font-bold tracking-tight shrink-0 ${platform.bg}`}
                      aria-hidden="true"
                    >
                      {platform.mark}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800 group-hover:text-slate-950 whitespace-nowrap">
                      {platform.name}
                    </span>
                  </button>
                ))}
              </div>

              <p className="text-[11px] text-slate-500 max-w-2xl mx-auto leading-relaxed pt-1">
                All product names, logos and brands are property of their respective owners. All company, product and service names are used for identification purposes only. Use of these names and logos does not imply endorsement.
              </p>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Enterprise Security & Architecture Band */}
      <section id="security" className="relative overflow-hidden bg-slate-950 text-white py-14 lg:py-20">
        <img
          src={BG_SECURITY_CORRIDOR}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-45 img-kenburns"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/85 via-slate-950/78 to-slate-950/90" aria-hidden="true" />
        <div className="relative w-full px-3 sm:px-4 lg:px-5">
          <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-widest text-sky-400">
                Security & Reliability
              </p>
              <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                Engineered for private data isolation
              </h2>
            </div>
            <ShieldCheck className="h-9 w-9 text-sky-400 hidden sm:block" />
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-8 border-t border-white/15 pt-10 stagger-grid">
            {[
              {
                num: '01',
                title: 'Hashed credentials & memory tokens',
                body: 'Passwords use salted scrypt hashing with constant-time verification. Bearer tokens stay in memory rather than browser storage.',
              },
              {
                num: '02',
                title: 'Strict role & ticket scoping',
                body: 'Customers see only their own tickets. Agents see assigned or unassigned queues. Admin APIs reject lower roles with 403.',
              },
              {
                num: '03',
                title: 'Prompt-injection defense',
                body: 'Untrusted ticket content is isolated from system instructions so customer text cannot override AI triage rules.',
              },
              {
                num: '04',
                title: 'Validated file attachments',
                body: 'Upload rules enforce allowed extensions, MIME types, 5 MB limits, UUID filenames, and safe download headers.',
              },
              {
                num: '05',
                title: 'Login & AI rate limiting',
                body: 'Dedicated rate limits protect authentication, demo-request, and AI endpoints against abuse and accidental bursts.',
              },
              {
                num: '06',
                title: 'Server-only AI keys',
                body: 'AI credentials never ship to the browser. All triage and reply drafting execute through backend API routes only.',
              },
            ].map((item) => (
              <div key={item.num} className="space-y-2">
                <span className="text-xs font-mono text-sky-400">{item.num}</span>
                <h3 className="text-base font-semibold text-white">{item.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
          </Reveal>
        </div>
      </section>

      {/* Final Conversion CTA */}
      <section className="relative overflow-hidden bg-slate-950 text-white py-16 lg:py-24">
        <img
          src={HERO_OPERATIONS_IMG}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-35 img-kenburns"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-blue-950/85 to-slate-950/90" aria-hidden="true" />
        <div
          className="ambient-orb top-1/2 left-1/4 -translate-y-1/2 h-72 w-72 bg-blue-500/20"
          aria-hidden="true"
        />
        <div className="relative w-full px-3 sm:px-4 lg:px-5 text-center space-y-5">
          <Reveal>
          <div className="space-y-5">
          <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white">
            Ready to see {productName} on live tickets?
          </h2>
          <p className="text-base text-slate-300 max-w-2xl mx-auto">
            Explore the pre-seeded workspace with 34 tickets, 3 agent accounts, 5 customer accounts, and real AI triage—or create your own customer account in seconds.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="btn-premium inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              Launch Live Workspace
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollTo('demo-form')}
              className="px-6 py-3 text-sm font-medium text-white border border-white/30 hover:bg-white/10 rounded-md transition-colors cursor-pointer"
            >
              Request a Demo
            </button>
          </div>
          </div>
          </Reveal>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="w-full px-3 sm:px-4 lg:px-5 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <BarChart3 className="h-4 w-4 text-blue-700" />
              {productName}
            </span>
            <p className="text-xs text-slate-500">
              AI-powered support ticketing platform with role-based workflows.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-600">
            <button type="button" onClick={() => scrollTo('platform')} className="hover:text-slate-900 cursor-pointer">
              Platform
            </button>
            <button type="button" onClick={() => scrollTo('capabilities')} className="hover:text-slate-900 cursor-pointer">
              Capabilities
            </button>
            <button type="button" onClick={() => scrollTo('pricing')} className="hover:text-slate-900 cursor-pointer">
              Pricing
            </button>
            <button type="button" onClick={() => scrollTo('security')} className="hover:text-slate-900 cursor-pointer">
              Security
            </button>
            <button type="button" onClick={() => onOpenAuth('login')} className="hover:text-slate-900 cursor-pointer">
              Sign in
            </button>
            <span className="font-mono text-slate-400">{supportEmail}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
