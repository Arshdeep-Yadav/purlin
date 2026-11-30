import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { assemblePdf } from './pdf.js';
import { hashPassword, LoginThrottle, validateSignup, verifyPassword } from './auth.js';
import { listHubDevices, pairWithHub } from './hub.js';
import { createIpcHandler } from './rpc.js';
import {
  buildChatPayload, createGithubIssue, isCloudEndpoint, postChat, sendMail, transcribeAudio, validateIntegration,
  type IntegrationConfig, type IntegrationKind,
} from './integrations.js';
import {
  decryptBroadcast, decryptDirect, encryptBroadcast, encryptDirect,
  fingerprint as keyFingerprint, generateIdentityKey,
} from './chatCrypto.js';
import { listChatKeys, publishChatKey, pullChat, sendChat } from './chat.js';
import { runSync, toLastError } from './sync.js';
import { startScheduler } from './scheduler.js';
import {
  addCustomProvider, clearCustomProviderKey, readCustomProviders, removeCustomProvider,
  type AiProviderConfigInput,
} from './custom-providers.js';
import { err, isHumanOnlyCommand, ok, type Actor, type Command, type DigestStatus, type DomainError, type MemoryStatus, type RecipeSaveInput, type Result } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { SyncEngine } from '@purlin/sync';
import { AiFailure, classifyRef, runAiRequest, type AiRequest } from '@purlin/ai';
import {
  AI_PROVIDERS, type AiAction, type AiContextRef, type AiFailure as SharedAiFailure, type AiProviderConfig,
  type AiResult, type AiSettings, type AiStatus,
  type AuthResult, type AuthStatus, type Bootstrap, type LoginInput, type Presentation, type PresentationState,
  type Slide,
  type AgentStatusInput, type HubDevice, type PairResult, type Profile, type SignupInput, type SyncConfig, type SyncStatus,
  type IntegrationResult, type IntegrationView,
  type ChatDevice, type ChatIdentity, type ChatMessage, type ChatState,
} from '../shared';

let db: PurlinDb | null = null;
let workspacePath = '';
let presentation: PresentationState | null = null;
let audienceWindow: BrowserWindow | null = null;
let session: { displayName: string } | null = null;
let stopScheduler: (() => void) | null = null;
const throttle = new LoginThrottle();
const ACTOR_TYPES = ['user', 'agent', 'system'] as const;
const ACTOR_ID_MAX = 120;

/** Pure IPC boundary check: callers cannot hand arbitrary actors to db.dispatch. */
export function validateCommandActor(input: unknown): Result<Actor, DomainError> {
  if (!input || typeof input !== 'object') {
    return err({ code: 'INVALID_ACTOR', message: 'Invalid actor: an actor object is required', field: 'actor' });
  }
  const candidate = input as { type?: unknown; id?: unknown; sessionId?: unknown };
  if (typeof candidate.type !== 'string' || !ACTOR_TYPES.includes(candidate.type as Actor['type'])) {
    return err({ code: 'INVALID_ACTOR', message: 'Invalid actor: type must be user, agent or system', field: 'actor.type' });
  }
  if (typeof candidate.id !== 'string' || candidate.id.trim().length === 0 || candidate.id.length > ACTOR_ID_MAX) {
    return err({ code: 'INVALID_ACTOR', message: `Invalid actor: id must be a non-empty string of at most ${ACTOR_ID_MAX} chars`, field: 'actor.id' });
  }
  if (candidate.sessionId !== undefined
    && (typeof candidate.sessionId !== 'string' || candidate.sessionId.length > ACTOR_ID_MAX)) {
    return err({ code: 'INVALID_ACTOR', message: `Invalid actor: sessionId must be a string of at most ${ACTOR_ID_MAX} chars`, field: 'actor.sessionId' });
  }
  return ok(candidate as Actor);
}

function openWorkspace(): PurlinDb {
  const override = process.env.PURLIN_WORKSPACE;
  workspacePath = override
    ? path.resolve(override)
    : path.join(app.getPath('userData'), 'workspace');
  const existing = fs.existsSync(path.join(workspacePath, 'purlin.db'));
  return existing
    ? new PurlinDb(path.join(workspacePath, 'purlin.db'))
    : PurlinDb.createWorkspace(workspacePath, 'Purlin', { type: 'user', id: 'local' });
}

function rendererTarget(win: BrowserWindow, query = ''): void {
  const params = new URLSearchParams(query);
  const target = process.env.ELECTRON_RENDERER_URL
    ? win.loadURL(process.env.ELECTRON_RENDERER_URL + (query ? `?${query}` : ''))
    : win.loadFile(path.join(__dirname, '../renderer/index.html'), { query: Object.fromEntries(params.entries()) });
  void target.catch((error: unknown) => console.error('purlin renderer load failed', error));
}

