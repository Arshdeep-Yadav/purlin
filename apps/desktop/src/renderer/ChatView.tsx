import { useEffect, useState } from 'react';
import type { ChatState } from '../shared';
import { DevNotice } from './DevNotice.js';

export function ChatView() {
  const [state, setState] = useState<ChatState | null>(null);
  const [target, setTarget] = useState('broadcast');
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');

  const refresh = () => window.purlin.chatRefresh().then((next) => {
    setState(next);
    setMessage(next.warning ?? '');
  }).catch((error: unknown) => {
    setMessage(error instanceof Error ? error.message : String(error));
  });

  useEffect(() => { void refresh(); }, []);

  const send = async () => {
    if (!draft.trim()) return;
    try {
      const next = await window.purlin.chatSend(target, draft);
      setState(next);
      setDraft('');
      setMessage('');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };

  const verify = async (id: string) => {
    try { setState(await window.purlin.chatVerify(id)); }
    catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };

  const devices = state?.devices ?? [];
  const others = devices.filter((device) => !device.self);
  const nameOf = (id: string) => devices.find((device) => device.id === id)?.name ?? id.slice(0, 8);

  return (
    <div className="chat-view">
      <div className="page-head">
        <div>
          <h1>Chat</h1>
          <p>End-to-end encrypted over your hub. The relay stores only ciphertext.</p>
          <DevNotice area="chat" />
        </div>
        <button className="ghost" data-purlin-id="chat-refresh" onClick={() => void refresh()}>Refresh</button>
      </div>

      <section className="settings-block" data-purlin-id="chat-identity">
        <h2>This device</h2>
        <p className="field-hint">Fingerprint: <code>{state?.identity.fingerprint ?? 'generating…'}</code></p>
        <p className="field-hint">Compare this with your teammate's fingerprint out of band. Verification is stored only on this device.</p>
      </section>

      <section className="settings-block" data-purlin-id="chat-devices">
        <h2>Devices</h2>
        {others.length === 0 && <p className="muted">Pair another device with the hub to see it here.</p>}
        {others.map((device) => (
          <div className="chat-device" key={device.id} data-purlin-id={`chat-device-${device.id}`}>
            <div>
              <strong>{device.name}</strong>
              <span className="field-hint"> Fingerprint <code>{device.fingerprint}</code></span>
            </div>
            {device.verified
              ? <span className="pill">verified</span>
              : <button data-purlin-id={`chat-verify-${device.id}`} onClick={() => void verify(device.id)}>Verify fingerprint</button>}
          </div>
        ))}
      </section>

      <section className="settings-block" data-purlin-id="chat-messages">
        <h2>Messages</h2>
        {(state?.messages ?? []).length === 0 && <p className="muted">No messages yet. Verify a device, then send a message or a broadcast.</p>}
        <div className="chat-log" role="log" aria-live="polite">
          {(state?.messages ?? []).map((message) => (
            <div className={`chat-row ${message.direction}`} key={message.id} data-purlin-id={`chat-message-${message.id}`}>
              <span className="muted">{message.direction === 'out' ? 'You' : nameOf(message.from)}</span>
              <span>{message.text}</span>
            </div>
          ))}
        </div>
        <div className="chat-compose">
          <label className="field">To
            <select data-purlin-id="chat-target" value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="broadcast">Broadcast to verified devices</option>
              {others.map((device) => <option key={device.id} value={device.id}>{device.name}{device.verified ? '' : ' (unverified)'}</option>)}
            </select>
          </label>
          <label className="field">Message
            <input data-purlin-id="chat-draft" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Type a message…" />
          </label>
          <button data-purlin-id="chat-send" disabled={!draft.trim()} onClick={() => void send()}>Send encrypted</button>
        </div>
        {message && <p className="field-hint" role="alert" aria-live="assertive">{message}</p>}
      </section>
    </div>
  );
}
