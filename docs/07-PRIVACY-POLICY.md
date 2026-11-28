# 07 — Privacy policy

**Version 1.0 — local-first architecture.**
Owner: Privacy/Legal. Technical corrigendum: DPDP dates verified 2026-11-26.

---

## 1. Promise

Purlin is **local-first by default**. Issues, docs, decisions, whiteboards,
presentations, attachments, and AI history live exclusively on your device in
your workspace directory. We operate no cloud database of your work, require no
accounts, run no advertising trackers, and **never train models on your content**.

## 2. Data inventory and boundaries

| Category | Location | Default transmission | Control |
|---|---|---|---|
| Workspace data (`purlin.db`, `blobs/`) | Local disk (0600/0700) | **None** — stays on device or your self-hosted LAN hub | Full `.purlin`/Markdown/CSV/JSON export; instant local deletion |
| AI credentials | OS keychain (async `safeStorage`) | Auth header to **your configured provider** only | Revoke/rotate anytime; never logged or rendered |
| Local prompts (Ollama/LM Studio) | `127.0.0.1` | **None** leaves the machine | 30-day local history (configurable; one-click delete all) |
| BYOK cloud AI | Sent from Main process to provider | **Off by default**, per-workspace opt-in, persistent egress badge | Pre-egress redaction; local-only toggle blocks all cloud calls |
| Crash reports / telemetry | None by default | Off unless opted in | Opt-in shows full JSON payload preview |
| Update checks | Static HTTPS manifest | Version + OS/arch ping only | Disable in Settings → Network Activity |

## 3. Third-party processors (BYOK)

When you enable a cloud provider with your own key, selected context entities
travel directly from your device to that provider under **your agreement** with
them. Purlin does not proxy, intercept, or store prompts on Purlin-operated
servers. Settings shows a live **Network Activity** table of permitted hosts.

## 4. Regulatory alignment

**Roles.** Because processing happens on-device or on user-operated LAN
hardware, **you** (or your organization) are the sole Data Controller (GDPR) and
Data Fiduciary (India DPDP Act 2023). Personal/local use falls outside
third-party cloud obligations.

**Rights.** Access, portability, correction, erasure are immediate and
self-service — copy/export/delete the workspace folder exercises them locally
with no vendor tickets.

**India timeline (verified).** DPDP Rules 2025 notified **13 November 2025**
(G.S.R. 846(E)). Phased commencement: **14 Nov 2025** (Rules 1, 2, 17–21),
**14 Nov 2026** (Rule 4 and substantive fiduciary obligations), **14 May 2027**
(remaining provisions incl. consent-manager registration). A self-hosted hub
operator may be a data fiduciary for team data; the privacy doc states role,
lawful basis, and breach-notification path rather than claiming exemption.

**Cloud-sync warning.** If backups are configured inside iCloud/Dropbox/OneDrive/
Google Drive, Purlin warns before writing.

## 5. Retention

AI messages 30d · local prompt history 30d · hub audit 1y · hub ops 90d ·
tombstones 90d · trash 30d · backups 7 daily. All user-adjustable where local.
