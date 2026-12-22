import assert from 'node:assert/strict';

process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.DOCUNEXA_RECEIPT_STORAGE_BUCKET = 'docunexa-payment-receipts';

import { SupabasePrivateReceiptStorageAdapter } from '../src/lib/receipts/storage';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

async function run() {
  let downloadResult: any = { data: null, error: null };
  const mock = {
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          assert.equal(bucket, 'docunexa-payment-receipts');
          assert.equal(path, 'receipts/DNX-SYNTH-1-test.pdf');
          return downloadResult;
        },
      }),
    },
    rpc: async () => ({ data: null, error: null }),
  };

  setMockAdminSupabaseClient(mock);
  try {
    const adapter = new SupabasePrivateReceiptStorageAdapter(mock);

    downloadResult = { data: null, error: { statusCode: '503', error: 'InternalError' } };
    await assert.rejects(
      () => adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf'),
      /RECEIPT_STORAGE_DOWNLOAD_FAILED/,
      'Storage service errors must reject, not masquerade as missing objects.',
    );

    downloadResult = { data: null, error: { statusCode: '404', error: 'NoSuchKey' } };
    const missing = await adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf');
    assert.equal(missing, null, 'A genuine NoSuchKey response is a missing object.');

    downloadResult = { data: null, error: { statusCode: '404', error: 'NoSuchBucket' } };
    await assert.rejects(
      () => adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf'),
      /RECEIPT_STORAGE_DOWNLOAD_FAILED/,
      'A missing bucket is infrastructure failure, not a missing receipt object.',
    );

    downloadResult = { data: null, error: { httpStatusCode: 400, code: 'not_found' } };
    assert.equal(await adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf'), null,
      'Legacy explicit not_found response maps to a missing object.');

    downloadResult = {
      data: { arrayBuffer: async () => Buffer.from('%PDF-synthetic') },
      error: null,
    };
    const good = await adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf');
    assert.ok(Buffer.isBuffer(good));
    assert.equal(good!.toString(), '%PDF-synthetic');

    downloadResult = {
      data: { arrayBuffer: async () => { throw new Error('stream interrupted'); } },
      error: null,
    };
    await assert.rejects(
      () => adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf'),
      /RECEIPT_STORAGE_BUFFER_READ_FAILED/,
    );
  } finally {
    setMockAdminSupabaseClient(null);
  }

  console.log('PASS: Real Storage download errors throw and can be returned as HTTP 503.');
  console.log('PASS: NoSuchKey/not_found responses map to a distinct missing-object result; NoSuchBucket remains a service failure.');
  console.log('PASS: Stream-read failures are temporary service failures, not missing receipts.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
