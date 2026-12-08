import { NextRequest, NextResponse } from 'next/server';
import { getCurrentProfile, createAdminSupabaseClient } from '@/lib/supabase/server';
import { fetchBybitDeposits, matchDepositToOrder, fetchBybitInternalDeposits, matchInternalDepositToOrder, verifyBybitApiKeyIdentity, formatPaymentAmount } from '@/lib/payments/bybit';
import { fetchAptosUsdtDeposits, matchAptosDepositToOrder } from '@/lib/payments/aptos';
import { fetchTronTrc20Deposits, matchTronDepositToOrder } from '@/lib/payments/tron';
import { fetchPolygonUsdcTransfers, matchPolygonUsdcTransferToOrder } from '@/lib/payments/polygonUsdc';
import {
  fetchPolygonUsdtTransfers,
  matchPolygonUsdtTransferToOrder,
  recordProvisionalPaymentObservation,
  confirmPolygonUsdtPaymentAtomic,
  reconcilePaymentDiscrepancy,
  DEFAULT_MIN_POLYGON_CONFIRMATIONS,
  PaymentConfirmationInput,
} from '@/lib/payments/observation';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { fulfillPaymentOrder } from '@/lib/payments/subscriptionFulfillment';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { triggerReceiptIssuanceForConfirmedOrder } from '@/lib/receipts/serverIntegration';

export const dynamic = 'force-dynamic';

type PaymentOrderCheckRecord = {
  order_id: string;
  user_id: string;
  status: string;
  tx_id?: string | null;
  bybit_deposit_id?: string | null;
  detected_at?: string | null;
  confirmed_at?: string | null;
  block_hash?: string | null;
  confirmations?: number | null;
  received_amount?: number | string | null;
  failure_reason?: string | null;
};

/**
 * Matches SQL payment_order_has_evidence() semantics so polling endpoints and
 * create_payment_order_atomic() agree on which orders must stay protected from auto-expiry.
 */
function hasRecordedPaymentEvidence(order: PaymentOrderCheckRecord): boolean {
  if (order.status === 'detected' || order.status === 'confirmed') return true;
  if (order.detected_at || order.confirmed_at) return true;
  if (order.tx_id && String(order.tx_id).trim().length > 0) return true;
  if (order.bybit_deposit_id && String(order.bybit_deposit_id).trim().length > 0) return true;
  if (order.block_hash && String(order.block_hash).trim().length > 0) return true;
  if (order.confirmations !== null && order.confirmations !== undefined) return true;
  if (order.received_amount !== null && order.received_amount !== undefined && Number(order.received_amount) > 0) {
    return true;
  }
  return false;
}

type PaymentProviderFailure = {
  code: string;
  provider: string;
  requestId: string;
  userId: string;
  severity?: 'warning' | 'error' | 'critical';
};

async function recordPaymentProviderFailure(input: PaymentProviderFailure): Promise<void> {
  await recordSystemError({
    source: 'api',
    severity: input.severity || 'error',
    code: input.code,
    message: 'A payment verification provider was unavailable while checking a payment order.',
    route: '/api/payments/bybit/check',
    requestId: input.requestId,
    userId: input.userId,
    details: { provider: input.provider },
  });
}

type PaymentOrderUpdateResult = 'updated' | 'conflict' | 'error';

/**
 * A payment state is never reported to the customer until the owner-scoped
 * order row update has been confirmed by PostgreSQL. A zero-row update is
 * treated as a concurrent state change, not as a successful transition.
 */
async function persistPaymentOrderState(
  admin: any,
  orderId: string,
  values: Record<string, unknown>,
  options: {
    requestId: string;
    userId: string;
    expectedStatus: string;
    allowedStatuses?: string[];
  },
): Promise<PaymentOrderUpdateResult> {
  let query = admin
    .from('payment_orders')
    .update(values)
    .eq('order_id', orderId)
    .eq('user_id', options.userId)
    .eq('status', options.expectedStatus);

  if (options.allowedStatuses?.length) {
    query = query.in('status', options.allowedStatuses);
  }

  const { data, error } = await query
    .select('order_id')
    .maybeSingle();

  if (error) {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'PAYMENT_ORDER_STATE_UPDATE_FAILED',
      message: 'A payment verification state transition could not be persisted.',
      route: '/api/payments/bybit/check',
      requestId: options.requestId,
      userId: options.userId,
      details: { databaseCode: error.code || 'PAYMENT_STATE_UPDATE_FAILED' },
    });
    return 'error';
  }

  return data?.order_id ? 'updated' : 'conflict';
}

function paymentStateUpdateFailure(result: PaymentOrderUpdateResult, requestId: string): NextResponse {
  return secureJsonResponse(
    {
      error: result === 'error'
        ? 'Payment status could not be saved. Please try again shortly.'
        : 'Payment order status changed while verification was in progress. Refresh the order status.',
      code: result === 'error' ? 'PAYMENT_STATE_PERSISTENCE_FAILED' : 'PAYMENT_STATE_CONFLICT',
      requestId,
    },
    { status: result === 'error' ? 503 : 409 },
    requestId,
  );
}

interface OrderConfirmationResult {
  success: boolean;
  error?: string;
  code?: string;
  alreadyConfirmed?: boolean;
  plan?: string;
  subscriptionExpiresAt?: string | null;
  routedToManualReview?: boolean;
}

/**
 * Atomically confirms a payment order, marks coupon redemption, and grants the corresponding
 * subscription entitlement via a single PostgreSQL stored procedure transaction.
 *
 * Invariant: All mutations (order confirmation, coupon redemption, profile entitlement) occur
 * inside public.confirm_payment_order(). If the RPC fails or rolls back, no partial changes
 * survive and execution strictly fails closed without non-atomic JS fallbacks.
 */
async function executeOrderConfirmation({
  admin,
  profile,
  order,
  depId,
  txHash,
  receivedAmount,
  confirmations = 1,
  blockHash = null,
  nowIso,
  onChainUsdtEvidence,
}: {
  admin: ReturnType<typeof createAdminSupabaseClient>;
  profile: { id: string; plan?: string };
  order: any;
  depId: string;
  txHash: string;
  receivedAmount: string | number;
  confirmations?: number | null;
  blockHash?: string | null;
  nowIso: string;
  onChainUsdtEvidence?: PaymentConfirmationInput;
}): Promise<OrderConfirmationResult> {
  // 1. Authoritative on-chain Polygon USDT atomic confirmation (Section 11.1)
  if (onChainUsdtEvidence) {
    try {
      const res = await confirmPolygonUsdtPaymentAtomic(admin, onChainUsdtEvidence);
      if (!res.success) {
        return {
          success: false,
          error: res.error || 'Polygon USDT atomic confirmation rejected.',
          code: res.code || 'CONFIRMATION_REJECTED',
          routedToManualReview: Boolean(res.routedToManualReview),
        };
      }
      return {
        success: true,
        alreadyConfirmed: Boolean(res.alreadyConfirmed),
        plan: res.plan || order.plan_id || order.product || 'ad_free',
        subscriptionExpiresAt: res.subscriptionExpiresAt,
      };
    } catch (err: any) {
      console.error('[executeOrderConfirmation] confirmPolygonUsdtPaymentAtomic exception:', err);
      return {
        success: false,
        error: err.message || 'Unexpected exception during atomic confirmation.',
        code: 'CONFIRMATION_EXCEPTION',
      };
    }
  }

  // 2. Canonical / provider-verified confirmation procedure (confirm_payment_order RPC)
  const numericAmount =
    typeof receivedAmount === 'string' ? parseFloat(receivedAmount) : receivedAmount;

  try {
    const { data: rpcRes, error: rpcErr } = await admin.rpc('confirm_payment_order', {
      p_order_id: order.order_id,
      p_bybit_deposit_id: depId,
      p_tx_id: txHash,
      p_block_hash: blockHash,
      p_confirmations: confirmations,
      p_received_amount: numericAmount,
    });

    if (rpcErr) {
      console.error('[executeOrderConfirmation] confirm_payment_order RPC error:', rpcErr);
      return {
        success: false,
        error: rpcErr.message || 'Payment confirmation failed in database transaction.',
        code: rpcErr.code || 'RPC_TRANSACTION_ERROR',
      };
    }

    if (!rpcRes) {
      return {
        success: false,
        error: 'Empty response from confirmation procedure.',
        code: 'RPC_EMPTY_RESPONSE',
      };
    }

    const res = rpcRes as any;
    if (res.success) {
      await triggerReceiptIssuanceForConfirmedOrder(admin, order.order_id);
      return {
        success: true,
        alreadyConfirmed: !!res.already_confirmed,
        plan: res.plan || order.plan_id || order.product || 'ad_free',
        subscriptionExpiresAt: res.subscription_expires_at,
      };
    }

    return {
      success: false,
      error: res.error || 'Payment confirmation rejected by database constraint.',
      code: res.code || 'CONFIRMATION_REJECTED',
      routedToManualReview: Boolean(res.routed_to_manual_review),
    };
  } catch (err: any) {
    console.error('[executeOrderConfirmation] RPC call exception:', err);
    return {
      success: false,
      error: err.message || 'Unexpected exception during payment confirmation.',
      code: 'CONFIRMATION_EXCEPTION',
    };
  }
}

