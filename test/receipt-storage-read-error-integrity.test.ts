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

    downloadResult = { data: null, error: { statusCode: '503' } };
    await assert.rejects(
      () => adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf'),
      /RECEIPT_STORAGE_DOWNLOAD_FAILED/,
      'Storage API errors must reject, not masquerade as missing objects.',
    );

    downloadResult = { data: null, error: null };
    const missing = await adapter.getPdf('receipts/DNX-SYNTH-1-test.pdf');
    assert.equal(missing, null, 'A genuinely missing storage object remains distinguishable.');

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
  console.log('PASS: A genuinely missing PDF object remains a distinct null/404 case.');
  console.log('PASS: Stream-read failures are temporary service failures, not missing receipts.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
