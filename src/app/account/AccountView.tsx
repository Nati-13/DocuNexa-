'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AnimatedDownloadButton } from '@/components/ui/AnimatedDownloadButton';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Profile as User, DbPaymentOrder as PaymentOrder } from '@/lib/supabase/types';
import { useAuth } from '@/context/AuthContext';
import { getPlan, isUserAdFree, isUserPro } from '@/lib/planCatalog';
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Clock,
  LogOut,
  Sparkles,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
  FileText,
} from 'lucide-react';
import { BybitPaymentModal, PaymentOrderData } from '@/components/payments/BybitPaymentModal';
import { formatPaymentAmount } from '@/lib/payments/format';
import { DeleteAccountModal } from '@/components/account/DeleteAccountModal';

interface AccountReceiptItem {
  id: string;
  receipt_number: string;
  order_id: string;
  receipt_status: 'issued' | 'refunded' | 'reversed' | 'voided';
  currency: string;
  amount_exact: string;
  payment_method: string;
  network: string | null;
  issued_at: string;
}

interface AccountViewProps {
  user: User;
  payments: PaymentOrder[];
}

export function AccountView({ user: initialUser, payments: initialPayments }: AccountViewProps) {
  const searchParams = useSearchParams();
  const { logout, refreshUser } = useAuth();

  const [user, setUser] = useState<User>(initialUser);
  const [payments, setPayments] = useState<PaymentOrder[]>(initialPayments);
  const [receipts, setReceipts] = useState<AccountReceiptItem[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<PaymentOrderData | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const checkoutParam = searchParams.get('checkout');
  const orderIdParam = searchParams.get('order_id');

  const fetchReceipts = useCallback(async () => {
    setReceiptsLoading(true);
    setReceiptsError(null);
    try {
      const res = await fetch('/api/account/receipts', { credentials: 'same-origin' });
      if (!res.ok) {
        throw new Error('Unable to load payment receipts right now.');
      }
      const data = await res.json();
      setReceipts(Array.isArray(data?.receipts) ? data.receipts : []);
    } catch (err: any) {
      setReceiptsError(err?.message || 'Unable to load payment receipts right now.');
    } finally {
      setReceiptsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReceipts();
  }, [fetchReceipts]);

  // Handle starting a crypto payment order (with optional coupon, method/network, and plan)
  const handleStartCheckout = useCallback(async (couponCode?: string, methodOrNetwork?: string, requestedPlan?: string) => {
    setCheckoutLoading(true);
    setCheckoutError(null);

    let networkParam = 'Polygon';
    let currencyParam = 'USDT';
    let methodParam = methodOrNetwork || 'polygon_usdt';

    if (methodOrNetwork === 'tron_usdt' || methodOrNetwork === 'TRON') {
      networkParam = 'TRON';
      currencyParam = 'USDT';
      methodParam = 'tron_usdt';
    } else if (methodOrNetwork === 'polygon_usdc' || methodOrNetwork === 'Polygon_USDC') {
      networkParam = 'Polygon';
      currencyParam = 'USDC';
      methodParam = 'polygon_usdc';
    } else if (methodOrNetwork === 'aptos_usdt' || methodOrNetwork === 'Aptos') {
      networkParam = 'Aptos';
      currencyParam = 'USDT';
      methodParam = 'aptos_usdt';
    } else if (methodOrNetwork === 'bybit_uid' || methodOrNetwork === 'Bybit_UID' || methodOrNetwork === 'Bybit') {
      networkParam = 'Bybit_UID';
      currencyParam = 'USDT';
      methodParam = 'bybit_uid';
    }

    if (requestedPlan === 'ad_free' || checkoutParam === 'ad_free') {
      setCheckoutError('The standalone $2 Ad-Free upgrade is no longer available. Please select an active subscription plan.');
      setCheckoutLoading(false);
      return;
    }

    const targetPlan = requestedPlan || checkoutParam || 'monthly';

    try {
      const res = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: targetPlan,
          planId: targetPlan,
          couponCode: couponCode || undefined,
          network: networkParam,
          currency: currencyParam,
          method: methodParam,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to start payment order');
      }

      if (data.alreadyPaid || data.zeroCost || data.activated) {
        setUser(prev => ({ ...prev, plan: data.plan || 'ad_free' }));
        await refreshUser();
        setCheckoutLoading(false);
        setActiveOrder(null);
        return;
      }

      setActiveOrder({
        orderId: data.orderId,
        amount: data.amount,
        basePriceUsd: data.basePriceUsd || data.originalPriceUsd || '2.00',
        originalPriceUsd: data.originalPriceUsd || '2.00',
        finalPriceUsdt: data.finalPriceUsdt || data.amount,
        discountAmountUsdt: data.discountAmountUsdt || '0.000000',
        couponCode: data.couponCode || null,
        formattedDiscount: data.formattedDiscount || null,
        currency: data.currency || currencyParam,
        network: data.network || networkParam,
        destinationAddress: data.destinationAddress,
        expiresAt: data.expiresAt,
        expiresInSeconds: data.expiresInSeconds || 1200,
        plan: data.plan || targetPlan,
        planName: data.planName,
        formattedPrice: data.formattedPrice,
        durationDays: data.durationDays,
        billingInterval: data.billingInterval,
      });
    } catch (err: any) {
      setCheckoutError(err.message || 'Payment initiation failed');
    } finally {
      setCheckoutLoading(false);
    }
  }, [checkoutParam, refreshUser]);

  const couponParam = searchParams.get('coupon');

  // If page was loaded with ?checkout=<planId>, open checkout automatically
  useEffect(() => {
    if (checkoutParam) {
      handleStartCheckout(couponParam || undefined, undefined, checkoutParam);
    }
  }, [checkoutParam, couponParam, handleStartCheckout]);

  // If orderId was in URL, check status
  useEffect(() => {
    if (orderIdParam) {
      fetch(`/api/payments/bybit/check?orderId=${encodeURIComponent(orderIdParam)}`)
        .then(res => res.json())
        .then(data => {
          if (data.isAdFree) {
            setUser(prev => ({ ...prev, plan: data.plan || prev.plan }));
            refreshUser();
          }
        })
        .catch(() => { });
    }
  }, [orderIdParam, refreshUser]);

  const handleOrderConfirmed = async () => {
    await refreshUser();
    setActiveOrder(null);
    // Refresh payment list
    window.location.reload();
  };

  const isAdFree = isUserAdFree(user.plan, user.subscription_expires_at);
  const isPro = isUserPro(user.plan, user.subscription_expires_at);
  const planInfo = getPlan(user.plan);

  return (
    <div className="space-y-8">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-border">
        <div>
          <h1 className="text-3xl font-serif font-bold tracking-tight text-ink">
            Your Account
          </h1>
          <p className="text-sm text-muted mt-1">
            Manage your account entitlement, plan preferences, and payment records.
          </p>
        </div>

        <button
          onClick={logout}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/20 transition-colors cursor-pointer self-start sm:self-auto"
        >
          <LogOut size={14} /> Log Out
        </button>
      </div>

      {/* Account & Plan Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Profile Card */}
        <div className="p-6 rounded-md bg-surface border border-border shadow-subtle space-y-4">
          <h2 className="font-serif text-base font-bold text-ink">
            Profile Information
          </h2>

          <div className="space-y-3 text-sm">
            <div>
              <span className="block text-xs font-semibold text-muted uppercase tracking-wider">
                Email
              </span>
              <p className="text-ink font-medium break-all mt-0.5">
                {user.email}
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-muted uppercase tracking-wider">
                Member Since
              </span>
              <p className="text-ink mt-0.5">
                {new Date(user.created_at).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>
        </div>

        {/* Current Plan Card */}
        <div className="p-6 rounded-md bg-surface border border-border shadow-subtle space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-base font-bold text-ink">
                Current Plan
              </h2>

              <div className="flex items-center gap-1.5">
                {isPro && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-brand/10 border border-brand/20 text-brand text-xs font-bold">
                    <Sparkles size={11} /> PRO
                  </span>
                )}
                {isAdFree ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    <CheckCircle2 size={13} /> {user.plan === 'ad_free' ? 'LIFETIME AD-FREE' : `${planInfo.name.toUpperCase()} (AD-FREE)`}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-paper border border-border text-muted text-xs font-bold">
                    FREE
                  </span>
                )}
              </div>
            </div>

            {isAdFree ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">
                  ✓ Advertising Disabled
                </p>
                <p className="text-xs text-muted leading-relaxed">
                  {user.plan === 'ad_free'
                    ? 'Your account has grandfathered Lifetime Ad-Free access. You have unlimited access to every PDF tool with zero Monetag ads.'
                    : `Your ${planInfo.name} subscription is active. All tools are 100% ad-free.`}
                </p>
                {user.subscription_expires_at && (
                  <p className="text-xs font-mono text-muted">
                    Entitlement active through: {new Date(user.subscription_expires_at).toLocaleDateString()}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted leading-relaxed">
                  You are using DocuNexa on the free ad-supported tier. Choose an Ad-Free or Pro subscription anytime below.
                </p>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-border space-y-2">
            <Link
              href="/choose-plan"
              className="w-full py-2.5 px-4 rounded-md bg-brand hover:bg-brand/90 text-brand-fg font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              <Sparkles size={14} /> {isAdFree ? 'Change or Renew Plan' : 'Upgrade Plan / Remove Ads'}
            </Link>
            <p className="text-[11px] text-center text-muted">
              Weekly ($1), Monthly ($3), or Yearly ($27 provisional) via USDT, USDC, or Bybit UID. Manual renewals with zero recurring card rebills.
            </p>
          </div>
        </div>
      </div>

      {/* Payment History Section */}
      <div className="p-6 rounded-md bg-surface border border-border shadow-subtle space-y-4">
        <h2 className="font-serif text-base font-bold text-ink flex items-center gap-2">
          <Clock size={18} className="text-brand" /> Payment History
        </h2>

        {payments.length === 0 ? (
          <p className="text-xs text-muted py-3">
            No transactions on file.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Order ID</th>
                  <th className="py-2.5 px-3">Original</th>
                  <th className="py-2.5 px-3">Coupon</th>
                  <th className="py-2.5 px-3">Paid Amount</th>
                  <th className="py-2.5 px-3">Network</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Transaction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-ink">
                {payments.map(p => {
                  const isConfirmed = p.status === 'confirmed';
                  const isDetected = p.status === 'detected';
                  const isPending = p.status === 'pending';
                  const isExpired = p.status === 'expired';

                  return (
                    <tr key={p.id} className="hover:bg-paper/50">
                      <td className="py-3 px-3 whitespace-nowrap">
                        {new Date(p.created_at).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-ink">
                        {p.order_id}
                      </td>
                      <td className="py-3 px-3 font-mono text-muted">
                        ${formatPaymentAmount(p.original_amount_usd || '2.00')}
                      </td>
                      <td className="py-3 px-3">
                        {p.coupon_code ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 font-mono font-bold text-[10px]">
                              {p.coupon_code}
                            </span>
                            <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                              -{formatPaymentAmount(p.discount_amount_usdt || '0.0000')} {p.currency || 'USDT'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-semibold text-ink font-mono">
                        {formatPaymentAmount(p.payment_amount_usdt)} {p.currency || 'USDT'}
                      </td>
                      <td className="py-3 px-3">
                        {p.network === 'Aptos' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-500/10 border border-teal-500/20 text-teal-700 dark:text-teal-300 font-medium text-[11px]">
                            Aptos
                          </span>
                        ) : p.network === 'TRON' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 font-medium text-[11px]">
                            TRON
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand/10 border border-brand/20 text-brand font-medium text-[11px]">
                            Polygon
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {isConfirmed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-bold text-[11px]">
                            <CheckCircle2 size={11} /> Confirmed
                          </span>
                        ) : isDetected ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-semibold text-[11px]">
                            <RefreshCw size={11} className="animate-spin" /> Detected
                          </span>
                        ) : isPending ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 font-semibold text-[11px]">
                            <Clock size={11} /> Pending
                          </span>
                        ) : isExpired ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-paper border border-border text-muted text-[11px]">
                            Expired
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-semibold text-[11px]">
                            {p.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {p.tx_id ? (
                          <a
                            href={
                              p.network === 'Aptos'
                                ? `https://explorer.aptoslabs.com/txn/${p.tx_id}?network=mainnet`
                                : `https://polygonscan.com/tx/${p.tx_id}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-brand hover:underline"
                          >
                            {p.tx_id.slice(0, 8)}... <ExternalLink size={10} />
                          </a>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Official Payment Receipts Section */}
      <div className="p-6 rounded-md bg-surface border border-border shadow-subtle space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-base font-bold text-ink flex items-center gap-2">
            <FileText size={18} className="text-brand" aria-hidden="true" /> Official Payment Receipts
          </h2>
          {!receiptsLoading && (
            <button
              type="button"
              onClick={fetchReceipts}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink transition-colors"
              aria-label="Refresh payment receipts"
            >
              <RefreshCw size={12} aria-hidden="true" /> Refresh
            </button>
          )}
        </div>

        {receiptsLoading ? (
          <div role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted py-3">
            <Loader2 size={14} className="animate-spin text-brand" aria-hidden="true" />
            <span>Loading official payment receipts...</span>
          </div>
        ) : receiptsError ? (
          <div
            role="alert"
            className="p-3 rounded-md bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle size={14} aria-hidden="true" />
              {receiptsError}
            </span>
            <button
              type="button"
              onClick={fetchReceipts}
              className="px-2.5 py-1 rounded border border-rose-500/30 hover:bg-rose-500/10 font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        ) : receipts.length === 0 ? (
          <p className="text-xs text-muted py-3">
            No official payment receipts issued yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Receipt Reference</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Amount</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-ink">
                {receipts.map((r) => {
                  const statusLabel = r.receipt_status.toUpperCase();
                  return (
                    <tr key={r.id} className="hover:bg-paper/50">
                      <td className="py-3 px-3 font-mono text-[11px] font-semibold text-ink whitespace-nowrap">
                        {r.receipt_number}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {new Date(r.issued_at).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold text-ink whitespace-nowrap">
                        {formatPaymentAmount(r.amount_exact)} {r.currency}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                            r.receipt_status === 'issued'
                              ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <AnimatedDownloadButton
                            compact
                            label="Download"
                            successLabel="Open"
                            ariaLabel={`Download PDF receipt ${r.receipt_number}`}
                            onDownload={() => {
                              const openedWindow = window.open(
                                `/api/account/receipts/${encodeURIComponent(r.id)}/download`,
                                '_blank',
                                'noopener,noreferrer'
                              );
                              if (!openedWindow) {
                                throw new Error('The receipt download was blocked by the browser.');
                              }
                            }}
                          />
                          <Link
                            href={`/verify-receipt?id=${encodeURIComponent(r.receipt_number)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink hover:underline"
                            aria-label={`Open public verification for receipt ${r.receipt_number}`}
                          >
                            Verify <ExternalLink size={11} aria-hidden="true" />
                          </Link>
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

      {/* Danger Zone: Personal Data & Account Deletion */}
      <div className="bg-surface border border-rose-500/20 rounded-md p-6 sm:p-8 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <Trash2 size={18} className="text-rose-500 shrink-0" />
              <span>Personal Data &amp; Account Deletion</span>
            </h2>
            <p className="text-xs text-muted max-w-xl">
              Permanently delete your user profile, active credentials, and personal information in accordance with GDPR and CCPA. Statutory accounting records are anonymized (retention schedule: UNCONFIRMED); on-chain blockchain records remain immutable.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="px-4 py-2 rounded-md border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500 shrink-0"
          >
            Delete Account
          </button>
        </div>
      </div>

      {/* Interactive USDT Payment Modal */}
      {activeOrder && (
        <BybitPaymentModal
          order={activeOrder}
          onClose={() => setActiveOrder(null)}
          onConfirmed={handleOrderConfirmed}
          onNewOrder={(code, net, plan) => handleStartCheckout(code, net, plan || activeOrder.plan)}
        />
      )}

      {/* Account & Data Deletion Modal */}
      <DeleteAccountModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        userEmail={user.email}
      />
    </div>
  );
}
