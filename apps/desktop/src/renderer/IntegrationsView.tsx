import { useEffect, useState } from 'react';
import type { IntegrationConfig, IntegrationKind, IntegrationView } from '../shared';

const LABELS: Record<IntegrationKind, string> = {
  mail: 'Mail (SMTP)', chat: 'Chat webhook', github: 'GitHub', transcribe: 'Meeting transcription',
};

export function IntegrationsView() {
  const [views, setViews] = useState<IntegrationView[]>([]);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  useEffect(() => {
    void window.purlin.integrations().then(setViews).catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : String(error));
    });
  }, []);

  const configOf = (kind: IntegrationKind): IntegrationConfig =>
    views.find((entry) => entry.config.kind === kind)?.config ?? { kind, enabled: false };

  const patch = (kind: IntegrationKind, next: Partial<IntegrationConfig>) => {
    setViews((all) => {
      const current = all.find((entry) => entry.config.kind === kind)?.config ?? { kind, enabled: false };
      return all.some((entry) => entry.config.kind === kind)
        ? all.map((entry) => entry.config.kind === kind ? { ...entry, config: { ...current, ...next } } : entry)
        : [...all, { config: { ...current, ...next }, configured: false, last4: '' }];
    });
  };

  const save = async (kind: IntegrationKind) => {
    try {
      const next = await window.purlin.integrationSave(configOf(kind));
      setViews(next);
      setMessage(`${LABELS[kind]} saved.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };

  const saveSecret = async (kind: IntegrationKind) => {
    const secret = secrets[kind] ?? '';
    if (!secret) return;
    try {
      const next = await window.purlin.integrationKey(kind, secret);
      setViews(next);
      setSecrets((all) => ({ ...all, [kind]: '' }));
      setMessage(`${LABELS[kind]} credential stored in the OS keychain.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };

  const field = (kind: IntegrationKind, key: keyof IntegrationConfig, label: string, placeholder = '', type = 'text') => (
    <label className="field">{label}
      <input
        data-purlin-id={`integration-${kind}-${key}`}
        type={type}
        value={String(configOf(kind)[key] ?? '')}
        placeholder={placeholder}
        onChange={(event) => patch(kind, { [key]: type === 'number' ? Number(event.target.value) : event.target.value } as Partial<IntegrationConfig>)}
      />
    </label>
  );

  return (
    <section className="settings-block" data-purlin-id="integrations">
      <h2>Integrations</h2>
      <p className="field-hint">All connections are opt-in. Credentials stay in the OS keychain; a cloud call shows the egress badge. Nothing is sent without you pressing an action.</p>

      <div className="integration-card" data-purlin-id="integration-mail">
        <h3>Mail (SMTP)</h3>
        <label className="check"><input type="checkbox" checked={Boolean(configOf('mail').enabled)} onChange={(e) => patch('mail', { enabled: e.target.checked })} /> Enabled</label>
        {field('mail', 'smtpHost', 'SMTP host', 'smtp.example.com')}
        {field('mail', 'smtpPort', 'Port', '465', 'number')}
        {field('mail', 'from', 'From address', 'you@example.com')}
        {field('mail', 'defaultTo', 'Default recipient', 'team@example.com')}
        <label className="field">Password / app password
          <input type="password" data-purlin-id="integration-mail-key" value={secrets.mail ?? ''} onChange={(e) => setSecrets({ ...secrets, mail: e.target.value })} placeholder="Stored in OS keychain" />
        </label>
        <button data-purlin-id="integration-mail-save" onClick={() => void save('mail')}>Save mail</button>
        <button className="ghost" onClick={() => void saveSecret('mail')}>Save password</button>
      </div>

      <div className="integration-card" data-purlin-id="integration-chat">
        <h3>Chat webhook</h3>
        <label className="check"><input type="checkbox" checked={Boolean(configOf('chat').enabled)} onChange={(e) => patch('chat', { enabled: e.target.checked })} /> Enabled</label>
        {field('chat', 'webhookUrl', 'Webhook URL', 'https://hooks.example.com/… or http://127.0.0.1:8080/hook')}
        <button data-purlin-id="integration-chat-save" onClick={() => void save('chat')}>Save chat</button>
      </div>

      <div className="integration-card" data-purlin-id="integration-github">
        <h3>GitHub</h3>
        <label className="check"><input type="checkbox" checked={Boolean(configOf('github').enabled)} onChange={(e) => patch('github', { enabled: e.target.checked })} /> Enabled</label>
        {field('github', 'baseUrl', 'Base URL', 'https://github.com')}
        {field('github', 'owner', 'Owner', 'your-org')}
        {field('github', 'repo', 'Repository', 'your-repo')}
        <label className="field">Personal access token
          <input type="password" data-purlin-id="integration-github-key" value={secrets.github ?? ''} onChange={(e) => setSecrets({ ...secrets, github: e.target.value })} placeholder="Stored in OS keychain" />
        </label>
        <button data-purlin-id="integration-github-save" onClick={() => void save('github')}>Save GitHub</button>
        <button className="ghost" onClick={() => void saveSecret('github')}>Save token</button>
      </div>

      <div className="integration-card" data-purlin-id="integration-transcribe">
        <h3>Meeting transcription</h3>
        <p className="field-hint">Paste text dictated in Whisper Flow into a meeting, or point this at a local Whisper-compatible endpoint to transcribe an audio file.</p>
        <label className="check"><input type="checkbox" checked={Boolean(configOf('transcribe').enabled)} onChange={(e) => patch('transcribe', { enabled: e.target.checked })} /> Enabled</label>
        {field('transcribe', 'baseUrl', 'Endpoint', 'http://127.0.0.1:9000/v1')}
        {field('transcribe', 'model', 'Model', 'whisper-1')}
        <label className="field">Optional key
          <input type="password" data-purlin-id="integration-transcribe-key" value={secrets.transcribe ?? ''} onChange={(e) => setSecrets({ ...secrets, transcribe: e.target.value })} placeholder="Stored in OS keychain" />
        </label>
        <button data-purlin-id="integration-transcribe-save" onClick={() => void save('transcribe')}>Save transcription</button>
        <button className="ghost" data-purlin-id="integration-transcribe-key-save" onClick={() => void saveSecret('transcribe')}>Save key</button>
      </div>

      {message && <p className="field-hint" role="status" aria-live="polite">{message}</p>}
    </section>
  );
}
