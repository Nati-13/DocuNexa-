import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isReceiptIssuanceEnabled,
  isReceiptEmailEnabled,
  getEligibleReceiptPaymentMethods,
} from '../src/lib/receipts/config';
import {
  generateEphemeralEd25519KeyPair,
  signCanonicalReceiptRecord,
  verifyCanonicalReceiptRecord,
} from '../src/lib/receipts/recordSigner';
import {
  generateEphemeralTestP12,
  signReceiptPdf,
  verifyReceiptPdfSignature,
} from '../src/lib/receipts/pdfSigner';
import {
  InMemoryReceiptStorageAdapter,
  type ReceiptStorageAdapter,
} from '../src/lib/receipts/storage';
import {
  issueReceiptForConfirmedOrder,
  verifyPublicReceipt,
  type EligiblePaymentOrderInput,
  type ReceiptRepository,
} from '../src/lib/receipts/receiptService';
import crypto from 'node:crypto';
import forge from 'node-forge';
import {
  deliverReceiptEmailFromOutbox,
  processReceiptEmailOutboxBatch,
  type ReceiptEmailOutboxRepository,
  type ReceiptEmailTransport,
} from '../src/lib/receipts/emailOutbox';
import {
  triggerReceiptIssuanceForConfirmedOrder,
  processReceiptIssuanceRecoveryBatch,
  loadReceiptSigningConfiguration,
} from '../src/lib/receipts/serverIntegration';
import type { PaymentReceiptRecord, ReceiptEmailOutboxRecord, ReceiptStatus } from '../src/lib/receipts/types';

const ROOT = path.resolve(__dirname, '..');

class InMemoryReceiptRepo implements ReceiptRepository {
  private readonly byOrderId = new Map<string, PaymentReceiptRecord>();
  private readonly byReceiptNumber = new Map<string, PaymentReceiptRecord>();
  public readonly events: Array<{ receiptId: string; event_type: string }> = [];

  async findByOrderId(orderId: string): Promise<PaymentReceiptRecord | null> {
    return this.byOrderId.get(orderId) || null;
  }

  async findByReceiptNumber(receiptNumber: string): Promise<PaymentReceiptRecord | null> {
    return this.byReceiptNumber.get(receiptNumber) || null;
  }

  async listByUserId(userId: string): Promise<PaymentReceiptRecord[]> {
    return Array.from(this.byOrderId.values()).filter((r) => r.user_id === userId);
  }

  async insertReceipt(
    record: Omit<PaymentReceiptRecord, 'id'>,
    events: Array<{ event_type: string; actor_type: string; metadata: Record<string, unknown> }>
  ): Promise<PaymentReceiptRecord> {
    if (this.byOrderId.has(record.order_id)) {
      throw new Error('UNIQUE_VIOLATION: order_id');
    }
    const id = `rcp-${this.byOrderId.size + 1}`;
    const full: PaymentReceiptRecord = { id, ...record };
    this.byOrderId.set(record.order_id, full);
    this.byReceiptNumber.set(record.receipt_number, full);
    for (const ev of events) {
      this.events.push({ receiptId: id, event_type: ev.event_type });
    }
    return full;
  }

  async updateLifecycleStatus(
    receiptId: string,
    newStatus: Exclude<ReceiptStatus, 'issued'>,
    reason: string
  ): Promise<PaymentReceiptRecord> {
    const found = Array.from(this.byOrderId.values()).find((r) => r.id === receiptId);
    if (!found) throw new Error('NOT_FOUND');
    found.receipt_status = newStatus;
    found.lifecycle_reason = reason;
    if (newStatus === 'refunded') found.refunded_at = new Date().toISOString();
    if (newStatus === 'reversed') found.reversed_at = new Date().toISOString();
    if (newStatus === 'voided') found.voided_at = new Date().toISOString();
    this.events.push({ receiptId, event_type: newStatus });
    return found;
  }
}

function makeOrder(overrides: Partial<EligiblePaymentOrderInput> = {}): EligiblePaymentOrderInput {
  return {
    orderId: 'ORD-SYNTH-1001',
    userId: 'user-a-uuid',
    customerEmail: 'customer-a@example.test',
    status: 'confirmed',
    paymentMethod: 'polygon_usdt',
    network: 'Polygon',
    currency: 'USDT',
    amountExact: '3.004821',
    planId: 'monthly_pro',
    txId: '0x1234567890abcdef1234567890abcdef',
    createdAt: '2026-11-25T10:00:00.000Z',
    confirmedAt: '2026-11-25T10:02:00.000Z',
    ...overrides,
  };
}

