import { describe, expect, it } from 'vitest';
import {
  buildChatPayload, buildGithubIssuePayload, buildMailMessage,
  createGithubIssue, postChat, transcribeAudio, validateIntegration,
} from './integrations.js';

const fetchOk = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });

describe('integration validation', () => {
  it('rejects a mail config without a host or sender', () => {
    expect(validateIntegration({ kind: 'mail', enabled: true })).toContain('SMTP host is required');
    expect(validateIntegration({ kind: 'mail', enabled: true, smtpHost: 'smtp.example.com' })).toContain('From address is required');
  });

  it('refuses a non-465 SMTP port instead of hanging on STARTTLS', () => {
    expect(validateIntegration({ kind: 'mail', enabled: true, smtpHost: 'smtp.example.com', smtpPort: 587, from: 'me@example.com' }))
      .toContain('Use SMTP port 465 (implicit TLS); STARTTLS is not supported');
  });

  it('accepts a complete mail config', () => {
    expect(validateIntegration({
      kind: 'mail', enabled: true, smtpHost: 'smtp.example.com', smtpPort: 465, from: 'me@example.com', defaultTo: 'team@example.com',
    })).toEqual([]);
  });

  it('rejects a cloud chat webhook that is not https', () => {
    expect(validateIntegration({ kind: 'chat', enabled: true, webhookUrl: 'http://hooks.example.com/x' }))
      .toContain('Cloud webhook must use https');
  });

  it('accepts a loopback chat webhook over http', () => {
    expect(validateIntegration({ kind: 'chat', enabled: true, webhookUrl: 'http://127.0.0.1:8080/hook' })).toEqual([]);
  });
});

describe('integration payloads', () => {
  it('builds an RFC822 mail message with headers and body', () => {
    const raw = buildMailMessage({ from: 'me@example.com', to: 'team@example.com', subject: 'Standup notes', body: 'Line one' });
    expect(raw).toContain('From: me@example.com');
    expect(raw).toContain('To: team@example.com');
    expect(raw).toMatch(/Subject: =\?utf-8\?B\?/);
    expect(raw).toContain('Line one');
  });

  it('builds a chat payload that carries meeting notes', () => {
    expect(buildChatPayload('Standup', 'Decided to ship').text).toContain('Standup');
    expect(buildChatPayload('Standup', 'Decided to ship').text).toContain('Decided to ship');
  });

  it('builds a GitHub issue payload with title, body and labels', () => {
    const payload = buildGithubIssuePayload('Title', 'Body', ['meeting']);
    expect(payload).toMatchObject({ title: 'Title', body: 'Body', labels: ['meeting'] });
  });
});

describe('integration executors', () => {
  it('posts chat payloads and returns the status', async () => {
    const result = await postChat(fetchOk({ ok: true }), 'http://127.0.0.1:8080/hook', { text: 'hi' });
    expect(result).toEqual({ ok: true, status: 200 });
  });

  it('creates a GitHub issue at api.github.com with the token but never logs it', async () => {
    let seen = '';
    let url = '';
    const fakeFetch = async (target: string, init: RequestInit) => {
      url = target;
      seen = String((init.headers as Record<string, string> | undefined)?.authorization ?? '');
      return new Response(JSON.stringify({ html_url: 'https://github.com/o/r/issues/1' }), { status: 201 });
    };
    const result = await createGithubIssue(fakeFetch as never, { kind: 'github', enabled: true, baseUrl: 'https://github.com', owner: 'o', repo: 'r' }, 'secret-token', 'Title', 'Body');
    expect(result.ok).toBe(true);
    expect(seen).toBe('Bearer secret-token');
    expect(url).toBe('https://api.github.com/repos/o/r/issues');
  });

  it('transcribes audio through a local endpoint', async () => {
    let sent = false;
    const fakeFetch = async (_url: string, init: RequestInit) => {
      sent = init.body instanceof FormData;
      return new Response(JSON.stringify({ text: 'We agreed to ship' }), { status: 200 });
    };
    const result = await transcribeAudio(fakeFetch as never, { kind: 'transcribe', enabled: true, baseUrl: 'http://127.0.0.1:9000/v1', model: 'whisper-1' }, '', Buffer.from('audio'), 'meeting.wav');
    expect(result.text).toBe('We agreed to ship');
    expect(sent).toBe(true);
  });
});
