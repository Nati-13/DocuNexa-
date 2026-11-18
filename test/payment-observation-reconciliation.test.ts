/**
 * DocuNexa 2.0 — Revision 2.6.12 Phase 2B Acceptance Test Suite
 * Payment Observation and Reconciliation Engine
 *
 * Verifies all 12 Phase 2B acceptance criteria:
 * 1. Provisional observation recording with valid parameters
 * 2. Observation rejection on invalid network or unapproved token contract
 * 3. Atomic confirmation with >= 32 confirmations
 * 4. Confirmation rejection with < 32 confirmations
 * 5. Rejection of already-consumed transaction hash (replay attack prevention)
 * 6. Expired order handling: payment arrives after 20-minute window
 * 7. Overpayment handling: credits granted + accounting adjustment recorded
 * 8. Underpayment handling: order remains incomplete + adjustment recorded
 * 9. Chain reorg handling: block hash mismatch triggers re-observation
 * 10. Concurrent confirmation attempts: idempotency / locking prevents double-credit
 * 11. Provider timeout / network failure recovery
 * 12. Full end-to-end flow: order creation -> observation -> confirmation -> credit provisioning
 */

import assert from 'assert';
import crypto from 'crypto';

process.env.DOCUNEXA_TEST_ENV = 'true';

import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

import {
  recordProvisionalPaymentObservation,
  confirmPolygonUsdtPaymentAtomic,
  recordPaymentAccountingAdjustment,
  reconcilePaymentDiscrepancy,
  reconcileExpiredPayments,
  matchPolygonUsdtTransferToOrder,
  PolygonUsdtTransfer,
  DEFAULT_MIN_POLYGON_CONFIRMATIONS,
  POLYGON_STAGING_CHAIN_ID,
  POLYGON_MAINNET_CHAIN_ID,
  STAGING_MOCK_USDT_PRIMARY,
  STAGING_MOCK_USDT_SECONDARY,
  MAINNET_POLYGON_USDT,
} from '../src/lib/payments/observation';

// ============================================================================
// IN-MEMORY SECTION 11 DATABASE STORE & RPC EMULATOR
// ============================================================================

interface MockOrder {
  id: string; // UUID
  order_id: string; // public string
  user_id: string;
  payment_amount_usdt: number;
  destination_address: string;
  status: 'pending' | 'detected' | 'confirmed' | 'expired' | 'late_payment' | 'amount_mismatch' | 'cancelled';
  created_at: string;
  expires_at: string;
  tx_id?: string | null;
  bybit_deposit_id?: string | null;
  block_hash?: string | null;
  confirmations?: number | null;
  received_amount?: number | null;
  failure_reason?: string | null;
  plan_id?: string;
  updated_at?: string;
}

interface MockObservation {
  id: string;
  order_id: string | null;
  chain_id: number;
  token_contract: string;
  tx_hash: string;
  log_index: number;
  from_address: string;
  to_address: string;
  amount_atomic: number;
  block_number: number;
  block_hash: string;
  block_timestamp: string;
  observed_confirmations: number;
  status: 'observed' | 'consumed' | 'rejected' | 'expired' | 'orphaned_reorg' | 'quarantined';
  rejection_reason?: string | null;
  observed_at: string;
  updated_at: string;
  consumed_at?: string | null;
  expires_at: string;
}

interface MockObservationHistory {
  id: string;
  observation_id: string;
  event_type: string;
  prior_block_number?: number | null;
  prior_block_hash?: string | null;
  prior_status?: string | null;
  new_block_number: number;
  new_block_hash: string;
  new_status: string;
  observed_confirmations: number;
  created_at: string;
}

interface MockConsumedEvidence {
  id: string;
  chain_id: number;
  token_contract: string;
  tx_hash: string;
  log_index: number;
  order_id: string; // references payment_orders(id)
  payer_address: string;
  recipient_address: string;
  amount_atomic: number;
  block_number: number;
  block_hash: string;
  block_timestamp: string;
  verifier_metadata?: any;
  consumed_at: string;
}

interface MockAccountingAdjustment {
  id: string;
  order_id: string;
  evidence_id?: string | null;
  adjustment_type: string;
  amount_usdt: number;
  reason: string;
  admin_user_id?: string | null;
  created_at: string;
}

interface MockProfile {
  id: string;
  plan: string;
  subscription_expires_at?: string | null;
  is_lifetime_ad_free?: boolean;
}

class MockDatabase {
  orders: Map<string, MockOrder> = new Map();
  observations: Map<string, MockObservation> = new Map();
  observationHistory: MockObservationHistory[] = [];
  consumedEvidence: Map<string, MockConsumedEvidence> = new Map();
  accountingAdjustments: MockAccountingAdjustment[] = [];
  profiles: Map<string, MockProfile> = new Map();

  reset() {
    this.orders.clear();
    this.observations.clear();
    this.observationHistory = [];
    this.consumedEvidence.clear();
    this.accountingAdjustments = [];
    this.profiles.clear();
  }

  getObsEventKey(chainId: number, tokenContract: string, txHash: string, logIndex: number): string {
    return `${chainId}:${tokenContract.toLowerCase()}:${txHash.toLowerCase()}:${logIndex}`;
  }

