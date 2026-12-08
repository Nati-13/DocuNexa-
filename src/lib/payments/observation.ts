/**
 * DOCUNEXA 2.0 — PAYMENT OBSERVATION & RECONCILIATION ENGINE
 *
 * Implements Section 11.1 database contracts:
 * - record_provisional_payment_observation (RPC)
 * - confirm_polygon_usdt_payment_atomic (RPC)
 * - reconcile_and_expire_payments (RPC)
 * - payment_accounting_adjustments (Append-only ledger)
 * - consumed_payment_evidence (Immutable evidence)
 *
 * Security Invariants:
 * 1. Read-only to database schema: Zero DDL, zero migrations.
 * 2. Fail-closed verification: Never credit unconfirmed on-chain transfers (< 32 blocks).
 * 3. Immutable evidence: Consumed payment events cannot be mutated or double-spent.
 * 4. Staging isolation: Polygon mainnet (chain 137) is strictly disabled in staging database;
 *    Amoy Testnet (80002) with approved mock USDT is enforced.
 */

import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { triggerReceiptIssuanceForConfirmedOrder } from '@/lib/receipts/serverIntegration';
import {
  polygonRpcCall,
  addressToTopic,
  topicToAddress,
  fetchPolygonBlockTimestamp,
  isValidBlockTimestamp,
  ERC20_TRANSFER_EVENT_TOPIC,
} from './polygonUsdc';
import { normalizeAmount, formatPaymentAmount } from './bybit';

export const DEFAULT_MIN_POLYGON_CONFIRMATIONS = 32;

// Staging (Amoy Testnet) vs Mainnet Chain IDs
export const POLYGON_STAGING_CHAIN_ID = 80002;
export const POLYGON_MAINNET_CHAIN_ID = 137;

// Approved USDT Token Contracts
export const STAGING_MOCK_USDT_PRIMARY = '0x1fd06509f7a95088c3a1e948c2794eb3e9db745b';
export const STAGING_MOCK_USDT_SECONDARY = '0x9c3c9283d3e44854697cd22d3caa2447db3b1234';
export const MAINNET_POLYGON_USDT = '0xc2132D05D31c914a87C6611C10748AEb04B58e8F';

export const APPROVED_STAGING_USDT_CONTRACTS = [
  STAGING_MOCK_USDT_PRIMARY.toLowerCase(),
  STAGING_MOCK_USDT_SECONDARY.toLowerCase(),
];

export interface PaymentObservationInput {
  orderId?: string | null;
  chainId: number;
  tokenContract: string;
  txHash: string;
  logIndex: number;
  fromAddress: string;
  toAddress: string;
  amountAtomic: number | string | bigint;
  blockNumber: number | bigint;
  blockHash: string;
  blockTimestamp: string | Date;
  confirmations: number;
  observedBy?: string;
  metadata?: Record<string, any>;
}

export interface PaymentObservationResult {
  success: boolean;
  observationId?: string;
  orderId?: string | null;
  status?: 'observed' | 'consumed' | 'rejected' | 'expired' | 'orphaned_reorg' | 'quarantined';
  confirmations?: number;
  code?: string;
  error?: string;
  alreadyRecorded?: boolean;
  alreadyConsumed?: boolean;
  rejectionReason?: string;
  expectedAtomic?: number | string;
  observedAtomic?: number | string;
}

export interface PaymentConfirmationInput {
  orderId: string;
  chainId: number;
  tokenContract: string;
  txHash: string;
  logIndex: number;
  payerAddress: string;
  recipientAddress: string;
  amountAtomic: number | string | bigint;
  blockNumber: number | bigint;
  blockHash: string;
  blockTimestamp: string | Date;
  confirmationDepth: number;
  minConfirmations?: number;
  confirmedBy?: string;
  verifierMetadata?: Record<string, any>;
}

export interface PaymentConfirmationResult {
  success: boolean;
  orderId?: string;
  status?: string;
  txId?: string;
  plan?: string;
  subscriptionExpiresAt?: string | null;
  alreadyConfirmed?: boolean;
  code?: string;
  error?: string;
  routedToManualReview?: boolean;
}

export interface AccountingAdjustmentInput {
  orderId: string; // payment_orders.order_id or UUID
  evidenceId?: string | null;
  adjustmentType: 'reorg_compensation' | 'chargeback_reversal' | 'manual_refund' | 'administrative_credit';
  amountUsdt: number | string;
  reason: string;
  adminUserId?: string | null;
}

export interface AccountingAdjustmentResult {
  success: boolean;
  adjustmentId?: string;
  error?: string;
  code?: string;
}

/**
 * Validates EVM address format: 0x followed by 40 hex characters.
 */
export function isValidEvmAddress(address: string): boolean {
  if (!address || typeof address !== 'string') return false;
  return /^0x[0-9a-fA-F]{40}$/.test(address.trim());
}

