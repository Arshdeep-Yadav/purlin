import { useEffect, useState } from 'react';
import type { AiProviderConfig, AiSettings, AiStatus, HubDevice, LoopRecipe, RecipeSaveInput, SchemaHealth, SyncConfig, SyncStatus } from '../shared';

// The custom-provider bridge is added alongside this UI; keep the renderer typed
// against the agreed contract without touching the shared API surface here.
type CustomProvider = AiProviderConfig & { custom?: boolean };
type AddCustomProviderInput = Pick<CustomProvider, 'label' | 'kind' | 'baseUrl' | 'model'>;

declare module '../shared' {
  interface PurlinApi {
    customProviders(): Promise<CustomProvider[]>;
    addCustomProvider(input: AddCustomProviderInput): Promise<CustomProvider[]>;
    removeCustomProvider(id: string): Promise<CustomProvider[]>;
  }
}

const DEFAULT_RECIPE_RULES = [
  { key: 'cycle-digest', kind: 'cycle_digest', intervalMs: 604_800_000 },
  { key: 'stale-claims', kind: 'stale_claim_sweep', intervalMs: 86_400_000 },
  { key: 'triage-reminder', kind: 'triage_reminder', intervalMs: 86_400_000 },
];

export function SettingsView({ onEgress }: { onEgress: (active: boolean) => void }) {
  const [status, setStatus] = useState<AiStatus[]>([]);
  // Safe defaults render on frame 1; real settings replace them when the IPC
  // read resolves. No loading screen, and a failed read cannot open cloud egress.
  const [settings, setSettings] = useState<AiSettings>({ localOnly: true, cloudAllowed: false, consentLevel: 'S0' });
  const [builtinKeys, setBuiltinKeys] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [messageError, setMessageError] = useState(false);
  const fail = (error: unknown) => {
    setMessage(error instanceof Error ? error.message : String(error));
    setMessageError(true);
  };
  const succeed = (text: string) => {
    setMessage(text);
    setMessageError(false);
  };
  const [hub, setHub] = useState<SyncConfig | null>(null);
  const [schema, setSchema] = useState<SchemaHealth | null>(null);
  const [recipes, setRecipes] = useState<LoopRecipe[]>([]);
  const [recipeName, setRecipeName] = useState('');
  const [recipeRules, setRecipeRules] = useState(JSON.stringify(DEFAULT_RECIPE_RULES));
  const [pairCode, setPairCode] = useState('');
  const [pairName, setPairName] = useState('');
  const [devices, setDevices] = useState<HubDevice[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [customProviders, setCustomProviders] = useState<CustomProvider[]>([]);
  const [customLabel, setCustomLabel] = useState('');
  const [customKind, setCustomKind] = useState<'local' | 'cloud'>('local');
  const [customUrl, setCustomUrl] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [customErrors, setCustomErrors] = useState<{ label?: string; baseUrl?: string; model?: string }>({});
  const [customKeys, setCustomKeys] = useState<Record<string, string>>({});

  useEffect(() => {
    void Promise.all([
      window.purlin.aiStatus(), window.purlin.aiSettings(), window.purlin.syncConfig(), window.purlin.schemaHealth?.(),
      window.purlin.recipes(), window.purlin.syncStatus?.() ?? Promise.resolve(null),
      window.purlin.customProviders().catch(() => []),
    ]).then(([s, cfg, h, sch, saved, ss, custom]) => {
      setStatus(s);
      setSettings(cfg);
      setHub(h);
      setSchema(sch ?? null);
      setRecipes(saved);
      setSyncStatus(ss ?? null);
      setCustomProviders(custom ?? []);
      void Promise.resolve(window.purlin.syncDevices?.() ?? []).then(setDevices).catch(() => setDevices([]));
    }).catch((error: unknown) => {
      fail(error);
      setSettings({ localOnly: true, cloudAllowed: false, consentLevel: 'S0' });
    });
  }, []);

  const refreshRecipes = async () => setRecipes(await window.purlin.recipes());

  const saveRecipe = async () => {
    try {
      const rules = JSON.parse(recipeRules) as RecipeSaveInput['rules'];
      const saved = await window.purlin.saveRecipe({ name: recipeName, rules });
      if (saved) {
        await refreshRecipes();
        setRecipeName('');
        succeed(`Saved ${saved.name} v${saved.version}. Activate a version to use its rules.`);
      }
    } catch (error) {
      fail(error);
    }
  };

  const activate = async (id: string) => {
    try {
      const active = await window.purlin.activateRecipe(id);
      if (active) {
        await refreshRecipes();
        succeed(`${active.name} v${active.version} is now active.`);
      }
    } catch (error) {
      fail(error);
    }
  };

  const update = async (patch: Partial<AiSettings>) => {
    const next = { ...settings, ...patch };
    try {
      await window.purlin.aiSetSettings(next);
      setSettings(next);
      if (!patch.localOnly || next.localOnly) onEgress(false);
    } catch (error) {
      fail(error);
    }
  };

  const refreshCustomProviders = async (next: CustomProvider[]) => {
    setCustomProviders(next);
    setStatus(await window.purlin.aiStatus());
  };

  const addProvider = async () => {
    const errors: { label?: string; baseUrl?: string; model?: string } = {};
    if (!customLabel.trim()) errors.label = 'Label is required.';
    if (!/^https?:\/\//i.test(customUrl.trim())) errors.baseUrl = 'URL must start with http:// or https://.';
    if (!customModel.trim()) errors.model = 'Model is required.';
    setCustomErrors(errors);
    if (Object.keys(errors).length > 0) return;
    try {
      const next = await window.purlin.addCustomProvider({
        label: customLabel.trim(),
        kind: customKind,
        baseUrl: customUrl.trim(),
        model: customModel.trim(),
      });
      await refreshCustomProviders(next);
      setCustomLabel('');
      setCustomUrl('');
      setCustomModel('');
      setCustomKind('local');
      succeed('Custom provider added.');
    } catch (error) {
      fail(error);
    }
  };

  const removeProvider = async (id: string) => {
    try {
      const next = await window.purlin.removeCustomProvider(id);
      await refreshCustomProviders(next);
      succeed('Custom provider removed.');
    } catch (error) {
      fail(error);
    }
  };

  return (
    <div className="settings-view">
      <div className="page-head"><div><h1>Settings</h1><p>Keys live in the OS keychain. Nothing is sent unless you opt in.</p></div></div>
      <section className="settings-block">
        <h2>Local / cloud boundary</h2>
        <label className="check"><input type="checkbox" checked={settings.localOnly} onChange={(e) => void update({ localOnly: e.target.checked })} /> Local-only mode (blocks every cloud call)</label>
        <label className="check"><input type="checkbox" checked={settings.cloudAllowed} disabled={settings.localOnly} onChange={(e) => void update({ cloudAllowed: e.target.checked })} /> Allow opt-in cloud providers</label>
        <label className="field">Maximum context sensitivity
          <select value={settings.consentLevel} onChange={(e) => void update({ consentLevel: e.target.value as AiSettings['consentLevel'] })}>
            <option value="S0">S0 — public only</option>
            <option value="S1">S1 — titles and status</option>
            <option value="S2">S2 — descriptions and boards</option>
          </select>
        </label>
      </section>
      <section className="settings-block">
        <h2>Providers</h2>
        <p className="muted">Connect a model in three steps:</p>
        <ol className="provider-guide">
          <li>Local: install Ollama, run <code>ollama pull llama3.2</code>, then add a local provider with base URL <code>http://127.0.0.1:11434/v1</code> and model <code>llama3.2</code>.</li>
          <li>Cloud: save a key on a cloud provider below, then tick “Allow opt-in cloud providers” above. The egress badge shows while a call is active.</li>
          <li>Open Guide → Manage with LLM. Every write arrives as a proposal you approve.</li>
        </ol>
        {status.map((provider) => {
          const key = builtinKeys[provider.id] ?? '';
          return (
          <div className="provider" key={provider.id}>
            <div><strong>{provider.label}</strong> <span className="muted">{provider.kind} · {provider.model}</span></div>
            <div className="muted">{provider.kind === 'cloud' ? (provider.configured ? `Configured · …${provider.last4}` : 'No key configured') : 'Local · start the provider to use it'}</div>
            {provider.kind === 'cloud' && (
              <div className="provider-key">
                <input type="password" aria-label={`${provider.label} API key`} value={key} onChange={(e) => setBuiltinKeys({ ...builtinKeys, [provider.id]: e.target.value })} placeholder="Paste API key" />
                <button disabled={!key} onClick={() => {
                  void window.purlin.aiConfigure(provider.id, key).then((next) => {
                    setStatus(next);
                    setBuiltinKeys({ ...builtinKeys, [provider.id]: '' });
                    succeed('Key stored in OS keychain.');
                  }).catch((error: unknown) => fail(error));
                }}>Save key</button>
              </div>
            )}
          </div>
          );
        })}
        {message && (
          <div
            className={messageError ? 'error' : 'muted'}
            role={messageError ? 'alert' : 'status'}
            aria-live={messageError ? 'assertive' : 'polite'}
          >{message}</div>
        )}
      </section>
      <section className="settings-block" data-purlin-id="custom-providers">
        <h2>Custom providers</h2>
        <p className="muted">Custom providers call the URL you enter. Local providers must use loopback. Cloud calls need explicit opt-in and show the egress badge.</p>
        <div className="custom-provider-form">
          <label className="field">Label
            <input data-purlin-id="custom-provider-label" value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="My model" />
            {customErrors.label && <span className="field-error" role="alert">{customErrors.label}</span>}
          </label>
          <label className="field">Kind
            <select data-purlin-id="custom-provider-kind" value={customKind} onChange={(e) => setCustomKind(e.target.value as 'local' | 'cloud')}>
              <option value="local">Local</option>
              <option value="cloud">Cloud</option>
            </select>
          </label>
          <label className="field">Base URL
            <input data-purlin-id="custom-provider-base-url" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} placeholder="http://127.0.0.1:11434/v1" />
            <span className="field-hint">Ollama: <code>http://127.0.0.1:11434/v1</code> · LM Studio: <code>http://localhost:1234/v1</code></span>
            {customErrors.baseUrl && <span className="field-error" role="alert">{customErrors.baseUrl}</span>}
          </label>
          <label className="field">Model
            <input data-purlin-id="custom-provider-model" value={customModel} onChange={(e) => setCustomModel(e.target.value)} placeholder="model-name" />
            <span className="field-hint">The name you pass to <code>/chat/completions</code>, e.g. <code>llama3.2</code>.</span>
            {customErrors.model && <span className="field-error" role="alert">{customErrors.model}</span>}
          </label>
          <button data-purlin-id="custom-provider-add" onClick={() => void addProvider()}>Add provider</button>
        </div>
        <div data-purlin-id="custom-provider-list">
          {customProviders.map((provider) => {
            const state = status.find((entry) => entry.id === provider.id);
            const key = customKeys[provider.id] ?? '';
            return (
              <div className="provider" key={provider.id} data-purlin-id={`custom-provider-${provider.id}`}>
                <div><strong>{provider.label}</strong> <span className="muted">{provider.kind} · {provider.model}</span></div>
                <div className="muted">{provider.baseUrl}</div>
                <div className="muted">{provider.kind === 'cloud' ? (state?.configured ? `Configured · …${state.last4}` : 'No key configured') : 'Local · start the provider to use it'}</div>
                {provider.kind === 'cloud' && (
                  <div className="provider-key">
                    <input type="password" aria-label={`${provider.label} API key`} data-purlin-id={`custom-provider-key-${provider.id}`} value={key} onChange={(e) => setCustomKeys({ ...customKeys, [provider.id]: e.target.value })} placeholder="Paste API key" />
                    <button disabled={!key} onClick={() => {
                      void window.purlin.aiConfigure(provider.id, key).then((next) => {
                        setStatus(next);
                        setCustomKeys({ ...customKeys, [provider.id]: '' });
                        succeed('Key stored in OS keychain.');
                      }).catch((error: unknown) => fail(error));
                    }}>Save key</button>
                  </div>
                )}
                <button data-purlin-id={`custom-provider-remove-${provider.id}`} onClick={() => void removeProvider(provider.id)}>Remove</button>
              </div>
            );
          })}
        </div>
      </section>
      {hub && (
        <section className="settings-block">
          <h2>Team hub</h2>
          <label className="check"><input type="checkbox" checked={hub.enabled} onChange={(e) => {
            const next = { ...hub, enabled: e.target.checked };
            setHub(next);
            void window.purlin.syncConfigure(next).catch((error: unknown) => fail(error));
          }} /> Enable LAN sync</label>
          <label className="field">Hub URL
            <input value={hub.url} onChange={(e) => setHub({ ...hub, url: e.target.value })} placeholder="http://192.168.1.10:7420" />
          </label>
          <label className="field">Pairing token
            <input type="password" value={hub.token} onChange={(e) => setHub({ ...hub, token: e.target.value })} placeholder="purlin_hub_…" />
          </label>
          <button onClick={() => {
            void window.purlin.syncConfigure(hub).then(() => succeed('Hub settings saved.'))
              .catch((error: unknown) => fail(error));
          }}>Save hub settings</button>
          <p className="muted">Paste the code the hub issued and a name for this device. Team mode relays through that hub — no sign-in, no device discovery.</p>
          <label className="field">Pairing code
            <input data-purlin-id="hub-pair-code" value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="Six-digit code" />
          </label>
          <label className="field">Device name
            <input data-purlin-id="hub-pair-name" value={pairName} onChange={(e) => setPairName(e.target.value)} placeholder="This laptop" />
          </label>
          <button data-purlin-id="hub-pair" onClick={() => {
            void Promise.resolve(window.purlin.pair?.(pairCode.trim(), pairName.trim())).then((response) => {
              if (!response || response.ok === false) {
                fail(response && 'error' in response ? new Error(response.error.message) : new Error('Unable to pair with hub.'));
                return;
              }
              succeed('Device paired. Token saved on this device.');
              setPairCode('');
              void Promise.resolve(window.purlin.syncConfig?.()).then((next) => { if (next) setHub(next); }).catch(() => undefined);
              void Promise.resolve(window.purlin.syncDevices?.()).then(setDevices).catch(() => undefined);
            }).catch((error: unknown) => fail(error));
          }}>Pair with hub</button>
          {devices.length > 0 && (
            <div className="hub-devices" data-purlin-id="hub-devices">
              <div className="muted">Connected devices</div>
              {devices.map((device) => (
                <div key={device.id} className="hub-device" data-purlin-id={`hub-device-${device.id}`}>
                  {device.name} {device.revokedAt ? '· revoked' : ''}
                </div>
              ))}
            </div>
          )}
          {syncStatus?.lastError && <div className="error" role="alert" data-purlin-id="hub-sync-error">Sync error · {syncStatus.lastError}</div>}
        </section>
      )}
      <section className="settings-block">
        <h2>Loop recipes</h2>
        <p className="muted">Each save is a new draft version. Only you can activate one; digests stay proposals until resolved.</p>
        <div data-purlin-id="recipe-list">
          {recipes.map((recipe) => (
            <div className="provider" key={recipe.id}>
              <div><strong>{recipe.name}</strong> <span className="muted">v{recipe.version} · {recipe.status}</span></div>
              <div className="muted">{recipe.rulesJson}</div>
              {recipe.status !== 'active' && (
                <button data-purlin-id={`recipe-activate-${recipe.id}`} onClick={() => void activate(recipe.id)}>Activate</button>
              )}
            </div>
          ))}
          {recipes.length === 0 && <p className="muted">No saved recipes. The default digest rules are in use.</p>}
        </div>
        <label className="field">Recipe name
          <input value={recipeName} onChange={(e) => setRecipeName(e.target.value)} placeholder="Weekly review" />
        </label>
        <label className="field">Rules (JSON)
          <textarea value={recipeRules} onChange={(e) => setRecipeRules(e.target.value)} rows={3} />
        </label>
        <button data-purlin-id="recipe-save" onClick={() => void saveRecipe()}>Save recipe</button>
      </section>
      {schema && (
        <section className="settings-block">
          <h2>Workspace schema</h2>
          <p className="muted">
            Version {schema.userVersion} · {schema.records.length} ordered migrations,
            each checksummed. Upgrades are idempotent and never rewrite existing data.
          </p>
          {schema.mismatches.length > 0 ? (
            <p className="error" role="alert" data-purlin-id="schema-mismatch">
              Schema divergence: {schema.mismatches.join(', ')}. This replica was built with a different migration set — do not write until aligned.
            </p>
          ) : (
            <p className="muted" data-purlin-id="schema-ok">All replicas share the same schema ledger.</p>
          )}
        </section>
      )}
    </div>
  );
}
