import { describe, expect, it, vi } from 'vitest';
import { listHubDevices, pairWithHub } from './hub.js';

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const respond = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('pairWithHub', () => {
  it('posts code/name and returns the token and deviceId on success', async () => {
    const fakeFetch = vi.fn<FetchFn>(async () => respond(200, { token: 'purlin_hub_abc', deviceId: 'dev-1' }));

    const result = await pairWithHub(fakeFetch, 'http://hub.test:7420/', '123456', 'laptop');

    expect(fakeFetch).toHaveBeenCalledWith('http://hub.test:7420/v1/pair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: '123456', name: 'laptop' }),
    });
    expect(result).toEqual({ ok: true, value: { token: 'purlin_hub_abc', deviceId: 'dev-1' } });
  });

  it('returns a typed error for an invalid or expired code (401)', async () => {
    const fakeFetch = vi.fn<FetchFn>(async () => respond(401, { error: 'invalid_or_expired_code' }));

    const result = await pairWithHub(fakeFetch, 'http://hub.test', '000000', 'laptop');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_CODE');
  });

  it('returns a typed error when the hub cannot be reached', async () => {
    const fakeFetch = vi.fn<FetchFn>(async () => { throw new Error('socket closed'); });

    const result = await pairWithHub(fakeFetch, 'http://hub.test', '123456', 'laptop');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NETWORK_ERROR');
      expect(result.error.message).toContain('socket closed');
    }
  });

  it('never accepts a code reused by the hub', async () => {
    const used = new Set<string>();
    const fakeFetch: FetchFn = async (_url, init) => {
      const { code } = JSON.parse(String(init.body)) as { code: string };
      if (used.has(code)) return respond(401, { error: 'invalid_or_expired_code' });
      used.add(code);
      return respond(200, { token: `purlin_hub_${code}`, deviceId: `dev-${code}` });
    };

    const first = await pairWithHub(fakeFetch, 'http://hub.test', '424242', 'laptop');
    const second = await pairWithHub(fakeFetch, 'http://hub.test', '424242', 'attacker');

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('INVALID_CODE');
  });

  it('rejects a malformed success body without storing a token', async () => {
    const fakeFetch: FetchFn = async () => respond(200, { deviceId: 'dev-1' });

    const result = await pairWithHub(fakeFetch, 'http://hub.test', '123456', 'laptop');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('BAD_RESPONSE');
  });
});

describe('listHubDevices', () => {
  it('reads all devices with their revocation state using the stored token', async () => {
    const fakeFetch = vi.fn<FetchFn>(async () => respond(200, {
      devices: [
        { id: 'd1', name: 'laptop', revokedAt: null },
        { id: 'd2', name: 'old-phone', revokedAt: 1700000000000 },
      ],
    }));

    const result = await listHubDevices(fakeFetch, 'http://hub.test/', 'purlin_hub_token');

    expect(fakeFetch).toHaveBeenCalledWith('http://hub.test/v1/devices', {
      headers: { authorization: 'Bearer purlin_hub_token' },
    });
    expect(result).toEqual({
      ok: true,
      value: [
        { id: 'd1', name: 'laptop', revokedAt: null },
        { id: 'd2', name: 'old-phone', revokedAt: 1700000000000 },
      ],
    });
  });

  it('returns a typed error on 401 and on network failure', async () => {
    const unauthorized = await listHubDevices(
      async () => respond(401, { error: 'unauthorized' }), 'http://hub.test', 'bad',
    );
    expect(unauthorized.ok).toBe(false);
    if (!unauthorized.ok) expect(unauthorized.error.code).toBe('UNAUTHORIZED');

    const offline = await listHubDevices(
      async () => { throw new Error('offline'); }, 'http://hub.test', 'token',
    );
    expect(offline.ok).toBe(false);
    if (!offline.ok) expect(offline.error.code).toBe('NETWORK_ERROR');
  });
});