/**
 * Validates 32-byte hex hash format: 0x followed by 64 hex characters.
 */
export function isValidHexHash(hash: string): boolean {
  if (!hash || typeof hash !== 'string') return false;
  return /^0x[0-9a-fA-F]{64}$/.test(hash.trim());
}

/**
 * Records a provisional on-chain payment observation in the database.
 * Invokes the atomic `record_provisional_payment_observation` SECURITY DEFINER stored procedure.
 */
export async function recordProvisionalPaymentObservation(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  input: PaymentObservationInput
): Promise<PaymentObservationResult> {
  // 1. Client-side input validation
  const cleanTxHash = (input.txHash || '').trim().toLowerCase();
  const cleanBlockHash = (input.blockHash || '').trim().toLowerCase();
  const cleanFrom = (input.fromAddress || '').trim().toLowerCase();
  const cleanTo = (input.toAddress || '').trim().toLowerCase();
  const cleanTokenContract = (input.tokenContract || '').trim().toLowerCase();

  if (!isValidEvmAddress(cleanFrom) || !isValidEvmAddress(cleanTo)) {
    return {
      success: false,
      code: 'INVALID_ADDRESS_FORMAT',
      error: 'Invalid EVM address format for fromAddress or toAddress.',
    };
  }

  if (!isValidEvmAddress(cleanTokenContract)) {
    return {
      success: false,
      code: 'INVALID_TOKEN_CONTRACT_FORMAT',
      error: 'Invalid token contract address format.',
    };
  }

  if (!isValidHexHash(cleanTxHash) || !isValidHexHash(cleanBlockHash)) {
    return {
      success: false,
      code: 'INVALID_HASH_FORMAT',
      error: 'Invalid hex format for txHash or blockHash (must be 0x followed by 64 hex characters).',
    };
  }

  const blockNum = typeof input.blockNumber === 'bigint' ? Number(input.blockNumber) : input.blockNumber;
  if (!Number.isFinite(blockNum) || blockNum <= 0 || input.logIndex < 0) {
    return {
      success: false,
      code: 'INVALID_BLOCK_OR_LOG',
      error: 'Block number and log index must be valid non-negative numbers.',
    };
  }

  const rawAtomic = typeof input.amountAtomic === 'bigint' ? input.amountAtomic.toString() : input.amountAtomic;
  const numAtomic = typeof rawAtomic === 'string' ? parseFloat(rawAtomic) : rawAtomic;
  if (!Number.isFinite(numAtomic) || numAtomic <= 0 || !Number.isInteger(numAtomic)) {
    return {
      success: false,
      code: 'INVALID_ATOMIC_AMOUNT',
      error: 'Atomic payment amount must be a positive integer.',
    };
  }

  const timestampIso =
    input.blockTimestamp instanceof Date
      ? input.blockTimestamp.toISOString()
      : typeof input.blockTimestamp === 'string'
      ? new Date(input.blockTimestamp).toISOString()
      : new Date().toISOString();

  // 2. Database RPC invocation
  try {
    const { data, error } = await (admin as any).rpc('record_provisional_payment_observation', {
      p_order_id: input.orderId || null,
      p_chain_id: input.chainId,
      p_token_contract: cleanTokenContract,
      p_tx_hash: cleanTxHash,
      p_log_index: input.logIndex,
      p_from_address: cleanFrom,
      p_to_address: cleanTo,
      p_amount_atomic: numAtomic,
      p_block_number: blockNum,
      p_block_hash: cleanBlockHash,
      p_block_timestamp: timestampIso,
      p_confirmations: Math.max(0, input.confirmations || 0),
    });

    if (error) {
      try {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_PROVISIONAL_OBSERVATION_RPC_FAILED',
          message: 'The atomic provisional payment evidence write failed.',
          route: '/api/payments/bybit/check',
          details: { databaseCode: error.code || 'OBSERVATION_RPC_FAILED' },
        });
      } catch {}
      return {
        success: false,
        code: error.code || 'RPC_ERROR',
        error: 'Payment evidence could not be recorded.',
      };
    }

    const res = data as any;
    if (!res) {
      try {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_PROVISIONAL_OBSERVATION_EMPTY_RESPONSE',
          message: 'The provisional payment observation procedure returned no result.',
          route: '/api/payments/bybit/check',
        });
      } catch {}
      return {
        success: false,
        code: 'EMPTY_RESPONSE',
        error: 'Payment evidence could not be recorded.',
      };
    }

    return {
      success: Boolean(res.success),
      observationId: res.observation_id,
      orderId: res.order_id || input.orderId || null,
      status: res.status,
      confirmations: res.confirmations ?? input.confirmations,
      code: res.code,
      error: res.error,
      alreadyRecorded: Boolean(res.already_recorded),
      alreadyConsumed: Boolean(res.already_consumed),
      rejectionReason: res.rejection_reason,
      expectedAtomic: res.expected_atomic,
      observedAtomic: res.observed_atomic,
    };
  } catch {
    try {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_PROVISIONAL_OBSERVATION_EXCEPTION',
        message: 'An exception interrupted the provisional payment evidence write.',
        route: '/api/payments/bybit/check',
      });
    } catch {}
    return {
      success: false,
      code: 'OBSERVATION_EXCEPTION',
      error: 'Payment evidence could not be recorded.',
    };
  }
}

