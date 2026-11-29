export type ChatKey = { id: string; name: string; publicKey: string };
export type ChatEnvelope = { id: number; from: string; to: string; payload: string; at: number };

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
const base = (hubUrl: string) => hubUrl.replace(/\/+$/, '');
const auth = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

export async function publishChatKey(fetchImpl: FetchLike, hubUrl: string, token: string, publicKey: string): Promise<boolean> {
  const response = await fetchImpl(`${base(hubUrl)}/v1/keys`, {
    method: 'POST', headers: { ...auth(token), 'content-type': 'application/json' },
    body: JSON.stringify({ publicKey }),
  });
  return response.ok;
}

export async function listChatKeys(fetchImpl: FetchLike, hubUrl: string, token: string): Promise<ChatKey[]> {
  const response = await fetchImpl(`${base(hubUrl)}/v1/keys`, { headers: auth(token) });
  if (!response.ok) throw new Error(`Hub returned ${response.status}`);
  const payload = await response.json() as { devices?: ChatKey[] };
  return (payload.devices ?? []).filter((entry) => entry && typeof entry.id === 'string' && typeof entry.publicKey === 'string');
}

export async function sendChat(fetchImpl: FetchLike, hubUrl: string, token: string, to: string, payload: string): Promise<number> {
  const response = await fetchImpl(`${base(hubUrl)}/v1/chat/send`, {
    method: 'POST', headers: { ...auth(token), 'content-type': 'application/json' },
    body: JSON.stringify({ to, payload }),
  });
  if (!response.ok) throw new Error(`Hub returned ${response.status}`);
  const result = await response.json() as { id?: number };
  if (typeof result.id !== 'number') throw new Error('Hub did not return a message id');
  return result.id;
}

export async function pullChat(fetchImpl: FetchLike, hubUrl: string, token: string, since: number): Promise<ChatEnvelope[]> {
  const response = await fetchImpl(`${base(hubUrl)}/v1/chat/pull?since=${since}`, { headers: auth(token) });
  if (!response.ok) throw new Error(`Hub returned ${response.status}`);
  const payload = await response.json() as { messages?: ChatEnvelope[] };
  return payload.messages ?? [];
}
