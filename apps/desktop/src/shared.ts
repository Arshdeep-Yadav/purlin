import type { AgentActivity, AgentMemory, AgentPlanStep, Claim, Comment, Command, Cycle, Decision, Digest, DigestStatus, GuidanceDoc, Handoff, Issue, LoopRecipe, Meeting, Poll, PollVote, RecipeSaveInput, Result, Review, StateCategory, Whiteboard, WorkspaceMeta } from '@purlin/core';

export type { AgentActivity, AgentMemory, AgentPlanStep, Cycle, GuidanceDoc, LoopRecipe, RecipeSaveInput } from '@purlin/core';

export type Approval = { id: string; issueId: string; actorId: string; patchJson: string; createdAt: number };
export type ApprovalHistoryEntry = {
  id: string; issueId: string; actorId: string; patchJson: string; status: string;
  createdAt: number; beforeJson: string | null;
  approverId: string | null; decidedAt: number | null; revertedAt: number | null;
};
export type Conflict = { id: string; entityType: string; entityId: string; field: string; localValue: string | null; remoteValue: string | null; device?: string; createdAt: number };
export type Presence = { agentId: string; name: string; state: 'idle' | 'working' | 'blocked' | 'done'; issueId: string | null; lastMessage: string; updatedAt: number; stale: boolean; icon: string };
export type FrameComment = { id: string; boardId: string; frameId: string; authorType: string; authorId: string; body: string; createdAt: number; resolvedAt: number | null };
export type CycleProgress = { total: number; done: number; estimate: number };
export type ApprovalLatency = { count: number; p50Ms: number; p95Ms: number };
export type SchemaHealth = {
  userVersion: number;
  records: Array<{ version: number; name: string; checksum: string; appliedAt: number }>;
  mismatches: string[];
};
export type Activity = { actor_type?: string; actor_id?: string; entity_type?: string; entity_id?: string; verb?: string; created_at?: number };

export type Relation = { id: string; sourceId: string; targetId: string; type: string; createdAt: number };
export type Member = { id: string; displayName: string; email: string | null; role: string; isLocal: boolean };
export type AuthStatus = { hasAccount: boolean; onboarded: boolean; locked: boolean; email: string | null; displayName: string | null };
export type SignupInput = { name: string; email: string; password: string; workspaceName: string };
export type LoginInput = { email: string; password: string };
export type AuthResult = { ok: true; bootstrap: Bootstrap } | { ok: false; error: string };
export type Slide = { title: string; bullets: string[]; note?: string };
export type Presentation = {
  id: string; boardId: string; title: string; slides: Slide[];
  createdAt: number; updatedAt: number;
};

export type Profile = {
  displayName: string;
  role: string;
  timezone: string;
  avatarIcon: string;
  providerId: string;
};
export type AgentStatusInput = {
  name: string;
  icon: string;
  state: 'idle' | 'working' | 'blocked' | 'done';
  issueId?: string | null;
  message?: string;
};

export type Attachment = {
  id: string;
  entityType: string;
  entityId: string;
  sha256: string;
  filename: string;
  mime: string;
  bytes: number;
  createdAt: number;
};

export type SearchHit = {
  entityType: string;
  entityId: string;
  title: string;
  snippet: string;
  score: number;
};

export type Bootstrap = {
  workspace: WorkspaceMeta;
  issues: Issue[];
  decisions: Decision[];
  whiteboards: Whiteboard[];
  claims: Claim[];
  approvals: Approval[];
  presence: Presence[];
  conflicts: number;
  counts: Record<StateCategory, number>;
  pending: number;
  locked?: boolean;
  onboarded?: boolean;
  account?: { email: string; displayName: string } | null;
};

export type WorkspaceInfo = { path: string; name: string; pending: number };

export type AiProviderConfig = {
  id: string;
  label: string;
  kind: 'local' | 'cloud';
  baseUrl: string;
  model: string;
  /** Set by Main on providers stored via ai:custom-add. */
  custom?: boolean;
};

/** Input to ai:custom-add; the id is minted in Main. */
export type AiProviderConfigInput = {
  label: string;
  kind: 'local' | 'cloud';
  baseUrl: string;
  model: string;
};

