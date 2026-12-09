'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  CreditCard,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  X,
} from 'lucide-react';
import { formatPaymentAmount } from '@/lib/payments/format';
import { AnimatedDownloadButton } from '@/components/ui/AnimatedDownloadButton';

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [networkFilter, setNetworkFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Review Modal State
  const [reviewOrder, setReviewOrder] = useState<any | null>(null);
  const [reviewAction, setReviewAction] = useState<'approve' | 'reject'>('approve');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewTxId, setReviewTxId] = useState('');
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: '20',
      });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (networkFilter !== 'all') params.set('network', networkFilter);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      const res = await fetch('/api/admin/payments?' + params.toString());
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Unable to load payment records. Please retry.');
      setPayments(data.payments || []);
      setTotalPages(data.pagination?.totalPages || 1);
      setTotalCount(data.pagination?.total || 0);
    } catch (error: any) {
      setListError(error?.message || 'Unable to load payment records. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, networkFilter, startDate, endDate]);

  const handleExportCsv = async () => {
    setExportError(null);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (networkFilter !== 'all') params.set('network', networkFilter);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    try {
      const res = await fetch('/api/admin/payments/export?' + params.toString());
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Unable to export payment records. Please retry.');
      }
      const blob = await res.blob();
      if (!blob.size || !(res.headers.get('content-type') || '').toLowerCase().includes('text/csv')) {
        throw new Error('The payment export did not return a valid CSV file.');
      }
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'docunexa-payments-' + new Date().toISOString().slice(0, 10) + '.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error: any) {
      setExportError(error?.message || 'Unable to export payment records.');
      throw error;
    }
  };

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const handleOpenReview = (order: any) => {
    setReviewOrder(order);
    setReviewAction('approve');
    setReviewReason('');
    setReviewTxId(order.txId || '');
    setReviewConfirmed(false);
    setReviewError(null);
    setReviewSuccess(null);
  };

  const handleExecuteReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrder || !reviewConfirmed || reviewReason.trim().length < 5) return;

    setReviewLoading(true);
    setReviewError(null);
    try {
      const res = await fetch(`/api/admin/payments/${reviewOrder.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: reviewAction,
          reason: reviewReason.trim(),
          txId: reviewTxId.trim(),
          confirm: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to review payment');

      setReviewSuccess(data.message || 'Payment review successfully submitted.');
      setTimeout(() => {
        setReviewOrder(null);
        fetchPayments();
      }, 1200);
    } catch (err: any) {
      setReviewError(err.message || 'Error processing review');
    } finally {
      setReviewLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
            Payment Orders
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Real-time direct Bybit USDT Polygon orders, blockchain confirmations, and review cases.
          </p>
        </div>
        <div className="text-xs text-muted">
          Total orders: <strong className="text-ink">{totalCount}</strong>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by order ID or Polygon transaction hash..."
            className="w-full pl-9 pr-4 py-2 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              title="Filter from date"
              className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
            />
            <span>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              title="Filter to date"
              className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter size={14} className="text-muted" />
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
            >
              <option value="all">All Statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending">Pending</option>
              <option value="detected">Detected</option>
              <option value="late_payment">Late Payment</option>
              <option value="amount_mismatch">Amount Mismatch</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              value={networkFilter}
              onChange={(e) => {
                setNetworkFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
            >
              <option value="all">All Networks</option>
              <option value="Polygon">Polygon (PoS)</option>
              <option value="Aptos">Aptos (Mainnet)</option>
            </select>
          </div>

          <AnimatedDownloadButton
            compact
            label="Export CSV"
            successLabel="Started"
            ariaLabel="Download filtered payment report as CSV"
            onDownload={handleExportCsv}
            disabled={loading}
          />
        </div>
      </div>

      {exportError && (
        <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">{exportError}</p>
      )}

      {/* Payments Table */}
      <div className="rounded-md bg-surface border border-border overflow-hidden shadow-xs">
        {listError ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <p className="text-xs text-rose-600 dark:text-rose-400">{listError}</p>
            <button type="button" onClick={() => fetchPayments()} className="px-3 py-1.5 rounded-md border border-border text-xs font-semibold text-ink hover:bg-paper">
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="p-12 text-center space-y-2">
            <Loader2 className="animate-spin text-brand mx-auto" size={24} />
            <p className="text-xs text-muted">Loading payment orders...</p>
          </div>
        ) : payments.length === 0 ? (
          <div className="p-12 text-center text-muted text-xs">
            No payment orders found matching criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="border-b border-border bg-paper text-muted font-semibold">
                <tr>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Order ID</th>
                  <th className="py-3 px-3">User Email</th>
                  <th className="py-3 px-3">Original</th>
                  <th className="py-3 px-3">Coupon</th>
                  <th className="py-3 px-3">Required USDT</th>
                  <th className="py-3 px-3">Received USDT</th>
                  <th className="py-3 px-3">Network</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Tx Hash</th>
                  <th className="py-3 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-ink">
                {payments.map((p) => {
                  const isConfirmed = p.status === 'confirmed';
                  const isPending = p.status === 'pending';
                  const isDetected = p.status === 'detected';
                  const isLate = p.status === 'late_payment';
                  const isMismatch = p.status === 'amount_mismatch';
                  const isExpired = p.status === 'expired';

                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-surface/40">
                      <td className="py-3 px-3 text-muted">
                        {new Date(p.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-ink">
                        {p.orderId}
                      </td>
                      <td className="py-3 px-3 text-ink">
                        {p.userEmail}
                      </td>
                      <td className="py-3 px-3 font-mono text-muted">
                        ${formatPaymentAmount(p.originalAmountUsd || 2.00)}
                      </td>
                      <td className="py-3 px-3">
                        {p.couponCode ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex px-1.5 py-0.5 rounded bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 font-mono font-bold text-[10px]">
                              {p.couponCode}
                            </span>
                            <span className="block text-[10px] text-emerald-600 font-mono">
                              -{formatPaymentAmount(p.discountAmountUsdt || 0)} USDT
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono font-black text-brand">
                        {formatPaymentAmount(p.paymentAmountUsdt)}
                      </td>
                      <td className="py-3 px-3 font-mono">
                        {p.receivedAmount ? (
                          <span className={isMismatch ? 'text-rose-600 font-bold' : 'text-emerald-600'}>
                            {formatPaymentAmount(p.receivedAmount)}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {p.network === 'Aptos' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold text-[10px]">
                            Aptos
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand/10 border border-brand/20 text-brand font-semibold text-[10px]">
                            Polygon
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {isConfirmed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
                            <CheckCircle2 size={10} /> Confirmed
                          </span>
                        ) : isDetected ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-semibold text-[10px]">
                            <RefreshCw size={10} className="animate-spin" /> Detected
                          </span>
                        ) : isPending ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 font-semibold text-[10px]">
                            <Clock size={10} /> Pending
                          </span>
                        ) : isLate ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/80 text-orange-700 dark:text-orange-300 font-bold text-[10px]">
                            <AlertTriangle size={10} /> Late Payment
                          </span>
                        ) : isMismatch ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-bold text-[10px]">
                            <AlertTriangle size={10} /> Mismatch
                          </span>
                        ) : isExpired ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-paper text-muted font-semibold text-[10px]">
                            Expired
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-paper text-muted text-[10px]">
                            {p.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {p.txId ? (
                          <a
                            href={
                              p.network === 'Aptos'
                                ? `https://explorer.aptoslabs.com/txn/${p.txId}?network=mainnet`
                                : `https://polygonscan.com/tx/${p.txId}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-brand hover:underline"
                            title={p.txId}
                          >
                            {p.txId.slice(0, 8)}... <ExternalLink size={10} />
                          </a>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        {(isLate || isMismatch || isPending) && (
                          <button
                            onClick={() => handleOpenReview(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-brand bg-brand/10 border border-brand/20 text-[11px] font-semibold hover:bg-brand/10 transition-colors cursor-pointer"
                          >
                            Review
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between p-3 border-t border-border text-xs">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border disabled:opacity-50 transition-colors"
            >
              <ChevronLeft size={13} /> Previous
            </button>
            <span className="text-muted">
              Page {page} of {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border disabled:opacity-50 transition-colors"
            >
              Next <ChevronRight size={13} />
            </button>
          </div>
        )}
      </div>

      {/* Manual Payment Review Modal */}
      {reviewOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40  animate-fade-in">
          <div className="relative w-full max-w-lg bg-surface border border-border rounded-md p-6 shadow-subtle space-y-4">
            <button
              onClick={() => setReviewOrder(null)}
              className="absolute top-4 right-4 p-1.5 text-muted hover:text-ink rounded-full"
            >
              <X size={16} />
            </button>

            <div className="flex items-center gap-2">
              <div className="p-2 rounded-md bg-brand/10 text-brand">
                <CreditCard size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink">
                  Payment Order Investigation
                </h3>
                <p className="text-xs text-muted">
                  Order <span className="font-mono font-bold">{reviewOrder.orderId}</span> ({reviewOrder.status})
                </p>
              </div>
            </div>

            {/* Diagnostic Snapshot */}
            <div className="p-3 rounded-md bg-paper border border-border dark:border-slate-700/60 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted">Network:</span>
                <span className="font-semibold text-ink">{reviewOrder.network || 'Polygon'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Expected USDT:</span>
                <span className="font-mono font-bold text-ink">{formatPaymentAmount(reviewOrder.paymentAmountUsdt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Received USDT:</span>
                <span className="font-mono font-bold text-brand">{reviewOrder.receivedAmount ? formatPaymentAmount(reviewOrder.receivedAmount) : 'Not detected'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Target Address:</span>
                <span className="font-mono text-[11px] text-muted truncate max-w-[260px]">
                  {reviewOrder.destinationAddress}
                </span>
              </div>
              {reviewOrder.failureReason && (
                <div className="pt-1 text-[11px] text-rose-500 font-medium">
                  Reported issue: {reviewOrder.failureReason}
                </div>
              )}
            </div>

            <form onSubmit={handleExecuteReview} className="space-y-4 pt-1 text-xs">
              <div className="space-y-1.5">
                <label className="block font-semibold text-ink">
                  Decision Action
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewAction('approve')}
                    className={`py-2 px-3 rounded-md font-bold border text-center transition-colors cursor-pointer ${
                      reviewAction === 'approve'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : 'border-border text-slate-600 hover:bg-paper'
                    }`}
                  >
                    Approve & Upgrade
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewAction('reject')}
                    className={`py-2 px-3 rounded-md font-bold border text-center transition-colors cursor-pointer ${
                      reviewAction === 'reject'
                        ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-700 dark:text-rose-300'
                        : 'border-border text-slate-600 hover:bg-paper'
                    }`}
                  >
                    Reject Order
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-ink">
                  {reviewOrder.network || 'Polygon'} Tx Hash / Verification Evidence
                </label>
                <input
                  type="text"
                  value={reviewTxId}
                  onChange={(e) => setReviewTxId(e.target.value)}
                  placeholder="0x..."
                  className="w-full px-3 py-2 rounded-md bg-paper border border-border font-mono text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-ink">
                  Documented Reason (Required)
                </label>
                <textarea
                  rows={3}
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder="Explain why this decision is being made for the permanent audit log..."
                  className="w-full px-3 py-2 rounded-md bg-paper border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  required
                />
              </div>

              <div className="flex items-start gap-2 pt-1">
                <input
                  type="checkbox"
                  id="confirmReview"
                  checked={reviewConfirmed}
                  onChange={(e) => setReviewConfirmed(e.target.checked)}
                  className="mt-0.5 rounded text-brand focus:ring-brand"
                />
                <label
                  htmlFor="confirmReview"
                  className="text-muted text-[11px] leading-tight cursor-pointer"
                >
                  I confirm that I have verified the blockchain transfer details and authorize this decision.
                </label>
              </div>

              {reviewError && (
                <div className="p-2.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs">
                  {reviewError}
                </div>
              )}

              {reviewSuccess && (
                <div className="p-2.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                  ✓ {reviewSuccess}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewOrder(null)}
                  className="px-3.5 py-2 rounded-md text-muted hover:bg-slate-100 dark:hover:bg-surface transition-colors font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewLoading || !reviewConfirmed || reviewReason.trim().length < 5}
                  className={`px-4 py-2 rounded-md text-white font-bold transition-all disabled:opacity-50 cursor-pointer flex items-center gap-1.5 ${
                    reviewAction === 'approve'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {reviewLoading ? <Loader2 size={13} className="animate-spin" /> : null}
                  Submit Decision
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
