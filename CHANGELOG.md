# Changelog

## [Unreleased]

- Display context as `🧠 60.7%/272k`: add a space after the icon and hide the `(auto)` annotation without changing auto-compaction behavior.

- Reflow the host-owned footer into three rows: path/branch left and provider/model/thinking right; 🧠 context, today and quotas; then MCP, timing and remaining extension statuses. Preserve live host information, ANSI/Unicode-safe truncation, compatibility fallback and native-instance restoration.
- Simplify timing to `🚀 63.7 tok/s · 5.5s`: keep the weighted ten-minute generation speed and five-request mean first-token latency, without the TTFT label or the separate instantaneous/message-speed value. No separate speed row. Earlier footer layout entries below describe superseded development history.

- Render the token-speed status on its own footer line between the native statistics row and the remaining extension statuses when the thin native-footer wrapper is active. Keep other statuses joined by host rules, leave truncated or unwrapped status lines untouched, and restore the native layout on disposal.

- Add opt-in central-statistics today queries through the shared pi-token-usage configuration, UTC+8 calendar boundaries, strict global response validation and unavailable-on-failure semantics. Keep local defaults and the native footer unchanged; no duplicate uploader, SQLite initialization or token commands. The collector/query snapshot is pinned to the complete upstream commit; explicit development snapshots remain non-publishable.

- Hide native session input/output/cache token counters and latest cache-hit rate (`↑ / ↓ / R / W / CH`) in the footer wrapper, including narrow-terminal fragments. Preserve today statistics, context/auto/model information and underlying usage records.

- Use `🚀` instead of `⚡` for token-speed status in waiting, streaming and completed states; keep speed, TTFT and timing calculations unchanged.

- Show primary Codex quota only once through pi-usage, with a `🎫` prefix (including Fast/unknown states). Hide the duplicate `📊 openai-codex` chip while preserving second-account quota, manual queries and Fast behavior.

- Hide the native footer cost amount and subscription `(sub)` label in the thin wrapper, including truncated fee fragments on narrow terminals. Keep token/context/auto-compaction/model information, today statistics and underlying accounting unchanged.

- Place today token/CH statistics in the native footer\'s second-row alignment gap using a thin wrapper around the existing host-owned FooterComponent. Keep other rows and native information unchanged; hide today when space is insufficient, restore on disposal, and fall back to a standard status with a warning if the native component cannot be located. No pi-statusline dependency or renderer copy.

- Restore the native Pi footer: remove the integrated pi-statusline implementation, dependency, generator and /statusline command. Publish today token totals and CH through the standard today-token-usage status key instead; keep quotas, Fast, Daybreak, token timing and independent /token commands. Previous statusline integration/layout entries below describe superseded development history.

- Recover running herdr subagents omitted by bounded status snapshots using current-session, size-limited lifecycle reads; keep the normal RPC-only path and event-driven refresh.
- Preserve workflow/child deduplication, waiting-state priority and native completion status; bound file reads and ignore cancelled, timed-out or replaced-session results.

- Change statusline token totals and CH from a rolling 24-hour window to today since local midnight; preserve the `usage24h` configuration key and independent token query commands.

- Remove the rolling-token total's `~` warning prefix; keep collected totals, cache rates and warning details unchanged.

- Integrate a pinned, MIT-attributed pi-statusline 0.50.2 compatibility source with a native `usage24h` segment after context: `📊 12.3M CH 85.2%`; preserve settings, menus, palettes and other extension statuses.
- Reuse the pinned pi-token-usage pure collector for local cross-session today totals, current-model-list filtering, fork/subagent deduplication and aggregate input cache hit rate. Refresh asynchronously after completed turns and every minute; distinguish loading, empty and unavailable data.
- Add old-layout migration/opt-out, responsive/color-mode, menu persistence, stale-result/single-flight, provenance regeneration and production-only loader regressions. Disable the standalone pi-statusline extension entry before activating this version; keep independent /token commands enabled.