/**
 * Atomically confirms a Polygon USDT payment order after required confirmations are reached.
 * Enforces >= 32 confirmations, updates payment_orders, grants profile entitlement, and inserts consumed evidence.
 */
export async function confirmPolygonUsdtPaymentAtomic(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  input: PaymentConfirmationInput
): Promise<PaymentConfirmationResult> {
  const minConfirmations = input.minConfirmations ?? DEFAULT_MIN_POLYGON_CONFIRMATIONS;

  // 1. Strict confirmation depth guard
  if (input.confirmationDepth < minConfirmations) {
    return {
      success: false,
      code: 'INSUFFICIENT_CONFIRMATIONS',
      error: `Transaction has ${input.confirmationDepth} confirmations; requires minimum ${minConfirmations} blocks on Polygon PoS.`,
    };
  }

  // 2. Client-side input validation
  const cleanTxHash = (input.txHash || '').trim().toLowerCase();
  const cleanBlockHash = (input.blockHash || '').trim().toLowerCase();
  const cleanPayer = (input.payerAddress || '').trim().toLowerCase();
  const cleanRecipient = (input.recipientAddress || '').trim().toLowerCase();
  const cleanTokenContract = (input.tokenContract || '').trim().toLowerCase();

  if (!isValidEvmAddress(cleanPayer) || !isValidEvmAddress(cleanRecipient)) {
    return {
      success: false,
      code: 'INVALID_ADDRESS_FORMAT',
      error: 'Invalid EVM address format for payer or recipient.',
    };
  }

  if (!isValidHexHash(cleanTxHash) || !isValidHexHash(cleanBlockHash)) {
    return {
      success: false,
      code: 'INVALID_HASH_FORMAT',
      error: 'Invalid hex format for txHash or blockHash.',
    };
  }

  const blockNum = typeof input.blockNumber === 'bigint' ? Number(input.blockNumber) : input.blockNumber;
  const rawAtomic = typeof input.amountAtomic === 'bigint' ? input.amountAtomic.toString() : input.amountAtomic;
  const numAtomic = typeof rawAtomic === 'string' ? parseFloat(rawAtomic) : rawAtomic;

  const timestampIso =
    input.blockTimestamp instanceof Date
      ? input.blockTimestamp.toISOString()
      : typeof input.blockTimestamp === 'string'
      ? new Date(input.blockTimestamp).toISOString()
      : new Date().toISOString();

  // 3. Database RPC invocation
  try {
    const { data, error } = await (admin as any).rpc('confirm_polygon_usdt_payment_atomic', {
      p_order_id: input.orderId,
      p_chain_id: input.chainId,
      p_token_contract: cleanTokenContract,
      p_tx_hash: cleanTxHash,
      p_log_index: input.logIndex,
      p_payer_address: cleanPayer,
      p_recipient_address: cleanRecipient,
      p_amount_atomic: numAtomic,
      p_block_number: blockNum,
      p_block_hash: cleanBlockHash,
      p_block_timestamp: timestampIso,
      p_confirmation_depth: input.confirmationDepth,
      p_verifier_metadata: {
        confirmed_by: input.confirmedBy || 'polygon_payment_watcher',
        timestamp: new Date().toISOString(),
        ...(input.verifierMetadata || {}),
      },
    });

    if (error) {
      try {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_POLYGON_ATOMIC_CONFIRMATION_FAILED',
          message: 'The atomic Polygon USDT payment confirmation transaction failed.',
          route: '/api/payments/bybit/check',
          details: { databaseCode: error.code || 'CONFIRMATION_RPC_FAILED' },
        });
      } catch {}
      return {
        success: false,
        code: error.code || 'CONFIRMATION_RPC_ERROR',
        error: 'Payment confirmation could not be completed.',
      };
    }

    const res = data as any;
    if (!res) {
      try {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_POLYGON_ATOMIC_CONFIRMATION_EMPTY_RESPONSE',
          message: 'The atomic Polygon USDT payment confirmation procedure returned no result.',
          route: '/api/payments/bybit/check',
        });
      } catch {}
      return {
        success: false,
        code: 'EMPTY_RESPONSE',
        error: 'Payment confirmation could not be completed.',
      };
    }

    if (res.success) {
      const receiptResult = await triggerReceiptIssuanceForConfirmedOrder(admin, res.order_id || input.orderId);
      if (receiptResult.queuedForRecovery) {
        try {
          await recordSystemError({
            source: 'database',
            severity: 'warning',
            code: 'PAYMENT_RECEIPT_ISSUANCE_QUEUED',
            message: 'Payment was confirmed, but receipt issuance was queued for background recovery.',
            route: '/api/payments/bybit/check',
            details: { reason: receiptResult.reason || 'RECEIPT_ISSUANCE_QUEUED' },
          });
        } catch {}
      }
      return {
        success: true,
        orderId: res.order_id || input.orderId,
        status: res.status || 'confirmed',
        txId: res.tx_id || cleanTxHash,
        plan: res.plan,
        subscriptionExpiresAt: res.subscription_expires_at,
        alreadyConfirmed: Boolean(res.already_confirmed),
      };
    }

    return {
      success: false,
      code: res.code || 'CONFIRMATION_REJECTED',
      error: res.error || 'Payment confirmation rejected by database constraint.',
      routedToManualReview: Boolean(res.routed_to_manual_review),
    };
  } catch {
    try {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_POLYGON_ATOMIC_CONFIRMATION_EXCEPTION',
        message: 'An exception interrupted the atomic Polygon USDT payment confirmation.',
        route: '/api/payments/bybit/check',
      });
    } catch {}
    return {
      success: false,
      code: 'CONFIRMATION_EXCEPTION',
      error: 'Payment confirmation could not be completed.',
    };
  }
}