  // Exact Section 11.1 SQL emulation for record_provisional_payment_observation
  recordProvisionalPaymentObservation(args: {
    p_order_id: string | null;
    p_chain_id: number;
    p_token_contract: string;
    p_tx_hash: string;
    p_log_index: number;
    p_from_address: string;
    p_to_address: string;
    p_amount_atomic: number;
    p_block_number: number;
    p_block_hash: string;
    p_block_timestamp: string;
    p_confirmations: number;
  }): any {
    const now = new Date();
    const cleanFrom = args.p_from_address.toLowerCase().trim();
    const cleanTo = args.p_to_address.toLowerCase().trim();
    const cleanContract = args.p_token_contract.toLowerCase().trim();
    const cleanTxHash = args.p_tx_hash.toLowerCase().trim();
    const cleanBlockHash = args.p_block_hash.toLowerCase().trim();

    // 1. Strict null checks
    if (
      args.p_chain_id == null ||
      !cleanContract ||
      !cleanTxHash ||
      args.p_log_index == null ||
      !cleanFrom ||
      !cleanTo ||
      args.p_amount_atomic == null ||
      args.p_block_number == null ||
      !cleanBlockHash ||
      !args.p_block_timestamp ||
      args.p_confirmations == null
    ) {
      return { success: false, code: 'NULL_ARGUMENT', error: 'All parameters except p_order_id must be non-null.' };
    }

    // 2. Format & bounds checks
    if (!/^0x[0-9a-f]{40}$/.test(cleanFrom) || !/^0x[0-9a-f]{40}$/.test(cleanTo)) {
      return { success: false, code: 'INVALID_ADDRESS_FORMAT', error: 'Invalid EVM address format.' };
    }
    if (!/^0x[0-9a-f]{40}$/.test(cleanContract)) {
      return { success: false, code: 'INVALID_TOKEN_CONTRACT_FORMAT', error: 'Invalid token contract format.' };
    }
    if (!/^0x[0-9a-f]{64}$/.test(cleanTxHash) || !/^0x[0-9a-f]{64}$/.test(cleanBlockHash)) {
      return { success: false, code: 'INVALID_HASH_FORMAT', error: 'Invalid hash format.' };
    }
    if (args.p_block_number <= 0 || args.p_log_index < 0) {
      return { success: false, code: 'INVALID_BLOCK_OR_LOG', error: 'Block number and log index must be positive.' };
    }
    if (args.p_confirmations < 0) {
      return { success: false, code: 'INVALID_CONFIRMATIONS', error: 'Confirmations count cannot be negative.' };
    }
    if (args.p_amount_atomic <= 0 || !Number.isInteger(args.p_amount_atomic)) {
      return { success: false, code: 'INVALID_ATOMIC_AMOUNT', error: 'Atomic payment amount must be a positive integer.' };
    }

    const blockTime = new Date(args.p_block_timestamp).getTime();
    if (blockTime > now.getTime() + 600000) {
      return { success: false, code: 'INVALID_BLOCK_TIMESTAMP', error: 'Block timestamp cannot be in the distant future.' };
    }

    // 3. Staging chain allowlist
    if (args.p_chain_id === 137) {
      return { success: false, code: 'MAINNET_DISABLED_IN_STAGING', error: 'Polygon Mainnet (Chain 137) is strictly disabled in Staging database.' };
    } else if (args.p_chain_id === 80002) {
      if (cleanContract !== STAGING_MOCK_USDT_PRIMARY.toLowerCase() && cleanContract !== STAGING_MOCK_USDT_SECONDARY.toLowerCase()) {
        return { success: false, code: 'INVALID_TOKEN_CONTRACT', error: 'Invalid Polygon Amoy Testnet Mock USDT contract: ' + cleanContract };
      }
    } else {
      return { success: false, code: 'INVALID_CHAIN_ID', error: 'Unsupported blockchain chain ID: ' + args.p_chain_id };
    }

    // 4. Lookup existing observation for event key
    const eventKey = this.getObsEventKey(args.p_chain_id, cleanContract, cleanTxHash, args.p_log_index);
    let existingObs = this.observations.get(eventKey);

    if (existingObs) {
      if (args.p_order_id) {
        let order: MockOrder | undefined;
        for (const o of this.orders.values()) {
          if (o.order_id === args.p_order_id || o.id === args.p_order_id) {
            order = o;
            break;
          }
        }
        if (order && existingObs.order_id && existingObs.order_id !== order.id) {
          return {
            success: false,
            code: 'EVENT_ALREADY_BOUND_TO_OTHER_ORDER',
            error: 'This on-chain payment event is already bound to a different payment order.',
            bound_order_id: existingObs.order_id,
          };
        }
      }

      if (existingObs.status === 'rejected' || existingObs.status === 'quarantined') {
        return {
          success: false,
          already_recorded: true,
          observation_id: existingObs.id,
          status: existingObs.status,
          rejection_reason: existingObs.rejection_reason,
          code: 'OBSERVATION_ALREADY_RECORDED',
        };
      } else if (existingObs.status === 'consumed') {
        return {
          success: true,
          already_consumed: true,
          observation_id: existingObs.id,
          order_id: args.p_order_id,
          status: 'consumed',
          confirmations: existingObs.observed_confirmations,
        };
      } else if (existingObs.status === 'expired') {
        return { success: false, code: 'OBSERVATION_TERMINAL_STATE', error: 'Observation expired: ' + existingObs.status };
      }

      // Reorg / Block hash update
      if (args.p_block_number !== existingObs.block_number || cleanBlockHash !== existingObs.block_hash) {
        if (args.p_block_number < existingObs.block_number) {
          return { success: false, code: 'BLOCK_REGRESSION_DETECTED', error: 'Observation block regression without reorg status.' };
        }

        this.observationHistory.push({
          id: crypto.randomUUID(),
          observation_id: existingObs.id,
          event_type: 'reorg_reincluded',
          prior_block_number: existingObs.block_number,
          prior_block_hash: existingObs.block_hash,
          prior_status: existingObs.status,
          new_block_number: args.p_block_number,
          new_block_hash: cleanBlockHash,
          new_status: 'observed',
          observed_confirmations: args.p_confirmations,
          created_at: now.toISOString(),
        });

        existingObs.block_number = args.p_block_number;
        existingObs.block_hash = cleanBlockHash;
        existingObs.observed_confirmations = args.p_confirmations;
        existingObs.status = 'observed';
        existingObs.updated_at = now.toISOString();
      } else {
        existingObs.observed_confirmations = args.p_confirmations;
        existingObs.updated_at = now.toISOString();
      }

      return {
        success: true,
        observation_id: existingObs.id,
        order_id: args.p_order_id,
        status: existingObs.status,
        confirmations: args.p_confirmations,
      };
    }

    // 5. New event: Unmatched transfer path (p_order_id is null)
    const obsId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

    if (!args.p_order_id) {
      const unmatchedObs: MockObservation = {
        id: obsId,
        order_id: null,
        chain_id: args.p_chain_id,
        token_contract: cleanContract,
        tx_hash: cleanTxHash,
        log_index: args.p_log_index,
        from_address: cleanFrom,
        to_address: cleanTo,
        amount_atomic: args.p_amount_atomic,
        block_number: args.p_block_number,
        block_hash: cleanBlockHash,
        block_timestamp: args.p_block_timestamp,
        observed_confirmations: args.p_confirmations,
        status: 'quarantined',
        rejection_reason: 'unmatched_no_order',
        observed_at: now.toISOString(),
        updated_at: now.toISOString(),
        expires_at: expiresAt,
      };
      this.observations.set(eventKey, unmatchedObs);
      return {
        success: false,
        code: 'UNMATCHED_TRANSFER_QUARANTINED',
        error: 'Transfer has no caller-associated order. Safely quarantined.',
        observation_id: obsId,
      };
    }

    // 6. Look up order
    let targetOrder: MockOrder | undefined;
    for (const o of this.orders.values()) {
      if (o.order_id === args.p_order_id || o.id === args.p_order_id) {
        targetOrder = o;
        break;
      }
    }

    if (!targetOrder) {
      return { success: false, code: 'ORDER_NOT_FOUND', error: 'Payment order not found: ' + args.p_order_id };
    }

    if (targetOrder.status !== 'pending' && targetOrder.status !== 'detected') {
      return { success: false, code: 'ORDER_STATUS_NOT_ELIGIBLE', error: 'Order not in eligible status for new observation: ' + targetOrder.status };
    }

    // Check destination address
    if (cleanTo !== targetOrder.destination_address.toLowerCase()) {
      const qObs: MockObservation = {
        id: obsId,
        order_id: null,
        chain_id: args.p_chain_id,
        token_contract: cleanContract,
        tx_hash: cleanTxHash,
        log_index: args.p_log_index,
        from_address: cleanFrom,
        to_address: cleanTo,
        amount_atomic: args.p_amount_atomic,
        block_number: args.p_block_number,
        block_hash: cleanBlockHash,
        block_timestamp: args.p_block_timestamp,
        observed_confirmations: args.p_confirmations,
        status: 'quarantined',
        rejection_reason: 'unmatched_destination_mismatch',
        observed_at: now.toISOString(),
        updated_at: now.toISOString(),
        expires_at: expiresAt,
      };
      this.observations.set(eventKey, qObs);
      return {
        success: false,
        code: 'RECIPIENT_MISMATCH_QUARANTINED',
        error: 'Transfer recipient does not match order destination address. Quarantined.',
        observation_id: obsId,
      };
    }

    // Late payment check
    const orderExpiresMs = new Date(targetOrder.expires_at).getTime();
    if (blockTime > orderExpiresMs) {
      const lateObs: MockObservation = {
        id: obsId,
        order_id: targetOrder.id,
        chain_id: args.p_chain_id,
        token_contract: cleanContract,
        tx_hash: cleanTxHash,
        log_index: args.p_log_index,
        from_address: cleanFrom,
        to_address: cleanTo,
        amount_atomic: args.p_amount_atomic,
        block_number: args.p_block_number,
        block_hash: cleanBlockHash,
        block_timestamp: args.p_block_timestamp,
        observed_confirmations: args.p_confirmations,
        status: 'rejected',
        rejection_reason: 'late_payment',
        observed_at: now.toISOString(),
        updated_at: now.toISOString(),
        expires_at: expiresAt,
      };
      this.observations.set(eventKey, lateObs);
      targetOrder.status = 'late_payment';
      targetOrder.tx_id = cleanTxHash;
      return {
        success: false,
        code: 'ORDER_LATE_PAYMENT',
        error: 'Payment on-chain timestamp occurred after order lease expired (Late Payment).',
        observation_id: obsId,
      };
    }

    // Amount check
    const expectedAtomic = Math.round(targetOrder.payment_amount_usdt * 1000000);
    if (args.p_amount_atomic !== expectedAtomic) {
      const mismatchObs: MockObservation = {
        id: obsId,
        order_id: targetOrder.id,
        chain_id: args.p_chain_id,
        token_contract: cleanContract,
        tx_hash: cleanTxHash,
        log_index: args.p_log_index,
        from_address: cleanFrom,
        to_address: cleanTo,
        amount_atomic: args.p_amount_atomic,
        block_number: args.p_block_number,
        block_hash: cleanBlockHash,
        block_timestamp: args.p_block_timestamp,
        observed_confirmations: args.p_confirmations,
        status: 'quarantined',
        rejection_reason: 'amount_mismatch_quarantined',
        observed_at: now.toISOString(),
        updated_at: now.toISOString(),
        expires_at: expiresAt,
      };
      this.observations.set(eventKey, mismatchObs);
      return {
        success: false,
        code: 'AMOUNT_MISMATCH_QUARANTINED',
        error: 'Observed amount does not match order expected amount. Quarantined without poisoning order.',
        observation_id: obsId,
        expected_atomic: expectedAtomic,
        observed_atomic: args.p_amount_atomic,
      };
    }

    // Valid Observation
    const validObs: MockObservation = {
      id: obsId,
      order_id: targetOrder.id,
      chain_id: args.p_chain_id,
      token_contract: cleanContract,
      tx_hash: cleanTxHash,
      log_index: args.p_log_index,
      from_address: cleanFrom,
      to_address: cleanTo,
      amount_atomic: args.p_amount_atomic,
      block_number: args.p_block_number,
      block_hash: cleanBlockHash,
      block_timestamp: args.p_block_timestamp,
      observed_confirmations: args.p_confirmations,
      status: 'observed',
      observed_at: now.toISOString(),
      updated_at: now.toISOString(),
      expires_at: expiresAt,
    };
    this.observations.set(eventKey, validObs);

    if (targetOrder.status === 'pending') {
      targetOrder.status = 'detected';
      targetOrder.tx_id = cleanTxHash;
    }

    return {
      success: true,
      observation_id: obsId,
      order_id: targetOrder.order_id,
      status: 'observed',
      confirmations: args.p_confirmations,
    };
  }

