# SignUP development roadmap

Use this repository for development, review and tagged releases. This roadmap records priorities. The [March design](docs/march-design.md) preserves the detailed source and graphics specifications. The [module guide](docs/modules.md) records the proposed integration contract.

## Baseline inventory

| Component | Evidence and status |
| --- | --- |
| Studio | Stable static text deployment. Backend server.js SHA-256 prefix: `c5c16771bfc5`. The matching local backend checkout is at Git revision `92a8892`. Record data mounts and the installed Companion version before migration. |
| March LED development | Local led-integration at 4d8bf6c descends from 92a8892. Contains source and LED tooling. Its original design was untracked. Audit differences and untracked files before importing application changes. |
| NexGen browser prototype | Separate Docker lab based on March source. Hour fill and break countdown verified in a browser. Stale handling and timing corrections checked with simulated samples. Hardware output pending. |
| Other experiments | Review the signup frontend repository, August backup and Companion project for unique changes. Keep data files, credentials and station uploads out of feature imports. |

## Companion baseline, December 29, 2026

The local Companion module checkout identifies itself as version 0.8.0. On the March lab (port 5175), a client verified remote-control display and sign discovery, replayed the active hour-fill and break-clock signs, received Socket.IO `display_play` with the expected display and sign IDs, and confirmed the resulting status. This checks the protocol used by the module. Actual saved studio buttons and feedback indicators still need a rehearsal.

On the local stable instance (port 5174), GET `/api/rc/v1/displays` returned HTML. Its matching source exposes older routes including POST `/api/displays/:displayId/play/:id`. Identify a representative existing studio button's action and selectors, and exercise that path on staging with the same IDs before promotion. The legacy play route also returned HTTP 200 on the March countdown test display, and its active sign row ID matched after replay.

The studio button uses Play Sign and non-inverted Active Sign matches on the same display UUID and sign key, with black text on green for the active state. A dedicated March staging display exercised Blank → Break → Wrap → Blank via the remote play endpoint. For each Socket.IO play event, the local Companion module feedback callback returned true only for the selected key. This rehearsal used a staging UUID. Verified December 30 with a migrated copy of the studio backup. The original GM-1 UUID and all sign keys survived migration. The operator tested Break, Wrap and Blank from Companion and confirmed that the display switched and the green highlight followed each selection.

## Delivery order

1. **Protect studio operation.** Record deployed versions and prepare a restorable copy of SQLite data, configuration and assets. On a staging instance with copied data, verify existing display URLs, sign IDs, static text and saved Companion buttons. Exercise display/sign discovery, play, status and feedback with the installed Companion module. Repeat after each integration. A failed Companion check blocks studio rollout.
2. **Reconcile March development.** Compare March changes against main in reviewable batches. Check the preset wizard, Weather via JSON polling, built-in Time, advanced mapping, variable discovery and selective sign updates against the March design. Record verified, partial and missing behaviors. Review the PNG library and text/icon layouts separately. Physical Pi playback and callbacks require a hardware session.
3. **Deliver module support for browser and text.** Extract the NexGen-specific server and browser logic into a source adapter and a reusable countdown renderer. Keep existing variable substitution usable for text displays. Ship reviewed modules with the application. Prove reuse by adding a second source using the same output types without editing the renderer.
4. **Rehearse and release.** Exercise normal, idle, outage and recovery scenarios alongside the studio instance. Rehearse database migration and rollback with copied studio data. Tag the tested commit and record the deployed image.
5. **Extend after proof.** When a panel is available, verify text sizing, cadence and callbacks before declaring LED support. For module upload into installed releases, define the package manifest, compatible host versions, validation, activation and rollback. Begin with declarative mappings that the installed host already understands. Decide how executable adapters are trusted and isolated before supporting uploads of code.


## Consolidation progress, December 30, 2026

The integration/march-browser branch incorporates the eight application files changed between the stable revision and March 4d8bf6c, followed by the rehearsed NexGen browser changes. Source inspection confirms Weather and built-in Time preset flows, advanced source editing, and LED icon settings exist. The operator verified both built-in Time and external Weather on browser signs in the March feature lab. Physical LED rendering awaits a hardware session.

For the browser prototype, set NEXGEN_FEED_URL to the Booth monitor's /live URL before starting Compose. Configure a JSON source mapping reading to nexgen_hour_fill for the hour-fill sign. Use {{nexgen_break}} in the countdown sign. The Booth adapter and optional simulated break feed now use the same source registry and browser countdown renderer. See the module guide for the sample contract and simulator controls.

On December 30 the operator confirmed the simulated countdown sign behaved as expected in the port 5177 lab. The same lab also received a fresh Idle sample through the live Booth adapter. Previously observed live playback on port 5175 used the earlier renderer. The operator deferred observing an active real break on the consolidated renderer. Resume that check when convenient during a studio break.

## Experiment inventory and definition import, December 30

The operator verified the version 1 definition-file import in the dashboard lab. It supports previewing JSON fields and enabling a text variable source.

The separate signupgpt5/SignUP working tree at c606de7 contains uncommitted browser media work: image/video signs, fit settings, overlay text, an assets drawer and a preview of unsaved edits at the target display aspect ratio. Preserve this checkout. Evaluate the browser media sign and editor preview separately from the March LED icon workflow before porting either feature. Their runtime behavior has not yet been verified.

The SignUP-LED folder also contains a latest-code ZIP whose server.js and EditSign.js differ from the March checkout. Compare those source files before treating the archive as redundant. The older signup folder contains a small backend and a Create React App frontend. Its Archive.zip includes source files; the August backup folder currently contains only Finder metadata.