export const AI_PROVIDERS: AiProviderConfig[] = [
  { id: 'ollama', label: 'Ollama', kind: 'local', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:7b' },
  { id: 'lmstudio', label: 'LM Studio', kind: 'local', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model' },
  { id: 'openai', label: 'OpenAI (BYOK)', kind: 'cloud', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.1-mini' },
];

export type AiStatus = {
  id: string;
  label: string;
  kind: 'local' | 'cloud';
  model: string;
  configured: boolean;
  last4: string;
  custom?: boolean;
  error?: string;
};

export type AiSettings = {
  localOnly: boolean;
  cloudAllowed: boolean;
  consentLevel: 'S0' | 'S1' | 'S2';
};

export type AiAction = 'draftAcceptanceCriteria' | 'improveDescription' | 'splitIntoSubIssues' | 'summarize' | 'answerGuideQuestion' | 'manageWithTools' | 'generateSlides';

export type AiContextRef = { type: 'issue' | 'decision' | 'board' | 'help'; id: string; text: string; sensitivity: 'S0' | 'S1' | 'S2' };

export type AiResult = {
  text: string;
  proposal: unknown;
  redactions: number;
  redactionKinds: string[];
  providerId: string;
  model: string;
  egress: boolean;
};

export type AiFailure = { ok: false; code: string; message: string; field?: string };

export type PresentationState = {
  boardId: string;
  sceneJson: string;
  slides: string[];
  index: number;
  step?: number;
};

export interface PurlinApi {
  bootstrap: Bootstrap | null;
  bootstrapNow(): Promise<Bootstrap | null>;
  authStatus(): Promise<AuthStatus>;
  signup(input: SignupInput): Promise<AuthResult>;
  login(input: LoginInput): Promise<AuthResult>;
  logout(): Promise<AuthStatus>;
  skipAuth(): Promise<AuthResult>;
  relations(): Promise<Relation[]>;
  linkRelation(sourceId: string, targetId: string, type: string): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  unlinkRelation(id: string): Promise<void>;
  members(): Promise<Member[]>;
  profile(): Promise<Profile>;
  saveProfile(profile: Profile): Promise<Profile>;
  agentStatus(input: AgentStatusInput): Promise<Presence[]>;
  deckGet(boardId: string): Promise<Presentation | null>;
  deckSave(boardId: string, title: string, slides: Slide[]): Promise<Presentation>;
  deckWindow(boardId: string): Promise<void>;
  exportPptx(title: string, slides: Array<{ title: string; dataUrl?: string; bullets?: string[]; note?: string }>): Promise<string | null>;
  polls(): Promise<Poll[]>;
  votes(): Promise<PollVote[]>;
  reviews(): Promise<Review[]>;
  meetings(): Promise<Meeting[]>;
  dispatch(command: Command): Promise<Result<Issue | Decision | Whiteboard | Comment | Claim | Poll | Review | Meeting | Handoff | Approval | Cycle | AgentMemory | GuidanceDoc | null>>;
  search(query: string): Promise<SearchHit[]>;
  workspaceInfo(): Promise<WorkspaceInfo>;
  getBoard(id: string): Promise<Whiteboard | null>;
  presentationStart(payload: Omit<PresentationState, 'index'>): Promise<void>;
  presentationSlide(index: number, step?: number): Promise<void>;
  presentationStop(): Promise<void>;
  presentationState(): Promise<PresentationState | null>;
  onPresentationSlide(callback: (index: number, step?: number) => void): void;
  comments(issueId: string): Promise<Comment[]>;
  attachments(entityType: string, entityId: string): Promise<Attachment[]>;
  attachPick(entityType: string, entityId: string): Promise<Attachment | { error: string } | null>;
  attachOpen(sha256: string): Promise<string>;
  attachRemove(id: string): Promise<void>;
  approvals(): Promise<Approval[]>;
  approval(id: string, decision: 'approve' | 'reject'): Promise<unknown>;
  approvalHistory(): Promise<ApprovalHistoryEntry[]>;
  approvalRevert(id: string): Promise<Result<unknown>>;
  cycles(): Promise<Cycle[]>;
  cycleProgress(id: string): Promise<CycleProgress>;
  schemaHealth(): Promise<SchemaHealth>;
  approvalLatency(): Promise<ApprovalLatency>;
  conflicts(): Promise<Conflict[]>;
  resolveConflict(id: string, resolution: 'local' | 'remote' | 'merged'): Promise<void>;
  presence(): Promise<Presence[]>;
  claims(): Promise<Claim[]>;
  digests(): Promise<Digest[]>;
  digestResolve(id: string, status: DigestStatus): Promise<Digest | null>;
  recipes(): Promise<LoopRecipe[]>;
  saveRecipe(input: RecipeSaveInput): Promise<LoopRecipe | null>;
  activateRecipe(id: string): Promise<LoopRecipe | null>;
  frameComments(boardId: string): Promise<FrameComment[]>;
  resolveFrameComment(id: string): Promise<void>;
  activity(actor?: string): Promise<Activity[]>;
  agentActivity(issueId?: string): Promise<AgentActivity[]>;
  agentPlan(issueId: string): Promise<AgentPlanStep[]>;
  memories(status?: string): Promise<AgentMemory[]>;
  guidance(): Promise<GuidanceDoc | null>;
  handoff(issueId: string): Promise<{ tried: string; failed: string; next: string; openQuestions: string } | null>;
  exportPdf(title: string, slides: Array<{ title: string; dataUrl: string }>): Promise<string | null>;
  aiStatus(): Promise<AiStatus[]>;
  customProviders(): Promise<AiProviderConfig[]>;
  addCustomProvider(input: AiProviderConfigInput): Promise<AiProviderConfig[]>;
  removeCustomProvider(id: string): Promise<AiProviderConfig[]>;
  aiSettings(): Promise<AiSettings>;
  aiSetSettings(settings: AiSettings): Promise<AiSettings>;
  aiConfigure(providerId: string, apiKey: string): Promise<AiStatus[]>;
  aiPropose(action: AiAction, context: AiContextRef[]): Promise<AiResult | AiFailure>;
  pair(code: string, name: string): Promise<PairResult>;
  syncConfig(): Promise<SyncConfig>;
  syncConfigure(config: SyncConfig): Promise<SyncConfig>;
  syncStatus(): Promise<SyncStatus>;
  syncNow(): Promise<SyncReport | AiFailure>;
  syncDevices(): Promise<HubDevice[]>;
  integrations(): Promise<IntegrationView[]>;
  integrationSave(config: IntegrationConfig): Promise<IntegrationView[]>;
  integrationKey(kind: IntegrationKind, secret: string): Promise<IntegrationView[]>;
  integrationSendNotes(id: string, to: string, channel: 'mail' | 'chat'): Promise<IntegrationResult>;
  integrationCreateIssue(id: string): Promise<IntegrationResult>;
  integrationTranscribe(filePath: string): Promise<IntegrationResult>;
  onEgress(callback: (active: boolean) => void): void;
  chatRefresh(): Promise<ChatState>;
  chatSend(to: string, text: string): Promise<ChatState>;
  chatVerify(deviceId: string): Promise<ChatState>;
}

export type ChatIdentity = { deviceId: string; publicKey: string; fingerprint: string; verified: string[] };
export type ChatDevice = { id: string; name: string; publicKey: string; fingerprint: string; verified: boolean; self: boolean };
export type ChatMessage = { id: number; from: string; to: string; text: string; at: number; direction: 'in' | 'out' };
export type ChatState = { identity: ChatIdentity; devices: ChatDevice[]; messages: ChatMessage[]; warning?: string };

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
export type IntegrationView = { config: IntegrationConfig; configured: boolean; last4: string };
export type IntegrationResult = { ok: boolean; message: string; url?: string };

export type SyncConfig = { url: string; token: string; enabled: boolean };

/** Display-only hub device inventory; no authority or role information. */
export type HubDevice = { id: string; name: string; revokedAt: number | null };

export type PairResult = Result<{ token: string; deviceId: string }, { code: string; message: string }>;

export type SyncStatus = {
  pending: number;
  lastHubSeq: number;
  /** Timestamp of the last successful sync; 0 when none has completed. */
  lastSyncAt: number;
  configured: boolean;
  url: string;
  /** Main always returns a string or null; optional here to keep legacy fixtures valid. */
  lastError?: string | null;
};

export type SyncReport = {
  pushed: number;
  pulled: number;
  conflicts: number;
  hubSeq: number;
};

declare global {
  interface Window {
    purlin: PurlinApi;
  }
}
