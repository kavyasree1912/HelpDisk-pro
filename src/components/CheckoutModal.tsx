import { useState, type FormEvent } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  KeyRound,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  BillingStatus,
  BillingTransaction,
  CompanySettings,
  PaymentMethod,
  PaymentOrderPreview,
  TicketPlan,
} from '../types';
import { ErrorBanner, formatDateTime } from './ui';

const BANKS = [
  'State Bank of India (SBI)',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Punjab National Bank (PNB)',
] as const;

export function formatINR(amountPaise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amountPaise % 100 === 0 ? 0 : 2,
  }).format(amountPaise / 100);
}

export function formatMethodLabel(method: PaymentMethod, detail?: string | null): string {
  if (method === 'upi_qr') return detail ? `UPI QR (${detail})` : 'UPI QR Scanner';
  if (method === 'net_banking') return detail ? `Net Banking · ${detail}` : 'Net Banking';
  return 'Sandbox Card •••• 4242';
}

export function downloadWrittenReceipt(
  tx: BillingTransaction,
  customerName: string,
  customerEmail: string,
  settings?: CompanySettings | null
): void {
  const brand = (settings?.productName || 'From Tech HelpDesk Pro').toUpperCase();
  const supportEmail = settings?.supportEmail || 'support@fromtech.com';
  const safeFilePrefix = (settings?.companyName || 'FromTech').replace(/[^a-zA-Z0-9]+/g, '');
  const lines = [
    '================================================',
    `  ${brand} — PAYMENT RECEIPT`,
    '         (SANDBOX / DEMO TRANSACTION)           ',
    '================================================',
    `Receipt / Payment Ref : ${tx.paymentRef}`,
    `Transaction ID        : ${tx.id}`,
    `Customer              : ${customerName} <${customerEmail}>`,
    `Plan Purchased        : ${tx.planName}`,
    `Credits Added         : +${tx.creditsAdded} ticket credit${tx.creditsAdded === 1 ? '' : 's'}`,
    `Amount Paid           : ${formatINR(tx.amountCents)} (INR)`,
    `Payment Method        : ${formatMethodLabel(tx.paymentMethod, tx.paymentDetail)}`,
    `OTP Verification      : Verified (6-digit server-hashed OTP)`,
    `Status                : ${tx.status === 'demo_refunded' ? 'REFUNDED (Sandbox Return)' : 'PAID (Sandbox Demo)'}`,
    `Date & Time           : ${formatDateTime(tx.createdAt)}`,
    `Support Contact       : ${supportEmail}`,
  ];

  if (tx.refundRef) {
    lines.push(`Refund Reference      : ${tx.refundRef}`);
    if (tx.refundedAt) lines.push(`Refunded At           : ${formatDateTime(tx.refundedAt)}`);
  }

  lines.push(
    '------------------------------------------------',
    'Return / Refund Policy:',
    'Unused ticket credits may be refunded anytime from',
    'your Billing & Credits history before redemption.',
    'Note: This is a simulated sandbox receipt; no real',
    'bank account, UPI wallet, or card was charged.',
    '================================================'
  );

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeFilePrefix}-Receipt-${tx.paymentRef}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Deterministic visual demo QR pattern (explicitly NOT a live banking QR)
function SandboxQrGraphic({ seed }: { seed: string }) {
  const size = 21;
  const cells: Array<{ x: number; y: number }> = [];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;

  const isFinder = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (isFinder(x, y)) {
        const lx = x >= size - 7 ? x - (size - 7) : x;
        const ly = y >= size - 7 ? y - (size - 7) : y;
        const border = lx === 0 || lx === 6 || ly === 0 || ly === 6;
        const center = lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4;
        if (border || center) cells.push({ x, y });
      } else {
        const bit = ((x * 73 + y * 139 + hash) ^ (x * y * 17)) & 3;
        if (bit === 0 || bit === 1) cells.push({ x, y });
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Sandbox demo UPI QR code preview"
      className="w-40 h-40 rounded-md bg-white p-2 border border-slate-200 shadow-sm"
    >
      <rect width={size} height={size} fill="#ffffff" />
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={0.96} height={0.96} fill="#0f172a" />
      ))}
    </svg>
  );
}