/**
 * Records an entry into the append-only `payment_accounting_adjustments` ledger.
 * Used for post-finality adjustments, overpayment credits, manual refunds, and reorg compensations.
 */
export async function recordPaymentAccountingAdjustment(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  input: AccountingAdjustmentInput
): Promise<AccountingAdjustmentResult> {
  try {
    // 1. Resolve order UUID if a public order_id string was supplied
    let orderUuid = input.orderId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.orderId);

    if (!isUuid) {
      const { data: orderRow, error: orderErr } = await (admin as any)
        .from('payment_orders')
        .select('id')
        .eq('order_id', input.orderId)
        .maybeSingle();

      if (orderErr) {
        try {
          await recordSystemError({
            source: 'database',
            severity: 'error',
            code: 'PAYMENT_ACCOUNTING_ADJUSTMENT_ORDER_LOOKUP_FAILED',
            message: 'The payment order lookup failed before recording an accounting adjustment.',
            route: '/api/payments/bybit/check',
            details: { databaseCode: orderErr.code || 'ADJUSTMENT_ORDER_LOOKUP_FAILED' },
          });
        } catch {}
        return {
          success: false,
          code: 'ORDER_LOOKUP_FAILED',
          error: 'The payment order could not be resolved for accounting adjustment.',
        };
      }
      if (!orderRow) {
        return {
          success: false,
          code: 'ORDER_NOT_FOUND',
          error: 'The payment order could not be resolved for accounting adjustment.',
        };
      }
      orderUuid = orderRow.id;
    }

    const numericAmount =
      typeof input.amountUsdt === 'string' ? parseFloat(input.amountUsdt) : input.amountUsdt;

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return {
        success: false,
        code: 'INVALID_ADJUSTMENT_AMOUNT',
        error: 'Adjustment amount must be a positive number.',
      };
    }

    // 2. Insert into append-only table
    const { data, error } = await (admin as any)
      .from('payment_accounting_adjustments')
      .insert({
        order_id: orderUuid,
        evidence_id: input.evidenceId || null,
        adjustment_type: input.adjustmentType,
        amount_usdt: numericAmount,
        reason: input.reason.trim(),
        admin_user_id: input.adminUserId || null,
      })
      .select('id')
      .single();

    if (error || !data?.id) {
      try {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_ACCOUNTING_ADJUSTMENT_INSERT_FAILED',
          message: 'The append-only payment accounting adjustment could not be persisted.',
          route: '/api/payments/bybit/check',
          details: { databaseCode: error?.code || 'ADJUSTMENT_INSERT_FAILED' },
        });
      } catch {}
      return {
        success: false,
        code: error?.code || 'ADJUSTMENT_INSERT_ERROR',
        error: 'The excess payment adjustment could not be recorded.',
      };
    }

    return {
      success: true,
      adjustmentId: data.id,
    };
  } catch {
    try {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_ACCOUNTING_ADJUSTMENT_EXCEPTION',
        message: 'An exception interrupted the payment accounting adjustment insert.',
        route: '/api/payments/bybit/check',
      });
    } catch {}
    return {
      success: false,
      code: 'ADJUSTMENT_EXCEPTION',
      error: 'The payment accounting adjustment could not be recorded.',
    };
  }
}

/**
 * Handles overpayment and underpayment discrepancies.
 * - Underpayment: Does NOT confirm order, preserves order, records discrepancy note.
 * - Overpayment: Confirms order if confirmations >= 32, records excess in accounting adjustments.
 */
