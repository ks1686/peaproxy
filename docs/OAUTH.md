# OAuth

Karim (owner) overrode the prior “official OAuth only” policy on **2026-09-26**: PeaProxy ships **consumer subscription OAuth** so a local gateway can reuse a subscription the user already pays for. Since **2.0.x** (current release **v3.2.0**): Claude Pro/Max/Team/Enterprise (Team/Enterprise since v2.0.8), ChatGPT/Codex, Gemini/Antigravity, xAI Grok, Kimi, Meta Muse, GitHub Copilot (`copilot_oauth`), Kilo Pass (`kilo_oauth`), MiniMax Coding Plan (`minimax_oauth`, global region), Poe (`poe_oauth`), and Z.AI Coding Plan (`zai_oauth`). Factory/Droid remains **not yet**. GitLab Duo is not shipped (see the status table). Qwen free-tier consumer OAuth was discontinued on 2026-04-15 and the login stub is gone. OpenCode Go is an **API key** (`opencode_go`), not OAuth. 1.0 residuals: [V1.md](V1.md).

## Liability (read this)

Subscription OAuth through a local proxy **may violate the provider’s terms of service**. Using it can result in **account suspension or ban**, quota enforcement, or other loss of access.

**PeaProxy authors are not liable** for bans, suspensions, lost subscriptions, lost data, or any other damages. You proceed **at your own risk**. This applies to **every** subscription OAuth path below.

The **official, lower-risk path** is an API key:

| Need | Adapter | Where |
|---|---|---|
| Claude Messages | `anthropic` | [console keys](https://console.anthropic.com/settings/keys), [docs](https://docs.anthropic.com/en/api/getting-started) |
| OpenAI platform | `openai` | [API keys](https://platform.openai.com/api-keys) |
| Gemini (AI Studio) | `google` / `gemini` | [AI Studio keys](https://aistudio.google.com/apikey), [OpenAI-compat docs](https://ai.google.dev/gemini-api/docs/openai) |
| xAI Grok | `xai` | [xAI console](https://console.x.ai/) |

Keep those presets in Accounts. Subscription OAuth is optional and clearly labeled as ban-risk.

## Status

Flows were studied from [router-for-me/CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) (MIT) and **reimplemented** in PeaProxy. CPA is not vendored.

| Adapter | Status | Upstream |
|---|---|---|
| `anthropic_oauth` | Implemented | Claude Code-style PKCE loopback (`claude.ai` → `platform.claude.com/v1/oauth/token`), then `api.anthropic.com/v1/messages?beta=true` with `Authorization: Bearer`, Claude Code 2.1.280 User-Agent / Stainless / `x-app: cli` headers, `metadata.user_id`, OAuth Anthropic-Beta (including `oauth-2025-04-20`, `effort-2025-11-24`, `extended-cache-ttl-2025-04-11`), and the required Messages system cloak (CCH billing header + `You are Claude Code…`). Missing that fingerprint is what Anthropic mislabels as `429 rate_limit_error` / `"Error"`. |
| `openai_oauth` | Implemented | Codex CLI PKCE loopback (`auth.openai.com`, callback `localhost:1455`) or `--device`, then Codex **Responses** at `https://chatgpt.com/backend-api/codex`. Upstream bodies force `store: false` and omit `max_output_tokens` / `stream_options`. Translated chat SSE emits `finish_reason` before `[DONE]`. |
| `antigravity` (alias `gemini_oauth`) | Implemented | Google OAuth loopback for the public Antigravity IDE client (`localhost:51121/oauth-callback`, including the `aicode` scope), Cloud Code `loadCodeAssist` / `onboardUser` on the daily host for a GCP project, then `v1internal:fetchAvailableModels` / `generateContent`. **Distinct** from AI Studio API keys. |
| `xai_oauth` | Implemented | RFC 8628 device code via `auth.x.ai` OIDC discovery, then OpenAI-compat chat at `https://cli-chat-proxy.grok.com/v1` |
| `kimi_oauth` | Implemented | Device code at `auth.kimi.com`, OpenAI-compat at `https://api.kimi.com/coding/v1` |
| `kimi_ai_oauth` | Implemented | Same flow on `kimi.ai` (`auth.kimi.ai` / `api.kimi.ai/coding/v1`) |
| `meta_oauth` | Implemented | Device code at `auth.meta.com`, mint `api.meta.ai/muse-code/key`, then OpenAI-compat at `https://api.meta.ai/v1` |
| `copilot_oauth` | Implemented | GitHub device code with the public VS Code Copilot Chat GitHub App (`Iv1.b507a08c87ecfe98`, scope `read:user`), then `GET https://api.github.com/copilot_internal/v2/token` for a short-lived Copilot session, then live `GET /models` + `POST /chat/completions` at `https://api.githubcopilot.com` (enterprise `proxy-ep` swapped `proxy.` → `api.`). **Not** retired GitHub Models. |
| `kilo_oauth` | Implemented, **untested** | Kilo Pass device code: `POST https://api.kilo.ai/api/device-auth/codes`, then `GET` that code (202 pending, 403 denied, 410 expired, 200 approved). Chat is OpenAI-compatible at `https://api.kilo.ai/api/openrouter`. A token that embeds a base URL is routed to that host's `/api/openrouter`. No refresh token is stored. A subscribed chat was not completed from PeaProxy. |
| `minimax_oauth` | Implemented, **untested** | MiniMax CLI device code (client `659cf4c1-615c-45f6-a5f6-4bf15eb476e5`, scope `openid profile coding_plan`) at `https://account.minimax.io/oauth2/device/code` and `/oauth2/token`, grant `urn:ietf:params:oauth:grant-type:device_code`. Chat is Anthropic Messages at `https://api.minimax.io/anthropic` with `x-api-key`. Refresh uses a 5 minute skew. Global region only. A subscribed chat was not completed from PeaProxy. |
| `poe_oauth` | Implemented, **untested** | Public OpenCode client `client_728290227fc048cc9262091a1ea197ea`, scope `apikey:create`. PKCE on an ephemeral `http://127.0.0.1:<port>/callback` (the port is chosen when login starts; `--print-url` cannot finish it). Authorize `https://poe.com/oauth/authorize`, token `POST https://api.poe.com/token` (`api_key`, optional `api_key_expires_in`). Chat is OpenAI-compatible at `https://api.poe.com/v1` with that key as a bearer token. No refresh token. A subscribed chat was not completed from PeaProxy. |
| `zai_oauth` | Implemented, **untested** | Z.AI Coding Plan poll, the same shape as the public ZCode CLI: `POST https://zcode.z.ai/api/v1/oauth/cli/init` with a one-off bearer, open the returned `authorize_url` (the client id is in that URL, not a constant PeaProxy sends), then `GET https://zcode.z.ai/api/v1/oauth/cli/poll/{flow_id}`. A ready poll exchanges the Z.AI token at `POST https://api.z.ai/api/auth/z/login` and mints a Coding Plan key (`apiKey.secretKey`) named `zcode-api-key`. Chat is OpenAI-compatible at `https://api.z.ai/api/coding/paas/v4`. No refresh grant. Distinct from the pay-as-you-go `zai` API-key preset (`https://api.z.ai/api/paas/v4`). A subscribed chat was not completed from PeaProxy. |
| GitLab Duo | Skipped | The public OpenCode client `fd180700a8f9c5d5557aca231632dd0611a1135a3bb510a741d5a988a3394fa7` and `https://gitlab.com/oauth/authorize` / `/oauth/token` (redirect `http://127.0.0.1:8080/callback`, scope `api`) are documented for gitlab.com. Chat is not one endpoint. `gitlab-ai-provider` first mints a short-lived token at `POST /api/v4/ai/third_party_agents/direct_access`, then routes each model to `https://cloud.gitlab.com/ai/v1/proxy/anthropic/`, `https://cloud.gitlab.com/ai/v1/proxy/openai/v1` chat completions, the OpenAI Responses API, or a Duo Workflow WebSocket. Model discovery is GraphQL `aiChatAvailableModels` and needs a project or namespace. Self-managed GitLab needs an OAuth app PeaProxy will not register. |
| `qwen_oauth` | Removed | Free-tier consumer OAuth was discontinued on 2026-04-15. A saved `qwen_oauth` row fails at startup with that reason. Use a Qwen API key or the Alibaba Coding Plan preset. |
| `factory_oauth` | **Not yet** | Factory has no public consumer chat OAuth or OpenAI-compat chat API. Official Factory HTTP is sessions/CI/computers at `https://api.factory.ai`. Use **Droid as a PeaProxy client** (`peaproxy clients show droid`). |
| Devin | Skipped | CLIProxyAPI now uses a browser login, but Devin chat speaks a Windsurf/Codeium protocol, not a generic chat-model wire, and CLIProxyAPI disabled its Devin catalog. |
| Vertex | Skipped | Service-account / GCP credentials, not consumer subscription OAuth. |
| OpenCode Go | API key (not OAuth) | Official key from [opencode.ai/auth](https://opencode.ai/auth); adapter `opencode_go` at `https://opencode.ai/zen/go/v1`. Distinct from Zen (`opencode_zen` / `/zen/v1`). `peaproxy auth login --provider opencode-go` explains this. |

Live `ListModels` is still the catalog source of truth. If a subscription token cannot list a model, it will not appear — there is no baked-in allowlist.

## Login

CLI (preferred; completes the browser/device flow and writes `~/.config/peaproxy/config.yaml` plus secrets):

```bash
peaproxy auth login --provider anthropic
peaproxy auth login --provider openai
peaproxy auth login --provider openai --device   # no loopback port
peaproxy auth login --provider gemini            # Antigravity / Gemini consumer
peaproxy auth login --provider antigravity       # same adapter
peaproxy auth login --provider xai
peaproxy auth login --provider kimi
peaproxy auth login --provider kimi-ai
peaproxy auth login --provider meta
peaproxy auth login --provider copilot
peaproxy auth login --provider kilo
peaproxy auth login --provider minimax
peaproxy auth login --provider poe
peaproxy auth login --provider zai
peaproxy auth login --provider anthropic --print-url  # URL only, no wait
```

Kilo, MiniMax, Poe, and Z.AI Coding Plan are **untested**: PeaProxy has not completed a subscribed chat on them. Please report what happened, including the provider and the error text with tokens removed, at [GitHub issues](https://github.com/ks1686/peaproxy/issues).

The command always prints the liability warning first. Tokens are never printed. Smoke after login:

```bash
peaproxy models list --filter subscription_oauth
# with peaproxy serve running:
curl -s http://127.0.0.1:8317/v1/models
# then a tiny chat against a listed id (Try it also works)
```

Accounts UI: add a subscription OAuth preset (warning is shown), then **OAuth login** (shows a clickable provider URL, any device code, and polls) or **Copy CLI**. The copied login command includes the selected account ID. The job is `complete` only when the account is `oauth-ready` (a secret was stored); a persist or token-exchange failure is `error` with the real message, not a silent success. When a UI login finishes, the catalog is refreshed, so the new account's models list without a restart. OpenAI/Codex's choice between loopback and `--device` remains CLI-only; the UI uses the configured adapter flow.

Callback ports (must match the public CLI OAuth clients):

- Claude: `http://localhost:54545/callback`
- Codex: `http://localhost:1455/auth/callback`
- Gemini / Antigravity: `http://localhost:51121/oauth-callback`

Poe listens on an ephemeral `127.0.0.1` port and puts that exact redirect in the authorize URL. `--print-url` cannot complete a Poe login, because the port exists only in the process that is waiting. Z.AI Coding Plan does not use a loopback port: init returns the authorize URL.

xAI, Kimi, Meta Muse, GitHub Copilot, Kilo, MiniMax, and Z.AI Coding Plan poll (no fixed loopback port). If a PKCE callback port is already in use, login fails and names the port. Free it, or for Codex use `--device`.

## Storage and secrets

Accounts stay in YAML (`providers[]` with adapter, email, expiry, non-secret `extra` like `project_id`). **OAuth tokens and inline API keys are not stored in plaintext YAML.**

1. **OS keychain** (default when it works): macOS Keychain, Windows Credential Manager, or Linux Secret Service via [zalando/go-keyring](https://github.com/zalando/go-keyring). Service name `peaproxy`.
2. **Encrypted file fallback:** AES-256-GCM blob `secrets.<config>.enc` next to the config (`secrets.config.yaml.enc` for `config.yaml`), keyed by `secret.key` (32 random bytes, mode 0600). Used when no keychain is available (typical Linux CI / headless), during `go test`, or when `PEAPROXY_SECRET_BACKEND=file`.

Each config file has its own secrets. For `config.yaml` the encrypted file is `secrets.config.yaml.enc` and the keychain index is `secrets.config.yaml.index`; keychain items are named `<dir id>/config.yaml/<account>/<kind>`, where the directory id is a random value kept in `secrets.id`. The scope is named after the file on disk, so a symlink in the same directory (`config.yaml` -> `work.yaml`) and a differently cased path share the file's scope. So a second config file in the same directory, or a second config directory with an account of the same name, never reads, overwrites or prunes another config's secrets. Before 3.2.0 the store was shared by every config in a directory (`secrets.enc`, `secrets.index`) and keychain items were named by account id alone. The first time a config is opened, the old store is copied into that config's own scope. An empty scoped index (`[]`) is not treated as already migrated: a config save can write one before the copy, and the next open still migrates. A leftover `secrets.<config>.enc` that decrypts to 0 items is not treated as file-primary either: auto still prefers the OS keychain when it works, so a LaunchAgent does not hide Keychain tokens behind a vacuous blob. A file-backend migrate records leftover enc keys as already considered, so pruning the last scoped secret and later opening the keychain does not copy the never-pruned leftover blob back. A finished copy leaves `secrets.<config>.migrated` so a later prune of every secret does not copy the legacy store back. A keychain-primary open also copies secrets that still live only in leftover `secrets.enc` or `secrets.<config>.enc` into the scoped keychain (copy, not move), so a machine that stored Claude in Keychain and Antigravity/OpenAI in the file does not strand the file-only tokens. If a Keychain write fails (a LaunchAgent with no UI prompt), that secret is saved in the encrypted file instead so login can still become `oauth-ready`. For 7 days after that copy, a token an older PeaProxy still running from before the upgrade refreshes into the old store (or an account it adds) is carried into the scope on the next open, unless the scope has written or removed that secret itself since; `secrets.<config>.carry` records what the two stores agreed on and is deleted when the window closes. The old files and keychain items are otherwise left in place, unused, so another config that still has to migrate can read them; delete them once every config in the directory has been opened by 3.2.0 or later and no older PeaProxy is running. A config directory PeaProxy cannot write to is read from the old store until it can be migrated.

Set `PEAPROXY_SECRET_BACKEND=keyring` to require the OS store (error if it cannot probe). macOS keychain items are limited to roughly 3000 bytes and Windows Credential Manager items to 2560, so larger OAuth tokens (Codex, Antigravity) are split into 2000-byte chunk items under the same `peaproxy` service; the header item is written last, so a reader never sees a half-written token. Chunks left behind by an interrupted save are recorded in the config's `secrets.<config>.index` and swept by the very next write, with no grace period: a sweeper holds `secrets.lock` too, so a pending entry it can see belongs to a process that has already died. Since v2.0.10 every secret-store operation holds `secrets.lock` and every config write holds `config.lock`, both next to the config (`config.lock` first when both are needed), so the server and CLI commands no longer overwrite each other's entries. A writer waits up to 15 s for either lock; a `… busy (another peaproxy process is saving)` error means another PeaProxy process held it that long (for example a server stuck on a keychain prompt), and the command can be retried. A server save merges with the file on disk: accounts added or re-logged-in elsewhere are kept, accounts the server removed are removed, and an account changed in both places keeps the server's copy. A stored secret that cannot be read (missing chunk, corrupt JSON) is treated as absent: startup prints a stderr warning naming the account, that account needs to log in again, and other accounts are unaffected. If one account's secret cannot be written, the others are still saved and the config write reports the failure. Downgrading to v2.0.6 or earlier keeps the server starting, but any account whose token was chunked loads as logged out and needs to log in again. Existing YAML that still has `accessToken` / `apiKey` is loaded, then migrated into the secret store on the next `Save` (auth login, token refresh, or any config write). The UI and `peaproxy accounts list` redact tokens. Request logs redact `bearer`, `sk-`, `x-api-key`, `access_token`, `refresh_token`, `id_token`, and `github_token`. Never log tokens.

## Architecture notes

- Adapters implement `Authenticator` (`AuthStart` / `AuthComplete`) plus `ListModels` / `Chat` / `ChatStream`. Claude OAuth also implements `NativeMessages`.
- JSON bodies used for Anthropic token exchange are structs (fixed key order), not `map[string]any`. Chat and Responses bodies use `jsonx.SetStream` / `jsonx.SetTopLevelRaw` / `jsonx.DropTopLevelKeys` (top-level only; nested `"stream"` and quoted text stay put). Codex OAuth drops Amp `stream_options` and `max_output_tokens`, then sets `store: false`, without reshuffling remaining keys. Chat completions sent to Codex carry `service_tier` (`fast` → `priority`, `priority`, `flex`; other values are dropped), `reasoning_effort` as `reasoning.effort`, and `parallel_tool_calls` when the client sent it. Every Codex `/responses` call sends `x-codex-routing-hint: model=<m>[;tier=<t>]` built from the posted body, as the Codex CLI does; `/models` does not. Claude OAuth Messages inject `metadata.user_id` (Claude Code JSON-string shape) and a **non-strict** Claude Code system cloak: top-level `system` becomes the CCH billing header + CLI identity (`cache_control: ephemeral`); caller system text is relocated (mid-conversation `role=system` on modern models such as `claude-sonnet-5`, first-user reminder on legacy IDs). Already-cloaked Claude Code bodies are left alone. On that same OAuth request, tool names `todowrite` and `mcp_manage` are sent as `TodoWrite` and `use_mcp`, then restored on the response, because Anthropic bills those client names as extra usage.
- Failover, hide≠route, and catalog filters (`subscription_oauth`) are unchanged.
- **Native Claude Code passthrough:** when the client is a native Claude Code build (`User-Agent: claude-cli/x.y.z (external, cli|sdk-cli|sdk-ts|claude-vscode[, agent-sdk/x.y.z])` with `x-app: cli`, plus its full set of `X-Stainless-*` and `X-Claude-Code-Session-Id` headers) and its body already carries Claude Code's billing block (`x-anthropic-billing-header: cc_version=…`) and a well-formed `metadata.user_id`, `anthropic_oauth` sends that client's own User-Agent, `X-Stainless-*` headers (except `X-Stainless-Retry-Count`, which stays `0`) and `X-Claude-Code-Session-Id`, and the client's betas with `claude-code-20250219,oauth-2025-04-20` added (`context-1m-*` is still dropped). There is no cloak and no injected `metadata`; the body gets only PeaProxy's usual model and routing edits. A client that only copies the User-Agent, or leaves out any identity header, keeps the fixed 2.1.280 profile below. Live-checked with Claude Code 2.1.304 `claude -p` (`sdk-cli`); `cli`, `sdk-ts` and `claude-vscode` are recognized by the same User-Agent rule but not yet captured live. PeaProxy still authenticates with its own `anthropic_oauth` login: Claude Code sends only the `x-api-key` placeholder, which is never forwarded. Other clients are unchanged and can still get `extra_usage_required`.
- PeaProxy does **not** vendor CLIProxyAPI. Public CLI client ids (Claude Code, Codex CLI, Antigravity IDE, Grok CLI, Kimi Code, Muse CLI, VS Code Copilot Chat GitHub App, MiniMax CLI, OpenCode's Poe client) are used because those are the clients the subscription tokens are issued for. Kilo device login and Z.AI Coding Plan init have no client id in the request PeaProxy sends. PeaProxy does not register its own OAuth apps.

## Residual gaps

These are accepted 1.6.x / 1.0 residuals — [V1.md](V1.md), [PLAN.md](PLAN.md).

- Qwen free-tier consumer OAuth was discontinued on 2026-04-15 (QwenLM/qwen-code#3291). The login stub is removed. Use an API key or the Alibaba Coding Plan preset.
- Factory / Droid consumer chat OAuth is stubbed **not yet** (no public chat OAuth; Factory’s public API is not OpenAI-compat chat). Point Droid at PeaProxy instead ([HARNESS.md](HARNESS.md)).
- Devin and Vertex are intentionally omitted (not generic consumer chat OAuth).
- **Claude Cloudflare 403:** `platform.claude.com/v1/oauth/token` sits behind Cloudflare. Token requests now send Claude Code’s control-plane `User-Agent` (`axios/1.15.2`). PeaProxy does **not** add uTLS / TLS fingerprint spoofing (heavy dependency; CPA does this with a Firefox hello). Stock Go `crypto/tls` may still get **HTTP 403** on AuthComplete or refresh. If that happens, the error tells you to use an official API key (`adapter: anthropic`, [console keys](https://console.anthropic.com/settings/keys)) or retry from a typical desktop network (home/office, not some datacenter IPs). Chat against `api.anthropic.com` with a key is the supported path.
- **Claude OAuth 429 `rate_limit_error` / `"Error"`:** this is Anthropic rejecting a non-CLI fingerprint on a subscription token, not a consumer quota wall. Headers, `?beta=true`, and `metadata.user_id` (PR #28) are necessary but **not sufficient** — a Messages body without Claude Code’s system cloak is still answered `429` / `"Error"` (`GET /v1/models` with the same token succeeds). PeaProxy now matches CLIProxyAPI’s 2.1.280 Messages identity: `User-Agent: claude-cli/2.1.280 (external, cli)` (never `Go-http-client/1.1`), `anthropic-dangerous-direct-browser-access`, Stainless SDK headers, `x-app: cli`, `x-client-request-id`, `X-Claude-Code-Session-Id`, `POST /v1/messages?beta=true`, OAuth beta baseline including `effort-2025-11-24` (omitted for haiku and `thinking.type=disabled`) and `extended-cache-ttl-2025-04-11`, `metadata.user_id` as a JSON string `{device_id,account_uuid,session_id}`, and the **required** system cloak (`system[0]` CCH billing header `cc_version=2.1.280.<fp>; cc_entrypoint=cli; cch=00000;`, `system[1]` `You are Claude Code, Anthropic's official CLI for Claude.` with ephemeral `cache_control`). Model ids strip an `anthropic/` prefix and rewrite dotted aliases (`claude-sonnet-4.5` → `claude-sonnet-4-5`); `max_tokens` defaults to 4096. **Pi / OpenCode / other-client risk:** CPA’s *strict* cloak deletes caller system prompts (that is CLIProxyAPI #6120). PeaProxy is **non-strict**: caller system is preserved as a mid-conversation `role=system` turn (or a first-user reminder on legacy models), so Pi’s instructions still reach the model. Client-facing cloak / `clear_thinking` injection remains off ([HARNESS.md](HARNESS.md)). **Intentional deltas vs CPA/VibeProxy:** no uTLS / HTTP/1.1 header-casing spoof; no `Accept-Encoding` override (Go must keep transparent gzip). Stock Go TLS is enough for `ListModels`; do not add fingerprint spoof unless cloak+effort still 429 on Messages.
- **Claude 400 `thinking.adaptive.block_binding: Extra inputs are not permitted`:** fixed in v2.0.9. PeaProxy used to replace the client's `anthropic-beta` header with its own list, dropping the beta that enables that field. Client betas are now appended after the OAuth baseline.
- **Claude Team/Enterprise 400 "Third-party apps now draw from extra usage, not plan limits":** the workspace classifies the request by its tools. OpenCode's lowercase core tools (`bash`, `read`, `edit`, …) mixed into a large tool list trip it; each group alone does not, and the system prompt does not matter (bisected on an Enterprise account, 2026-09-29). `anthropic_oauth` therefore sends `bash`, `read`, `edit`, `write`, `glob`, `grep`, `task`, `skill`, `webfetch`, `websearch`, and `todowrite` under Claude Code's names (`Bash`, `Read`, …) and restores the client's names in the `tool_use` blocks of responses and streams (upstream error text is not rewritten). OpenCode's own argument names (`filePath`, `oldString`) still work under the new names. Pi, which also uses lowercase `read` / `bash` / `edit` / `write`, is aliased the same way. Praison's skill trio (`skill_manage`, `skill_view`, `skills_list`) is a signature of its own: the three names together trip the same check while any two do not, so one of them is sent as Claude Code's `Skill` and the other two keep their own names (live-verified 2026-11-06). A tool whose Claude Code name is already in the list keeps its own name. The rule is Anthropic's and can change; a workspace admin can also enable extra usage. When a request is still refused, the client gets error type `extra_usage_required` with Anthropic's sentence, the `request_id` and that remedy (or use an Anthropic API-key account) instead of a bare `upstream HTTP 400`; the refusal never cools the account or fails over, and `peaproxy health` / `peaproxy errors summary` count it per account.
- Codex chat from OpenAI-compat clients is still translated internally into Responses (now including tools / `tool_calls` / `tool` messages). Native Codex **`POST /v1/responses`** is a first-class PeaProxy route: `openai_oauth` passes through `tools`, `tool_choice`, and input items after forcing `store: false` and dropping `stream_options` / `max_output_tokens`. Other adapters round-trip function tools one level via chat completions; they do not execute tools or fake a full Responses tool event stream. `image_gen` is not a generations proxy.
- Antigravity chat is Cloud Code `generateContent`, translated to OpenAI chat locally. No uTLS / HTTP/2 fingerprint matching vs the native Antigravity binary.
- Image-out is proxied for **API-key** OpenAI-compat adapters (`POST /v1/images/generations`). Subscription OAuth does not invent an image path ([PROVIDERS.md](PROVIDERS.md)).
- Embeddings are proxied for **API-key** OpenAI-compat adapters (`POST /v1/embeddings`). Subscription OAuth does not invent vectors.
- No menu-bar / tray app ([PLAN.md](PLAN.md) locked decision).

## Manual smoke

**Done on Mac (not CI):** Claude Pro/Max and Enterprise (`--provider anthropic`) and ChatGPT/Codex (`--provider openai`) subscription OAuth login + a tiny completion (Enterprise: OpenCode tool-call turns, 2026-09-29). Do not treat this as GitHub Actions coverage.

1. `peaproxy auth login --provider anthropic` — complete browser login. If this returns HTTP 403/Cloudflare, use an API key instead (see Residual gaps).
2. `peaproxy serve` and the Models filter **Subscriptions**.
3. On Try it, use a listed Claude model (short prompt).
4. Repeat for `--provider openai` (Plus/Pro/Codex). Confirm `Chatgpt-Account-Id` is not logged.
5. Repeat for `--provider gemini`, then `--provider xai` (device code), then `--provider copilot` (GitHub device code; Copilot subscription required).
6. Confirm `peaproxy auth login --provider anthropic --print-url` prints a PKCE URL without waiting.
7. Confirm `config.yaml` lists the account (email/adapter) but does not contain `accessToken` / `refreshToken`; secrets live in the keychain or `secrets.<config>.enc`.