function createDeckWindow(boardId: string): void {
  const win = new BrowserWindow({
    icon: appIconPath(),
    width: 1160, height: 760, minWidth: 900, minHeight: 600, show: false,
    backgroundColor: '#0a0908',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      contextIsolation: true, nodeIntegration: false,
      // ESM preload scripts (index.mjs) are unsupported in sandboxed renderers.
      sandbox: false, webviewTag: false, webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  rendererTarget(win, `deck=${encodeURIComponent(boardId)}`);
  win.once('ready-to-show', () => win.show());
}

/** Resolved in Main so the packaged app and dev both show the brand mark. */
function appIconPath(): string {
  if (process.platform === 'win32') {
    return app.isPackaged
      ? path.join(process.resourcesPath, 'app-icon.ico')
      : path.join(__dirname, '../../build/app-icon.ico');
  }
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app-icon.png')
    : path.join(__dirname, '../../build/app-icon.png');
}

function createWindow(audience = false): BrowserWindow {
  const win = new BrowserWindow({
    icon: appIconPath(),
    width: 1280,
    height: audience ? 720 : 800,
    minWidth: audience ? 800 : 1024,
    minHeight: audience ? 500 : 700,
    show: false,
    backgroundColor: '#0a0908',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // ESM preload scripts (index.mjs) are unsupported in sandboxed renderers.
      sandbox: false,
      webviewTag: false,
      webSecurity: true,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost:')) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });
  rendererTarget(win, audience ? 'audience=1' : '');
  win.once('ready-to-show', () => win.show());
  if (audience) {
    win.on('closed', () => { audienceWindow = null; });
  }
  return win;
}

function broadcastSlide(index: number, step = 0): void {
  if (presentation) presentation = { ...presentation, index, step };
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('presentation:slide', index, step);
  }
}

function assertSecretStore(): void {
  if (process.platform === 'linux') {
    const backend = typeof safeStorage.getSelectedStorageBackend === 'function'
      ? safeStorage.getSelectedStorageBackend()
      : 'unknown';
    if (backend === 'basic_text') {
      throw new Error('No OS keyring available (basic_text). Unlock a keyring before storing AI keys.');
    }
  }
  if (!safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('OS secret storage is unavailable');
  }
}

async function storeKey(providerId: string, apiKey: string): Promise<void> {
  assertSecretStore();
  const buffer = await safeStorage.encryptStringAsync(apiKey);
  db?.setSetting(`ai.key.${providerId}`, buffer.toString('base64'));
}

async function readKey(providerId: string): Promise<string> {
  const cipher = db?.getSetting(`ai.key.${providerId}`);
  if (!cipher) return '';
  assertSecretStore();
  const value = await safeStorage.decryptStringAsync(Buffer.from(cipher, 'base64'));
  if (value.shouldReEncrypt) {
    const again = await safeStorage.encryptStringAsync(value.result);
    db?.setSetting(`ai.key.${providerId}`, again.toString('base64'));
  }
  return value.result;
}

/** Builtins plus Main-stored custom providers; the renderer cannot inject entries. */
function allProviders(): AiProviderConfig[] {
  return [...AI_PROVIDERS, ...readCustomProviders(db)];
}

async function aiStatus(): Promise<AiStatus[]> {
  const statuses: AiStatus[] = [];
  const keyErrors: Record<string, string> = {};
  for (const provider of allProviders()) {
    let last4 = '';
    if (provider.kind === 'cloud') {
      try {
        const key = await readKey(provider.id);
        last4 = key.slice(-4);
      } catch {
        last4 = '';
        keyErrors[provider.id] = 'Stored key could not be decrypted';
      }
    }
    statuses.push({
      id: provider.id,
      label: provider.label,
      kind: provider.kind,
      model: provider.model,
      configured: provider.kind === 'local' || last4.length > 0,
      last4,
      custom: provider.custom === true,
      ...(keyErrors[provider.id] ? { error: keyErrors[provider.id] } : {}),
    });
  }
  return statuses;
}

function aiSettings(): AiSettings {
  return {
    localOnly: db?.getSetting('ai.localOnly') !== 'false',
    cloudAllowed: db?.getSetting('ai.cloudAllowed') === 'true',
    consentLevel: (db?.getSetting('ai.consentLevel') as AiSettings['consentLevel']) ?? 'S1',
  };
}

function syncConfig(): SyncConfig {
  return {
    url: db?.getSetting('hub.url') ?? '',
    token: db?.getSetting('hub.token') ?? '',
    enabled: db?.getSetting('hub.enabled') === 'true',
  };
}

/** The one persistence path shared by settings and in-app pairing. */
function saveSyncConfig(config: SyncConfig): SyncConfig {
  db?.setSetting('hub.url', config.url);
  db?.setSetting('hub.token', config.token);
  db?.setSetting('hub.enabled', String(config.enabled));
  return config;
}

function syncStatus(): SyncStatus {
  const config = syncConfig();
  return {
    pending: db?.bootstrap(1)?.pending ?? 0,
    lastHubSeq: db?.lastHubSeq() ?? 0,
    lastSyncAt: Number(db?.getSetting('hub.lastSyncAt') ?? 0),
    configured: config.enabled && config.url.length > 0 && config.token.length > 0,
    url: config.url,
    lastError: toLastError(db?.getSetting('hub.lastError') ?? null),
  };
}

function isUnlocked(): boolean {
  return !db?.hasAccount() || session !== null;
}

function accountSummary(): { email: string; displayName: string } | null {
  const account = db?.getAccount();
  return account ? { email: account.email, displayName: account.displayName } : null;
}

function bootstrapForRenderer(): Bootstrap | null {
  const full = db?.bootstrap() ?? null;
  if (!full) return null;
  const account = accountSummary();
  const locked = Boolean(account) && session === null;
  const onboarded = Boolean(account) || db?.getSetting('auth.skipped') === 'true';
  if (!locked) return { ...full, locked: false, onboarded, account };
  return {
    ...full,
    locked: true,
    onboarded,
    account,
    issues: [],
    decisions: [],
    whiteboards: [],
    claims: [],
    approvals: [],
    presence: [],
    conflicts: 0,
    counts: { backlog: 0, unstarted: 0, started: 0, completed: 0, canceled: 0 },
    pending: 0,
  };
}

function authStatus(): AuthStatus {
  const account = db?.getAccount() ?? null;
  const skipped = db?.getSetting('auth.skipped') === 'true';
  return {
    hasAccount: Boolean(account),
    onboarded: Boolean(account) || skipped,
    locked: Boolean(account) && session === null,
    email: account?.email ?? null,
    displayName: session?.displayName ?? account?.displayName ?? null,
  };
}

const INTEGRATION_KINDS: IntegrationKind[] = ['mail', 'chat', 'github', 'transcribe'];

function readIntegration(kind: IntegrationKind): IntegrationConfig {
  const raw = db?.getSetting(`integration.${kind}`);
  try {
    return { kind, enabled: false, ...(raw ? JSON.parse(raw) as Partial<IntegrationConfig> : {}) };
  } catch { return { kind, enabled: false }; }
}

function integrationViews(): IntegrationView[] {
  return INTEGRATION_KINDS.map((kind) => {
    const config = readIntegration(kind);
    const hasKey = Boolean(db?.getSetting(`integration.key.${kind}`));
    const last4 = config.from?.slice(-4) ?? config.owner?.slice(-4) ?? config.webhookUrl?.slice(-4) ?? '';
    const configured = hasKey || Boolean(config.webhookUrl) || Boolean(config.defaultTo);
    return { config, configured, last4 };
  });
}

function saveIntegration(config: IntegrationConfig): IntegrationView[] {
  const errors = validateIntegration(config);
  if (errors.length) throw new Error(errors.join('; '));
  db?.setSetting(`integration.${config.kind}`, JSON.stringify({ ...config, enabled: Boolean(config.enabled) }));
  return integrationViews();
}

async function storeIntegrationKey(kind: IntegrationKind, secret: string): Promise<IntegrationView[]> {
  assertSecretStore();
  const cipher = await safeStorage.encryptStringAsync(secret);
  db?.setSetting(`integration.key.${kind}`, cipher.toString('base64'));
  return integrationViews();
}

async function readIntegrationKey(kind: IntegrationKind): Promise<string> {
  const cipher = db?.getSetting(`integration.key.${kind}`);
  if (!cipher) return '';
  assertSecretStore();
  const value = await safeStorage.decryptStringAsync(Buffer.from(cipher, 'base64'));
  if (value.shouldReEncrypt) {
    const again = await safeStorage.encryptStringAsync(value.result);
    db?.setSetting(`integration.key.${kind}`, again.toString('base64'));
  }
  return value.result;
}

function readEncryptedSetting(key: string): string {
  const cipher = db?.getSetting(key);
  if (!cipher) return '';
  assertSecretStore();
  return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
}

function chatVerified(): string[] {
  try { return JSON.parse(db?.getSetting('chat.verified') ?? '[]') as string[]; }
  catch { return []; }
}

function chatMessages(): ChatMessage[] {
  try { return JSON.parse(db?.getSetting('chat.messages') ?? '[]') as ChatMessage[]; }
  catch { return []; }
}

function writeChatMessages(messages: ChatMessage[]): void {
  db?.setSetting('chat.messages', JSON.stringify(messages.slice(-200)));
}

async function chatIdentity(): Promise<ChatIdentity> {
  let publicKey = db?.getSetting('chat.publicKey') ?? '';
  if (!publicKey || !db?.getSetting('chat.privateKey')) {
    assertSecretStore();
    const generated = generateIdentityKey();
    db?.setSetting('chat.privateKey', safeStorage.encryptString(generated.privateKey).toString('base64'));
    db?.setSetting('chat.publicKey', generated.publicKey);
    publicKey = generated.publicKey;
  }
  return {
    deviceId: db?.getSetting('hub.deviceId') ?? 'local',
    publicKey,
    fingerprint: keyFingerprint(publicKey),
    verified: chatVerified(),
  };
}

async function chatState(warning?: string): Promise<ChatState> {
  const identity = await chatIdentity();
  const devices: ChatDevice[] = [];
  const config = syncConfig();
  if (config.url && config.token) {
    try {
      const keys = await listChatKeys(fetch, config.url, config.token);
      for (const entry of keys) {
        devices.push({
          ...entry,
          fingerprint: keyFingerprint(entry.publicKey),
          verified: identity.verified.includes(entry.id),
          self: entry.id === identity.deviceId,
        });
      }
    } catch { /* offline: show locally cached messages only */ }
  }
  return { identity, devices, messages: chatMessages(), ...(warning ? { warning } : {}) };
}

function decryptIncoming(raw: string, privateKey: string, devices: ChatDevice[], myId: string): string | null {
  try {
    const envelope = JSON.parse(raw) as {
      kind: 'direct' | 'broadcast';
      cipher: unknown;
      senderPublic: string;
    };
    const sender = devices.find((device) => device.publicKey === envelope.senderPublic);
    if (!sender || sender.self) return null;
    if (envelope.kind === 'direct') return decryptDirect(envelope.cipher as never, privateKey);
    return decryptBroadcast(envelope.cipher as never, privateKey, myId, envelope.senderPublic);
  } catch { return null; }
}

function emitEgress(active: boolean): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send('egress', active);
}

function guardIntegration(config: IntegrationConfig, cloud: boolean): string | null {
  if (!config.enabled) return 'Enable this integration in Settings first';
  if (cloud && aiSettings().localOnly) return 'Local-only mode is on. Allow cloud calls in Settings first.';
  return null;
}

async function integrationAction(cloud: boolean, run: () => Promise<IntegrationResult>): Promise<IntegrationResult> {
  if (cloud) emitEgress(true);
  try { return await run(); }
  catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) }; }
  finally { if (cloud) emitEgress(false); }
}