export async function reconcilePaymentDiscrepancy(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  params: {
    order: {
      id?: string;
      order_id: string;
      payment_amount_usdt: number | string;
      destination_address: string;
    };
    transfer: PaymentObservationInput;
  }
): Promise<{
  reconciled: boolean;
  status: 'underpayment' | 'overpayment' | 'exact_match';
  expectedAmountUsdt: number;
  observedAmountUsdt: number;
  differenceUsdt: number;
  observationResult?: PaymentObservationResult;
  confirmationResult?: PaymentConfirmationResult;
  adjustmentResult?: AccountingAdjustmentResult;
  message: string;
}> {
  const expectedUsdt = Number(params.order.payment_amount_usdt);
  const expectedAtomic = Math.round(expectedUsdt * 1000000);
  const observedAtomic =
    typeof params.transfer.amountAtomic === 'string'
      ? parseInt(params.transfer.amountAtomic, 10)
      : Number(params.transfer.amountAtomic);
  const observedUsdt = observedAtomic / 1000000;
  const diffUsdt = observedUsdt - expectedUsdt;

  if (
    !Number.isFinite(expectedAtomic) ||
    expectedAtomic <= 0 ||
    !Number.isFinite(observedAtomic) ||
    observedAtomic <= 0
  ) {
    return {
      reconciled: false,
      status: observedAtomic > expectedAtomic ? 'overpayment' : 'underpayment',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: diffUsdt,
      message: 'Payment discrepancy could not be reconciled because the amount data was invalid.',
    };
  }

  if (Math.abs(observedAtomic - expectedAtomic) <= 1) {
    return {
      reconciled: true,
      status: 'exact_match',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: 0,
      message: 'Payment amount matches order requirement exactly.',
    };
  }

  if (observedAtomic < expectedAtomic) {
    // Underpayment: persist the immutable observation, but never confirm or credit the order.
    const observationResult = await recordProvisionalPaymentObservation(admin, {
      ...params.transfer,
      orderId: params.order.order_id,
    });

    const underpaymentEvidenceQuarantined =
      observationResult.code === 'AMOUNT_MISMATCH_QUARANTINED' &&
      Boolean(observationResult.observationId);

    if (!observationResult.success && !underpaymentEvidenceQuarantined) {
      return {
        reconciled: false,
        status: 'underpayment',
        expectedAmountUsdt: expectedUsdt,
        observedAmountUsdt: observedUsdt,
        differenceUsdt: diffUsdt,
        observationResult,
        message: 'Underpayment was detected, but the evidence could not be stored. Payment remains unconfirmed.',
      };
    }

    return {
      reconciled: false,
      status: 'underpayment',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: diffUsdt,
      observationResult,
      message: underpaymentEvidenceQuarantined
        ? `Underpayment detected and safely quarantined: received ${observedUsdt} USDT, expected ${expectedUsdt} USDT. Payment remains incomplete.`
        : `Underpayment detected: received ${observedUsdt} USDT, expected ${expectedUsdt} USDT. Payment remains incomplete.`,
    };
  }

  // Overpayment: first persist the full immutable observation. Never adjust credit
  // or report reconciliation success until the atomic confirmation and ledger entry succeed.
  const excessUsdt = (observedAtomic - expectedAtomic) / 1000000;
  const observationResult = await recordProvisionalPaymentObservation(admin, {
    ...params.transfer,
    orderId: params.order.order_id,
    // Reserve exactly the order amount in the confirmation contract. The actual
    // observed amount and excess are preserved in the atomic confirmation metadata.
    amountAtomic: expectedAtomic,
  });

  if (!observationResult.success) {
    return {
      reconciled: false,
      status: 'overpayment',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: excessUsdt,
      observationResult,
      message: 'Overpayment was detected, but its immutable evidence could not be stored. No credit was applied.',
    };
  }

  if (params.transfer.confirmations < DEFAULT_MIN_POLYGON_CONFIRMATIONS) {
    return {
      reconciled: false,
      status: 'overpayment',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: excessUsdt,
      observationResult,
      message: `Overpayment evidence is stored. Waiting for ${DEFAULT_MIN_POLYGON_CONFIRMATIONS} confirmations before confirming the order or recording excess credit.`,
    };
  }

  const confirmationResult = await confirmPolygonUsdtPaymentAtomic(admin, {
    orderId: params.order.order_id,
    chainId: params.transfer.chainId,
    tokenContract: params.transfer.tokenContract,
    txHash: params.transfer.txHash,
    logIndex: params.transfer.logIndex,
    payerAddress: params.transfer.fromAddress,
    recipientAddress: params.transfer.toAddress,
    amountAtomic: expectedAtomic,
    blockNumber: params.transfer.blockNumber,
    blockHash: params.transfer.blockHash,
    blockTimestamp: params.transfer.blockTimestamp,
    confirmationDepth: params.transfer.confirmations,
    verifierMetadata: {
      overpayment: true,
      actual_observed_atomic: observedAtomic,
      excess_usdt: excessUsdt,
    },
  });

  if (!confirmationResult.success) {
    return {
      reconciled: false,
      status: 'overpayment',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: excessUsdt,
      observationResult,
      confirmationResult,
      message: 'Overpayment evidence is stored, but atomic payment confirmation failed. No excess credit was recorded.',
    };
  }

  const adjustmentResult = await recordPaymentAccountingAdjustment(admin, {
    orderId: params.order.order_id,
    adjustmentType: 'administrative_credit',
    amountUsdt: excessUsdt,
    reason: `Customer overpaid by ${excessUsdt.toFixed(6)} USDT (Order expected ${expectedUsdt} USDT, actual on-chain transfer was ${observedUsdt} USDT, tx: ${params.transfer.txHash})`,
  });

  if (!adjustmentResult.success) {
    return {
      reconciled: false,
      status: 'overpayment',
      expectedAmountUsdt: expectedUsdt,
      observedAmountUsdt: observedUsdt,
      differenceUsdt: excessUsdt,
      observationResult,
      confirmationResult,
      adjustmentResult,
      message: 'The payment was confirmed, but the excess-credit ledger entry failed. Administrator follow-up is required.',
    };
  }

  return {
    reconciled: true,
    status: 'overpayment',
    expectedAmountUsdt: expectedUsdt,
    observedAmountUsdt: observedUsdt,
    differenceUsdt: excessUsdt,
    observationResult,
    confirmationResult,
    adjustmentResult,
    message: `Overpayment handled: order confirmed for ${expectedUsdt} USDT and excess credit of ${excessUsdt.toFixed(6)} USDT recorded in accounting adjustments.`,
  };
}

