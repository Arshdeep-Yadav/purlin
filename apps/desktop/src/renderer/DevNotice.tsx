type Area = 'agents' | 'team' | 'ai' | 'chat';

const COPY: Record<Area, string> = {
  agents: 'Agents, claims and handoffs are in development. Expect rough edges; every write still needs your approval.',
  team: 'Team sync is in development. The hub is a relay, not an account — no SSO, discovery or live co-editing.',
  ai: 'AI providers and manage mode are in development. Local models are the default; cloud needs opt-in and every write is a proposal.',
  chat: 'Encrypted chat is in development. Verify fingerprints out of band; it is not the Signal protocol.',
};

/** Quiet, in-product honesty about which slices are still being hardened. */
export function DevNotice({ area }: { area: Area }) {
  return <p className="dev-notice" data-purlin-id={`dev-notice-${area}`}>In development · {COPY[area]}</p>;
}