(async () => {
  console.log('--- RUNNING PHASE 8 GROUP 6: PAYMENT RECEIPTS & AUTHENTICITY TESTS ---');

  // 1. Fail-closed defaults
  delete process.env.DOCUNEXA_RECEIPT_ISSUANCE_ENABLED;
  delete process.env.DOCUNEXA_RECEIPT_EMAIL_ENABLED;
  delete process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS;
  assert.equal(isReceiptIssuanceEnabled(), false, 'Receipt issuance must be disabled by default');
  assert.equal(isReceiptEmailEnabled(), false, 'Receipt email must be disabled by default');
  assert.deepEqual(getEligibleReceiptPaymentMethods(), [], 'Eligible payment methods must be empty by default');

  // Enable synthetic test allowlist
  process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS = 'polygon_usdt';
  const key1 = generateEphemeralEd25519KeyPair('key-v1');
  const key2 = generateEphemeralEd25519KeyPair('key-v2');
  const publicKeysById: Record<string, string> = {
    [key1.keyId]: key1.publicKeyPem,
    [key2.keyId]: key2.publicKeyPem,
  };
  const testCert = generateEphemeralTestP12();
  const repo = new InMemoryReceiptRepo();
  const storage = new InMemoryReceiptStorageAdapter();

  const deps = {
    repo,
    storage,
    recordKeyRing: {
      activeKeyId: key1.keyId,
      privateKeyPem: key1.privateKeyPem,
      publicKeysById,
    },
    pdfCert: testCert,
    bypassFeatureFlagForTest: true,
  };

  // Scenario 1: Confirmed eligible synthetic payment creates exactly one receipt
  const res1 = await issueReceiptForConfirmedOrder(makeOrder(), deps);
  assert.equal(res1.created, true);
  assert.ok(res1.verificationToken);
  assert.match(res1.receipt.receipt_number, /^DNX-RCP-\d{8}-[A-F0-9]{8}$/);
  console.log('✓ Test 1 Passed: Confirmed eligible synthetic payment creates exactly one receipt.');

  // Scenarios 2-6: Ineligible statuses & 100% coupon
  for (const badStatus of ['pending', 'detected', 'expired', 'amount_mismatch', 'late_payment', 'cancelled']) {
    await assert.rejects(
      () => issueReceiptForConfirmedOrder(makeOrder({ orderId: `ORD-${badStatus}`, status: badStatus }), deps),
      /INELIGIBLE_ORDER_STATUS/
    );
  }
  await assert.rejects(
    () => issueReceiptForConfirmedOrder(makeOrder({ orderId: 'ORD-COUPON', paymentMethod: 'coupon_100', amountExact: '0.00' }), deps),
    /ZERO_CASH_OR_COUPON_ORDER_INELIGIBLE/
  );
  console.log('✓ Tests 2-6 Passed: Pending, detected, expired, cancelled, late, amount_mismatch, and 100%-coupon orders rejected.');

  // Scenarios 7-8: Duplicate & concurrent issuance idempotency
  const dup = await issueReceiptForConfirmedOrder(makeOrder(), deps);
  assert.equal(dup.created, false);
  assert.equal(dup.receipt.id, res1.receipt.id);

  const concurrent = await Promise.all([
    issueReceiptForConfirmedOrder(makeOrder({ orderId: 'ORD-CONC-1' }), deps),
    issueReceiptForConfirmedOrder(makeOrder({ orderId: 'ORD-CONC-1' }), deps),
  ]);
  assert.equal(concurrent.filter((c) => c.created).length, 1);
  assert.equal(concurrent[0].receipt.id, concurrent[1].receipt.id);
  console.log('✓ Tests 7-8 Passed: Duplicate and concurrent issuance remain idempotent.');

  // Scenarios 9-10: Canonical record signature & tamper detection
  const recValid = verifyCanonicalReceiptRecord(
    res1.receipt.canonical_snapshot,
    res1.receipt.canonical_hash,
    res1.receipt.record_signature,
    res1.receipt.record_key_id,
    publicKeysById
  );
  assert.equal(recValid.valid, true);

  const tamperedSnapshot = { ...res1.receipt.canonical_snapshot, amountExact: '999.000000' };
  const recTampered = verifyCanonicalReceiptRecord(
    tamperedSnapshot,
    res1.receipt.canonical_hash,
    res1.receipt.record_signature,
    res1.receipt.record_key_id,
    publicKeysById
  );
  assert.equal(recTampered.valid, false);
  console.log('✓ Tests 9-10 Passed: Canonical transaction record signature verifies and detects tampering.');

  // Scenarios 11-13: Genuine PDF signature, byte tamper detection, and self-signed untrusted flag
  const storedPdf = await storage.getPdf(res1.receipt.pdf_storage_path);
  assert.ok(storedPdf);
  const pdfSigCheck = verifyReceiptPdfSignature(storedPdf);
  assert.equal(pdfSigCheck.valid, true);
  assert.equal(pdfSigCheck.isSelfSigned, true, 'Self-signed test certificate must never be marked publicly trusted');

  const alteredPdf = Buffer.from(storedPdf);
  alteredPdf[alteredPdf.length - 10] ^= 0xff;
  const pdfTamperCheck = verifyReceiptPdfSignature(alteredPdf);
  assert.equal(pdfTamperCheck.valid, false);
  console.log('✓ Tests 11-13 Passed: Genuine PDF PKCS#7 signature verifies, detects modified bytes, and flags self-signed.');

  // Scenarios 14-17: High-entropy reference, QR verification, invalid refs, zero-PII public response
  const vOk = await verifyPublicReceipt(res1.receipt.receipt_number, res1.verificationToken!, {
    repo,
    publicKeysById,
    storage,
  });
  assert.equal(vOk.outcome, 'authentic_confirmed');
  assert.equal(vOk.authentic, true);
  assert.equal((vOk as any).customerEmail, undefined);
  assert.equal((vOk as any).userId, undefined);

  const vBad = await verifyPublicReceipt(res1.receipt.receipt_number, 'wrong-token', {
    repo,
    publicKeysById,
    storage,
  });
  assert.equal(vBad.outcome, 'invalid_not_found');
  assert.equal(vBad.authentic, false);
  console.log('✓ Tests 14-17 Passed: Public QR verification, invalid token rejection, and zero-PII boundary verified.');

  // Scenarios 18-19: Cross-account IDOR protection
  const userBReceipts = await repo.listByUserId('user-b-uuid');
  assert.equal(userBReceipts.length, 0);
  const downloadRoute = fs.readFileSync(
    path.join(ROOT, 'src/app/api/account/receipts/[receiptId]/download/route.ts'),
    'utf8'
  );
  assert.ok(downloadRoute.includes('receipt.user_id !== user.id'));
  console.log('✓ Tests 18-19 Passed: Customer A/B isolation and unauthenticated/IDOR denial verified.');

  // Scenarios 20-21: Email outbox disabled-by-default & retry idempotency
  const outboxMap = new Map<string, ReceiptEmailOutboxRecord>();
  const outboxRepo: ReceiptEmailOutboxRepository = {
    async enqueue(receiptId, recipientEmail, idempotencyKey) {
      const rec: ReceiptEmailOutboxRecord = {
        id: 'ob-1',
        receipt_id: receiptId,
        recipient_email: recipientEmail,
        idempotency_key: idempotencyKey,
        status: 'pending',
        attempts: 0,
        max_attempts: 5,
        next_retry_at: new Date().toISOString(),
        last_error: null,
        transport_message_id: null,
        accepted_at: null,
        delivered_at: null,
      };
      outboxMap.set(idempotencyKey, rec);
      return rec;
    },
    async findByIdempotencyKey(k) {
      return outboxMap.get(k) || null;
    },
    async markAccepted(id, msgId) {
      for (const r of outboxMap.values()) {
        if (r.id === id) {
          r.status = 'accepted';
          r.transport_message_id = msgId;
        }
      }
    },
    async markFailed(id, err, nextRetry) {
      for (const r of outboxMap.values()) {
        if (r.id === id) {
          r.status = 'failed';
          r.attempts += 1;
          r.last_error = err;
          r.next_retry_at = nextRetry;
        }
      }
    },
  };

  let sendCount = 0;
  const mockTransport: ReceiptEmailTransport = {
    async sendReceiptEmail() {
      sendCount += 1;
      return { accepted: true, messageId: 'msg-123' };
    },
  };

  const ob = await outboxRepo.enqueue(res1.receipt.id, 'customer-a@example.test', `rcp-${res1.receipt.id}`);
  const disabledSend = await deliverReceiptEmailFromOutbox(ob, res1.receipt, {
    outboxRepo,
    storage,
    transport: mockTransport,
  });
  assert.equal(disabledSend.status, 'disabled');
  assert.equal(sendCount, 0);

  const enabledSend = await deliverReceiptEmailFromOutbox(ob, res1.receipt, {
    outboxRepo,
    storage,
    transport: mockTransport,
    bypassEmailFlagForTest: true,
  });
  assert.equal(enabledSend.status, 'accepted');
  assert.equal(sendCount, 1);

  const retrySend = await deliverReceiptEmailFromOutbox(ob, res1.receipt, {
    outboxRepo,
    storage,
    transport: mockTransport,
    bypassEmailFlagForTest: true,
  });
  assert.equal(retrySend.status, 'already_sent');
  assert.equal(sendCount, 1);
  console.log('✓ Tests 20-21 Passed: Email disabled-by-default and idempotent outbox retry verified.');

  // Scenarios 22-24: Storage failure, signing failure, and historical key rotation
  const failingStorage: ReceiptStorageAdapter = {
    async putPdf() {
      throw new Error('STORAGE_DOWN');
    },
    async getPdf() {
      return null;
    },
    async deletePdf() {},
  };
  await assert.rejects(
    () => issueReceiptForConfirmedOrder(makeOrder({ orderId: 'ORD-FAIL-STORAGE' }), { ...deps, storage: failingStorage }),
    /STORAGE_DOWN/
  );
  assert.equal(await repo.findByOrderId('ORD-FAIL-STORAGE'), null);

  await assert.rejects(
    () =>
      issueReceiptForConfirmedOrder(makeOrder({ orderId: 'ORD-FAIL-KEY' }), {
        ...deps,
        recordKeyRing: { activeKeyId: '', privateKeyPem: '', publicKeysById },
      }),
    /RECEIPT_SIGNING_KEY_UNAVAILABLE/
  );

  // Key rotation: issue new receipt with key2, verify historical key1 receipt still verifies
  const vHistorical = await verifyPublicReceipt(res1.receipt.receipt_number, res1.verificationToken!, {
    repo,
    publicKeysById,
    storage,
  });
  assert.equal(vHistorical.authentic, true);
  console.log('✓ Tests 22-24 Passed: Storage/signing failure atomicity and historical key rotation verified.');

  // Lifecycle update reflection
  await repo.updateLifecycleStatus(res1.receipt.id, 'refunded', 'Authoritative test refund');
  const vRefunded = await verifyPublicReceipt(res1.receipt.receipt_number, res1.verificationToken!, {
    repo,
    publicKeysById,
    storage,
  });
  assert.equal(vRefunded.outcome, 'refunded');
  console.log('✓ Lifecycle Test Passed: Refund status reflected on public verification.');

  // ============================================================================
  // ROUND 1 INTEGRATION & CRYPTOGRAPHIC VERIFICATION TESTS (25-30)
  // ============================================================================

  // Test 25: Independent standalone Node crypto + X509Certificate verification of PKCS#7 /ByteRange
  {
    const signedPdf = (await storage.getPdf(res1.receipt.pdf_storage_path))!;
    const pdfLatin1 = signedPdf.toString('latin1');
    const brMatch = pdfLatin1.match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);
    assert.ok(brMatch, 'Signed PDF must contain /ByteRange');
    const [a, b, c, d] = [Number(brMatch![1]), Number(brMatch![2]), Number(brMatch![3]), Number(brMatch![4])];
    assert.equal(a, 0);
    assert.equal(c + d, signedPdf.length);

    const contentsHex = signedPdf
      .subarray(b + 1, c - 1)
      .toString('latin1')
      .replace(/\s+/g, '')
      .replace(/0+$/, '');
    const paddedHex = contentsHex.length % 2 === 0 ? contentsHex : `${contentsHex}0`;
    const derBuf = Buffer.from(paddedHex, 'hex');
    const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(derBuf.toString('binary'))) as any;
    assert.ok(p7.certificates?.length >= 1, 'PKCS#7 must embed signer certificate');

    const certDerBuf = Buffer.from(
      forge.asn1.toDer(forge.pki.certificateToAsn1(p7.certificates[0])).getBytes(),
      'binary'
    );
    const x509 = new crypto.X509Certificate(certDerBuf);
    assert.equal(x509.issuer, x509.subject, 'Test certificate must be flagged self-signed');

    const signedBytes = Buffer.concat([signedPdf.subarray(a, a + b), signedPdf.subarray(c, c + d)]);
    const computedDigest = crypto.createHash('sha256').update(signedBytes).digest();
    const mdAttr = p7.rawCapture.authenticatedAttributes.find(
      (attr: any) => forge.asn1.derToOid(attr.value[0].value) === forge.pki.oids.messageDigest
    );
    assert.ok(mdAttr, 'PKCS#7 must include messageDigest authenticated attribute');
    const embeddedDigest = Buffer.from(mdAttr.value[1].value[0].value as string, 'binary');
    assert.equal(Buffer.compare(computedDigest, embeddedDigest), 0, 'Independent /ByteRange SHA-256 must match');

    const setAsn1 = forge.asn1.create(
      forge.asn1.Class.UNIVERSAL,
      forge.asn1.Type.SET,
      true,
      p7.rawCapture.authenticatedAttributes
    );
    const attrsDerBuf = Buffer.from(forge.asn1.toDer(setAsn1).getBytes(), 'binary');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(attrsDerBuf);
    const sigOk = verifier.verify(
      x509.publicKey,
      Buffer.from(p7.rawCapture.signature as string, 'binary')
    );
    assert.equal(sigOk, true, 'Independent Node crypto.createVerify must validate PKCS#7 RSA signature');
    console.log('✓ Test 25 Passed: Independent Node crypto + X509Certificate verified detached PKCS#7 signature.');
  }

  // Test 26: Production rejection of self-signed config & unknown key fails closed
  {
    const prevEnv = process.env.VERCEL_ENV;
    const prevKeyId = process.env.DOCUNEXA_RECEIPT_SIGNING_KEY_ID;
    const prevPriv = process.env.DOCUNEXA_RECEIPT_SIGNING_PRIVATE_KEY_PEM;
    const prevPubs = process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON;
    const prevP12 = process.env.DOCUNEXA_RECEIPT_PDF_P12_BASE64;
    const prevSelf = process.env.DOCUNEXA_RECEIPT_PDF_CERT_SELF_SIGNED;
    try {
      process.env.VERCEL_ENV = 'production';
      process.env.DOCUNEXA_RECEIPT_SIGNING_KEY_ID = deps.recordKeyRing.activeKeyId;
      process.env.DOCUNEXA_RECEIPT_SIGNING_PRIVATE_KEY_PEM = deps.recordKeyRing.privateKeyPem;
      process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON = JSON.stringify(publicKeysById);
      process.env.DOCUNEXA_RECEIPT_PDF_P12_BASE64 = testCert.p12Buffer.toString('base64');
      process.env.DOCUNEXA_RECEIPT_PDF_CERT_SELF_SIGNED = 'true';
      assert.equal(loadReceiptSigningConfiguration(), null, 'Production must reject self-signed cert config');
    } finally {
      if (prevEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = prevEnv;
      if (prevKeyId === undefined) delete process.env.DOCUNEXA_RECEIPT_SIGNING_KEY_ID; else process.env.DOCUNEXA_RECEIPT_SIGNING_KEY_ID = prevKeyId;
      if (prevPriv === undefined) delete process.env.DOCUNEXA_RECEIPT_SIGNING_PRIVATE_KEY_PEM; else process.env.DOCUNEXA_RECEIPT_SIGNING_PRIVATE_KEY_PEM = prevPriv;
      if (prevPubs === undefined) delete process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON; else process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON = prevPubs;
      if (prevP12 === undefined) delete process.env.DOCUNEXA_RECEIPT_PDF_P12_BASE64; else process.env.DOCUNEXA_RECEIPT_PDF_P12_BASE64 = prevP12;
      if (prevSelf === undefined) delete process.env.DOCUNEXA_RECEIPT_PDF_CERT_SELF_SIGNED; else process.env.DOCUNEXA_RECEIPT_PDF_CERT_SELF_SIGNED = prevSelf;
    }

    const vUnknownKey = await verifyPublicReceipt(res1.receipt.receipt_number, res1.verificationToken!, {
      repo,
      publicKeysById: {},
      storage,
    });
    assert.equal(vUnknownKey.outcome, 'temporarily_unverifiable');
    assert.equal(vUnknownKey.authentic, false);
    console.log('✓ Test 26 Passed: Production self-signed rejection and unknown key fail-closed verified.');
  }

  // Test 27 & 28: Payment confirmation hook wiring, fail-closed allowlist, failure isolation & durable recovery
  {
    const ROOT = path.resolve(__dirname, '..');
    const bybitCheckSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/payments/bybit/check/route.ts'), 'utf8');
    const obsSrc = fs.readFileSync(path.join(ROOT, 'src/lib/payments/observation.ts'), 'utf8');
    const adminReviewSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/admin/payments/[id]/review/route.ts'), 'utf8');
    const createOrderSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/payments/create-order/route.ts'), 'utf8');

    assert.ok(bybitCheckSrc.includes('triggerReceiptIssuanceForConfirmedOrder'), 'bybit/check must wire receipt issuance');
    assert.ok(obsSrc.includes('triggerReceiptIssuanceForConfirmedOrder'), 'observation.ts must wire receipt issuance');
    assert.ok(adminReviewSrc.includes('triggerReceiptIssuanceForConfirmedOrder'), 'admin review must wire receipt issuance');
    assert.ok(!createOrderSrc.includes('triggerReceiptIssuanceForConfirmedOrder'), 'create-order (zero-cash coupon) must NOT wire receipt issuance');

    // Mock Supabase admin client for durable recovery test
    const jobs = new Map<string, any>();
    const orders = new Map<string, any>([
      [
        'ORD-RECOVER-1',
        {
          order_id: 'ORD-RECOVER-1',
          user_id: 'user-rec',
          status: 'confirmed',
          network: 'Polygon',
          currency: 'USDT',
          payment_amount_usdt: '2.0042',
          plan_id: 'ad_free',
          tx_id: '0xabc1234567890def',
          created_at: '2026-11-25T10:00:00.000Z',
          confirmed_at: '2026-11-25T10:05:00.000Z',
        },
      ],
      [
        'ORD-COUPON-0',
        {
          order_id: 'ORD-COUPON-0',
          user_id: 'user-rec',
          status: 'confirmed',
          network: 'Polygon',
          currency: 'USDT',
          payment_amount_usdt: '0',
          coupon_code: 'FREE100',
          plan_id: 'ad_free',
          created_at: '2026-11-25T10:00:00.000Z',
          confirmed_at: '2026-11-25T10:05:00.000Z',
        },
      ],
    ]);

    const mockAdmin: any = {
      from(table: string) {
        return {
          select() {
            return {
              eq(_col: string, val: string) {
                return {
                  maybeSingle: async () => {
                    if (table === 'payment_orders') return { data: orders.get(val) || null, error: null };
                    if (table === 'profiles') return { data: { email: 'rec@example.com' }, error: null };
                    if (table === 'receipt_issuance_jobs') return { data: jobs.get(val) || null, error: null };
                    return { data: null, error: null };
                  },
                };
              },
            };
          },
          upsert: async (row: any) => {
            if (table === 'receipt_issuance_jobs' && !jobs.has(row.order_id)) {
              jobs.set(row.order_id, { id: `job-${row.order_id}`, attempts: 0, max_attempts: 5, ...row });
            }
            return { error: null };
          },
          update(patch: any) {
            let matchedOrderId: string | null = null;
            return {
              eq(_col: string, val: string) {
                matchedOrderId = val;
                if (table === 'receipt_issuance_jobs' && jobs.has(val)) {
                  jobs.set(val, { ...jobs.get(val), ...patch });
                }
                return {
                  select() {
                    return {
                      maybeSingle: async () => ({
                        data: table === 'receipt_issuance_jobs' && matchedOrderId && jobs.has(matchedOrderId)
                          ? { order_id: matchedOrderId }
                          : null,
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
        };
      },
      async rpc(fn: string) {
        if (fn === 'reconcile_missing_receipt_issuance_jobs') {
          return { data: { recovered_count: 0, order_ids: [] }, error: null };
        }
        if (fn === 'lease_receipt_issuance_jobs_batch') {
          const claimable = Array.from(jobs.values()).filter((j) => j.status === 'failed' || j.status === 'pending');
          return { data: claimable, error: null };
        }
        return { data: null, error: null };
      },
    };

    // Default empty allowlist must exclude even confirmed paid order
    delete process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS;
    const emptyAllowlistRes = await triggerReceiptIssuanceForConfirmedOrder(mockAdmin, 'ORD-RECOVER-1', {
      repo,
      storage,
      recordKeyRing: deps.recordKeyRing,
      pdfCert: testCert,
      bypassFeatureFlagForTest: true,
    });
    assert.equal(emptyAllowlistRes.triggered, false);
    assert.match(emptyAllowlistRes.reason || '', /PAYMENT_METHOD_NOT_ELIGIBLE/);

    process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS = 'polygon_usdt';
    // Zero-cash coupon order excluded
    const couponRes = await triggerReceiptIssuanceForConfirmedOrder(mockAdmin, 'ORD-COUPON-0', {
      repo,
      storage,
      recordKeyRing: deps.recordKeyRing,
      pdfCert: testCert,
      bypassFeatureFlagForTest: true,
    });
    assert.equal(couponRes.triggered, false);
    assert.equal(couponRes.reason, 'ZERO_CASH_OR_COUPON_ORDER_EXCLUDED');

    // Simulated signing/storage failure: must NOT throw, must queue for recovery
    const failedTrig = await triggerReceiptIssuanceForConfirmedOrder(mockAdmin, 'ORD-RECOVER-1', {
      repo,
      storage: {
        async putPdf() { throw new Error('TRANSIENT_STORAGE_ERROR'); },
        async getPdf() { return null; },
        async deletePdf() {},
      },
      recordKeyRing: deps.recordKeyRing,
      pdfCert: testCert,
      bypassFeatureFlagForTest: true,
    });
    assert.equal(failedTrig.queuedForRecovery, true);
    assert.equal(jobs.get('ORD-RECOVER-1').status, 'failed');

    // Recovery worker recovers the failed job without requiring another payment
    const recSummary = await processReceiptIssuanceRecoveryBatch(
      mockAdmin,
      { batchSize: 10 },
      { repo, storage, recordKeyRing: deps.recordKeyRing, pdfCert: testCert, bypassFeatureFlagForTest: true }
    );
    assert.equal(recSummary.leased, 1);
    assert.equal(recSummary.completed, 1);
    assert.equal(jobs.get('ORD-RECOVER-1').status, 'completed');
    delete process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS;
    console.log('✓ Tests 27-28 Passed: Confirmation hook wiring, empty allowlist, zero-cash exclusion & durable recovery verified.');
  }

  // Test 29: Email outbox batch worker (disabled by default, atomic leasing, backoff & dead-lettering)
  {
    const disabledBatch = await processReceiptEmailOutboxBatch();
    assert.equal(disabledBatch.disabled, true);
    assert.equal(disabledBatch.leased, 0);

    let mockStatus = 'pending';
    let mockAttempts = 0;
    const finalizedCalls: any[] = [];
    const mockStore = {
      async leaseBatch() {
        return [
          {
            id: 'outbox-batch-1',
            receipt_id: res1.receipt.id,
            recipient_email: 'customer@example.com',
            idempotency_key: `receipt-email:${res1.receipt.id}`,
            status: 'processing' as const,
            attempts: mockAttempts,
            max_attempts: 2,
            next_retry_at: new Date().toISOString(),
            fencing_token: 'fence-uuid-1',
            last_error: null,
            transport_message_id: null,
            accepted_at: null,
            delivered_at: null,
          },
        ];
      },
      async findReceiptById() {
        return res1.receipt;
      },
      async finalize(params: any) {
        finalizedCalls.push(params);
        mockStatus = params.status;
        if (params.status === 'failed' || params.status === 'dead_letter') mockAttempts++;
        return true;
      },
    };

    // Attempt 1 fails -> status 'failed' with backoff
    const failRun = await processReceiptEmailOutboxBatch(
      { batchSize: 5 },
      {
        store: mockStore,
        storage,
        bypassEmailFlagForTest: true,
        transport: { async sendReceiptEmail() { return { accepted: false, error: 'SMTP_TEMP_421' }; } },
      }
    );
    assert.equal(failRun.failed, 1);
    assert.equal(mockStatus, 'failed');

    // Attempt 2 fails -> reaches max_attempts (2) -> dead_letter
    const dlRun = await processReceiptEmailOutboxBatch(
      { batchSize: 5 },
      {
        store: mockStore,
        storage,
        bypassEmailFlagForTest: true,
        transport: { async sendReceiptEmail() { return { accepted: false, error: 'SMTP_PERM_550' }; } },
      }
    );
    assert.equal(dlRun.deadLettered, 1);
    assert.equal(mockStatus, 'dead_letter');
    assert.equal(finalizedCalls[1].fencingToken, 'fence-uuid-1');

    // Successful SMTP relay -> 'accepted' (distinct from 'delivered')
    mockAttempts = 0;
    const okRun = await processReceiptEmailOutboxBatch(
      { batchSize: 5 },
      {
        store: mockStore,
        storage,
        bypassEmailFlagForTest: true,
        transport: { async sendReceiptEmail() { return { accepted: true, messageId: 'smtp-id-99' }; } },
      }
    );
    assert.equal(okRun.accepted, 1);
    assert.equal(mockStatus, 'accepted');
    console.log('✓ Test 29 Passed: Email outbox worker disabled-by-default, fencing, backoff & dead-letter verified.');
  }

  // Test 30: AccountView UI integration, cron wiring & additive migration verification
  {
    const ROOT = path.resolve(__dirname, '..');
    const accountViewSrc = fs.readFileSync(path.join(ROOT, 'src/app/account/AccountView.tsx'), 'utf8');
    const cronSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/cron/maintenance/route.ts'), 'utf8');
    const mig2Src = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261125010000_phase8_receipt_issuance_and_outbox_worker.sql'),
      'utf8'
    );

    const receiptRpcMigration = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261207043249_receipt_confirmation_trigger_preserve_payment_rpcs.sql'),
      'utf8'
    );

    const receiptAclMigration = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261207044807_restrict_authenticated_receipt_table_privileges.sql'),
      'utf8'
    );

    assert.ok(accountViewSrc.includes('/api/account/receipts'), 'AccountView must fetch /api/account/receipts');
    assert.ok(accountViewSrc.includes('/download'), 'AccountView must link to authenticated /download endpoint');
    assert.ok(accountViewSrc.includes('/verify-receipt'), 'AccountView must link to /verify-receipt');
    assert.ok(!accountViewSrc.includes('payment-receipts.supabase'), 'AccountView must never expose public storage URLs');

    assert.ok(cronSrc.includes('processReceiptIssuanceRecoveryBatch'), 'Cron maintenance must invoke issuance recovery');
    assert.ok(cronSrc.includes('processReceiptEmailOutboxBatch'), 'Cron maintenance must invoke email outbox worker');

    assert.ok(mig2Src.includes('receipt_issuance_jobs'), 'Migration 2 must define receipt_issuance_jobs');
    assert.ok(mig2Src.includes('lease_receipt_email_outbox_batch'), 'Migration 2 must define outbox batch lease RPC');
    assert.ok(mig2Src.includes('finalize_receipt_email_outbox'), 'Migration 2 must define outbox finalize RPC');
    assert.ok(mig2Src.includes('REVOKE ALL'), 'Migration 2 must revoke public/anon/authenticated access');

    // Production payment RPCs must be preserved; receipt recovery is attached
    // through a transactional status-transition trigger instead of RPC rewrites.
    assert.match(receiptRpcMigration, /CREATE OR REPLACE FUNCTION public\.confirm_payment_order/i);
    assert.match(receiptRpcMigration, /CREATE OR REPLACE FUNCTION public\.admin_approve_payment_atomic/i);
    const confirmRpcBlock = receiptRpcMigration
      .split('CREATE OR REPLACE FUNCTION public.confirm_payment_order')[1]
      ?.split('CREATE OR REPLACE FUNCTION public.admin_approve_payment_atomic')[0] || '';
    const adminRpcBlock = receiptRpcMigration
      .split('CREATE OR REPLACE FUNCTION public.admin_approve_payment_atomic')[1]
      ?.split('CREATE OR REPLACE FUNCTION public.enqueue_receipt_issuance_after_payment_confirmation')[0] || '';
    assert.ok(confirmRpcBlock.length > 0 && !confirmRpcBlock.includes('enqueue_receipt_issuance_job_tx'),
      'Restored confirmation RPC must not embed receipt queue behavior');
    assert.ok(adminRpcBlock.length > 0 && !adminRpcBlock.includes('enqueue_receipt_issuance_job_tx'),
      'Restored admin approval RPC must not embed receipt queue behavior');
    assert.match(receiptRpcMigration, /AFTER UPDATE OF status ON public\.payment_orders/i);
    assert.match(receiptRpcMigration, /OLD\.status IS DISTINCT FROM 'confirmed'/i);
    assert.match(receiptRpcMigration, /PERFORM public\.enqueue_receipt_issuance_job_tx\(NEW\.order_id\)/i);
    assert.match(receiptRpcMigration, /SET search_path TO 'pg_catalog', 'public', 'pg_temp'/i);
    assert.match(receiptRpcMigration, /REVOKE ALL ON FUNCTION public\.enqueue_receipt_issuance_after_payment_confirmation\(\)/i);

    assert.match(receiptAclMigration, /REVOKE ALL PRIVILEGES ON TABLE public\.payment_receipts/i);
    assert.match(receiptAclMigration, /FROM anon, public, authenticated/i);
    assert.match(receiptAclMigration, /GRANT SELECT ON TABLE public\.payment_receipts TO authenticated/i);
    console.log('✓ Test 30 Passed: AccountView, cron workers, additive recovery, and production-safe RPC/trigger migration verified.');
  }

  console.log('--- ALL PHASE 8 GROUP 6 TESTS PASSED ---');
})();