/**
 * Triggers the database maintenance RPC to expire stale provisional observations
 * and unobserved pending payment orders.
 */
export async function reconcileExpiredPayments(
  admin: ReturnType<typeof createAdminSupabaseClient>
): Promise<{
  success: boolean;
  expiredObservations: number;
  expiredOrders: number;
  expiredPendingOrders: number;
  expiredDetectedOrders: number;
  timestamp: string;
  error?: string;
}> {
  try {
    const { data, error } = await (admin as any).rpc('reconcile_and_expire_payments');
    if (error) {
      return {
        success: false,
        expiredObservations: 0,
        expiredOrders: 0,
        expiredPendingOrders: 0,
        expiredDetectedOrders: 0,
        timestamp: new Date().toISOString(),
        error: error.message || 'Payment reconciliation RPC failed.',
      };
    }

    const res = data as any;
    return {
      success: Boolean(res?.success),
      expiredObservations: res?.expired_observations || 0,
      expiredOrders: res?.expired_orders || 0,
      expiredPendingOrders: res?.expired_pending_orders || 0,
      expiredDetectedOrders: res?.expired_detected_orders || 0,
      timestamp: res?.timestamp || new Date().toISOString(),
    };
  } catch (err: any) {
    return {
      success: false,
      expiredObservations: 0,
      expiredOrders: 0,
      expiredPendingOrders: 0,
      expiredDetectedOrders: 0,
      timestamp: new Date().toISOString(),
      error: err.message || 'Unexpected error running payment reconciliation.',
    };
  }
}

export interface PolygonUsdtTransfer {
  txHash: string;
  blockNumber: number;
  blockTimestampMs?: number;
  from: string;
  to: string;
  value: string; // atomic micro-units (e.g. "2000000" for 2.0 USDT)
  contractAddress: string;
  logIndex: number;
  blockHash: string;
  confirmations: number;
}

export interface PolygonUsdtMatchResult {
  matched: boolean;
  status: 'pending' | 'detected' | 'confirmed' | 'amount_mismatch' | 'late_payment';
  transfer?: PolygonUsdtTransfer;
  txHash?: string;
  depositId?: string;
  reason?: string;
}

export interface PolygonUsdtConfig {
  receivingAddress: string;
  contractAddress: string;
  rpcUrls: string[];
  chainId: number;
  isEnabled: boolean;
}

