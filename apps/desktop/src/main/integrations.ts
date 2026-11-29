import net from 'node:net';
import tls from 'node:tls';

export type IntegrationKind = 'mail' | 'chat' | 'github' | 'transcribe';

export type IntegrationConfig = {
  kind: IntegrationKind;
  enabled: boolean;
  smtpHost?: string;
  smtpPort?: number;
  secure?: boolean;
  from?: string;
  defaultTo?: string;
  webhookUrl?: string;
  baseUrl?: string;
  owner?: string;
  repo?: string;
  model?: string;
};

const isLoopback = (url: string): boolean => {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch { return false; }
};

export function validateIntegration(config: Partial<IntegrationConfig>): string[] {
  const errors: string[] = [];
  if (config.kind === 'mail') {
    if (!config.smtpHost?.trim()) errors.push('SMTP host is required');
    if (!config.from?.trim()) errors.push('From address is required');
    const port = Number(config.smtpPort ?? 465);
    if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('SMTP port must be 1–65535');
    else if (port !== 465) errors.push('Use SMTP port 465 (implicit TLS); STARTTLS is not supported');
  }
  if (config.kind === 'chat') {
    const url = config.webhookUrl?.trim() ?? '';
    if (!url) errors.push('Webhook URL is required');
    else if (!/^https?:\/\//i.test(url)) errors.push('Webhook must be an http(s) URL');
    else if (!isLoopback(url) && !url.startsWith('https://')) errors.push('Cloud webhook must use https');
  }
  if (config.kind === 'github') {
    if (!config.baseUrl?.trim()) errors.push('GitHub base URL is required');
    if (!config.owner?.trim()) errors.push('Repository owner is required');
    if (!config.repo?.trim()) errors.push('Repository name is required');
  }
  if (config.kind === 'transcribe') {
    if (!config.baseUrl?.trim()) errors.push('Transcription base URL is required');
    else if (!isLoopback(config.baseUrl) && !config.baseUrl.startsWith('https://')) errors.push('Cloud transcription must use https');
  }
  return errors;
}

export function isCloudEndpoint(url: string | undefined): boolean {
  return Boolean(url && /^https?:\/\//i.test(url) && !isLoopback(url));
}

export function buildMailMessage({ from, to, subject, body }: { from: string; to: string; subject: string; body: string }): string {
  const encoded = `=?utf-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
  const normalized = body.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encoded}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    normalized,
    '.',
  ].join('\r\n');
}

export function buildChatPayload(title: string, notes: string): { text: string } {
  return { text: `*${title}*\n${notes || '(no notes)'}` };
}

export function buildGithubIssuePayload(title: string, body: string, labels: string[] = ['meeting']) {
  return { title, body, labels };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export async function postChat(fetchImpl: FetchLike, url: string, payload: { text: string }): Promise<{ ok: boolean; status: number }> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { ok: response.ok, status: response.status };
}

export async function createGithubIssue(
  fetchImpl: FetchLike, config: IntegrationConfig, token: string, title: string, body: string,
): Promise<{ ok: boolean; url?: string; status?: number }> {
  if (!token) return { ok: false, status: 401 };
  const configured = (config.baseUrl ?? 'https://github.com').replace(/\/+$/, '');
  // github.com uses api.github.com; GitHub Enterprise uses /api/v3.
  const url = /^https:\/\/github\.com$/i.test(configured) ? 'https://api.github.com'
    : /\/api\/v3$/.test(configured) ? configured : `${configured}/api/v3`;
  const response = await fetchImpl(`${url}/repos/${encodeURIComponent(config.owner ?? '')}/${encodeURIComponent(config.repo ?? '')}/issues`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
    },
    body: JSON.stringify(buildGithubIssuePayload(title, body)),
  });
  const payload = await response.json().catch(() => ({})) as { html_url?: string };
  // A 201 without html_url is not a usable issue link; report it as a failure.
  return { ok: response.ok && typeof payload.html_url === 'string', url: payload.html_url, status: response.status };
}

export async function transcribeAudio(
  fetchImpl: FetchLike, config: IntegrationConfig, key: string, audio: Buffer, filename = 'meeting.wav',
): Promise<{ ok: boolean; text?: string; status?: number }> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)]), filename);
  form.append('model', config.model?.trim() || 'whisper-1');
  const base = (config.baseUrl ?? '').replace(/\/+$/, '');
  const headers: Record<string, string> = {};
  if (key) headers.authorization = `Bearer ${key}`;
  const response = await fetchImpl(`${base}/audio/transcriptions`, { method: 'POST', headers, body: form });
  const payload = await response.json().catch(() => ({})) as { text?: string };
  return { ok: response.ok, text: payload.text, status: response.status };
}

/** Minimal line-oriented SMTP socket, swappable for tests. */
export type SmtpLineSocket = {
  readLine(): Promise<string>;
  write(data: string): void;
  end(): void;
};

function nodeSocket(host: string, port: number, secure: boolean): SmtpLineSocket {
  const raw = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  let buffer = '';
  const waiters: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = [];
  const fail = (error: Error) => {
    while (waiters.length) waiters.shift()!.reject(error);
  };
  raw.setTimeout(15_000, () => { fail(new Error('SMTP timed out')); raw.destroy(); });
  raw.on('error', (error) => fail(error));
  raw.on('close', () => fail(new Error('SMTP connection closed')));
  raw.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    let index: number;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, '');
      buffer = buffer.slice(index + 1);
      waiters.shift()?.resolve(line);
    }
  });
  return {
    readLine: () => new Promise<string>((resolve, reject) => waiters.push({ resolve, reject })),
    write: (data) => raw.write(data, 'utf8'),
    end: () => raw.end(),
  };
}

async function expectCode(socket: SmtpLineSocket, code: number, after?: string): Promise<string> {
  let line = await socket.readLine();
  if (after) socket.write(`${after}\r\n`);
  while (/^\d{3}-/.test(line)) line = await socket.readLine();
  if (!line.startsWith(String(code))) throw new Error(`SMTP expected ${code}, got ${line.slice(0, 120)}`);
  return line;
}

/** Dependency-free SMTP submission with implicit TLS or STARTTLS. */
export async function sendMail(
  config: IntegrationConfig, password: string, to: string, subject: string, body: string,
  connect: (host: string, port: number, secure: boolean) => SmtpLineSocket = nodeSocket,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const secure = config.secure ?? (Number(config.smtpPort ?? 465) === 465);
    const socket = connect(config.smtpHost ?? '', Number(config.smtpPort ?? 465), secure);
    await expectCode(socket, 220);
    socket.write('EHLO localhost\r\n');
    await expectCode(socket, 250);
    if (!secure) {
      socket.write('STARTTLS\r\n');
      await expectCode(socket, 220);
      throw new Error('STARTTLS upgrade is not supported by this client; use port 465 with implicit TLS');
    }
    if (password) {
      const auth = Buffer.from(`\0${config.from ?? ''}\0${password}`, 'utf8').toString('base64');
      socket.write(`AUTH PLAIN ${auth}\r\n`);
      await expectCode(socket, 235);
    }
    socket.write(`MAIL FROM:<${config.from ?? ''}>\r\n`);
    await expectCode(socket, 250);
    socket.write(`RCPT TO:<${to}>\r\n`);
    await expectCode(socket, 250);
    socket.write('DATA\r\n');
    await expectCode(socket, 354);
    socket.write(buildMailMessage({ from: config.from ?? '', to, subject, body }));
    await expectCode(socket, 250);
    socket.write('QUIT\r\n');
    socket.end();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