/** Human identity is owned by Main, not by a renderer command payload. */
function mainHumanActor(): Actor {
  const local = db?.listMembers().find((member) => member.isLocal)?.id ?? 'local';
  return { type: 'user', id: local };
}

function registerIpc(): void {
  const authHandle = ipcMain.handle.bind(ipcMain);
  const handle = createIpcHandler(ipcMain, isUnlocked);

  ipcMain.on('workspace:bootstrap-sync', (event) => {
    event.returnValue = bootstrapForRenderer();
  });
  authHandle('auth:status', () => authStatus());
  authHandle('workspace:bootstrap', () => (isUnlocked() ? bootstrapForRenderer() : null));
  authHandle('auth:signup', (_event, input: SignupInput): AuthResult => {
    if (!db) return { ok: false, error: 'Workspace is not ready.' };
    if (db.hasAccount()) return { ok: false, error: 'This workspace already has an account. Sign in instead.' };
    const error = validateSignup(input);
    if (error) return { ok: false, error };
    try {
      const { hash, salt } = hashPassword(input.password);
      const account = db.createAccount(input.name, input.email, hash, salt);
      if (input.workspaceName.trim()) db.renameWorkspace(input.workspaceName);
      db.touchAccountLogin();
      db.setSetting('auth.skipped', 'false');
      session = { displayName: account.displayName };
      return { ok: true, bootstrap: bootstrapForRenderer()! };
    } catch (caught) {
      return { ok: false, error: caught instanceof Error ? caught.message : String(caught) };
    }
  });
  authHandle('auth:login', (_event, input: LoginInput): AuthResult => {
    const account = db?.getAccount();
    if (!account) return { ok: false, error: 'No account exists on this device. Create one first.' };
    if (input.email.trim().toLowerCase() !== account.email) return { ok: false, error: 'Email or password is incorrect.' };
    const limit = throttle.check(account.email);
    if (limit) return { ok: false, error: limit };
    if (!verifyPassword(input.password, account.passwordHash, account.salt)) {
      throttle.failed(account.email);
      return { ok: false, error: 'Email or password is incorrect.' };
    }
    throttle.succeeded(account.email);
    db?.touchAccountLogin();
    session = { displayName: account.displayName };
    return { ok: true, bootstrap: bootstrapForRenderer()! };
  });
  authHandle('auth:logout', () => {
    session = null;
    return authStatus();
  });
  authHandle('auth:skip', (): AuthResult => {
    if (db?.hasAccount()) return { ok: false, error: 'Sign in to unlock this workspace.' };
    db?.setSetting('auth.skipped', 'true');
    session = { displayName: 'Local user' };
    return { ok: true, bootstrap: bootstrapForRenderer()! };
  });

  handle('cmd:dispatch', (_event, command: Command) => {
    const actor = validateCommandActor(command?.actor);
    if (!actor.ok) return actor;
    const humanOnly = isHumanOnlyCommand(String(command?.type));
    if (humanOnly && !isUnlocked()) {
      return err({ code: 'HUMAN_REQUIRED', message: 'Unlock the workspace before approving a write' });
    }
    if (actor.value.type !== 'user' && humanOnly) {
      return err({ code: 'HUMAN_REQUIRED', message: 'Only a human can approve a write or change workspace rules' });
    }
    // The renderer is semi-trusted: it may describe an agent or system actor,
    // but human authority is established here from the unlocked session and
    // this workspace's local member. Never accept a renderer-supplied user id.
    const effective = actor.value.type === 'user' || humanOnly
      ? { ...command, actor: mainHumanActor() }
      : command;
    return db?.dispatch(effective) ?? { ok: false, error: { code: 'NO_DB', message: 'Database not ready' } };
  });
  handle('search:query', (_event, query: string) => db?.search(query) ?? []);
  handle('workspace:info', () => ({
    path: workspacePath,
    name: db?.getMeta()?.name ?? 'Purlin',
    pending: db?.bootstrap(1)?.pending ?? 0,
  }));
  handle('board:get', (_event, id: string) => db?.getBoard(id) ?? null);
  handle('comment:list', (_event, issueId: string) => db?.getComments(issueId) ?? []);
  handle('attach:list', (_event, entityType: string, entityId: string) => db?.listAttachments(entityType, entityId) ?? []);
  handle('attach:pick', async (_event, entityType: string, entityId: string) => {
    if (!db) return null;
    const parent = BrowserWindow.getAllWindows()[0];
    const picked = parent
      ? await dialog.showOpenDialog(parent, { properties: ['openFile'], title: 'Attach file' })
      : await dialog.showOpenDialog({ properties: ['openFile'], title: 'Attach file' });
    if (picked.canceled || !picked.filePaths[0]) return null;
    try {
      return db.attachFile(picked.filePaths[0], entityType, entityId);
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  });
  handle('attach:open', async (_event, sha256: string) => {
    const target = db?.attachmentPath(sha256);
    if (!target) return 'Attachment missing';
    return shell.openPath(target);
  });
  handle('attach:remove', (_event, id: string) => {
    db?.removeAttachment(id);
  });
  handle('approval:list', () => db?.pendingApprovals() ?? []);
  handle('approval:decide', (_event, id: string, decision: 'approve' | 'reject') =>
    db?.dispatch({ type: 'approval.decide', commandId: randomUUID(), actor: { type: 'user', id: 'local' }, input: { id, decision } }) ?? null);
  handle('approval:history', () => db?.listApprovalHistory() ?? []);
  handle('approval:revert', (_event, id: string) =>
    db?.dispatch({ type: 'approval.revert', commandId: randomUUID(), actor: { type: 'user', id: 'local' }, input: { id } }) ?? null);
  handle('cycle:list', () => db?.listCycles() ?? []);
  handle('cycle:progress', (_event, id: string) => db?.cycleProgress(id) ?? { total: 0, done: 0, estimate: 0 });
  handle('schema:health', () => db?.schemaHealth() ?? { userVersion: 0, records: [], mismatches: [] });
  handle('approval:latency', () => db?.approvalLatency() ?? { count: 0, p50Ms: 0, p95Ms: 0 });
  handle('conflict:list', () => db?.listConflicts() ?? []);
  handle('conflict:resolve', (_event, id: string, resolution: 'local' | 'remote' | 'merged') => {
    db?.resolveConflict(id, resolution);
  });
  handle('presence:list', () => db?.listPresence() ?? []);
  handle('claim:list', () => db?.listClaims() ?? []);
  handle('digest:list', () => db?.listDigests() ?? []);
  handle('digest:resolve', (_event, id: string, status: DigestStatus) => db?.resolveDigest(id, status) ?? null);
  handle('recipe:list', () => db?.listRecipes() ?? []);
  handle('recipe:save', (_event, input: RecipeSaveInput) => db?.saveRecipe(input, 'local') ?? null);
  handle('recipe:activate', (_event, id: string) => db?.activateRecipe(String(id ?? '')) ?? null);
  handle('frame:comments', (_event, boardId: string) => db?.listFrameComments(boardId) ?? []);
  handle('frame:comment.resolve', (_event, id: string) => { db?.resolveFrameComment(id); });
  handle('activity:list', (_event, actor?: string) => db?.listActivity(actor) ?? []);
  handle('agent:activity', (_event, issueId?: string) => db?.listAgentActivities(issueId) ?? []);
  handle('agent:plan', (_event, issueId: string) => db?.listPlan(issueId) ?? []);
  handle('memory:list', (_event, status?: string) => db?.listMemories(status as MemoryStatus | undefined) ?? []);
  handle('guidance:get', () => db?.getGuidance() ?? null);
  handle('handoff:get', (_event, issueId: string) => db?.getHandoff(issueId) ?? null);
  handle('relation:list', () => db?.listRelations() ?? []);
  handle('relation:link', (_event, sourceId: string, targetId: string, type: string) => {
    if (!db || sourceId === targetId) return { ok: false, error: 'Invalid relation' };
    try {
      return { ok: true, id: db.linkEntities(sourceId, targetId, type) };
    } catch (error) {
      return { ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 120) };
    }
  });
  handle('relation:unlink', (_event, id: string) => { db?.unlinkRelation(id); });
  handle('member:list', () => db?.listMembers() ?? []);
  handle('agent:status', (_event, input: AgentStatusInput) => {
    const name = String(input?.name ?? '').trim().slice(0, 80);
    if (!name) throw new Error('Agent name is required');
    const states = ['idle', 'working', 'blocked', 'done'];
    const state = states.includes(input.state) ? input.state : 'idle';
    const icons = ['fi-a', 'fi-b', 'fi-c', 'fi-e', 'fi-f', 'fi-g', 'fi-h', 'fi-9', 'fi-10'];
    const icon = icons.includes(input.icon) ? input.icon : 'fi-e';
    const agentId = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';
    db?.upsertPresence(agentId, name, state, input.issueId ?? null, String(input.message ?? state).slice(0, 200), Date.now(), icon);
    return db?.listPresence() ?? [];
  });
  handle('profile:get', (): Profile => ({
    displayName: db?.getSetting('profile.displayName') || db?.getAccount()?.displayName || 'Local user',
    role: db?.getSetting('profile.role') ?? 'Builder',
    timezone: db?.getSetting('profile.timezone') ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    avatarIcon: db?.getSetting('profile.avatarIcon') ?? 'fi-h',
    providerId: db?.getSetting('profile.providerId') ?? 'ollama',
  }));
  handle('profile:save', (_event, profile: Profile): Profile => {
    db?.setSetting('profile.displayName', profile.displayName.trim().slice(0, 80) || 'Local user');
    db?.setSetting('profile.role', profile.role.trim().slice(0, 80) || 'Builder');
    db?.setSetting('profile.timezone', profile.timezone.trim().slice(0, 80));
    db?.setSetting('profile.avatarIcon', ['fi-a', 'fi-b', 'fi-c', 'fi-e', 'fi-f', 'fi-g', 'fi-h', 'fi-9', 'fi-10'].includes(profile.avatarIcon) ? profile.avatarIcon : 'fi-h');
    db?.setSetting('profile.providerId', allProviders().some((item) => item.id === profile.providerId) ? profile.providerId : 'ollama');
    return {
      displayName: db?.getSetting('profile.displayName') ?? 'Local user',
      role: db?.getSetting('profile.role') ?? 'Builder',
      timezone: db?.getSetting('profile.timezone') ?? '',
      avatarIcon: db?.getSetting('profile.avatarIcon') ?? 'fi-h',
      providerId: db?.getSetting('profile.providerId') ?? 'ollama',
    };
  });
  handle('poll:list', () => db?.listPolls() ?? []);
  handle('vote:list', () => db?.listVotes() ?? []);
  handle('review:list', () => db?.listReviews() ?? []);
  handle('meeting:list', () => db?.listMeetings() ?? []);
  handle('deck:exportPdf', async (_event, title: string, slides: Array<{ title: string; dataUrl: string }>) => {
    const parent = BrowserWindow.getAllWindows()[0];
    const options = { title: 'Export deck', defaultPath: `${title}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] };
    const picked = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return null;
    fs.writeFileSync(picked.filePath, await assemblePdf(slides));
    return picked.filePath;
  });

  handle('export:pptx', async (_event, title: string, slides: Array<{ title: string; dataUrl?: string; bullets?: string[]; note?: string }>) => {
    const parent = BrowserWindow.getAllWindows()[0];
    const options = { title: 'Export presentation', defaultPath: `${title}.pptx`, filters: [{ name: 'PowerPoint', extensions: ['pptx'] }] };
    const picked = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return null;
    const { default: PptxGenJS } = await import('pptxgenjs');
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    for (const slide of slides) {
      const target = pptx.addSlide();
      if (slide.dataUrl) {
        target.addImage({ data: slide.dataUrl.replace(/^data:image\/[a-z]+;base64,/, ''), x: 0, y: 0, w: '100%', h: '100%' });
      } else {
        target.addText(slide.title, { x: 0.6, y: 0.5, w: '88%', h: 1, fontSize: 32, bold: true });
        if (slide.bullets?.length) {
          target.addText(slide.bullets.map((bullet) => ({ text: bullet, options: { bullet: true, breakLine: true } })), {
            x: 0.8, y: 1.8, w: '84%', h: 4.5, fontSize: 20,
          });
        }
      }
    }
    const buffer = await pptx.write({ outputType: 'nodebuffer' });
    fs.writeFileSync(picked.filePath, buffer as Uint8Array);
    return picked.filePath;
  });

  handle('deck:get', (_event, boardId: string): Presentation | null => db?.getPresentation(boardId) ?? null);
  handle('deck:save', (_event, boardId: string, title: string, slides: Slide[]): Presentation =>
    db?.savePresentation(boardId, title, slides) ?? { id: '', boardId, title, slides, createdAt: 0, updatedAt: 0 });
  handle('deck:window', (_event, boardId: string) => { createDeckWindow(boardId); });

  handle('presentation:start', (_event, payload: Omit<PresentationState, 'index'>) => {
    presentation = { ...payload, index: 0 };
    if (!audienceWindow || audienceWindow.isDestroyed()) audienceWindow = createWindow(true);
    else rendererTarget(audienceWindow, 'audience=1');
    audienceWindow.webContents.once('did-finish-load', () => {
      audienceWindow?.webContents.send('presentation:slide', 0);
    });
  });
  handle('presentation:slide', (_event, index: number, step?: number) => broadcastSlide(index, step));
  handle('presentation:stop', () => {
    presentation = null;
    audienceWindow?.close();
    audienceWindow = null;
  });
  handle('presentation:state', () => presentation);

  handle('sync:config', () => syncConfig());
  handle('sync:configure', (_event, config: SyncConfig) => saveSyncConfig(config));
  handle('sync:status', () => syncStatus());
  handle('sync:pair', async (_event, code: string, name: string): Promise<PairResult> => {
    const config = syncConfig();
    if (!config.url) {
      return err({ code: 'NOT_CONFIGURED', message: 'Set a hub URL in Settings before pairing' });
    }
    // A username or email is a display identity for teammates, not an account.
    const identity = String(name ?? '').trim().slice(0, 80) || 'teammate';
    const result = await pairWithHub(fetch, config.url, String(code ?? '').trim(), identity);
    if (!result.ok) return result;
    saveSyncConfig({ ...config, token: result.value.token, enabled: true });
    db?.setSetting('hub.deviceId', result.value.deviceId);
    db?.setSetting('hub.lastError', '');
    return result;
  });
  handle('sync:now', async () => runSync(syncConfig(), {
    makeEngine: (config) => {
      if (!db) throw new Error('Workspace is not ready');
      return new SyncEngine(db, config.url.replace(/\/$/, ''), config.token);
    },
    onFailure: (message) => db?.setSetting('hub.lastError', message),
    onSuccess: () => {
      db?.setSetting('hub.lastError', '');
      db?.setSetting('hub.lastSyncAt', String(Date.now()));
    },
  }));
  handle('sync:devices', async (): Promise<HubDevice[]> => {
    const config = syncConfig();
    if (!config.url || !config.token) return [];
    const result = await listHubDevices(fetch, config.url, config.token);
    if (!result.ok) {
      db?.setSetting('hub.lastError', result.error.message);
      return [];
    }
    // A paired hub device is also a teammate: make it visible in the roster,
    // assignee picker and @mention list without a second account system.
    for (const device of result.value) {
      if (!device.revokedAt) db?.importHubDevice(device.id, device.name);
    }
    return result.value;
  });

  handle('integrations:list', () => integrationViews());
  handle('integrations:save', (_event, config: IntegrationConfig) => saveIntegration(config));
  handle('integrations:key', async (_event, kind: IntegrationKind, secret: string) => storeIntegrationKey(kind, secret));
  handle('integrations:sendNotes', async (_event, id: string, to: string, channel: 'mail' | 'chat'): Promise<IntegrationResult> => {
    const meeting = db?.listMeetings().find((item) => item.id === id);
    if (!meeting) return { ok: false, message: 'Meeting not found' };
    const notes = meeting.notes?.trim();
    if (!notes) return { ok: false, message: 'Add notes to this meeting before sending' };
    if (channel === 'mail') {
      const config = readIntegration('mail');
      const errors = validateIntegration(config);
      if (errors.length) return { ok: false, message: errors.join('; ') };
      const blocked = guardIntegration(config, isCloudEndpoint(`http://${config.smtpHost ?? ''}`));
      if (blocked) return { ok: false, message: blocked };
      const recipient = to.trim() || config.defaultTo || '';
      if (!recipient) return { ok: false, message: 'Enter a recipient' };
      return integrationAction(isCloudEndpoint(`http://${config.smtpHost ?? ''}`), async () => {
        const result = await sendMail(config, await readIntegrationKey('mail'), recipient, `${meeting.title} — notes`, notes);
        return result.ok ? { ok: true, message: `Notes sent to ${recipient}` } : { ok: false, message: result.error ?? 'Mail failed' };
      });
    }
    const config = readIntegration('chat');
    if (!config.webhookUrl) return { ok: false, message: 'Set a chat webhook URL first' };
    const blocked = guardIntegration(config, isCloudEndpoint(config.webhookUrl));
    if (blocked) return { ok: false, message: blocked };
    return integrationAction(isCloudEndpoint(config.webhookUrl), async () => {
      const result = await postChat(fetch, config.webhookUrl!, buildChatPayload(meeting.title, notes));
      return result.ok ? { ok: true, message: 'Notes posted to chat' } : { ok: false, message: `Chat returned ${result.status}` };
    });
  });
  handle('integrations:createIssue', async (_event, id: string): Promise<IntegrationResult> => {
    const meeting = db?.listMeetings().find((item) => item.id === id);
    if (!meeting) return { ok: false, message: 'Meeting not found' };
    const config = readIntegration('github');
    const errors = validateIntegration(config);
    if (errors.length) return { ok: false, message: errors.join('; ') };
    const blocked = guardIntegration(config, isCloudEndpoint(config.baseUrl));
    if (blocked) return { ok: false, message: blocked };
    return integrationAction(isCloudEndpoint(config.baseUrl), async () => {
      const token = await readIntegrationKey('github');
      if (!token) return { ok: false, message: 'Save a GitHub token first' };
      const result = await createGithubIssue(fetch, config, token, meeting.title, meeting.notes ?? '');
      return result.ok
        ? { ok: true, message: 'GitHub issue created', url: result.url }
        : { ok: false, message: `GitHub returned ${result.status ?? 'an error'}` };
    });
  });
  handle('integrations:transcribe', async (_event, filePath: string): Promise<IntegrationResult> => {
    const config = readIntegration('transcribe');
    if (!config.baseUrl) return { ok: false, message: 'Set a transcription endpoint first' };
    const blocked = guardIntegration(config, isCloudEndpoint(config.baseUrl));
    if (blocked) return { ok: false, message: blocked };
    let audio: Buffer;
    try {
      const resolved = path.resolve(String(filePath ?? ''));
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return { ok: false, message: 'Audio file not found' };
      audio = fs.readFileSync(resolved);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
    return integrationAction(isCloudEndpoint(config.baseUrl), async () => {
      const key = await readIntegrationKey('transcribe');
      const result = await transcribeAudio(fetch, config, key, audio, path.basename(String(filePath)));
      return result.ok && result.text
        ? { ok: true, message: result.text }
        : { ok: false, message: `Transcription failed (${result.status ?? 'no text returned'})` };
    });
  });

  handle('chat:refresh', async (): Promise<ChatState> => {
    const config = syncConfig();
    const identity = await chatIdentity();
    if (!config.url || !config.token) return chatState();
    if (isCloudEndpoint(config.url) && aiSettings().localOnly) {
      return chatState('Local-only mode is on. Chat with a remote hub is blocked.');
    }
    let warning = '';
    const published = await publishChatKey(fetch, config.url, config.token, identity.publicKey)
      .catch((error: unknown) => { warning = `Could not publish your key: ${error instanceof Error ? error.message : String(error)}`; return false; });
    void published;
    const keys = await listChatKeys(fetch, config.url, config.token)
      .catch((error: unknown) => { warning ||= `Could not load the device directory: ${error instanceof Error ? error.message : String(error)}`; return []; });
    const devices: ChatDevice[] = keys.map((entry) => ({
      ...entry,
      fingerprint: keyFingerprint(entry.publicKey),
      verified: identity.verified.includes(entry.id),
      self: entry.id === identity.deviceId,
    }));
    const privateKey = readEncryptedSetting('chat.privateKey');
    const since = Number(db?.getSetting('chat.lastSeq') ?? 0);
    const remote = await pullChat(fetch, config.url, config.token, since).catch(() => []);
    const messages = chatMessages();
    const known = new Set(messages.map((message) => message.id));
    let undecryptable = 0;
    for (const row of remote) {
      if (known.has(row.id)) continue;
      const text = decryptIncoming(row.payload, privateKey, devices, identity.deviceId);
      if (text) messages.push({ id: row.id, from: row.from, to: row.to, text, at: row.at, direction: 'in' });
      else undecryptable += 1;
      known.add(row.id);
    }
    writeChatMessages(messages);
    const last = remote.reduce((max, row) => Math.max(max, row.id), since);
    db?.setSetting('chat.lastSeq', String(last));
    if (undecryptable) warning ||= `${undecryptable} message(s) could not be decrypted. Verify the sender's fingerprint and refresh.`;
    return chatState(warning);
  });
  handle('chat:send', async (_event, to: string, text: string): Promise<ChatState> => {
    const config = syncConfig();
    if (!config.url || !config.token) throw new Error('Connect a hub in Settings before chatting');
    if (isCloudEndpoint(config.url) && aiSettings().localOnly) throw new Error('Local-only mode is on. Chat with a remote hub is blocked.');
    const trimmed = String(text ?? '').slice(0, 4000);
    if (!trimmed) throw new Error('Write a message first');
    const identity = await chatIdentity();
    const privateKey = readEncryptedSetting('chat.privateKey');
    const keys = await listChatKeys(fetch, config.url, config.token);
    const devices = keys.map((entry) => ({ ...entry, fingerprint: keyFingerprint(entry.publicKey), verified: identity.verified.includes(entry.id), self: entry.id === identity.deviceId }));
    const senderPublic = identity.publicKey;
    let payload: string;
    let recipient = String(to ?? '');
    if (recipient === 'broadcast') {
      const verified = devices.filter((device) => device.verified && !device.self);
      if (!verified.length) throw new Error('Verify at least one device before broadcasting');
      const wrapped = encryptBroadcast(trimmed, Object.fromEntries(verified.map((device) => [device.id, device.publicKey])), privateKey);
      payload = JSON.stringify({ kind: 'broadcast', cipher: wrapped, senderPublic });
    } else {
      const target = devices.find((device) => device.id === recipient);
      if (!target) throw new Error('Device not found in hub directory');
      if (!target.verified) throw new Error('Verify this device fingerprint before sending');
      payload = JSON.stringify({ kind: 'direct', cipher: encryptDirect(trimmed, target.publicKey), senderPublic });
    }
    const id = await sendChat(fetch, config.url, config.token, recipient, payload);
    const messages = chatMessages();
    messages.push({ id, from: identity.deviceId, to: recipient, text: trimmed, at: Date.now(), direction: 'out' });
    writeChatMessages(messages);
    return chatState();
  });
  handle('chat:verify', async (_event, deviceId: string): Promise<ChatState> => {
    const id = String(deviceId ?? '');
    if (!id || id === (await chatIdentity()).deviceId) throw new Error('Invalid device');
    const verified = chatVerified();
    if (!verified.includes(id)) {
      verified.push(id);
      db?.setSetting('chat.verified', JSON.stringify(verified));
    }
    return chatState();
  });

  handle('ai:status', () => aiStatus());
  handle('ai:custom-list', () => readCustomProviders(db));
  handle('ai:custom-add', (_event, input: AiProviderConfigInput) => {
    if (!db) throw new Error('Workspace is not ready');
    const settings = aiSettings();
    return addCustomProvider(db, input, { cloudAllowed: settings.cloudAllowed, localOnly: settings.localOnly });
  });
  handle('ai:custom-remove', (_event, id: string) => {
    if (!db) throw new Error('Workspace is not ready');
    const key = String(id ?? '');
    const remaining = removeCustomProvider(db, key);
    clearCustomProviderKey(db, key);
    return remaining;
  });
  handle('ai:settings', () => aiSettings());
  handle('ai:setSettings', (_event, settings: AiSettings) => {
    db?.setSetting('ai.localOnly', String(settings.localOnly));
    db?.setSetting('ai.cloudAllowed', String(settings.cloudAllowed));
    db?.setSetting('ai.consentLevel', settings.consentLevel);
    return settings;
  });
  handle('ai:configure', async (_event, providerId: string, apiKey: string) => {
    await storeKey(providerId, apiKey);
    return aiStatus();
  });
  handle('ai:propose', async (_event, action: AiAction, context: AiContextRef[]) => {
    const settings = aiSettings();
    // The renderer cannot self-report sensitivity: Main classifies every ref
    // before it reaches the policy gate and the provider.
    const classified: AiContextRef[] = context.map((ref) => ({ ...ref, sensitivity: classifyRef(ref) }));
    if (action === 'answerGuideQuestion') {
      const local = (await aiStatus()).find((status) => status.kind === 'local' && status.configured);
      if (!local) return { ok: false, code: 'NO_LOCAL_PROVIDER', message: 'Configure a local provider to refine guide answers.' };
      const guideProvider = allProviders().find((item) => item.id === local.id);
      if (!guideProvider) return { ok: false, code: 'NO_LOCAL_PROVIDER', message: 'Configure a local provider to refine guide answers.' };
      return callAi(action, classified, guideProvider, settings);
    }
    const preferred = (action === 'manageWithTools' || action === 'generateSlides')
      ? (db?.getSetting('profile.providerId') ?? 'ollama')
      : (settings.localOnly ? 'ollama' : 'openai');
    // No silent provider substitution: an unknown id falls back to ollama, but a
    // known cloud provider that fails the gate is denied rather than downgraded.
    const provider = allProviders().find((item) => item.id === preferred) ?? AI_PROVIDERS[0]!;
    return callAi(action, classified, provider, settings);
  });
}

async function callAi(action: AiAction, context: AiContextRef[], provider: AiProviderConfig, settings: AiSettings): Promise<AiResult | SharedAiFailure> {
  const request: AiRequest = {
      action,
      context: context.map((ref) => ({ ...ref })),
      provider,
      workspace: settings,
      customProviders: readCustomProviders(db).map(({ id, kind, baseUrl }) => ({ id, kind, baseUrl })),
    };
    try {
      const apiKey = provider.kind === 'cloud' ? await readKey(provider.id) : '';
      // Best effort: every configured cloud key is supplied for redaction, even
      // if one of them can no longer be decrypted by the OS keyring.
      const configuredKeys = [apiKey];
      for (const candidate of allProviders()) {
        if (candidate.kind !== 'cloud' || candidate.id === provider.id) continue;
        try {
          const key = await readKey(candidate.id);
          if (key) configuredKeys.push(key);
        } catch {
          // A missing or undecryptable key must not block the request.
        }
      }
      const result = await runAiRequest(request, apiKey, undefined, configuredKeys, randomUUID());
      return {
        text: result.text,
        proposal: result.proposal,
        redactions: result.redactions,
        redactionKinds: result.redactionKinds,
        providerId: result.providerId,
        model: result.model,
        egress: result.egress,
      } satisfies AiResult;
    } catch (error) {
      if (error instanceof AiFailure) {
        return { ok: false, code: error.info.code, message: error.info.message, field: error.info.field };
      }
      return { ok: false, code: 'PROVIDER_ERROR', message: error instanceof Error ? error.message : String(error) };
    }
}

app.whenReady().then(() => {
  // The app has its own in-app navigation; remove File/Edit/View/Window chrome.
  Menu.setApplicationMenu(null);
  db = openWorkspace();
  stopScheduler = startScheduler(db);
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (!db) {
      db = openWorkspace();
      stopScheduler = startScheduler(db);
    }
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error: unknown) => {
  const detail = error instanceof Error ? error.message : String(error);
  console.error('purlin startup failed', error);
  dialog.showErrorBox('Purlin could not start', `${detail}\n\nCheck the workspace folder and try again.`);
  app.quit();
});

app.on('window-all-closed', () => {
  stopScheduler?.();
  stopScheduler = null;
  db?.close();
  db = null;
  if (process.platform !== 'darwin') app.quit();
});
