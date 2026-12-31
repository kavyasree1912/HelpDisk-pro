import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  PlusCircle,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Ticket,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { BillingStatus, BillingTransaction, CompanySettings, TicketPlan, UserPublic } from '../types';
import {
  CheckoutModal,
  downloadWrittenReceipt,
  formatINR,
  formatMethodLabel,
} from './CheckoutModal';
import { ErrorBanner, formatDateTime } from './ui';

export function BillingView({
  user,
  settings,
  onBillingUpdated,
  onGoCreateTicket,
}: {
  user: UserPublic;
  settings?: CompanySettings | null;
  onBillingUpdated: () => void;
  onGoCreateTicket: () => void;
}) {
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkoutPlan, setCheckoutPlan] = useState<TicketPlan | null>(null);
  const [confirmRefundId, setConfirmRefundId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<{
    message: string;
    ref?: string;
  } | null>(null);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.billingStatus();
      setBilling(res.billing);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load billing status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  const handleCheckoutCompleted = (
    nextBilling: BillingStatus,
    tx: BillingTransaction,
    message: string
  ) => {
    setBilling(nextBilling);
    setSuccessNotice({ message, ref: tx.paymentRef });
    onBillingUpdated();
  };

  const handleRefund = async (tx: BillingTransaction) => {
    setError(null);
    setSuccessNotice(null);
    setRefundingId(tx.id);
    try {
      const res = await api.requestRefund(tx.id);
      setBilling(res.billing);
      setConfirmRefundId(null);
      setSuccessNotice({ message: res.message, ref: res.refundRef });
      onBillingUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not process refund.');
    } finally {
      setRefundingId(null);
    }
  };

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-4 space-y-5">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-xl bg-slate-950 text-white banner-premium animate-fade-up">
        <img
          src="/src/assets/images/bg_customer_support_create_1798372110287.jpg"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-50 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/78 to-blue-950/65"
          aria-hidden="true"
        />
        <div className="relative z-10 px-5 py-6 sm:px-7 sm:py-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              INR Billing · UPI QR · Net Banking · OTP Verified
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              First ticket free, pay in Indian Rupees (₹)
            </h1>
            <p className="mt-1.5 text-sm text-slate-200 max-w-2xl">
              Every customer account for {user.name} gets 1 complimentary support ticket. Additional ticket credits are billed in INR with UPI QR, Net Banking, 6-digit OTP verification, written receipts, and refunds for unused credits.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoCreateTicket}
            className="btn-premium inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
          >
            <PlusCircle className="h-4 w-4" />
            Create ticket
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {successNotice && (
        <div className="animate-fade-up flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm text-emerald-950 bg-emerald-50 border border-emerald-200 rounded-lg">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">{successNotice.message}</p>
              {successNotice.ref && (
                <p className="text-xs font-mono text-emerald-800 mt-0.5">
                  Reference: {successNotice.ref}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onGoCreateTicket}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap cursor-pointer"
          >
            Submit a ticket now
          </button>
        </div>
      )}

      {loading || !billing ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 stagger-grid">
            <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 card-lift">
              <p className="text-xs font-medium text-slate-500">Free first ticket</p>
              <p
                className={`mt-2 text-2xl font-semibold ${
                  billing.freeTicketAvailable ? 'text-emerald-700' : 'text-slate-700'
                }`}
              >
                {billing.freeTicketAvailable ? 'Available' : 'Used'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {billing.freeTicketAvailable
                  ? '₹0 required for ticket #1'
                  : '1 complimentary ticket redeemed'}
              </p>
            </div>

            <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 card-lift">
              <p className="text-xs font-medium text-slate-500">Paid ticket credits</p>
              <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-blue-700">
                {billing.paidCredits}
              </p>
              <p className="mt-1 text-xs text-slate-500">Refundable while unused</p>
            </div>

            <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 card-lift">
              <p className="text-xs font-medium text-slate-500">Tickets submitted</p>
              <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {billing.ticketsSubmitted}
              </p>
              <p className="mt-1 text-xs text-slate-500">All-time requests raised</p>
            </div>

            <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 card-lift">
              <p className="text-xs font-medium text-slate-500">Ready to submit now</p>
              <p
                className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
                  billing.totalAvailableToSubmit > 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {billing.totalAvailableToSubmit}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {billing.totalAvailableToSubmit > 0
                  ? 'Includes free ticket if unused'
                  : 'Buy a credit pack below'}
              </p>
            </div>
          </div>

          {/* Sandbox Notice */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-slate-900 text-slate-100 border border-slate-800 animate-fade-up-delay-1">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm">
              <ShieldCheck className="h-4 w-4 text-sky-400 shrink-0" />
              <span>
                <strong className="font-semibold text-white">INR Sandbox Checkout:</strong> Select UPI QR, Net Banking, or Test Card, then confirm with a server-hashed 6-digit OTP. No real bank account or card is charged.
              </span>
            </div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-sky-300 whitespace-nowrap">
              INR (₹) Only
            </span>
          </div>

          {/* Pay your way strip */}
          <div className="flex flex-wrap items-center gap-2.5 px-1 animate-fade-up-delay-1">
            <span className="text-xs sm:text-sm font-medium text-slate-600 mr-1">Pay your way:</span>
            {['UPI', 'Card', 'Net banking', 'NEFT / RTGS', 'GST invoice'].map((label) => (
              <span
                key={label}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-white/95 border border-slate-200 rounded-lg shadow-xs whitespace-nowrap"
              >
                {label}
              </span>
            ))}
          </div>

          {/* Pricing Plans */}
          <div className="grid md:grid-cols-3 gap-5 stagger-grid">
            {billing.plans.map((plan) => (
              <div
                key={plan.id}
                className={`relative flex flex-col justify-between rounded-xl border p-6 bg-white/95 backdrop-blur-sm card-lift transition-colors ${
                  plan.highlight
                    ? 'border-blue-700 ring-1 ring-blue-700/20 shadow-sm'
                    : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-950">{plan.name}</h2>
                    {plan.highlight && (
                      <span className="px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded">
                        Best value
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                    {plan.description}
                  </p>

                  <div className="mt-5 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold font-mono tabular-nums text-slate-950">
                      {plan.priceLabel}
                    </span>
                    <span className="text-xs text-slate-500">
                      / {plan.credits} {plan.credits === 1 ? 'ticket' : 'tickets'} ({plan.perTicketLabel})
                    </span>
                  </div>

                  <ul className="mt-5 space-y-2 text-xs text-slate-700">
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                      <span>UPI QR Scanner, Net Banking & Test Card</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                      <span>6-digit OTP verification before crediting</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                      <span>Downloadable written payment receipt</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Ticket className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                      <span>Instant return/refund for unused credits</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setCheckoutPlan(plan)}
                  className={`mt-6 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                    plan.highlight
                      ? 'btn-premium bg-blue-700 hover:bg-blue-800 text-white'
                      : 'bg-slate-950 hover:bg-slate-800 text-white'
                  }`}
                >
                  <CreditCard className="h-4 w-4" />
                  Pay {plan.priceLabel} (UPI / Bank / OTP)
                </button>
              </div>
            ))}
          </div>

          {/* Transaction History with Written Receipts & Refund */}
          <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl overflow-hidden animate-fade-up-delay-2">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-slate-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Billing history, written receipts & refunds
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {billing.transactions.length} transactions
              </span>
            </div>

            {billing.transactions.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                No credit purchases yet. Your first ticket is free—buy a pack in ₹ INR whenever you need more.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="py-3 px-4 font-medium">Reference</th>
                      <th className="py-3 px-4 font-medium">Plan</th>
                      <th className="py-3 px-4 font-medium">Method</th>
                      <th className="py-3 px-3 font-medium text-right">Credits</th>
                      <th className="py-3 px-3 font-medium text-right">Amount</th>
                      <th className="py-3 px-3 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium text-right">Receipt / Return</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {billing.transactions.map((tx) => {
                      const canRefund =
                        tx.status === 'demo_paid' && billing.paidCredits >= tx.creditsAdded;
                      return (
                        <tr key={tx.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                            <div>{tx.paymentRef}</div>
                            {tx.refundRef && (
                              <div className="text-[11px] text-amber-700">{tx.refundRef}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                            {tx.planName}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                            {formatMethodLabel(tx.paymentMethod, tx.paymentDetail)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-700">
                            {tx.status === 'demo_refunded' ? `-${tx.creditsAdded}` : `+${tx.creditsAdded}`}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {tx.currency === 'INR'
                              ? formatINR(tx.amountCents)
                              : `₹${(tx.amountCents / 100).toFixed(0)}`}
                          </td>
                          <td className="py-3 px-3 text-xs font-medium whitespace-nowrap">
                            {tx.status === 'demo_refunded' ? (
                              <span className="text-amber-700">Refunded</span>
                            ) : (
                              <span className="text-emerald-700">Paid (Demo)</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {formatDateTime(tx.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => downloadWrittenReceipt(tx, user.name, user.email, settings)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                              >
                                <Download className="h-3 w-3" />
                                Receipt
                              </button>
                              {tx.status === 'demo_paid' &&
                                (confirmRefundId === tx.id ? (
                                  <span className="inline-flex items-center gap-1 text-xs">
                                    <button
                                      type="button"
                                      disabled={refundingId === tx.id}
                                      onClick={() => handleRefund(tx)}
                                      className="px-2 py-1 font-medium text-white bg-amber-700 hover:bg-amber-800 rounded cursor-pointer disabled:opacity-50"
                                    >
                                      {refundingId === tx.id ? '...' : 'Confirm'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRefundId(null)}
                                      className="px-1.5 py-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                                    >
                                      No
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canRefund}
                                    title={
                                      canRefund
                                        ? 'Return unused credits and issue sandbox refund'
                                        : 'Credits from this pack have already been used'
                                    }
                                    onClick={() => setConfirmRefundId(tx.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Refund
                                  </button>
                                ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Security & Return Policy Summary */}
          <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs animate-fade-up-delay-2">
            <div className="space-y-1">
              <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-blue-700" />
                Server-Verified Pricing
              </p>
              <p className="text-slate-600 leading-relaxed">
                Rupee amounts and credit counts come strictly from the server catalog—browser requests cannot change prices.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Hashed OTP Protection
              </p>
              <p className="text-slate-600 leading-relaxed">
                6-digit OTPs are salted and scrypt-hashed, expire in 5 minutes, and lock after 5 wrong tries to stop brute-force guessing.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-violet-700" />
                Zero Raw Card / PIN Storage
              </p>
              <p className="text-slate-600 leading-relaxed">
                We never ask for or store real card numbers, CVVs, UPI PINs, or net-banking passwords.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                <RotateCcw className="h-3.5 w-3.5 text-amber-700" />
                Atomic Credits & Returns
              </p>
              <p className="text-slate-600 leading-relaxed">
                Database transactions prevent double-charging or double-refunding. Unused credits can be returned anytime.
              </p>
            </div>
          </div>
        </>
      )}

      {checkoutPlan && (
        <CheckoutModal
          plan={checkoutPlan}
          customerName={user.name}
          customerEmail={user.email}
          settings={settings}
          onClose={() => setCheckoutPlan(null)}
          onCompleted={handleCheckoutCompleted}
          onGoCreateTicket={onGoCreateTicket}
        />
      )}
    </div>
  );
}