- Restore periodic quota refresh/countdown after manual Sub2API checks; recover automatic checking after failures without adding an immediate manual retry.
- Keep Sub2API login and quota deadlines active through JSON body reading, preserve cancellation errors, and clean up request timers on all exits.
- Add scheduling/late-result regressions and real local HTTP stalled-body timeout/cancellation coverage.

- Keep herdr-core's root status working while current-session subagents run, with a running-child count rather than queued/workflow totals.
- Observe background status snapshots and foreground tool/slash progress; preserve question/permission/auth waiting, restore native status on completion, and clean up on reload/shutdown.
- Add projection, wrapper-order, session/RPC lifecycle, unified-entry and real Pi reporter regressions, plus an offline herdr-core acceptance driver.

## [0.5.0] - 2026-11-04

- Merge pi-daybreak and pi-token-speed with their complete Git histories into this repository; expose all features, including vendored pi-usage, through one `src/index.ts` extension entry.
- Preserve Daybreak commands, branch state and official endpoint restrictions; retain token speed/TTFT, quota, account isolation and Fast preferences.
- Fix stale token-speed status on session reset/shutdown by retaining the last published value until the UI has been cleared.
- Consolidate dependencies and all tests on the Pi 1.5.0 development baseline; require Node.js >=22.19.0. Add single-entry production loader and combined lifecycle/request regressions.
- Document migration away from the two standalone packages; keep the upstream pi-usage entry disabled to prevent duplicate commands.

## [0.4.0] - 2026-11-03

- Include a reproducible, MIT-attributed pi-usage 0.69.0 compatibility entry: the original `/fast` and `/usage` Fast controls now recognize `openai-codex-1`.
- Scope OAuth readiness, candidate selection and capability discovery to the actual selected provider. Preserve standard routing when unsupported/unknown, Fast cost correction, cancellation and existing shared `pi-usage.json` preferences.
- Add a separate second-account Fast status indicator and request-local environment-proxy support.
- Document disabling the standalone pi-usage extension entry to avoid duplicate commands, and how to restore it. No installed upstream files or credentials are rewritten.
- Test the real upstream Fast runtime, native alias payloads and production-only bundled loading/resource filtering.

## [0.3.0] - 2026-11-03

- Rename the project, package and GitHub repository from `pi-sub2api-usage` to `pi-qser3ne-patch`; update installation instructions and HTTP User-Agent branding.
- Keep existing configuration/cache filenames, commands, status key, provider IDs, login credentials and model overrides unchanged for compatibility.

## [0.2.3] - 2026-11-03

- Rename the second Codex account in `/login` to `OpenAI Codex 1(legacy)`; keep its `openai-codex-1` provider ID, credentials, and model settings unchanged.

## [0.2.2] - 2026-11-03

- Fix quota refresh starvation during fast tool loops: repeated turn events now share the same pending account/model/session request rather than continually aborting it.
- Keep cancellation on manual refresh and model/session changes; revalidate login changes before publishing a shared result.
- Add regressions for slow quota requests and login changes, and explicitly exercise `gpt-6.1-sol` tool/reasoning handoff.
- Clarify that per-provider context-window overrides are independent and are not copied between accounts.

## [0.2.1] - 2026-11-03

- Fix the second Codex account failing to appear in `/login` in Pi's bundled production runtime. Import the native provider through the supported `@earendil-works/pi-ai/providers/all` entrypoint instead of a development-only provider subpath.
- Add a production-only sandbox regression test using Pi's actual bundled extension loader, login provider enumeration, exact-ID lookup, and login selector rendering/selection.

## [0.2.0] - 2026-11-03

- Add `openai-codex-1` as a second, independently authenticated Codex account.
- Reuse Pi's native Codex browser/device login, token refresh, model catalog and streaming implementation without changing the existing `openai-codex` account.
- Keep credentials, quota caches and authentication errors scoped to the selected account. The second account never falls back to the first account's token.
- Preserve stream attribution and valid tool-call IDs; isolate encrypted reasoning when switching accounts.
- Display the selected account's quota through pi-statusline and `/openai-usage`.

## [0.1.0]

- Sub2API admin account quota and native OpenAI/Codex quota display.