export function CheckoutModal({
  plan,
  customerName,
  customerEmail,
  settings,
  onClose,
  onCompleted,
  onGoCreateTicket,
}: {
  plan: TicketPlan;
  customerName: string;
  customerEmail: string;
  settings?: CompanySettings | null;
  onClose: () => void;
  onCompleted: (billing: BillingStatus, tx: BillingTransaction, message: string) => void;
  onGoCreateTicket: () => void;
}) {
  const merchantUpi = settings?.upiId || 'fromtech.support@upi';
  const [step, setStep] = useState<'method' | 'otp' | 'receipt'>('method');
  const [method, setMethod] = useState<PaymentMethod>('upi_qr');
  const [upiId, setUpiId] = useState('');
  const [bankName, setBankName] = useState<string>(BANKS[0]);
  const [order, setOrder] = useState<PaymentOrderPreview | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [receipt, setReceipt] = useState<BillingTransaction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleInitiate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.initiateCheckout({
        planId: plan.id,
        paymentMethod: method,
        bankName: method === 'net_banking' ? bankName : undefined,
        upiId: method === 'upi_qr' && upiId.trim() ? upiId.trim() : undefined,
      });
      setOrder(res.order);
      setOtpInput('');
      setStep('otp');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to start payment session.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setError(null);
    if (!/^\d{6}$/.test(otpInput.trim())) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.verifyCheckoutOtp(order.orderId, otpInput.trim());
      setReceipt(res.transaction);
      setStep('receipt');
      onCompleted(res.billing, res.transaction, res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-fade-up">
        {/* Header */}
        <div className="bg-slate-950 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              INR Sandbox Checkout · Step {step === 'method' ? '1' : step === 'otp' ? '2' : '3'} of 3
            </p>
            <h2 id="checkout-title" className="text-base font-semibold mt-0.5">
              {plan.name} · {formatINR(plan.amountCents)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="p-1.5 text-slate-400 hover:text-white rounded-md cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

          {step === 'method' && (
            <form onSubmit={handleInitiate} className="space-y-4">
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900">No real money is charged.</strong> Never enter your real bank password, UPI PIN, or card CVV on a demo checkout.
                </span>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
                  Choose payment method
                </p>

                {/* UPI QR */}
                <button
                  type="button"
                  onClick={() => setMethod('upi_qr')}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    method === 'upi_qr'
                      ? 'border-blue-700 bg-blue-50/50 ring-1 ring-blue-700/20'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <QrCode className="h-5 w-5 text-blue-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">UPI QR Scanner</p>
                    <p className="text-xs text-slate-500">PhonePe, Google Pay, Paytm, BHIM (Sandbox QR)</p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-700">{formatINR(plan.amountCents)}</span>
                </button>

                {/* Net Banking */}
                <button
                  type="button"
                  onClick={() => setMethod('net_banking')}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    method === 'net_banking'
                      ? 'border-blue-700 bg-blue-50/50 ring-1 ring-blue-700/20'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Building2 className="h-5 w-5 text-blue-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">Net Banking (Indian Banks)</p>
                    <p className="text-xs text-slate-500">SBI, HDFC, ICICI, Axis, Kotak, PNB</p>
                  </div>
                </button>

                {/* Sandbox Card */}
                <button
                  type="button"
                  onClick={() => setMethod('sandbox_card')}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    method === 'sandbox_card'
                      ? 'border-blue-700 bg-blue-50/50 ring-1 ring-blue-700/20'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <CreditCard className="h-5 w-5 text-blue-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">Tokenized Test Card (•••• 4242)</p>
                    <p className="text-xs text-slate-500">No card number or CVV needed in sandbox mode</p>
                  </div>
                </button>
              </div>

              {/* Method-specific panel */}
              {method === 'upi_qr' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row items-center gap-4">
                  <SandboxQrGraphic seed={`${plan.id}-${plan.amountCents}`} />
                  <div className="space-y-2 flex-1 min-w-0 text-center sm:text-left">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-amber-700 font-semibold">
                      Sandbox QR Preview
                    </p>
                    <p className="text-xs text-slate-700">
                      Demo UPI ID: <strong className="font-mono text-slate-900">{merchantUpi}</strong>
                    </p>
                    <div>
                      <label htmlFor="upi-payer" className="block text-[11px] font-medium text-slate-600 mb-1">
                        Your UPI ID (optional, for receipt)
                      </label>
                      <input
                        id="upi-payer"
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="yourname@okaxis"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {method === 'net_banking' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                  <label htmlFor="bank-select" className="block text-xs font-medium text-slate-700">
                    Select your bank
                  </label>
                  <select
                    id="bank-select"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                  >
                    {BANKS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500">
                    In production, your bank redirects you securely for password & 2FA approval.
                  </p>
                </div>
              )}

              {method === 'sandbox_card' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
                  <p className="font-semibold text-slate-900">Selected: Sandbox Test Card •••• 4242</p>
                  <p>
                    Real card numbers and CVVs are intentionally never collected here. Proceed to verify with a 6-digit OTP.
                  </p>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md cursor-pointer"
                >
                  <KeyRound className="h-4 w-4" />
                  {busy ? 'Generating OTP...' : `Send OTP · ${formatINR(plan.amountCents)}`}
                </button>
              </div>
            </form>
          )}

          {step === 'otp' && order && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-1.5">
                <p className="text-[11px] font-mono uppercase tracking-wider font-semibold text-amber-800">
                  Sandbox Demo OTP (no SMS gateway connected)
                </p>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-2xl font-mono font-bold tracking-[0.25em] text-slate-950">
                    {order.sandboxOtp}
                  </p>
                  <button
                    type="button"
                    onClick={() => setOtpInput(order.sandboxOtp)}
                    className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md cursor-pointer"
                  >
                    Auto-fill OTP
                  </button>
                </div>
                <p className="text-xs text-amber-900">
                  Valid for 5 minutes · Max 5 verification attempts · Stored hashed on server.
                </p>
              </div>

              <div className="text-xs text-slate-600 flex flex-wrap justify-between gap-2 px-1">
                <span>Method: <strong className="text-slate-900">{formatMethodLabel(order.paymentMethod, order.paymentDetail)}</strong></span>
                <span>Amount: <strong className="font-mono text-slate-900">{formatINR(order.amountCents)}</strong></span>
              </div>

              <div>
                <label htmlFor="otp-input" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Enter 6-digit OTP to confirm payment
                </label>
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-4 py-3 text-center text-xl font-mono tracking-[0.35em] text-slate-950 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStep('method');
                    setError(null);
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  ← Change method
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 rounded-md cursor-pointer"
                >
                  {busy ? 'Verifying OTP...' : `Verify OTP & Pay ${formatINR(order.amountCents)}`}
                </button>
              </div>
            </form>
          )}

          {step === 'receipt' && receipt && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">
                    OTP verified & payment completed (Sandbox)
                  </p>
                  <p className="text-xs text-emerald-800">
                    +{receipt.creditsAdded} ticket credit{receipt.creditsAdded === 1 ? '' : 's'} added to your account.
                  </p>
                </div>
              </div>

              {/* Written Receipt Summary */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                <p className="font-mono uppercase tracking-wider text-slate-500 text-[11px] pb-1 border-b border-slate-200">
                  Written Payment Receipt
                </p>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Reference ID</span>
                  <span className="font-mono font-semibold text-slate-900">{receipt.paymentRef}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Customer</span>
                  <span className="font-medium text-slate-900">{customerName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Plan</span>
                  <span className="font-medium text-slate-900">{receipt.planName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Payment method</span>
                  <span className="font-medium text-slate-900">
                    {formatMethodLabel(receipt.paymentMethod, receipt.paymentDetail)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Amount paid</span>
                  <span className="font-mono font-semibold text-slate-950">{formatINR(receipt.amountCents)} INR</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Date</span>
                  <span className="font-mono text-slate-700">{formatDateTime(receipt.createdAt)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => downloadWrittenReceipt(receipt, customerName, customerEmail, settings)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download receipt (.txt)
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoCreateTicket();
                    }}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                  >
                    Create ticket now
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