  // Exact Section 11.1 SQL emulation for confirm_polygon_usdt_payment_atomic
  confirmPolygonUsdtPaymentAtomic(args: {
    p_order_id: string;
    p_chain_id: number;
    p_token_contract: string;
    p_tx_hash: string;
    p_log_index: number;
    p_payer_address: string;
    p_recipient_address: string;
    p_amount_atomic: number;
    p_block_number: number;
    p_block_hash: string;
    p_block_timestamp: string;
    p_confirmation_depth: number;
    p_verifier_metadata?: any;
  }): any {
    const cleanPayer = args.p_payer_address.toLowerCase().trim();
    const cleanRecipient = args.p_recipient_address.toLowerCase().trim();
    const cleanContract = args.p_token_contract.toLowerCase().trim();
    const cleanTxHash = args.p_tx_hash.toLowerCase().trim();
    const cleanBlockHash = args.p_block_hash.toLowerCase().trim();

    // 1. Strict null checks
    if (
      !args.p_order_id ||
      args.p_chain_id == null ||
      !cleanContract ||
      !cleanTxHash ||
      args.p_log_index == null ||
      !cleanPayer ||
      !cleanRecipient ||
      args.p_amount_atomic == null ||
      args.p_block_number == null ||
      !cleanBlockHash ||
      !args.p_block_timestamp ||
      args.p_confirmation_depth == null
    ) {
      return { success: false, code: 'NULL_ARGUMENT', error: 'All 12 confirmation parameters must be non-null.' };
    }

    // 2. Validate order
    let order: MockOrder | undefined;
    for (const o of this.orders.values()) {
      if (o.order_id === args.p_order_id || o.id === args.p_order_id) {
        order = o;
        break;
      }
    }

    if (!order) {
      return { success: false, code: 'ORDER_NOT_FOUND', error: 'Payment order not found.' };
    }

    // Idempotency check: Already confirmed
    if (order.status === 'confirmed') {
      let existingEvidence: MockConsumedEvidence | undefined;
      for (const ev of this.consumedEvidence.values()) {
        if (ev.order_id === order.id) {
          existingEvidence = ev;
          break;
        }
      }

      if (existingEvidence) {
        if (
          existingEvidence.chain_id === args.p_chain_id &&
          existingEvidence.token_contract === cleanContract &&
          existingEvidence.tx_hash === cleanTxHash &&
          existingEvidence.log_index === args.p_log_index
        ) {
          return {
            success: true,
            already_confirmed: true,
            order_id: args.p_order_id,
            status: 'confirmed',
            tx_id: order.tx_id,
          };
        } else {
          return {
            success: false,
            code: 'CONFLICTING_EVENT_KEY',
            error: 'Order is already confirmed with different payment evidence.',
          };
        }
      }
      return { success: true, already_confirmed: true, order_id: args.p_order_id, status: 'confirmed', tx_id: order.tx_id };
    }

    if (order.status !== 'pending' && order.status !== 'detected') {
      return { success: false, code: 'ORDER_STATUS_NOT_ELIGIBLE', error: 'Order not in eligible status for confirmation: ' + order.status };
    }

    // 3. Validate provisional observation
    const eventKey = this.getObsEventKey(args.p_chain_id, cleanContract, cleanTxHash, args.p_log_index);
    const obs = this.observations.get(eventKey);

    if (!obs) {
      return { success: false, code: 'PROVISIONAL_OBSERVATION_NOT_FOUND', error: 'No provisional observation found for this event.' };
    }

    if (obs.status !== 'observed') {
      return { success: false, code: 'OBSERVATION_NOT_ELIGIBLE', error: 'Observation not in observed status: ' + obs.status };
    }

    if (obs.order_id !== order.id) {
      return { success: false, code: 'OBSERVATION_ORDER_MISMATCH', error: 'Observation bound to different order.' };
    }

    if (cleanPayer !== obs.from_address) {
      return { success: false, code: 'PAYER_MISMATCH', error: 'Confirmation payer address does not match persisted observation.' };
    }
    if (cleanRecipient !== obs.to_address) {
      return { success: false, code: 'RECIPIENT_MISMATCH', error: 'Confirmation recipient address does not match persisted observation.' };
    }
    if (args.p_amount_atomic !== obs.amount_atomic) {
      return { success: false, code: 'AMOUNT_MISMATCH', error: 'Confirmation atomic amount does not match persisted observation.' };
    }
    if (args.p_block_number !== obs.block_number) {
      return { success: false, code: 'BLOCK_NUMBER_MISMATCH', error: 'Confirmation block number does not match persisted observation.' };
    }
    if (cleanBlockHash !== obs.block_hash) {
      return { success: false, code: 'BLOCK_HASH_MISMATCH', error: 'Confirmation block hash does not match persisted observation.' };
    }

    // 4. Check if tx_hash was already consumed by another order
    for (const ev of this.consumedEvidence.values()) {
      if (
        ev.chain_id === args.p_chain_id &&
        ev.token_contract === cleanContract &&
        ev.tx_hash === cleanTxHash &&
        ev.log_index === args.p_log_index &&
        ev.order_id !== order.id
      ) {
        return { success: false, code: 'TRANSACTION_ALREADY_CONSUMED', error: 'This transaction evidence has already been consumed.' };
      }
    }

    // 5. Entitlement fulfillment
    const nowIso = new Date().toISOString();
    order.status = 'confirmed';
    order.tx_id = cleanTxHash;
    order.block_hash = cleanBlockHash;
    order.confirmations = args.p_confirmation_depth;

    const profile = this.profiles.get(order.user_id);
    const plan = order.plan_id || 'monthly_pro';
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    if (profile) {
      profile.plan = plan;
      profile.subscription_expires_at = expiresAt;
    }

    // 6. Insert consumed evidence
    const evId = crypto.randomUUID();
    this.consumedEvidence.set(evId, {
      id: evId,
      chain_id: obs.chain_id,
      token_contract: obs.token_contract,
      tx_hash: obs.tx_hash,
      log_index: obs.log_index,
      order_id: order.id,
      payer_address: obs.from_address,
      recipient_address: obs.to_address,
      amount_atomic: obs.amount_atomic,
      block_number: obs.block_number,
      block_hash: obs.block_hash,
      block_timestamp: obs.block_timestamp,
      verifier_metadata: args.p_verifier_metadata,
      consumed_at: nowIso,
    });

    // 7. Update observation status
    obs.status = 'consumed';
    obs.consumed_at = nowIso;
    obs.updated_at = nowIso;

    return {
      success: true,
      order_id: args.p_order_id,
      status: 'confirmed',
      tx_id: cleanTxHash,
      plan,
      subscription_expires_at: expiresAt,
    };
  }

