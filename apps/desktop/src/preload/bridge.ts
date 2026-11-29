export type IpcInvoke = (channel: string, ...args: unknown[]) => unknown;
export type BridgeMethod = (...args: unknown[]) => unknown;
export type ChannelMap = Readonly<Record<string, string>>;

/**
 * The single declarative source of truth for method name -> IPC channel.
 * `bootstrap` (sendSync), `onPresentationSlide` and `onEgress` (on) are not invocations
 * and are merged by the preload adapter instead.
 */
export const CHANNEL_MAP = {
  bootstrapNow: 'workspace:bootstrap',
  authStatus: 'auth:status',
  signup: 'auth:signup',
  login: 'auth:login',
  logout: 'auth:logout',
  skipAuth: 'auth:skip',
  claims: 'claim:list',
  digests: 'digest:list',
  digestResolve: 'digest:resolve',
  recipes: 'recipe:list',
  saveRecipe: 'recipe:save',
  activateRecipe: 'recipe:activate',
  relations: 'relation:list',
  linkRelation: 'relation:link',
  unlinkRelation: 'relation:unlink',
  members: 'member:list',
  profile: 'profile:get',
  saveProfile: 'profile:save',
  agentStatus: 'agent:status',
  deckGet: 'deck:get',
  deckSave: 'deck:save',
  deckWindow: 'deck:window',
  exportPptx: 'export:pptx',
  polls: 'poll:list',
  votes: 'vote:list',
  reviews: 'review:list',
  meetings: 'meeting:list',
  dispatch: 'cmd:dispatch',
  search: 'search:query',
  workspaceInfo: 'workspace:info',
  getBoard: 'board:get',
  presentationStart: 'presentation:start',
  presentationSlide: 'presentation:slide',
  presentationStop: 'presentation:stop',
  presentationState: 'presentation:state',
  comments: 'comment:list',
  attachments: 'attach:list',
  attachPick: 'attach:pick',
  attachOpen: 'attach:open',
  attachRemove: 'attach:remove',
  approvals: 'approval:list',
  approval: 'approval:decide',
  approvalHistory: 'approval:history',
  approvalRevert: 'approval:revert',
  cycles: 'cycle:list',
  cycleProgress: 'cycle:progress',
  schemaHealth: 'schema:health',
  approvalLatency: 'approval:latency',
  conflicts: 'conflict:list',
  resolveConflict: 'conflict:resolve',
  presence: 'presence:list',
  frameComments: 'frame:comments',
  resolveFrameComment: 'frame:comment.resolve',
  activity: 'activity:list',
  agentActivity: 'agent:activity',
  agentPlan: 'agent:plan',
  memories: 'memory:list',
  guidance: 'guidance:get',
  handoff: 'handoff:get',
  exportPdf: 'deck:exportPdf',
  aiStatus: 'ai:status',
  customProviders: 'ai:custom-list',
  addCustomProvider: 'ai:custom-add',
  removeCustomProvider: 'ai:custom-remove',
  aiSettings: 'ai:settings',
  aiSetSettings: 'ai:setSettings',
  aiConfigure: 'ai:configure',
  aiPropose: 'ai:propose',
  pair: 'sync:pair',
  syncConfig: 'sync:config',
  syncConfigure: 'sync:configure',
  syncStatus: 'sync:status',
  syncNow: 'sync:now',
  syncDevices: 'sync:devices',
  integrations: 'integrations:list',
  integrationSave: 'integrations:save',
  integrationKey: 'integrations:key',
  integrationSendNotes: 'integrations:sendNotes',
  integrationCreateIssue: 'integrations:createIssue',
  integrationTranscribe: 'integrations:transcribe',
  chatIdentity: 'chat:identity',
  chatRefresh: 'chat:refresh',
  chatSend: 'chat:send',
  chatVerify: 'chat:verify',
} as const satisfies Record<string, string>;

/** Methods whose original signature has optional trailing parameters. */
const ARG_ARITY: Record<string, number> = {
  presentationSlide: 2,
  activity: 1,
  agentActivity: 1,
  memories: 1,
};

/**
 * createBridge: small interface (an invoke function), large implementation
 * (70 name/channel pairs, argument arity, and a uniform method shape).
 */
export function createBridge(
  invoke: IpcInvoke,
  overrides: ChannelMap = {},
): Record<string, BridgeMethod> {
  const bridge: Record<string, BridgeMethod> = {};
  for (const [method, channel] of Object.entries({ ...CHANNEL_MAP, ...overrides })) {
    const arity = ARG_ARITY[method];
    bridge[method] = (...args: unknown[]) => {
      if (arity === undefined) return invoke(channel, ...args);
      const forwarded = args.slice(0, arity);
      while (forwarded.length < arity) forwarded.push(undefined);
      return invoke(channel, ...forwarded);
    };
  }
  return bridge;
}
