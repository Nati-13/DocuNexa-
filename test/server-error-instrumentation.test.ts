import assert from 'node:assert/strict';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';
import { onRequestError } from '../src/instrumentation';

type RpcCall = { name: string; args: Record<string, unknown> };

const calls: RpcCall[] = [];
const priorRuntime = process.env.NEXT_RUNTIME;

setMockAdminSupabaseClient({
  rpc: async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    return { data: '00000000-0000-4000-8000-000000000001', error: null };
  },
});

async function run() {
  process.env.NEXT_RUNTIME = 'nodejs';
  try {
    await onRequestError(
      Object.assign(new Error('PRIVATE_EXCEPTION_MESSAGE_SENTINEL'), {
        digest: 'safe-framework-digest-123',
      }),
      new Request(
        'https://docunexa.invalid/api/customers/customer-123?private=query-secret',
        {
          method: 'POST',
          headers: {
            cookie: 'session=PRIVATE_COOKIE_SENTINEL',
            authorization: 'Bearer PRIVATE_AUTH_SENTINEL',
          },
        },
      ),
      {
        routerKind: 'App Router',
        routePath: '/api/customers/[id]',
        routeType: 'route',
      } as any,
    );

    assert.equal(calls.length, 1, 'Node runtime request errors must call the persistence RPC');
    assert.equal(calls[0].name, 'record_system_error_event');
    const args = calls[0].args;
    assert.equal(args.p_source, 'server');
    assert.equal(args.p_severity, 'critical');
    assert.equal(args.p_error_code, 'NEXT_SERVER_REQUEST_ERROR');
    assert.equal(args.p_route, '/api/customers/[id]');
    assert.equal(args.p_message, 'Unhandled server exception in route.');
    assert.deepEqual(args.p_details, {
      routerKind: 'App Router',
      routeType: 'route',
      method: 'POST',
      digest: 'safe-framework-digest-123',
    });

    const serialized = JSON.stringify(args);
    for (const privateValue of [
      'customer-123',
      'private=query-secret',
      'PRIVATE_COOKIE_SENTINEL',
      'PRIVATE_AUTH_SENTINEL',
      'PRIVATE_EXCEPTION_MESSAGE_SENTINEL',
    ]) {
      assert.equal(
        serialized.includes(privateValue),
        false,
        `Monitoring RPC must not receive private request/error value: ${privateValue}`,
      );
    }

    process.env.NEXT_RUNTIME = 'edge';
    await onRequestError(
      new Error('EDGE_PRIVATE_EXCEPTION'),
      new Request('https://docunexa.invalid/api/edge-private'),
      {
        routerKind: 'App Router',
        routePath: '/api/edge-private',
        routeType: 'route',
      } as any,
    );
    assert.equal(calls.length, 1, 'Edge runtime errors must not attempt the Node-only Supabase tracker');

    console.log('PASS: Node request failures persist through the Admin RPC with route-template metadata only.');
    console.log('PASS: concrete request URL, query, cookies, authorization and raw exception messages are excluded.');
    console.log('PASS: Edge runtime does not call the Node-only Supabase tracker.');
  } finally {
    setMockAdminSupabaseClient(null);
    if (priorRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = priorRuntime;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