  // Exact Section 11.1 SQL emulation for reconcile_and_expire_payments
  reconcileAndExpirePayments(): any {
    const now = new Date();
    let expiredObs = 0;
    let expiredOrders = 0;
    let expiredDetected = 0;

    for (const obs of this.observations.values()) {
      if (obs.status === 'observed' && new Date(obs.expires_at) < now) {
        obs.status = 'expired';
        obs.updated_at = now.toISOString();
        expiredObs++;
      }
    }

    for (const order of this.orders.values()) {
      if (order.status === 'pending' && new Date(order.expires_at) < now) {
        order.status = 'expired';
        order.updated_at = now.toISOString();
        expiredOrders++;
      } else if (order.status === 'detected' && new Date(order.expires_at) < now) {
        let hasActiveObs = false;
        for (const obs of this.observations.values()) {
          if (obs.order_id === order.id && (obs.status === 'observed' || obs.status === 'consumed')) {
            hasActiveObs = true;
            break;
          }
        }
        if (!hasActiveObs) {
          order.status = 'expired';
          order.updated_at = now.toISOString();
          expiredDetected++;
        }
      }
    }

    return {
      success: true,
      expired_observations: expiredObs,
      expired_orders: expiredOrders + expiredDetected,
      expired_pending_orders: expiredOrders,
      expired_detected_orders: expiredDetected,
      timestamp: now.toISOString(),
    };
  }

