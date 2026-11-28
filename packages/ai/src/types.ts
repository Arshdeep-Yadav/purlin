export type Sensitivity = 'S0' | 'S1' | 'S2' | 'S3';

export type ProviderKind = 'local' | 'cloud';

export interface ProviderConfig {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  /** True for user-configured providers; their host is checked against the stored config. */
  custom?: boolean;
}

/** Main-side record of a configured custom provider, used to detect host tampering. */
export interface CustomProviderRef {
  id: string;
  kind: ProviderKind;
  baseUrl: string;
}

export interface ContextRef {
  type: 'issue' | 'decision' | 'board' | 'help';
  id: string;
  text: string;
  sensitivity: Sensitivity;
}

export type AiAction =
  | 'draftAcceptanceCriteria'
  | 'improveDescription'
  | 'splitIntoSubIssues'
  | 'summarize'
  | 'answerGuideQuestion'
  | 'manageWithTools'
  | 'generateSlides';

export interface AiRequest {
  action: AiAction;
  context: ContextRef[];
  provider: ProviderConfig;
  workspace: { localOnly: boolean; cloudAllowed: boolean; consentLevel: Sensitivity };
  /** Supplied by Main from settings, never by the renderer. */
  customProviders?: CustomProviderRef[];
}

export type Proposal =
  | { kind: 'create_issues'; items: Array<{ title: string; description?: string }> }
  | { kind: 'update_issue'; patch: { description?: string } }
  | { kind: 'tool_call'; tool: string; arguments: Record<string, unknown> }
  | { kind: 'slides'; slides: Array<{ title: string; bullets: string[] }> }
  | { kind: 'text' };

export interface AiResponse {
  text: string;
  proposal: Proposal;
  redactions: number;
  redactionKinds: string[];
  providerId: string;
  model: string;
  egress: boolean;
}

export interface AiError {
  code: 'POLICY_DENIED' | 'PROVIDER_ERROR' | 'INVALID_OUTPUT' | 'NO_KEY';
  message: string;
  field?: string;
}
