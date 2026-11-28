# Custom AI providers

**Status:** SHIPPED (2026-11-28). Settings → Providers → Custom providers.
Verified by 15 new targeted tests and the full 501-test suite.

Purlin ships with Ollama, LM Studio and OpenAI (BYOK). A **custom provider**
adds an OpenAI-compatible `/chat/completions` endpoint of your choosing. It is
stored in the local workspace settings, never in the renderer, and is subject
to the same gates as built-in providers.

## Contract

```
customProviders(): Promise<AiProviderConfig[]>
addCustomProvider({ label, kind, baseUrl, model }): Promise<AiProviderConfig[]>
removeCustomProvider(id): Promise<AiProviderConfig[]>
```

Channels: `ai:custom-list`, `ai:custom-add`, `ai:custom-remove`. Keys are still
stored through the existing `aiConfigure(id, key)` path using async
`safeStorage`; no key reaches the renderer.

## Rules (enforced in Main)

- `label` 1–80 chars; `model` 1–120 chars; `baseUrl` must be an `http(s)` URL.
- A **local** custom provider must use a loopback host (`127.0.0.1` /
  `localhost`). A non-loopback local provider is rejected.
- A **cloud** custom provider is callable only when cloud use is explicitly
  enabled for the workspace and local-only mode is off. The egress badge shows
  while the call is active.
- Prompt sensitivity is classified from context-ref type in Main; a custom
  provider cannot be given a downgraded sensitivity label by the renderer.
- The configured API key literal is added to the redaction set before the
  request, and failover to a built-in provider is never silent.
- Removing a provider clears its stored key setting.

## Non-goals

No provider marketplace, no remote discovery of models, no generic unconstrained
chat, no autonomous writes. Custom providers are infrastructure the user
explicitly configures; they do not change the human approval key.