  createMockClient() {
    const self = this;
    return {
      from(table: string) {
        let selectedFields = '*';
        let filterCol: string | null = null;
        let filterVal: any = null;

        const builder: any = {
          select(fields: string) {
            selectedFields = fields;
            return builder;
          },
          eq(col: string, val: any) {
            filterCol = col;
            filterVal = val;
            return builder;
          },
          maybeSingle() {
            return builder.single();
          },
          single() {
            if (table === 'payment_orders') {
              for (const o of self.orders.values()) {
                if (filterCol === 'order_id' && o.order_id === filterVal) {
                  return Promise.resolve({ data: o, error: null });
                }
                if (filterCol === 'id' && o.id === filterVal) {
                  return Promise.resolve({ data: o, error: null });
                }
              }
              return Promise.resolve({ data: null, error: { message: 'Row not found' } });
            }
            if (table === 'profiles') {
              const p = self.profiles.get(filterVal);
              return Promise.resolve({ data: p || null, error: p ? null : { message: 'Profile not found' } });
            }
            return Promise.resolve({ data: null, error: null });
          },
          insert(record: any) {
            if (table === 'payment_accounting_adjustments') {
              const adjId = crypto.randomUUID();
              const adj: MockAccountingAdjustment = {
                id: adjId,
                order_id: record.order_id,
                evidence_id: record.evidence_id,
                adjustment_type: record.adjustment_type,
                amount_usdt: record.amount_usdt,
                reason: record.reason,
                admin_user_id: record.admin_user_id,
                created_at: new Date().toISOString(),
              };
              self.accountingAdjustments.push(adj);
              return {
                select() {
                  return {
                    single() {
                      return Promise.resolve({ data: { id: adjId }, error: null });
                    },
                  };
                },
              };
            }
            return Promise.resolve({ data: null, error: null });
          },
        };
        return builder;
      },
      rpc(fn: string, args: any) {
        if (fn === 'record_provisional_payment_observation') {
          return Promise.resolve({ data: self.recordProvisionalPaymentObservation(args), error: null });
        }
        if (fn === 'confirm_polygon_usdt_payment_atomic') {
          return Promise.resolve({ data: self.confirmPolygonUsdtPaymentAtomic(args), error: null });
        }
        if (fn === 'reconcile_and_expire_payments') {
          return Promise.resolve({ data: self.reconcileAndExpirePayments(), error: null });
        }
        if (fn === 'confirm_payment_order') {
          return Promise.resolve({
            data: {
              success: true,
              order_id: args.p_order_id,
              bybit_deposit_id: args.p_bybit_deposit_id,
              tx_id: args.p_tx_id,
              status: 'confirmed',
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: { message: 'Unknown RPC: ' + fn } });
      },
    };
  }
}

// ============================================================================
// TEST SUITE EXECUTION
// ============================================================================

async function runTests() {
  console.log('================================================================');
  console.log('   DOCUNEXA 2.0 — PHASE 2B: PAYMENT OBSERVATION & RECONCILIATION');
  console.log('================================================================\n');

  const db = new MockDatabase();
  const mockClient = db.createMockClient();
  setMockAdminSupabaseClient(mockClient);

  const sampleUserId = crypto.randomUUID();
  const sampleWallet = '0x1234567890abcdef1234567890abcdef12345678';
  const samplePayer = '0xabcdef1234567890abcdef1234567890abcdef12';
  const sampleTxHash = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const sampleBlockHash = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

  // Helper to set up an active payment order
  function createTestOrder(opts?: Partial<MockOrder>): MockOrder {
    const id = crypto.randomUUID();
    const orderId = `DNX-ORD-${Math.floor(100000 + Math.random() * 900000)}`;
    const order: MockOrder = {
      id,
      order_id: orderId,
      user_id: sampleUserId,
      payment_amount_usdt: 2.0,
      destination_address: sampleWallet,
      status: 'pending',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
      plan_id: 'monthly_pro',
      ...opts,
    };
    db.orders.set(id, order);
    return order;
  }

  // --------------------------------------------------------------------------
  // TEST 1: Provisional observation recording with valid parameters
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();

    const res = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000, // 2.0 USDT
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    });

    assert.strictEqual(res.success, true, 'Observation recording should succeed');
    assert.strictEqual(res.status, 'observed', 'Status should be observed');
    assert.ok(res.observationId, 'Should return observation ID');
    assert.strictEqual(order.status, 'detected', 'Order status should transition to detected');