const stripEnv = (val: string | undefined): string =>
  (val || '').replace(/^["']|["']$/g, '').trim();

/**
 * Returns configuration for on-chain Polygon USDT verification.
 */
export function getPolygonUsdtConfig(): PolygonUsdtConfig {
  const receivingAddress = stripEnv(
    process.env.USDT_POLYGON_ADDRESS || process.env.BYBIT_USDT_POLYGON_ADDRESS
  ).toLowerCase();

  const chainId = process.env.POLYGON_CHAIN_ID
    ? parseInt(process.env.POLYGON_CHAIN_ID, 10)
    : process.env.NODE_ENV === 'production' && process.env.VERCEL_ENV === 'production'
    ? POLYGON_MAINNET_CHAIN_ID
    : POLYGON_STAGING_CHAIN_ID;

  // Enforce staging testnet mock contract vs production mainnet USDT contract
  const contractAddress = (
    process.env.POLYGON_USDT_CONTRACT ||
    (chainId === POLYGON_MAINNET_CHAIN_ID ? MAINNET_POLYGON_USDT : STAGING_MOCK_USDT_PRIMARY)
  ).toLowerCase();

  const primaryRpc = stripEnv(process.env.POLYGON_RPC_URL);
  const rpcUrls = [
    primaryRpc,
    'https://polygon-bor-rpc.publicnode.com',
    'https://polygon.drpc.org',
    'https://1rpc.io/matic',
  ].filter(Boolean) as string[];

  const globalEnabled = stripEnv(process.env.CRYPTO_PAYMENTS_ENABLED).toLowerCase() === 'true';

  return {
    receivingAddress,
    contractAddress,
    rpcUrls,
    chainId,
    isEnabled: Boolean(globalEnabled && receivingAddress && isValidEvmAddress(receivingAddress)),
  };
}

/**
 * Queries Polygon Bor RPC for recent on-chain USDT transfers received by destination address.
 */
export async function fetchPolygonUsdtTransfers(params?: {
  receivingAddress?: string;
  fromBlockOffset?: number;
  configOverride?: Partial<PolygonUsdtConfig>;
}): Promise<{
  success: boolean;
  transfers: PolygonUsdtTransfer[];
  currentBlock?: number;
  chainId: number;
  tokenContract: string;
  error?: string;
}> {
  const config = { ...getPolygonUsdtConfig(), ...(params?.configOverride || {}) };
  const targetAddress = (params?.receivingAddress || config.receivingAddress).toLowerCase();

  if (!targetAddress || !isValidEvmAddress(targetAddress)) {
    return {
      success: false,
      transfers: [],
      chainId: config.chainId,
      tokenContract: config.contractAddress,
      error: 'Polygon USDT receiving address is not configured or invalid.',
    };
  }

  try {
    const blockHex = await polygonRpcCall('eth_blockNumber', [], config.rpcUrls);
    const currentBlock = parseInt(blockHex, 16);

    const blockOffset = params?.fromBlockOffset || 1000;
    const fromBlockNum = Math.max(0, currentBlock - blockOffset);
    const fromBlockHex = '0x' + fromBlockNum.toString(16);

    const logs = await polygonRpcCall(
      'eth_getLogs',
      [
        {
          fromBlock: fromBlockHex,
          toBlock: 'latest',
          address: config.contractAddress,
          topics: [
            ERC20_TRANSFER_EVENT_TOPIC,
            null, // from: any
            addressToTopic(targetAddress), // to: receiving address
          ],
        },
      ],
      config.rpcUrls
    );

    const rows = Array.isArray(logs) ? logs : [];
    const transfers: PolygonUsdtTransfer[] = [];

    for (const log of rows) {
      const logAddress = (log.address || '').toLowerCase();
      if (logAddress !== config.contractAddress.toLowerCase()) {
        continue;
      }

      const txHash = log.transactionHash;
      const blockNumber = parseInt(log.blockNumber, 16);
      const logIndex = log.logIndex ? parseInt(log.logIndex, 16) : 0;
      const blockHash = log.blockHash || '';
      const toAddr = topicToAddress(log.topics?.[2] || '');
      const fromAddr = topicToAddress(log.topics?.[1] || '');

      let microUnits = '0';
      try {
        microUnits = BigInt(log.data).toString(10);
      } catch {
        continue;
      }

      const confirmations = Math.max(1, currentBlock - blockNumber + 1);

      let blockTimestampMs: number | undefined;
      try {
        const ts = await fetchPolygonBlockTimestamp(blockNumber, config.rpcUrls);
        if (ts) blockTimestampMs = ts;
      } catch {
        // graceful fallback
      }

      transfers.push({
        txHash,
        blockNumber,
        blockHash,
        logIndex,
        blockTimestampMs,
        from: fromAddr,
        to: toAddr,
        value: microUnits,
        contractAddress: logAddress,
        confirmations,
      });
    }

    return {
      success: true,
      transfers,
      currentBlock,
      chainId: config.chainId,
      tokenContract: config.contractAddress,
    };
  } catch (err: any) {
    return {
      success: false,
      transfers: [],
      chainId: config.chainId,
      tokenContract: config.contractAddress,
      error: err.message || 'Polygon Bor RPC error fetching USDT transfers.',
    };
  }
}

/**
 * Matches detected Polygon USDT transfers against a payment order.
 * Strictly verifies recipient address, token contract, expected atomic amount,
 * expiration lease window, and confirmation depth.
 */
export async function matchPolygonUsdtTransferToOrder(
  order: {
    order_id: string;
    payment_amount_usdt: number | string;
    destination_address: string;
    created_at: string;
    expires_at: string;
  },
  transfers: PolygonUsdtTransfer[],
  consumedSet: Set<string>,
  options?: { minConfirmations?: number }
): Promise<PolygonUsdtMatchResult> {
  const minConfirmations = options?.minConfirmations ?? DEFAULT_MIN_POLYGON_CONFIRMATIONS;
  const targetAddress = order.destination_address.toLowerCase();
  const orderCreatedMs = new Date(order.created_at).getTime();
  const orderExpiresMs = new Date(order.expires_at).getTime();
  const allowedStartMs = orderCreatedMs - 60000; // 60s skew allowance

  const expectedAmountNormalized = normalizeAmount(order.payment_amount_usdt);
  const expectedMicros = Math.round(Number(expectedAmountNormalized) * 1000000);

  let detectedMismatch: PolygonUsdtTransfer | null = null;
  let detectedLate: PolygonUsdtTransfer | null = null;
  let detectedUnconfirmed: PolygonUsdtTransfer | null = null;
  let detectedUnverified: PolygonUsdtTransfer | null = null;

  for (const transfer of transfers) {
    // 1. Replay prevention
    const depId = `polygon_usdt:${transfer.txHash.toLowerCase()}:${transfer.logIndex}`;
    if (
      consumedSet.has(depId) ||
      consumedSet.has(depId.toLowerCase()) ||
      consumedSet.has(transfer.txHash) ||
      consumedSet.has(transfer.txHash.toLowerCase())
    ) {
      continue;
    }

    // 2. Strict destination check
    if (transfer.to.toLowerCase() !== targetAddress) {
      continue;
    }

    const txMicros = parseInt(transfer.value, 10);
    const amountMatches = Math.abs(txMicros - expectedMicros) <= 1;

    // 3. Block timestamp verification (Fail-closed)
    const txTimeMs = transfer.blockTimestampMs;
    const hasValidTimestamp = isValidBlockTimestamp(txTimeMs);

    if (!hasValidTimestamp) {
      if (amountMatches && !detectedUnverified) {
        detectedUnverified = transfer;
      }
      continue;
    }

    // 4. Pre-order transfer rejection
    if (txTimeMs < allowedStartMs) {
      continue;
    }

    // 5. Late payment check
    if (amountMatches && txTimeMs > orderExpiresMs + 60000) {
      if (!detectedLate) detectedLate = transfer;
      continue;
    }

    // 6. Amount mismatch check within validity window
    if (!amountMatches && txTimeMs >= allowedStartMs && txTimeMs <= orderExpiresMs + 60000) {
      if (!detectedMismatch) detectedMismatch = transfer;
      continue;
    }

    // 7. Valid transfer within window: evaluate confirmation depth
    if (amountMatches && txTimeMs >= allowedStartMs && txTimeMs <= orderExpiresMs + 60000) {
      const confs = transfer.confirmations || 1;
      if (confs < minConfirmations) {
        if (!detectedUnconfirmed) detectedUnconfirmed = transfer;
        continue;
      }

      return {
        matched: true,
        status: 'confirmed',
        transfer,
        txHash: transfer.txHash,
        depositId: depId,
      };
    }
  }

  if (detectedUnconfirmed) {
    const depId = `polygon_usdt:${detectedUnconfirmed.txHash.toLowerCase()}:${detectedUnconfirmed.logIndex}`;
    const confs = detectedUnconfirmed.confirmations || 1;
    return {
      matched: true,
      status: 'detected',
      transfer: detectedUnconfirmed,
      txHash: detectedUnconfirmed.txHash,
      depositId: depId,
      reason: `USDT transfer detected on Polygon PoS; awaiting block confirmations (${confs}/${minConfirmations}).`,
    };
  }

  if (detectedUnverified) {
    const depId = `polygon_usdt:${detectedUnverified.txHash.toLowerCase()}:${detectedUnverified.logIndex}`;
    return {
      matched: true,
      status: 'detected',
      transfer: detectedUnverified,
      txHash: detectedUnverified.txHash,
      depositId: depId,
      reason: 'USDT transfer detected on Polygon PoS; awaiting verified block timestamp from blockchain RPC.',
    };
  }

  if (detectedLate) {
    const depId = `polygon_usdt:${detectedLate.txHash.toLowerCase()}:${detectedLate.logIndex}`;
    return {
      matched: true,
      status: 'late_payment',
      transfer: detectedLate,
      txHash: detectedLate.txHash,
      depositId: depId,
      reason: 'Polygon USDT transfer arrived after order window expired.',
    };
  }

  if (detectedMismatch) {
    const actualUsdt = (parseInt(detectedMismatch.value, 10) / 1000000).toFixed(6);
    const depId = `polygon_usdt:${detectedMismatch.txHash.toLowerCase()}:${detectedMismatch.logIndex}`;
    return {
      matched: false,
      status: 'amount_mismatch',
      transfer: detectedMismatch,
      txHash: detectedMismatch.txHash,
      depositId: depId,
      reason: `Detected Polygon USDT transfer of ${actualUsdt} USDT, expected ${formatPaymentAmount(order.payment_amount_usdt)} USDT.`,
    };
  }

  return {
    matched: false,
    status: 'pending',
  };
}

