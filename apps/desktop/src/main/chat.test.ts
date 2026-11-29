import { describe, expect, it } from 'vitest';
import { listChatKeys, publishChatKey, pullChat, sendChat } from './chat.js';

const ok = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe('chat hub client', () => {
  it('publishes a public key and reads the device directory', async () => {
    let published = '';
    const fakeFetch = async (url: string, init: RequestInit) => {
      if (url.endsWith('/v1/keys') && init.method === 'POST') {
        published = String(JSON.parse(String(init.body)).publicKey);
        return new Response('{"ok":true}', { status: 200 });
      }
      return new Response(JSON.stringify({ devices: [{ id: 'abc', name: 'Ada', publicKey: 'KEY' }] }), { status: 200 });
    };
    expect(await publishChatKey(fakeFetch as never, 'http://127.0.0.1:7420/', 'token', 'MYKEY')).toBe(true);
    expect(published).toBe('MYKEY');
    expect(await listChatKeys(fakeFetch as never, 'http://127.0.0.1:7420', 'token')).toEqual([
      { id: 'abc', name: 'Ada', publicKey: 'KEY' },
    ]);
  });

  it('sends opaque ciphertext and pulls messages after a sequence', async () => {
    let sent = '';
    const fakeFetch = async (url: string, init: RequestInit) => {
      if (url.endsWith('/v1/chat/send')) {
        sent = String(JSON.parse(String(init.body)).payload);
        return new Response('{"id":7}', { status: 201 });
      }
      return new Response(JSON.stringify({ messages: [{ id: 8, from: 'abc', to: 'me', payload: 'cipher', at: 1 }] }), { status: 200 });
    };
    expect(await sendChat(fakeFetch as never, 'http://127.0.0.1:7420', 'token', 'abc', 'opaque')).toBe(7);
    expect(sent).toBe('opaque');
    expect(await pullChat(fakeFetch as never, 'http://127.0.0.1:7420', 'token', 5)).toEqual([
      { id: 8, from: 'abc', to: 'me', payload: 'cipher', at: 1 },
    ]);
  });

  it('reports failures instead of throwing', async () => {
    const failing = ok({ error: 'nope' }, 500);
    expect(await publishChatKey(failing as never, 'http://127.0.0.1:7420', 'token', 'KEY')).toBe(false);
  });
});