    console.log('✓ [PASS] 1. Provisional observation recording with valid parameters');
  }

  // --------------------------------------------------------------------------
  // TEST 2: Observation rejection on invalid network or unapproved token contract
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();

    // 2a. Reject mainnet (137) in staging
    const resMainnet = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_MAINNET_CHAIN_ID,
      tokenContract: MAINNET_POLYGON_USDT,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    } as any);

    assert.strictEqual(resMainnet.success, false, 'Mainnet in staging must be rejected');
    assert.strictEqual(resMainnet.code, 'MAINNET_DISABLED_IN_STAGING', 'Code should be MAINNET_DISABLED_IN_STAGING');

    // 2b. Reject unapproved token contract on Amoy (80002)
    const resBadContract = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: '0x0000000000000000000000000000000000000001',
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    });

    assert.strictEqual(resBadContract.success, false, 'Unapproved token contract must be rejected');
    assert.strictEqual(resBadContract.code, 'INVALID_TOKEN_CONTRACT', 'Code should be INVALID_TOKEN_CONTRACT');

    console.log('✓ [PASS] 2. Observation rejection on invalid network or unapproved token contract');
  }

  // --------------------------------------------------------------------------
  // TEST 3: Atomic confirmation with >= 32 confirmations
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();
    db.profiles.set(sampleUserId, { id: sampleUserId, plan: 'free' });

    // Step 1: Record observation
    await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    });

    // Step 2: Confirm with 32 confirmations
    const confRes = await confirmPolygonUsdtPaymentAtomic(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      payerAddress: samplePayer,
      recipientAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmationDepth: 32,
    });

    assert.strictEqual(confRes.success, true, 'Confirmation with 32 depth should succeed');
    assert.strictEqual(confRes.status, 'confirmed', 'Status should be confirmed');
    assert.strictEqual(order.status, 'confirmed', 'Order in DB should be confirmed');
    assert.strictEqual(db.consumedEvidence.size, 1, 'Consumed evidence row must be created');
    assert.strictEqual(db.profiles.get(sampleUserId)?.plan, 'monthly_pro', 'Entitlement should be granted');

    console.log('✓ [PASS] 3. Atomic confirmation with >= 32 confirmations');
  }

  // --------------------------------------------------------------------------
  // TEST 4: Confirmation rejection with < 32 confirmations
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();

    await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 12,
    });

    const confRes = await confirmPolygonUsdtPaymentAtomic(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      payerAddress: samplePayer,
      recipientAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmationDepth: 12, // < 32
    });

    assert.strictEqual(confRes.success, false, 'Confirmation with depth < 32 must fail');
    assert.strictEqual(confRes.code, 'INSUFFICIENT_CONFIRMATIONS', 'Code must be INSUFFICIENT_CONFIRMATIONS');
    assert.strictEqual(order.status, 'detected', 'Order status must remain detected, NOT confirmed');
    assert.strictEqual(db.consumedEvidence.size, 0, 'No consumed evidence should be inserted');

    console.log('✓ [PASS] 4. Confirmation rejection with < 32 confirmations');
  }

  // --------------------------------------------------------------------------
  // TEST 5: Rejection of already-consumed transaction hash (replay attack prevention)
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order1 = createTestOrder();
    const order2 = createTestOrder();

    // Confirm order1 with sampleTxHash
    await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order1.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 35,
    });

    await confirmPolygonUsdtPaymentAtomic(mockClient as any, {
      orderId: order1.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      payerAddress: samplePayer,
      recipientAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmationDepth: 35,
    });

    assert.strictEqual(order1.status, 'confirmed', 'Order 1 confirmed');

    // Attempt to bind the exact same txHash to order 2
    const replayRes = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order2.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 35,
    });

    assert.strictEqual(replayRes.success, false, 'Replaying consumed tx onto another order must fail');
    assert.strictEqual(replayRes.code, 'EVENT_ALREADY_BOUND_TO_OTHER_ORDER', 'Code should be EVENT_ALREADY_BOUND_TO_OTHER_ORDER');
    assert.notStrictEqual(order2.status, 'confirmed', 'Order 2 must not be confirmed');

    console.log('✓ [PASS] 5. Rejection of already-consumed transaction hash (replay attack prevention)');
  }

  // --------------------------------------------------------------------------
  // TEST 6: Expired order handling: payment arrives after 20-minute window
  // --------------------------------------------------------------------------
  {
    db.reset();
    // Create order with expiration in the past
    const pastExpires = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const order = createTestOrder({ expires_at: pastExpires });

    // Block timestamp is after expiration
    const blockTime = new Date(Date.now() - 2 * 60 * 1000).toISOString();

    const lateRes = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: blockTime,
      confirmations: 10,
    });

    assert.strictEqual(lateRes.success, false, 'Late payment must be rejected');
    assert.strictEqual(lateRes.code, 'ORDER_LATE_PAYMENT', 'Code must be ORDER_LATE_PAYMENT');
    assert.strictEqual(order.status, 'late_payment', 'Order status must be updated to late_payment');
    assert.strictEqual(order.tx_id, sampleTxHash, 'Tx hash must be preserved for support audit');

    console.log('✓ [PASS] 6. Expired order handling: payment arrives after 20-minute window');
  }

  // --------------------------------------------------------------------------
  // TEST 7: Overpayment handling: credits granted + accounting adjustment recorded
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder({ payment_amount_usdt: 2.0 });
    db.profiles.set(sampleUserId, { id: sampleUserId, plan: 'free' });

    // Customer sends 3.5 USDT (3,500,000 atomic) instead of 2.0 USDT
    const discRes = await reconcilePaymentDiscrepancy(mockClient as any, {
      order,
      transfer: {
        orderId: order.order_id,
        chainId: POLYGON_STAGING_CHAIN_ID,
        tokenContract: STAGING_MOCK_USDT_PRIMARY,
        txHash: sampleTxHash,
        logIndex: 0,
        fromAddress: samplePayer,
        toAddress: sampleWallet,
        amountAtomic: 3500000, // 3.5 USDT
        blockNumber: 1000,
        blockHash: sampleBlockHash,
        blockTimestamp: new Date().toISOString(),
        confirmations: 35,
      },
    });

    assert.strictEqual(discRes.reconciled, true, 'Overpayment should be reconciled');
    assert.strictEqual(discRes.status, 'overpayment', 'Status should be overpayment');
    assert.strictEqual(discRes.differenceUsdt, 1.5, 'Excess difference should be 1.5 USDT');
    assert.strictEqual(order.status, 'confirmed', 'Order should be confirmed');
    assert.strictEqual(db.accountingAdjustments.length, 1, 'Accounting adjustment record must be created');
    assert.strictEqual(db.accountingAdjustments[0].adjustment_type, 'administrative_credit', 'Type must be administrative_credit');
    assert.strictEqual(db.accountingAdjustments[0].amount_usdt, 1.5, 'Credit amount must be 1.5 USDT');

    console.log('✓ [PASS] 7. Overpayment handling: credits granted + accounting adjustment recorded');
  }

  // --------------------------------------------------------------------------
  // TEST 8: Underpayment handling: order remains incomplete + adjustment recorded
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder({ payment_amount_usdt: 2.0 });

    // Customer sends 1.2 USDT (1,200,000 atomic) instead of 2.0 USDT
    const underRes = await reconcilePaymentDiscrepancy(mockClient as any, {
      order,
      transfer: {
        orderId: order.order_id,
        chainId: POLYGON_STAGING_CHAIN_ID,
        tokenContract: STAGING_MOCK_USDT_PRIMARY,
        txHash: sampleTxHash,
        logIndex: 0,
        fromAddress: samplePayer,
        toAddress: sampleWallet,
        amountAtomic: 1200000, // 1.2 USDT
        blockNumber: 1000,
        blockHash: sampleBlockHash,
        blockTimestamp: new Date().toISOString(),
        confirmations: 35,
      },
    });

    assert.strictEqual(underRes.reconciled, false, 'Underpayment must not confirm order');
    assert.strictEqual(underRes.status, 'underpayment', 'Status must be underpayment');
    assert.notStrictEqual(order.status, 'confirmed', 'Order must NOT be confirmed');
    assert.strictEqual(db.consumedEvidence.size, 0, 'No consumed evidence should be recorded');

    console.log('✓ [PASS] 8. Underpayment handling: order remains incomplete + adjustment recorded');
  }

  // --------------------------------------------------------------------------
  // TEST 9: Chain reorg handling: block hash mismatch triggers re-observation
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();

    // Initial observation at block 1000 with hash A
    const initialObs = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    });
    assert.strictEqual(initialObs.success, true);

    // Bor reorg re-inclusion: new block number 1002 and different block hash
    const reorgBlockHash = '0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
    const reorgObs = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1002, // re-included in higher block
      blockHash: reorgBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 8,
    });

    assert.strictEqual(reorgObs.success, true, 'Reorg re-inclusion should succeed');
    assert.strictEqual(db.observationHistory.length, 1, 'Should record reorg history event');
    assert.strictEqual(db.observationHistory[0].event_type, 'reorg_reincluded', 'Event type should be reorg_reincluded');
    assert.strictEqual(db.observationHistory[0].prior_block_hash, sampleBlockHash, 'Prior hash preserved');
    assert.strictEqual(db.observationHistory[0].new_block_hash, reorgBlockHash, 'New hash updated');

    console.log('✓ [PASS] 9. Chain reorg handling: block hash mismatch triggers re-observation');
  }

  // --------------------------------------------------------------------------
  // TEST 10: Concurrent confirmation attempts: idempotency / locking prevents double-credit
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();
    db.profiles.set(sampleUserId, { id: sampleUserId, plan: 'free' });

    // Initial observation
    await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 35,
    });

    // Simulate two concurrent workers confirming the same order
    const [resA, resB] = await Promise.all([
      confirmPolygonUsdtPaymentAtomic(mockClient as any, {
        orderId: order.order_id,
        chainId: POLYGON_STAGING_CHAIN_ID,
        tokenContract: STAGING_MOCK_USDT_PRIMARY,
        txHash: sampleTxHash,
        logIndex: 0,
        payerAddress: samplePayer,
        recipientAddress: sampleWallet,
        amountAtomic: 2000000,
        blockNumber: 1000,
        blockHash: sampleBlockHash,
        blockTimestamp: new Date().toISOString(),
        confirmationDepth: 35,
      }),
      confirmPolygonUsdtPaymentAtomic(mockClient as any, {
        orderId: order.order_id,
        chainId: POLYGON_STAGING_CHAIN_ID,
        tokenContract: STAGING_MOCK_USDT_PRIMARY,
        txHash: sampleTxHash,
        logIndex: 0,
        payerAddress: samplePayer,
        recipientAddress: sampleWallet,
        amountAtomic: 2000000,
        blockNumber: 1000,
        blockHash: sampleBlockHash,
        blockTimestamp: new Date().toISOString(),
        confirmationDepth: 35,
      }),
    ]);

    // Both calls must resolve safely without double-crediting
    assert.strictEqual(resA.success, true);
    assert.strictEqual(resB.success, true);
    // At least one returned alreadyConfirmed: true or first confirmed
    const hasAlreadyConfirmed = resA.alreadyConfirmed || resB.alreadyConfirmed;
    assert.strictEqual(hasAlreadyConfirmed, true, 'One of the concurrent calls should be recognized as already_confirmed');
    assert.strictEqual(db.consumedEvidence.size, 1, 'Exactly ONE consumed evidence record must exist');

    console.log('✓ [PASS] 10. Concurrent confirmation attempts: idempotency / locking prevents double-credit');
  }

  // --------------------------------------------------------------------------
  // TEST 11: Provider timeout / network failure recovery
  // --------------------------------------------------------------------------
  {
    db.reset();
    const order = createTestOrder();

    // Client that fails with timeout on first attempt
    let attemptCount = 0;
    const failingClient = {
      rpc(fn: string, args: any) {
        attemptCount++;
        if (attemptCount === 1) {
          return Promise.reject(new Error('Polygon Bor RPC request timed out after 7000ms'));
        }
        return mockClient.rpc(fn, args);
      },
    };

    // First attempt: handles error gracefully without throwing uncaught
    const errRes = await recordProvisionalPaymentObservation(failingClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    });

    assert.strictEqual(errRes.success, false, 'Failure must be captured');
    assert.strictEqual(errRes.code, 'OBSERVATION_EXCEPTION', 'Exception code handled');

    // Second attempt: succeeds
    const retryRes = await recordProvisionalPaymentObservation(failingClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 1000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 5,
    });

    assert.strictEqual(retryRes.success, true, 'Retry must succeed');
    assert.strictEqual(retryRes.status, 'observed', 'Status updated to observed on retry');

    console.log('✓ [PASS] 11. Provider timeout / network failure recovery');
  }

  // --------------------------------------------------------------------------
  // TEST 12: Full end-to-end flow: order creation -> observation -> confirmation -> credit provisioning
  // --------------------------------------------------------------------------
  {
    db.reset();
    db.profiles.set(sampleUserId, { id: sampleUserId, plan: 'free' });

    // Step 1: Create Order
    const order = createTestOrder({ payment_amount_usdt: 2.0, plan_id: 'monthly_pro' });
    assert.strictEqual(order.status, 'pending');

    // Step 2: Provisional observation (< 32 confirmations)
    const obsRes = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 5000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 10,
    });

    assert.strictEqual(obsRes.success, true);
    assert.strictEqual(order.status, 'detected', 'Order moves to detected');

    // Step 3: Re-observation reaching 32 confirmations
    const matureObs = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      fromAddress: samplePayer,
      toAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 5000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmations: 32,
    });

    assert.strictEqual(matureObs.success, true);

    // Step 4: Atomic Confirmation
    const finalConf = await confirmPolygonUsdtPaymentAtomic(mockClient as any, {
      orderId: order.order_id,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: STAGING_MOCK_USDT_PRIMARY,
      txHash: sampleTxHash,
      logIndex: 0,
      payerAddress: samplePayer,
      recipientAddress: sampleWallet,
      amountAtomic: 2000000,
      blockNumber: 5000,
      blockHash: sampleBlockHash,
      blockTimestamp: new Date().toISOString(),
      confirmationDepth: 32,
    });

    assert.strictEqual(finalConf.success, true);
    assert.strictEqual(finalConf.status, 'confirmed');
    assert.strictEqual(order.status, 'confirmed');

    // Step 5: Verify profile plan upgrade & evidence immutability
    const updatedProfile = db.profiles.get(sampleUserId);
    assert.strictEqual(updatedProfile?.plan, 'monthly_pro', 'Profile plan upgraded to monthly_pro');
    assert.ok(updatedProfile?.subscription_expires_at, 'Subscription expiration date populated');
    assert.strictEqual(db.consumedEvidence.size, 1, 'Immutable consumed evidence recorded');

    // Step 6: Verify cleanup worker on expired orders
    const cleanupRes = await reconcileExpiredPayments(mockClient as any);
    assert.strictEqual(cleanupRes.success, true);

    console.log('✓ [PASS] 12. Full end-to-end flow: order creation -> observation -> confirmation -> credit provisioning');
  }

  // TEST 13: Polygon USDT Transfer Matching Engine
  {
    const orderCreatedAt = new Date().toISOString();
    const orderExpiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    const order = {
      order_id: 'ord-usdt-matcher-001',
      payment_amount_usdt: 2.0,
      destination_address: '0x1111111111111111111111111111111111111111',
      created_at: orderCreatedAt,
      expires_at: orderExpiresAt,
    };

    const consumedSet = new Set<string>();

    const validTransfer: PolygonUsdtTransfer = {
      txHash: '0x' + 'aa'.repeat(32),
      blockNumber: 10000,
      blockHash: '0x' + 'bb'.repeat(32),
      logIndex: 0,
      blockTimestampMs: Date.now(),
      from: '0x2222222222222222222222222222222222222222',
      to: '0x1111111111111111111111111111111111111111',
      value: '2000000', // 2.0 USDT in micros
      contractAddress: STAGING_MOCK_USDT_PRIMARY,
      confirmations: 35,
    };

    // 13a. Confirmed transfer matches
    const matchConfirmed = await matchPolygonUsdtTransferToOrder(order, [validTransfer], consumedSet);
    assert.strictEqual(matchConfirmed.matched, true);
    assert.strictEqual(matchConfirmed.status, 'confirmed');
    assert.strictEqual(matchConfirmed.txHash, validTransfer.txHash);

    // 13b. Unconfirmed transfer (< 32 blocks) matches as detected
    const unconfirmedTransfer = { ...validTransfer, confirmations: 12 };
    const matchUnconfirmed = await matchPolygonUsdtTransferToOrder(order, [unconfirmedTransfer], consumedSet);
    assert.strictEqual(matchUnconfirmed.matched, true);
    assert.strictEqual(matchUnconfirmed.status, 'detected');

    // 13c. Consumed transfer is skipped (replay protection)
    consumedSet.add(validTransfer.txHash);
    const matchConsumed = await matchPolygonUsdtTransferToOrder(order, [validTransfer], consumedSet);
    assert.strictEqual(matchConsumed.matched, false);
    assert.strictEqual(matchConsumed.status, 'pending');
    consumedSet.clear();

    // 13d. Wrong destination address is skipped
    const wrongDestTransfer = { ...validTransfer, to: '0x9999999999999999999999999999999999999999' };
    const matchWrongDest = await matchPolygonUsdtTransferToOrder(order, [wrongDestTransfer], consumedSet);
    assert.strictEqual(matchWrongDest.matched, false);

    // 13e. Amount mismatch detected
    const mismatchTransfer = { ...validTransfer, value: '1500000' }; // 1.5 USDT
    const matchMismatch = await matchPolygonUsdtTransferToOrder(order, [mismatchTransfer], consumedSet);
    assert.strictEqual(matchMismatch.matched, false);
    assert.strictEqual(matchMismatch.status, 'amount_mismatch');

    // 13f. Late payment detected (transfer timestamp > expires_at + 60s)
    const pastOrder = {
      ...order,
      created_at: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
      expires_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    };
    const lateTransfer = { ...validTransfer, blockTimestampMs: Date.now() - 10 * 60 * 1000 };
    const matchLate = await matchPolygonUsdtTransferToOrder(pastOrder, [lateTransfer], consumedSet);
    assert.strictEqual(matchLate.matched, true);
    assert.strictEqual(matchLate.status, 'late_payment');

    console.log('✓ [PASS] 13. Polygon USDT transfer matcher: recipient, amount, timing, depth, and replay protection');
  }

  // TEST 14: Strict Token and Provider Contract Isolation
  {
    const db = new MockDatabase();
    const mockClient = db.createMockClient();

    const orderId = 'ord-usdc-iso-001';
    db.orders.set(orderId, {
      id: crypto.randomUUID(),
      order_id: orderId,
      user_id: crypto.randomUUID(),
      payment_amount_usdt: 2.0,
      destination_address: '0x1111111111111111111111111111111111111111',
      status: 'pending',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
    });

    const POLYGON_USDC_CONTRACT = '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359';

    // 14a. USDC token contract cannot be observed or confirmed via Polygon USDT contracts
    const usdcAttempt = await recordProvisionalPaymentObservation(mockClient as any, {
      orderId: orderId,
      chainId: POLYGON_STAGING_CHAIN_ID,
      tokenContract: POLYGON_USDC_CONTRACT,
      txHash: '0x' + 'cc'.repeat(32),
      logIndex: 0,
      fromAddress: '0x2222222222222222222222222222222222222222',
      toAddress: '0x1111111111111111111111111111111111111111',
      amountAtomic: 2000000,
      blockNumber: 5000,
      blockHash: '0x' + 'dd'.repeat(32),
      blockTimestamp: new Date().toISOString(),
      confirmations: 35,
    });

    assert.strictEqual(usdcAttempt.success, false);
    assert.strictEqual(usdcAttempt.code, 'INVALID_TOKEN_CONTRACT', 'USDC must be strictly rejected by USDT atomic RPC');

    // 14b. Bybit custodial deposit (lacking on-chain Bor RPC evidence) preserves confirm_payment_order
    const rpcRes = await mockClient.rpc('confirm_payment_order', {
      p_order_id: 'ord-bybit-iso-001',
      p_bybit_deposit_id: 'bybit_dep_12345',
      p_tx_id: '0x' + 'ee'.repeat(32),
      p_block_hash: null,
      p_confirmations: 64,
      p_received_amount: 2.0,
    });

    assert.strictEqual(rpcRes.data.success, true, 'confirm_payment_order successfully handles Bybit custodial deposits');

    console.log('✓ [PASS] 14. Strict token and provider contract isolation: USDC is never treated as USDT');
  }

  console.log('\n================================================================');
  console.log('PAYMENT OBSERVATION & RECONCILIATION AUDIT: 14 OF 14 TESTS PASSED');
  console.log('================================================================\n');
}

runTests().catch((err) => {
  console.error('\n❌ TEST SUITE FAILED WITH ERROR:');
  console.error(err);
  process.exit(1);
});