function handleConfirmationFailure(
  confirmation: OrderConfirmationResult,
  order: any,
  txHash: string,
  network: string,
  currency: string
): NextResponse {
  if (confirmation.routedToManualReview) {
    return NextResponse.json({
      status: 'detected',
      isAdFree: false,
      orderId: order.order_id,
      txId: txHash,
      network,
      currency,
      message: 'Payment detected! Coupon capacity was exhausted, so your order has been preserved and routed to administrator review.',
      code: confirmation.code,
    });
  }
  return NextResponse.json(
    { error: confirmation.error || 'Payment confirmation failed.', code: confirmation.code },
    { status: 409 }
  );
}

async function respondForElapsedWindow({
  admin,
  order,
  network,
  currency,
  nowIso,
  failureReason,
  expiredMessage,
}: {
  admin: ReturnType<typeof createAdminSupabaseClient>;
  order: PaymentOrderCheckRecord;
  network?: string;
  currency?: string;
  nowIso: string;
  failureReason: string;
  expiredMessage: string;
}): Promise<NextResponse> {
  const networkField = network ? { network } : {};
  const currencyField = currency ? { currency } : {};

  if (order.status === 'detected') {
    return NextResponse.json({
      status: 'detected',
      isAdFree: false,
      orderId: order.order_id,
      ...(order.tx_id ? { txId: order.tx_id } : {}),
      ...networkField,
      ...currencyField,
      message: 'Payment detected and awaiting confirmation. Your order will not be expired automatically.',
    });
  }

  if (order.status === 'late_payment' || order.status === 'amount_mismatch') {
    return NextResponse.json({
      status: order.status,
      isAdFree: false,
      orderId: order.order_id,
      ...(order.tx_id ? { txId: order.tx_id } : {}),
      ...networkField,
      ...currencyField,
      message:
        order.failure_reason ||
        (order.status === 'late_payment'
          ? 'Payment was received after the 20-minute order window expired. Please contact support.'
          : 'A transfer with an incorrect amount was detected. Please contact support.'),
    });
  }

  if (order.status === 'pending' && hasRecordedPaymentEvidence(order)) {
    return NextResponse.json({
      status: 'pending',
      pendingReview: true,
      isAdFree: false,
      orderId: order.order_id,
      ...(order.tx_id ? { txId: order.tx_id } : {}),
      ...networkField,
      ...currencyField,
      message: order.failure_reason || 'Payment evidence is recorded and awaiting verification.',
    });
  }

  if (order.status === 'pending') {
    const { data: expiredRows, error: expirationError } = await admin
      .from('payment_orders')
      .update({
        status: 'expired',
        failure_reason: order.failure_reason || failureReason,
        updated_at: nowIso,
      })
      .eq('order_id', order.order_id)
      .eq('user_id', order.user_id)
      .eq('status', 'pending')
      .lte('expires_at', nowIso)
      .is('detected_at', null)
      .is('confirmed_at', null)
      .is('tx_id', null)
      .is('bybit_deposit_id', null)
      .is('block_hash', null)
      .is('confirmations', null)
      .select('status');

    if (expirationError) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_ORDER_EXPIRY_UPDATE_FAILED',
        message: 'An expired payment order could not be updated.',
        route: '/api/payments/bybit/check',
        userId: order.user_id || null,
        details: { databaseCode: expirationError.code || 'PAYMENT_EXPIRY_UPDATE_FAILED' },
      });
      return NextResponse.json(
        { error: 'Payment status could not be refreshed. Please try again shortly.' },
        { status: 503 },
      );
    }

    const updatedCount = Array.isArray(expiredRows) ? expiredRows.length : 0;
    if (updatedCount === 0) {
      const { data: freshOrder, error: freshOrderError } = await admin
        .from('payment_orders')
        .select(
          'order_id, user_id, status, tx_id, bybit_deposit_id, detected_at, confirmed_at, block_hash, confirmations, received_amount, failure_reason'
        )
        .eq('order_id', order.order_id)
        .eq('user_id', order.user_id)
        .maybeSingle();

      if (freshOrderError) {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_ORDER_REFRESH_AFTER_EXPIRY_FAILED',
          message: 'The payment order could not be refreshed after a conditional expiry update.',
          route: '/api/payments/bybit/check',
          userId: order.user_id || null,
          details: { databaseCode: freshOrderError.code || 'PAYMENT_ORDER_REFRESH_FAILED' },
        });
        return NextResponse.json(
          { error: 'Payment verification is temporarily unavailable. Please refresh shortly.' },
          { status: 503 },
        );
      }

      if (freshOrder) {
        if (freshOrder.status === 'confirmed') {
          return NextResponse.json({
            status: 'confirmed',
            isAdFree: true,
            orderId: freshOrder.order_id,
            txId: freshOrder.tx_id,
            confirmedAt: freshOrder.confirmed_at,
            ...networkField,
            ...currencyField,
          });
        }
        if (
          freshOrder.status === 'detected' ||
          freshOrder.status === 'late_payment' ||
          freshOrder.status === 'amount_mismatch' ||
          freshOrder.status === 'cancelled' ||
          (freshOrder.status === 'pending' && hasRecordedPaymentEvidence(freshOrder))
        ) {
          if (freshOrder.status === 'cancelled') {
            return NextResponse.json({
              status: 'cancelled',
              isAdFree: false,
              orderId: freshOrder.order_id,
              message: 'Order was cancelled.',
            });
          }
          return respondForElapsedWindow({
            admin,
            order: freshOrder,
            network,
            currency,
            nowIso,
            failureReason,
            expiredMessage,
          });
        }
      }
    }
  }

  return NextResponse.json({
    status: 'expired',
    isAdFree: false,
    orderId: order.order_id,
    ...networkField,
    ...currencyField,
    message: expiredMessage,
  });
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    const profile = await getCurrentProfile();
    if (!profile) {
      return secureJsonResponse({ error: 'Unauthorized' }, { status: 401 }, requestId);
    }

    const searchParams = req.nextUrl.searchParams;
    const orderId = searchParams.get('orderId') || searchParams.get('order_id');
    const customerTxId = searchParams.get('txId') || searchParams.get('tx_id') || searchParams.get('txid');
    const senderUid = searchParams.get('senderUid') || searchParams.get('sender_uid');

    if (!orderId) {
      return NextResponse.json({ error: 'Missing orderId parameter' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { data: order, error } = await admin
      .from('payment_orders')
      .select('*')
      .eq('order_id', orderId)
      .eq('user_id', profile.id)
      .single();

    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_ORDER_LOOKUP_FAILED',
        message: 'The authenticated owner-scoped payment order lookup failed.',
        route: '/api/payments/bybit/check',
        requestId,
        userId: profile.id,
        details: { databaseCode: error.code || 'PAYMENT_ORDER_LOOKUP_FAILED' },
      });
      return secureJsonResponse(
        { error: 'Payment verification is temporarily unavailable. Please try again shortly.' },
        { status: 503 },
        requestId,
      );
    }
    if (!order) {
      return secureJsonResponse({ error: 'Payment order not found' }, { status: 404 }, requestId);
    }

    // Security: Enforce strict ownership check
    if (order.user_id !== profile.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Idempotency: If already confirmed, return status immediately
    if (order.status === 'confirmed') {
      return NextResponse.json({
        status: 'confirmed',
        isAdFree: true,
        orderId: order.order_id,
        txId: order.tx_id,
        confirmedAt: order.confirmed_at,
        amount: formatPaymentAmount(order.payment_amount_usdt),
        currency: order.currency,
        network: order.network,
      });
    }

    // If order was cancelled
    if (order.status === 'cancelled') {
      return NextResponse.json({
        status: 'cancelled',
        message: 'Order was cancelled.',
      });
    }

    const nowMs = Date.now();
    const orderCreatedMs = new Date(order.created_at).getTime();
    const orderExpiresMs = new Date(order.expires_at).getTime();
    const isPastExpiration = nowMs >= orderExpiresMs;

    // Fetch consumed deposit IDs and transaction hashes from other orders to prevent double-spending / replay
    let consumedQuery = admin
      .from('payment_orders')
      .select('bybit_deposit_id, tx_id')
      .neq('order_id', order.order_id);
    if (typeof (consumedQuery as any).or === 'function') {
      consumedQuery = (consumedQuery as any).or('bybit_deposit_id.not.is.null,tx_id.not.is.null');
    }
    const { data: consumedRows, error: consumedRowsError } = await consumedQuery;
    if (consumedRowsError || !Array.isArray(consumedRows)) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_REPLAY_GUARD_READ_FAILED',
        message: 'The payment replay-protection lookup could not be completed.',
        route: '/api/payments/bybit/check',
        requestId,
        userId: profile.id,
        details: { databaseCode: consumedRowsError?.code || 'PAYMENT_REPLAY_LOOKUP_FAILED' },
      });
      return secureJsonResponse(
        { error: 'Payment verification is temporarily unavailable. Please try again shortly.' },
        { status: 503 },
        requestId,
      );
    }

    const consumedSet = new Set<string>();
    if (consumedRows) {
      for (const row of consumedRows) {
        if (row.bybit_deposit_id && typeof row.bybit_deposit_id === 'string' && row.bybit_deposit_id.trim().length > 0) {
          const cleanDepId = row.bybit_deposit_id.trim();
          consumedSet.add(cleanDepId);
          consumedSet.add(cleanDepId.toLowerCase());
        }
        if (row.tx_id && typeof row.tx_id === 'string' && row.tx_id.trim().length > 0) {
          const cleanTxId = row.tx_id.trim();
          consumedSet.add(cleanTxId);
          consumedSet.add(cleanTxId.toLowerCase());
        }
      }
    }

    const nowIso = new Date().toISOString();

    // Fail-closed guard: Reject verification for disabled or unsupported networks
    if (order.network !== 'Aptos' && order.network !== 'Polygon' && order.network !== 'TRON' && order.network !== 'Bybit_UID') {
      return NextResponse.json(
        {
          status: 'disabled',
          isAdFree: false,
          orderId: order.order_id,
          message: `Payment network "${order.network}" is not active for automated verification.`,
        },
        { status: 400 }
      );
    }

    // =========================================================================
    // BYBIT UID INTERNAL TRANSFER VERIFICATION PATH
    // =========================================================================
    if (order.network === 'Bybit_UID') {
      // 1. Verify receiving account identity and read-only status independently via Bybit API
      const keyIdentity = await verifyBybitApiKeyIdentity();
      if (!keyIdentity.valid || !keyIdentity.isUidMatched) {
        // If API key identity fails or doesn't match configured receiving UID, fallback to review/Option B
        if (customerTxId && customerTxId.trim().length > 0) {
          const paymentStateWrite1 = await persistPaymentOrderState(
            admin,
            order.order_id,
            {
              tx_id: customerTxId.trim(),
              failure_reason: 'Pending administrator review of Bybit internal transfer ID (API identity unverified)',
              updated_at: nowIso,
            },
            { requestId, userId: profile.id, expectedStatus: order.status },
          );
          if (paymentStateWrite1 !== 'updated') {
            return paymentStateUpdateFailure(paymentStateWrite1, requestId);
          }

          return NextResponse.json({
            status: order.status,
            isAdFree: false,
            orderId: order.order_id,
            txId: customerTxId.trim(),
            currency: 'USDT',
            network: 'Bybit_UID',
            destinationAddress: order.destination_address,
            pendingReview: true,
            message: 'Transaction ID submitted. Awaiting administrator verification against Bybit account history.',
          });
        }

        return NextResponse.json({
          status: order.status,
          isAdFree: false,
          orderId: order.order_id,
          currency: 'USDT',
          network: 'Bybit_UID',
          destinationAddress: order.destination_address,
          message: 'Waiting for Bybit internal transfer. If already sent, submit your Bybit Transaction ID (txID) below.',
          retryable: true,
        });
      }

      const depositsResult = await fetchBybitInternalDeposits({
        coin: 'USDT',
        startTime: Math.max(0, orderCreatedMs - 60000), // Allow 60s clock skew
        txID: customerTxId || undefined,
      });

      // If Bybit API credentials are not configured or request fails, keep the order
      // state unchanged and record the provider outage without storing raw response text.
      if (!depositsResult.success) {
        await recordPaymentProviderFailure({
          code: depositsResult.rateLimited
            ? 'PAYMENT_BYBIT_INTERNAL_RATE_LIMITED'
            : 'PAYMENT_BYBIT_INTERNAL_UNAVAILABLE',
          provider: 'BYBIT_INTERNAL_DEPOSITS',
          requestId,
          userId: profile.id,
          severity: depositsResult.rateLimited ? 'warning' : 'error',
        });
        if (depositsResult.rateLimited) {
          return NextResponse.json({
            status: order.status,
            isAdFree: false,
            orderId: order.order_id,
            currency: 'USDT',
            network: 'Bybit_UID',
            destinationAddress: order.destination_address,
            retryAfter: 10,
            rateLimited: true,
            message: 'Payment verification gateway busy. Retrying automatically in a few seconds...',
          });
        }

        // Option B: If customer submitted a transaction ID, record it for admin review
        if (customerTxId && customerTxId.trim().length > 0) {
          const paymentStateWrite2 = await persistPaymentOrderState(
            admin,
            order.order_id,
            {
              tx_id: customerTxId.trim(),
              failure_reason: 'Pending administrator review of Bybit internal transfer ID',
              updated_at: nowIso,
            },
            { requestId, userId: profile.id, expectedStatus: order.status },
          );
          if (paymentStateWrite2 !== 'updated') {
            return paymentStateUpdateFailure(paymentStateWrite2, requestId);
          }

          return NextResponse.json({
            status: order.status,
            isAdFree: false,
            orderId: order.order_id,
            txId: customerTxId.trim(),
            currency: 'USDT',
            network: 'Bybit_UID',
            destinationAddress: order.destination_address,
            pendingReview: true,
            message: 'Transaction ID submitted. Awaiting administrator verification against Bybit account history.',
          });
        }

        return NextResponse.json({
          status: order.status,
          isAdFree: false,
          orderId: order.order_id,
          currency: 'USDT',
          network: 'Bybit_UID',
          destinationAddress: order.destination_address,
          message: 'Waiting for Bybit internal transfer. If already sent, submit your Bybit Transaction ID (txID) below.',
          retryable: true,
        });
      }

      let eligibleInvoicesCount = 1;
      if (!customerTxId || customerTxId.trim().length === 0) {
        const { data: siblingOrders } = await admin
          .from('payment_orders')
          .select('order_id, created_at, expires_at')
          .eq('network', 'Bybit_UID')
          .eq('status', 'pending')
          .eq('payment_amount_usdt', order.payment_amount_usdt);

        if (siblingOrders && siblingOrders.length > 0) {
          const overlapping = siblingOrders.filter((o) => {
            const start = new Date(o.created_at).getTime();
            const end = new Date(o.expires_at).getTime();
            return start <= orderExpiresMs && end >= orderCreatedMs;
          });
          eligibleInvoicesCount = Math.max(1, overlapping.length);
        }
      }

      const match = matchInternalDepositToOrder(
        {
          payment_amount_usdt: order.payment_amount_usdt,
          destination_address: order.destination_address,
          created_at: order.created_at,
          expires_at: order.expires_at,
          sender_uid: senderUid,
        },
        depositsResult.rows,
        consumedSet,
        customerTxId,
        eligibleInvoicesCount
      );

      // 1. Confirmed Bybit UID Payment Match
      if (match.matched && match.status === 'confirmed' && match.deposit) {
        const dep = match.deposit;
        const depId = dep.txID || dep.id || `bybit_uid:${order.order_id}`;
        const txHash = dep.txID || depId;

        const confirmation = await executeOrderConfirmation({
          admin,
          profile,
          order,
          depId,
          txHash,
          receivedAmount: dep.amount,
          confirmations: 1,
          nowIso,
        });

        if (!confirmation.success) {
          return handleConfirmationFailure(confirmation, order, txHash, 'Bybit_UID', 'USDT');
        }

        return NextResponse.json({
          status: 'confirmed',
          isAdFree: true,
          orderId: order.order_id,
          txId: txHash,
          confirmedAt: nowIso,
          amount: formatPaymentAmount(order.payment_amount_usdt),
          originalPriceUsd: formatPaymentAmount(order.original_amount_usd || '2.00'),
          finalPriceUsdt: formatPaymentAmount(order.final_amount_usdt || order.payment_amount_usdt),
          discountAmountUsdt: formatPaymentAmount(order.discount_amount_usdt || '0.0000'),
          couponCode: order.coupon_code || null,
          currency: 'USDT',
          network: 'Bybit_UID',
          plan: confirmation.plan,
          subscriptionExpiresAt: confirmation.subscriptionExpiresAt,
          message: 'Internal transfer confirmed on Bybit! Plan status activated.',
        });
      }

      // 2. Detected / Processing on Bybit
      if (match.matched && match.status === 'detected' && match.deposit) {
        const paymentStateWrite3 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'detected',
            detected_at: order.detected_at || nowIso,
            tx_id: match.deposit.txID || order.tx_id || null,
            received_amount: match.deposit.amount,
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status, allowedStatuses: ['pending', 'expired'] },
        );
        if (paymentStateWrite3 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite3, requestId);
        }

        return NextResponse.json({
          status: 'detected',
          isAdFree: false,
          orderId: order.order_id,
          txId: match.deposit.txID,
          currency: 'USDT',
          network: 'Bybit_UID',
          message: 'Internal transfer detected on Bybit. Processing confirmation.',
        });
      }

      // 3. Late Payment
      if (match.matched && match.status === 'late_payment' && match.deposit) {
        const paymentStateWrite4 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'late_payment',
            tx_id: match.deposit.txID,
            received_amount: match.deposit.amount,
            failure_reason: 'Transfer arrived after order expiration window',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite4 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite4, requestId);
        }

        return NextResponse.json({
          status: 'late_payment',
          isAdFree: false,
          orderId: order.order_id,
          txId: match.deposit.txID,
          network: 'Bybit_UID',
          message: 'Transfer was received on Bybit after the order window expired. Please contact support.',
        });
      }

      // 4. Amount Mismatch
      if (match.status === 'amount_mismatch' && match.deposit) {
        const paymentStateWrite5 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'amount_mismatch',
            tx_id: match.deposit.txID,
            received_amount: match.deposit.amount,
            failure_reason: match.reason || 'Amount mismatch on Bybit internal transfer',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite5 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite5, requestId);
        }

        return NextResponse.json({
          status: 'amount_mismatch',
          isAdFree: false,
          orderId: order.order_id,
          network: 'Bybit_UID',
          message: match.reason || 'A transfer with an incorrect amount was detected on Bybit.',
        });
      }

      // 5. Ambiguous Payment / Pending Manual Review (multiple candidate deposits or missing sender UID/txID)
      if (match.status === 'ambiguous' || (match.status === 'pending' && match.ambiguous)) {
        const paymentStateWrite6 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            failure_reason: match.reason || 'Pending manual review: matching sender UID or verified txID required',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite6 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite6, requestId);
        }

        return NextResponse.json({
          status: 'pending',
          pendingReview: true,
          isAdFree: false,
          orderId: order.order_id,
          currency: 'USDT',
          network: 'Bybit_UID',
          destinationAddress: order.destination_address,
          message: match.reason || 'Payment detected on Bybit. Enter your Bybit Sender UID or submit your Transaction ID (txID) to complete verification.',
        });
      }

      // If customer submitted a txID but no matching row in Bybit API yet
      if (customerTxId && customerTxId.trim().length > 0) {
        return NextResponse.json({
          status: order.status,
          isAdFree: false,
          orderId: order.order_id,
          txId: customerTxId.trim(),
          currency: 'USDT',
          network: 'Bybit_UID',
          destinationAddress: order.destination_address,
          message: `Transaction ID "${customerTxId}" submitted. Awaiting verification or Bybit record settlement.`,
        });
      }

      // Expired check (never expires detected, confirmed, or evidenced orders)
      if (isPastExpiration) {
        return respondForElapsedWindow({
          admin,
          order,
          network: 'Bybit_UID',
          nowIso,
          failureReason: 'Validity period expired without Bybit transfer',
          expiredMessage: 'Payment window expired. Please generate a new order.',
        });
      }

      const remainingSeconds = Math.max(0, Math.floor((orderExpiresMs - nowMs) / 1000));
      return NextResponse.json({
        status: order.status,
        isAdFree: false,
        orderId: order.order_id,
        amount: formatPaymentAmount(order.payment_amount_usdt),
        currency: 'USDT',
        network: 'Bybit_UID',
        destinationAddress: order.destination_address,
        expiresInSeconds: remainingSeconds,
        message: 'Waiting for internal transfer on Bybit to recipient UID...',
      });
    }

    // =========================================================================
    // APTOS VERIFICATION PATH
    // =========================================================================
    if (order.network === 'Aptos') {
      const depositsResult = await fetchAptosUsdtDeposits({
        receivingAddress: order.destination_address,
        limit: 50,
      });

      if (!depositsResult.success) {
        await recordPaymentProviderFailure({
          code: 'PAYMENT_APTOS_INDEXER_UNAVAILABLE',
          provider: 'APTOS_INDEXER',
          requestId,
          userId: profile.id,
        });
        return secureJsonResponse(
          {
            status: order.status,
            isAdFree: false,
            orderId: order.order_id,
            error: 'Aptos payment verification is temporarily unavailable.',
            retryable: true,
          },
          { status: 503 },
          requestId,
        );
      }

      const match = await matchAptosDepositToOrder(order, depositsResult.activities, consumedSet);

      // 1. Confirmed Aptos Payment Match
      if (match.matched && match.status === 'confirmed' && match.activity) {
        const act = match.activity;
        const depId = match.depositId || `aptos:${act.transaction_version}`;
        const txHash = match.txHash || depId;
        const receivedAmount = (Number(act.amount) / 1000000).toFixed(6);

        const confirmation = await executeOrderConfirmation({
          admin,
          profile,
          order,
          depId,
          txHash,
          receivedAmount,
          confirmations: 1,
          nowIso,
        });

        if (!confirmation.success) {
          return handleConfirmationFailure(confirmation, order, txHash, 'Aptos', 'USDT');
        }

        return NextResponse.json({
          status: 'confirmed',
          isAdFree: true,
          orderId: order.order_id,
          txId: txHash,
          confirmedAt: nowIso,
          amount: formatPaymentAmount(order.payment_amount_usdt),
          originalPriceUsd: formatPaymentAmount(order.original_amount_usd || '2.00'),
          finalPriceUsdt: formatPaymentAmount(order.final_amount_usdt || order.payment_amount_usdt),
          discountAmountUsdt: formatPaymentAmount(order.discount_amount_usdt || '0.0000'),
          couponCode: order.coupon_code || null,
          currency: 'USDT',
          network: 'Aptos',
          plan: confirmation.plan,
          subscriptionExpiresAt: confirmation.subscriptionExpiresAt,
          message: 'Payment confirmed on Aptos mainnet! Ad-Free status activated.',
        });
      }

      // 2. Late Payment on Aptos
      if (match.matched && match.status === 'late_payment' && match.activity) {
        const act = match.activity;
        const txHash = match.txHash || `aptos:${act.transaction_version}`;
        const receivedAmount = (Number(act.amount) / 1000000).toFixed(6);

        const paymentStateWrite7 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'late_payment',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: 'Deposit arrived after 20-minute window expired on Aptos',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite7 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite7, requestId);
        }

        return NextResponse.json({
          status: 'late_payment',
          isAdFree: false,
          orderId: order.order_id,
          txId: txHash,
          network: 'Aptos',
          message: 'Payment was received on Aptos after the 20-minute order window expired. Please contact support.',
        });
      }

      // 3. Amount Mismatch on Aptos
      if (match.status === 'amount_mismatch' && match.activity) {
        const act = match.activity;
        const txHash = match.txHash || `aptos:${act.transaction_version}`;
        const receivedAmount = (Number(act.amount) / 1000000).toFixed(6);

        const paymentStateWrite8 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'amount_mismatch',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: match.reason || 'Amount mismatch on Aptos',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite8 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite8, requestId);
        }

        return NextResponse.json({
          status: 'amount_mismatch',
          isAdFree: false,
          orderId: order.order_id,
          network: 'Aptos',
          message: match.reason || 'An Aptos transfer with an incorrect amount was detected.',
        });
      }

      // 4. Expired Order (never expires detected, confirmed, or evidenced orders)
      if (isPastExpiration) {
        return respondForElapsedWindow({
          admin,
          order,
          network: 'Aptos',
          nowIso,
          failureReason: '20-minute validity period expired without Aptos payment',
          expiredMessage: 'Payment window expired. Please generate a new payment order.',
        });
      }

      // 5. Still Pending on Aptos
      const remainingSeconds = Math.max(0, Math.floor((orderExpiresMs - nowMs) / 1000));
      return NextResponse.json({
        status: order.status,
        isAdFree: false,
        orderId: order.order_id,
        amount: formatPaymentAmount(order.payment_amount_usdt),
        currency: order.currency,
        network: 'Aptos',
        destinationAddress: order.destination_address,
        expiresInSeconds: remainingSeconds,
        message: 'Waiting for transfer on Aptos mainnet...',
      });
    }

    // =========================================================================
    // TRON (TRC20) VERIFICATION PATH
    // =========================================================================
    if (order.network === 'TRON') {
      const tronResult = await fetchTronTrc20Deposits({
        receivingAddress: order.destination_address,
        limit: 50,
        minTimestamp: Math.max(0, orderCreatedMs - 60000),
      });

      if (!tronResult.success) {
        await recordPaymentProviderFailure({
          code: 'PAYMENT_TRON_INDEXER_UNAVAILABLE',
          provider: 'TRON_INDEXER',
          requestId,
          userId: profile.id,
        });
        return secureJsonResponse(
          {
            status: order.status,
            isAdFree: false,
            orderId: order.order_id,
            error: 'TRON payment verification is temporarily unavailable.',
            retryable: true,
          },
          { status: 503 },
          requestId,
        );
      }

      const match = await matchTronDepositToOrder(order, tronResult.transactions, consumedSet);

      if (match.matched && match.status === 'confirmed' && match.transaction) {
        const tx = match.transaction;
        const depId = match.depositId || `tron:${tx.transaction_id}`;
        const txHash = tx.transaction_id;
        const receivedAmount = (Number(tx.value) / 1000000).toFixed(6);

        const confirmation = await executeOrderConfirmation({
          admin,
          profile,
          order,
          depId,
          txHash,
          receivedAmount,
          confirmations: 1,
          nowIso,
        });

        if (!confirmation.success) {
          return handleConfirmationFailure(confirmation, order, txHash, 'TRON', 'USDT');
        }

        return NextResponse.json({
          status: 'confirmed',
          isAdFree: true,
          orderId: order.order_id,
          txId: txHash,
          confirmedAt: nowIso,
          amount: formatPaymentAmount(order.payment_amount_usdt),
          originalPriceUsd: formatPaymentAmount(order.original_amount_usd || '2.00'),
          finalPriceUsdt: formatPaymentAmount(order.final_amount_usdt || order.payment_amount_usdt),
          discountAmountUsdt: formatPaymentAmount(order.discount_amount_usdt || '0.0000'),
          couponCode: order.coupon_code || null,
          currency: 'USDT',
          network: 'TRON',
          plan: confirmation.plan,
          subscriptionExpiresAt: confirmation.subscriptionExpiresAt,
          message: 'Payment confirmed on TRON network! Ad-Free status activated.',
        });
      }

      if (match.status === 'late_payment' && match.transaction) {
        const tx = match.transaction;
        const txHash = tx.transaction_id;
        const receivedAmount = (Number(tx.value) / 1000000).toFixed(6);

        const paymentStateWrite9 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'late_payment',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: 'Deposit arrived after 20-minute window expired on TRON',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite9 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite9, requestId);
        }

        return NextResponse.json({
          status: 'late_payment',
          isAdFree: false,
          orderId: order.order_id,
          txId: txHash,
          network: 'TRON',
          message: 'Payment was received on TRON after the 20-minute order window expired. Please contact support.',
        });
      }

      if (match.status === 'amount_mismatch' && match.transaction) {
        const tx = match.transaction;
        const txHash = tx.transaction_id;
        const receivedAmount = (Number(tx.value) / 1000000).toFixed(6);

        const paymentStateWrite10 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'amount_mismatch',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: match.reason || 'Amount mismatch on TRON',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite10 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite10, requestId);
        }

        return NextResponse.json({
          status: 'amount_mismatch',
          isAdFree: false,
          orderId: order.order_id,
          network: 'TRON',
          message: match.reason || 'A TRON transfer with an incorrect amount was detected.',
        });
      }

      if (isPastExpiration) {
        return respondForElapsedWindow({
          admin,
          order,
          network: 'TRON',
          nowIso,
          failureReason: '20-minute validity period expired without TRON payment',
          expiredMessage: 'Payment window expired. Please generate a new payment order.',
        });
      }

      const remainingSeconds = Math.max(0, Math.floor((orderExpiresMs - nowMs) / 1000));
      return NextResponse.json({
        status: order.status,
        isAdFree: false,
        orderId: order.order_id,
        amount: formatPaymentAmount(order.payment_amount_usdt),
        currency: 'USDT',
        network: 'TRON',
        destinationAddress: order.destination_address,
        expiresInSeconds: remainingSeconds,
        message: 'Waiting for transfer on TRON network (TRC20)...',
      });
    }

    // =========================================================================
    // POLYGON POS NATIVE USDC VERIFICATION PATH
    // =========================================================================
    if (order.network === 'Polygon' && order.currency === 'USDC') {
      const usdcResult = await fetchPolygonUsdcTransfers({
        receivingAddress: order.destination_address,
        fromBlockOffset: 1200,
      });

      if (!usdcResult.success) {
        await recordPaymentProviderFailure({
          code: 'PAYMENT_POLYGON_USDC_RPC_UNAVAILABLE',
          provider: 'POLYGON_USDC_RPC',
          requestId,
          userId: profile.id,
        });
        return secureJsonResponse(
          {
            status: order.status,
            isAdFree: false,
            orderId: order.order_id,
            error: 'Polygon USDC payment verification is temporarily unavailable.',
            retryable: true,
          },
          { status: 503 },
          requestId,
        );
      }

      const match = await matchPolygonUsdcTransferToOrder(order, usdcResult.transfers, consumedSet);

      if (match.matched && match.status === 'confirmed' && match.transfer) {
        const transfer = match.transfer;
        const depId = match.depositId || `polygon_usdc:${transfer.txHash.toLowerCase()}`;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const confirmation = await executeOrderConfirmation({
          admin,
          profile,
          order,
          depId,
          txHash,
          receivedAmount,
          confirmations: transfer.confirmations || 32,
          nowIso,
        });

        if (!confirmation.success) {
          return handleConfirmationFailure(confirmation, order, txHash, 'Polygon', 'USDC');
        }

        return NextResponse.json({
          status: 'confirmed',
          isAdFree: true,
          orderId: order.order_id,
          txId: txHash,
          confirmedAt: nowIso,
          amount: formatPaymentAmount(order.payment_amount_usdt),
          originalPriceUsd: formatPaymentAmount(order.original_amount_usd || '2.00'),
          finalPriceUsdt: formatPaymentAmount(order.final_amount_usdt || order.payment_amount_usdt),
          discountAmountUsdt: formatPaymentAmount(order.discount_amount_usdt || '0.0000'),
          couponCode: order.coupon_code || null,
          currency: 'USDC',
          network: 'Polygon',
          plan: confirmation.plan,
          subscriptionExpiresAt: confirmation.subscriptionExpiresAt,
          message: 'Payment confirmed on Polygon PoS (Native USDC)! Ad-Free status activated.',
        });
      }

      // Detected on Polygon PoS (awaiting confirmation depth threshold)
      if (match.matched && match.status === 'detected' && match.transfer) {
        const transfer = match.transfer;
        const depId = match.depositId || `polygon_usdc:${transfer.txHash.toLowerCase()}`;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const paymentStateWrite11 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'detected',
            detected_at: order.detected_at || nowIso,
            tx_id: txHash,
            confirmations: transfer.confirmations || 1,
            received_amount: receivedAmount,
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status, allowedStatuses: ['pending', 'expired'] },
        );
        if (paymentStateWrite11 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite11, requestId);
        }

        return NextResponse.json({
          status: 'detected',
          isAdFree: false,
          orderId: order.order_id,
          txId: txHash,
          network: 'Polygon',
          currency: 'USDC',
          confirmations: (transfer.confirmations || 1).toString(),
          message: match.reason || 'USDC transfer detected on Polygon PoS; awaiting block confirmations.',
        });
      }

      // Late payment on Polygon USDC
      if (match.matched && match.status === 'late_payment' && match.transfer) {
        const transfer = match.transfer;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const paymentStateWrite12 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'late_payment',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: match.reason || 'Deposit arrived after 20-minute window expired on Polygon USDC',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite12 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite12, requestId);
        }

        return NextResponse.json({
          status: 'late_payment',
          isAdFree: false,
          orderId: order.order_id,
          txId: txHash,
          network: 'Polygon',
          currency: 'USDC',
          message: 'Payment was received on Polygon USDC after the 20-minute order window expired. Please contact support.',
        });
      }

      if (match.status === 'amount_mismatch' && match.transfer) {
        const transfer = match.transfer;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const paymentStateWrite13 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'amount_mismatch',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: match.reason || 'Amount mismatch on Polygon USDC',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite13 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite13, requestId);
        }

        return NextResponse.json({
          status: 'amount_mismatch',
          isAdFree: false,
          orderId: order.order_id,
          network: 'Polygon',
          currency: 'USDC',
          message: match.reason || 'A Polygon USDC transfer with an incorrect amount was detected.',
        });
      }

      if (isPastExpiration) {
        return respondForElapsedWindow({
          admin,
          order,
          network: 'Polygon',
          currency: 'USDC',
          nowIso,
          failureReason: '20-minute validity period expired without Polygon USDC payment',
          expiredMessage: 'Payment window expired. Please generate a new payment order.',
        });
      }

      const remainingSeconds = Math.max(0, Math.floor((orderExpiresMs - nowMs) / 1000));
      return NextResponse.json({
        status: order.status,
        isAdFree: false,
        orderId: order.order_id,
        amount: formatPaymentAmount(order.payment_amount_usdt),
        currency: 'USDC',
        network: 'Polygon',
        destinationAddress: order.destination_address,
        expiresInSeconds: remainingSeconds,
        message: 'Waiting for transfer on Polygon PoS (Native USDC)...',
      });
    }

    // =========================================================================
    // POLYGON USDT / ON-CHAIN & BYBIT VERIFICATION PATH
    // =========================================================================
    // 1. First attempt authoritative on-chain Polygon Bor RPC observation (USDT)
    const onChainUsdtResult = await fetchPolygonUsdtTransfers({
      receivingAddress: order.destination_address,
      fromBlockOffset: 1200,
    });

    if (!onChainUsdtResult.success) {
      await recordPaymentProviderFailure({
        code: 'PAYMENT_POLYGON_USDT_RPC_UNAVAILABLE',
        provider: 'POLYGON_USDT_RPC_FALLBACK_TO_BYBIT',
        requestId,
        userId: profile.id,
        severity: 'warning',
      });
    }

    if (onChainUsdtResult.success && onChainUsdtResult.transfers.some((transfer) => !transfer.blockTimestampMs)) {
      await recordSystemError({
        source: 'api',
        severity: 'warning',
        code: 'PAYMENT_POLYGON_USDT_BLOCK_TIMESTAMP_UNAVAILABLE',
        message: 'One or more Polygon USDT transfers could not be enriched with a verified block timestamp.',
        route: '/api/payments/bybit/check',
        requestId,
        userId: profile.id,
        details: { provider: 'POLYGON_USDT_BLOCK_LOOKUP' },
      });
    }

    if (onChainUsdtResult.success && onChainUsdtResult.transfers.length > 0) {
      const onChainMatch = await matchPolygonUsdtTransferToOrder(
        order,
        onChainUsdtResult.transfers,
        consumedSet
      );

      // 1.1 Confirmed on-chain Polygon USDT (>= 32 blocks)
      if (onChainMatch.matched && onChainMatch.status === 'confirmed' && onChainMatch.transfer) {
        const transfer = onChainMatch.transfer;
        const depId = onChainMatch.depositId || `polygon_usdt:${transfer.txHash.toLowerCase()}:${transfer.logIndex}`;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        // Persist immutable evidence before attempting the final atomic confirmation.
        const provisionalObservation = await recordProvisionalPaymentObservation(admin, {
          orderId: order.order_id,
          chainId: onChainUsdtResult.chainId,
          tokenContract: onChainUsdtResult.tokenContract,
          txHash,
          logIndex: transfer.logIndex,
          fromAddress: transfer.from,
          toAddress: transfer.to,
          amountAtomic: transfer.value,
          blockNumber: transfer.blockNumber,
          blockHash: transfer.blockHash,
          blockTimestamp: new Date(transfer.blockTimestampMs || Date.now()),
          confirmations: transfer.confirmations,
          observedBy: 'polygon_usdt_runtime_checker',
        });
        if (!provisionalObservation.success) {
          return secureJsonResponse(
            { error: 'Payment evidence could not be recorded. Please refresh shortly.' },
            { status: 503 },
            requestId,
          );
        }

        const confirmation = await executeOrderConfirmation({
          admin,
          profile,
          order,
          depId,
          txHash,
          receivedAmount,
          confirmations: transfer.confirmations,
          blockHash: transfer.blockHash,
          nowIso,
          onChainUsdtEvidence: {
            orderId: order.order_id,
            chainId: onChainUsdtResult.chainId,
            tokenContract: onChainUsdtResult.tokenContract,
            txHash,
            logIndex: transfer.logIndex,
            payerAddress: transfer.from,
            recipientAddress: transfer.to,
            amountAtomic: transfer.value,
            blockNumber: transfer.blockNumber,
            blockHash: transfer.blockHash,
            blockTimestamp: new Date(transfer.blockTimestampMs || Date.now()),
            confirmationDepth: transfer.confirmations,
            confirmedBy: 'polygon_usdt_runtime_checker',
          },
        });

        if (!confirmation.success) {
          return handleConfirmationFailure(confirmation, order, txHash, 'Polygon', 'USDT');
        }

        return NextResponse.json({
          status: 'confirmed',
          isAdFree: true,
          orderId: order.order_id,
          txId: txHash,
          confirmedAt: nowIso,
          amount: formatPaymentAmount(order.payment_amount_usdt),
          originalPriceUsd: formatPaymentAmount(order.original_amount_usd || '2.00'),
          finalPriceUsdt: formatPaymentAmount(order.final_amount_usdt || order.payment_amount_usdt),
          discountAmountUsdt: formatPaymentAmount(order.discount_amount_usdt || '0.0000'),
          couponCode: order.coupon_code || null,
          currency: 'USDT',
          network: 'Polygon',
          plan: confirmation.plan,
          subscriptionExpiresAt: confirmation.subscriptionExpiresAt,
          message: 'Payment confirmed on Polygon PoS (USDT)! Ad-Free status activated.',
        });
      }

      // 1.2 Detected on-chain (awaiting block confirmations)
      if (onChainMatch.matched && onChainMatch.status === 'detected' && onChainMatch.transfer) {
        const transfer = onChainMatch.transfer;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const provisionalObservation = await recordProvisionalPaymentObservation(admin, {
          orderId: order.order_id,
          chainId: onChainUsdtResult.chainId,
          tokenContract: onChainUsdtResult.tokenContract,
          txHash,
          logIndex: transfer.logIndex,
          fromAddress: transfer.from,
          toAddress: transfer.to,
          amountAtomic: transfer.value,
          blockNumber: transfer.blockNumber,
          blockHash: transfer.blockHash,
          blockTimestamp: new Date(transfer.blockTimestampMs || Date.now()),
          confirmations: transfer.confirmations,
          observedBy: 'polygon_usdt_runtime_checker',
        });
        if (!provisionalObservation.success) {
          return secureJsonResponse(
            { error: 'Payment evidence could not be recorded. Please refresh shortly.' },
            { status: 503 },
            requestId,
          );
        }

        const paymentStateWrite14 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'detected',
            detected_at: order.detected_at || nowIso,
            tx_id: txHash,
            confirmations: transfer.confirmations || 1,
            received_amount: receivedAmount,
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status, allowedStatuses: ['pending', 'expired'] },
        );
        if (paymentStateWrite14 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite14, requestId);
        }

        return NextResponse.json({
          status: 'detected',
          isAdFree: false,
          orderId: order.order_id,
          txId: txHash,
          network: 'Polygon',
          currency: 'USDT',
          confirmations: (transfer.confirmations || 1).toString(),
          message: onChainMatch.reason || `USDT transfer detected on Polygon PoS; awaiting block confirmations (${transfer.confirmations || 1}/${DEFAULT_MIN_POLYGON_CONFIRMATIONS}).`,
        });
      }

      // 1.3 Late payment on-chain
      if (onChainMatch.matched && onChainMatch.status === 'late_payment' && onChainMatch.transfer) {
        const transfer = onChainMatch.transfer;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const provisionalObservation = await recordProvisionalPaymentObservation(admin, {
          orderId: order.order_id,
          chainId: onChainUsdtResult.chainId,
          tokenContract: onChainUsdtResult.tokenContract,
          txHash,
          logIndex: transfer.logIndex,
          fromAddress: transfer.from,
          toAddress: transfer.to,
          amountAtomic: transfer.value,
          blockNumber: transfer.blockNumber,
          blockHash: transfer.blockHash,
          blockTimestamp: new Date(transfer.blockTimestampMs || Date.now()),
          confirmations: transfer.confirmations,
          observedBy: 'polygon_usdt_runtime_checker',
        });
        if (!provisionalObservation.success) {
          return secureJsonResponse(
            { error: 'Payment evidence could not be recorded. Please refresh shortly.' },
            { status: 503 },
            requestId,
          );
        }

        const paymentStateWrite15 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'late_payment',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: onChainMatch.reason || 'Deposit arrived after 20-minute window expired on Polygon USDT',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite15 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite15, requestId);
        }

        return NextResponse.json({
          status: 'late_payment',
          isAdFree: false,
          orderId: order.order_id,
          txId: txHash,
          network: 'Polygon',
          currency: 'USDT',
          message: 'Payment was received on Polygon USDT after the 20-minute order window expired. Please contact support.',
        });
      }

      // 1.4 Amount mismatch on-chain
      if (onChainMatch.status === 'amount_mismatch' && onChainMatch.transfer) {
        const transfer = onChainMatch.transfer;
        const txHash = transfer.txHash;
        const receivedAmount = (Number(transfer.value) / 1000000).toFixed(6);

        const reconciliation = await reconcilePaymentDiscrepancy(admin, {
          order,
          transfer: {
            chainId: onChainUsdtResult.chainId,
            tokenContract: onChainUsdtResult.tokenContract,
            txHash,
            logIndex: transfer.logIndex,
            fromAddress: transfer.from,
            toAddress: transfer.to,
            amountAtomic: transfer.value,
            blockNumber: transfer.blockNumber,
            blockHash: transfer.blockHash,
            blockTimestamp: new Date(transfer.blockTimestampMs || Date.now()),
            confirmations: transfer.confirmations,
          },
        });

        const underpaymentWasSafelyQuarantined =
          reconciliation.status === 'underpayment' &&
          reconciliation.observationResult?.code === 'AMOUNT_MISMATCH_QUARANTINED' &&
          Boolean(reconciliation.observationResult.observationId);

        if (!reconciliation.observationResult?.success && !underpaymentWasSafelyQuarantined) {
          return secureJsonResponse(
            { error: 'Payment discrepancy evidence could not be stored. No payment status was advanced.' },
            { status: 503 },
            requestId,
          );
        }

        if (reconciliation.status === 'overpayment') {
          if (reconciliation.confirmationResult?.success) {
            const ledgerRecorded = Boolean(reconciliation.adjustmentResult?.success);
            return NextResponse.json({
              status: 'confirmed',
              isAdFree: reconciliation.confirmationResult.plan === 'ad_free',
              orderId: order.order_id,
              txId: txHash,
              network: 'Polygon',
              currency: 'USDT',
              plan: reconciliation.confirmationResult.plan || order.plan_id || order.product || 'ad_free',
              subscriptionExpiresAt: reconciliation.confirmationResult.subscriptionExpiresAt,
              excessCreditRecorded: ledgerRecorded,
              message: ledgerRecorded
                ? reconciliation.message
                : 'Payment is confirmed. The excess-credit ledger entry needs administrator follow-up.',
            });
          }

          if (reconciliation.confirmationResult && !reconciliation.confirmationResult.success) {
            return secureJsonResponse(
              { error: 'Overpayment evidence is stored, but payment confirmation is temporarily unavailable.' },
              { status: 503 },
              requestId,
            );
          }

          // Evidence is safely stored, but the transfer has not reached finality.
          const detectedStateWrite = await persistPaymentOrderState(
            admin,
            order.order_id,
            {
              status: 'detected',
              detected_at: order.detected_at || nowIso,
              tx_id: txHash,
              confirmations: transfer.confirmations || 1,
              received_amount: receivedAmount,
              failure_reason: 'Overpayment observation is awaiting required block confirmations.',
              updated_at: nowIso,
            },
            {
              requestId,
              userId: profile.id,
              expectedStatus: order.status,
              allowedStatuses: ['pending', 'expired'],
            },
          );
          if (detectedStateWrite !== 'updated') {
            return paymentStateUpdateFailure(detectedStateWrite, requestId);
          }

          return NextResponse.json({
            status: 'detected',
            isAdFree: false,
            orderId: order.order_id,
            txId: txHash,
            network: 'Polygon',
            currency: 'USDT',
            confirmations: transfer.confirmations,
            message: reconciliation.message,
          });
        }

        const paymentStateWrite16 = await persistPaymentOrderState(
          admin,
          order.order_id,
          {
            status: 'amount_mismatch',
            tx_id: txHash,
            received_amount: receivedAmount,
            failure_reason: reconciliation.message || onChainMatch.reason || 'Amount mismatch on Polygon USDT',
            updated_at: nowIso,
          },
          { requestId, userId: profile.id, expectedStatus: order.status },
        );
        if (paymentStateWrite16 !== 'updated') {
          return paymentStateUpdateFailure(paymentStateWrite16, requestId);
        }

        return NextResponse.json({
          status: 'amount_mismatch',
          isAdFree: false,
          orderId: order.order_id,
          network: 'Polygon',
          currency: 'USDT',
          message: reconciliation.message || onChainMatch.reason || 'A Polygon USDT transfer with an incorrect amount was detected.',
        });
      }
    }

    // 2. Fall back to authoritative Bybit custodial deposit verification
    const depositsResult = await fetchBybitDeposits({
      coin: 'USDT',
      startTime: Math.max(0, orderCreatedMs - 60000), // Allow 60s clock skew
    });

    if (!depositsResult.success) {
      await recordPaymentProviderFailure({
        code: 'PAYMENT_BYBIT_CUSTODIAL_DEPOSITS_UNAVAILABLE',
        provider: 'BYBIT_CUSTODIAL_DEPOSITS',
        requestId,
        userId: profile.id,
      });
      return secureJsonResponse(
        {
          status: order.status,
          isAdFree: false,
          orderId: order.order_id,
          error: 'Payment verification is temporarily unavailable.',
          retryable: true,
        },
        { status: 503 },
        requestId,
      );
    }

    const deposits = depositsResult.rows || [];
    const match = matchDepositToOrder(order, deposits, consumedSet);

    // 1. Confirmed Payment Match
    if (match.matched && match.status === 'confirmed' && match.deposit) {
      const dep = match.deposit;
      const depId = dep.id || dep.depositId || dep.txID;

      const confirmation = await executeOrderConfirmation({
        admin,
        profile,
        order,
        depId,
        txHash: dep.txID,
        receivedAmount: dep.amount,
        confirmations: dep.confirmations ? parseInt(dep.confirmations, 10) : null,
        blockHash: dep.blockHash || null,
        nowIso,
      });

      if (!confirmation.success) {
        return handleConfirmationFailure(confirmation, order, dep.txID, 'Polygon', 'USDT');
      }

      return NextResponse.json({
        status: 'confirmed',
        isAdFree: true,
        orderId: order.order_id,
        txId: dep.txID,
        confirmedAt: nowIso,
        amount: formatPaymentAmount(order.payment_amount_usdt),
        originalPriceUsd: formatPaymentAmount(order.original_amount_usd || '2.00'),
        finalPriceUsdt: formatPaymentAmount(order.final_amount_usdt || order.payment_amount_usdt),
        discountAmountUsdt: formatPaymentAmount(order.discount_amount_usdt || '0.0000'),
        couponCode: order.coupon_code || null,
        currency: 'USDT',
        network: 'Polygon',
        plan: confirmation.plan,
        subscriptionExpiresAt: confirmation.subscriptionExpiresAt,
        message: 'Payment confirmed! Ad-Free status activated.',
      });
    }

    // 2. Detected on Blockchain (waiting for Bybit confirmation)
    if (match.matched && match.status === 'detected' && match.deposit) {
      const dep = match.deposit;

      const paymentStateWrite17 = await persistPaymentOrderState(
        admin,
        order.order_id,
        {
          status: 'detected',
          detected_at: order.detected_at || nowIso,
          tx_id: dep.txID,
          confirmations: dep.confirmations ? parseInt(dep.confirmations, 10) : null,
          received_amount: dep.amount,
          updated_at: nowIso,
        },
        { requestId, userId: profile.id, expectedStatus: order.status, allowedStatuses: ['pending', 'expired'] },
      );
      if (paymentStateWrite17 !== 'updated') {
        return paymentStateUpdateFailure(paymentStateWrite17, requestId);
      }

      return NextResponse.json({
        status: 'detected',
        isAdFree: false,
        orderId: order.order_id,
        txId: dep.txID,
        message: 'Deposit detected on Polygon network; waiting for Bybit confirmation.',
        confirmations: dep.confirmations || '0',
      });
    }

    // 3. Late Payment (exact amount received after 20-minute window)
    if (match.matched && match.status === 'late_payment' && match.deposit) {
      const dep = match.deposit;

      const paymentStateWrite18 = await persistPaymentOrderState(
        admin,
        order.order_id,
        {
          status: 'late_payment',
          tx_id: dep.txID,
          received_amount: dep.amount,
          failure_reason: 'Deposit arrived after 20-minute window expired',
          updated_at: nowIso,
        },
        { requestId, userId: profile.id, expectedStatus: order.status },
      );
      if (paymentStateWrite18 !== 'updated') {
        return paymentStateUpdateFailure(paymentStateWrite18, requestId);
      }

      return NextResponse.json({
        status: 'late_payment',
        isAdFree: false,
        orderId: order.order_id,
        txId: dep.txID,
        message: 'Payment was received after the 20-minute order window expired. Please contact support.',
      });
    }

    // 4. Amount Mismatch
    if (match.status === 'amount_mismatch' && match.deposit) {
      const paymentStateWrite19 = await persistPaymentOrderState(
        admin,
        order.order_id,
        {
          status: 'amount_mismatch',
          tx_id: match.deposit.txID,
          received_amount: match.deposit.amount,
          failure_reason: match.reason || 'Amount mismatch',
          updated_at: nowIso,
        },
        { requestId, userId: profile.id, expectedStatus: order.status },
      );
      if (paymentStateWrite19 !== 'updated') {
        return paymentStateUpdateFailure(paymentStateWrite19, requestId);
      }

      return NextResponse.json({
        status: 'amount_mismatch',
        isAdFree: false,
        orderId: order.order_id,
        message: match.reason || 'A transfer with an incorrect amount was detected.',
      });
    }

    // 5. Expired Order (never expires detected, confirmed, or evidenced orders)
    if (isPastExpiration) {
      return respondForElapsedWindow({
        admin,
        order,
        nowIso,
        failureReason: '20-minute validity period expired without payment',
        expiredMessage: 'Payment window expired. Please generate a new payment order.',
      });
    }

    // 6. Still Pending
    const remainingSeconds = Math.max(0, Math.floor((orderExpiresMs - nowMs) / 1000));
    return NextResponse.json({
      status: order.status,
      isAdFree: false,
      orderId: order.order_id,
      amount: formatPaymentAmount(order.payment_amount_usdt),
      currency: order.currency,
      network: order.network,
      destinationAddress: order.destination_address,
      expiresInSeconds: remainingSeconds,
      message: 'Waiting for transfer on Polygon network...',
    });
  } catch {
    await recordSystemError({
      source: 'api',
      severity: 'critical',
      code: 'PAYMENT_STATUS_CHECK_UNEXPECTED_FAILURE',
      message: 'The payment status verification request failed unexpectedly.',
      route: '/api/payments/bybit/check',
      requestId,
    });
    return secureJsonResponse(
      { error: 'Unable to verify payment status right now. Please try again shortly.' },
      { status: 500 },
      requestId,
    );
  }
}
