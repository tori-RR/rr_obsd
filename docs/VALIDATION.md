# Validation

## 0.6.1 — Windows batch inventory and startup (2026-12-28)

Runtime `836a687`, compared with the packaged 0.6.0 from `ef0b650`. The unrelated AGENTS.md edit and older QA directory were excluded. Only isolated fixtures were used. Windows 1.16.2 Obsidian desktop (installer 1.13.7) loaded the actual bundles in a separate profile on TrueNAS SMB. The vault had 2,040 synthetic Markdown files initially 4 KiB each and 506 folders. The release uses a new short-lived PowerShell reader per scan and FILE_FULL_DIR_INFO, including change time and final path checks. The exploratory C prototype below used a persistent worker and different metadata.

Run order A/C/C/A/A/C/C/A (A = 0.6.0, C = 0.6.1). Medians in milliseconds. Each block unloaded the plugin, changed the size of one already indexed file and loaded the next version. All eight pre-load lookups were stale. Startup timing begins at reconciliation. Wall timing begins at plugin load and ends at the first completed scan in an already open vault. Neither measures application launch. Scheduled timers were paused after startup. Windows client writes and the real adapter queue were used throughout.

| Operation | Samples per version | 0.6.0 | 0.6.1 |
| --- | ---: | ---: | ---: |
| Startup reconciliation | 4 | 10988.5 | 1266.5 |
| Plugin load through startup reconciliation | 4 | 11439.15 | 1661.3 |
| Unchanged safety scan | 16 | 2786.1 | 984.4 |
| 100 files, last write through scan completion | 4 | 3543.5 | 1667.3 |
| Single write request through notification and index confirmation | 4 | 266.85 | 285.25 |

Each C startup fixed the stale file and skipped 2,545 matches. A confirmed all 2,546. For the 100-file test the harness withheld watcher events from the reconciler, extended files in place with six concurrent writers and checked all indexed sizes after one safety pass. All 400 per version matched. The separate live event test restored notification handling and used a truncating write with 200 ms debounce. Ranges overlapped (244–351.9 vs 273.1–317.9 ms). No reliable live speedup or editor latency claim. Other test processes overlapped part of the comparison. Unchanged scans dropped from 4,004 JS lstat calls to zero, with 507 native directory walks and a root probe in C. This does not count SMB packets or helper CPU.

One manual run per version confirmed all 2,546 entries (10338.6 vs 11184 ms). Both following safety scans skipped all entries. In additional C checks, a notification during inventory reached the adapter at 342 ms from scan start, before completion at 803 ms. A missing reader path triggered the standard fallback, confirmed in the settings DOM. Pausing during inventory invalidated the scan and restarting resumed batch mode.

Windows `npm run check` passed 145/145 with no skips, including a multi-page native inventory and Junction checks. An earlier sandbox run failed the bridge and Junction tests and skipped one test. The first UI attempt inherited paused timers from measurement and timed out on active-note fallback. After restarting the module and verifying the timer, all nine isolated live checks passed, including editor input preservation, pause/unload, rename, deletion and note creation. No physical disconnect, NAS-local/Linux writes, production deployment or same-metadata content detection claim. Startup can miss edits that preserve size and mtime. Use forced reconciliation when needed.

The verified package contains 16 files, including both PowerShell scripts. Bundle SHA-256 `9e64f74b5d7fdcbf84ad810719a59bf627589ef3317557c234fdd21a2ab566e7`. The temporary vault, profile and baseline copy were removed. Local raw measurements and test diagnostics were retained outside the package.

## NAS inventory prototypes on 0.6.0 (2026-12-28)

The comparison used the reconciler and adapter from `ef0b650` in an isolated Obsidian 1.16.2 renderer on Windows. No runtime or package change. The existing AGENTS.md edit and unrelated QA directory were excluded. One TrueNAS SMB vault held 2,040 synthetic Markdown files (initially 4 KiB) under 20 groups and 486 subfolders with spaces and Chinese names. Initial counts matched the observed daily vault scale. Neither the directory distribution nor the note contents came from that vault.

- **A** ran the unmodified 0.6.0 inventory and signature checks.
- **B** launched Everything 1.4.1.1032 x64 per block with a separate named instance, folder monitoring for the fixture only and no saved database. A persistent Python worker queried the GI-Viewer build of the SDK DLL with its instance selector. Database startup through the first full result is separate from the warm scan.
- **C** used the same worker and JSON transport with four concurrent Windows `FindFirstFileExW` / `FindNextFileW` directory walks, skipping reparse entries. B and C compared type, modification time and size against the previous inventory to skip loaded, confirmed entries. A also checks change time. C still enumerates every directory. Neither experiment provides production-grade snapshot or link safety.

Each arm used the actual adapter queue, path checks before applying changes and a forced pass on a fresh reconciler in an already loaded vault. Times exclude application launch, worker creation, scheduled waiting, editor rendering and full-text indexing. The two experimental inventory methods were injected only into the test instance. They cannot be selected in the shipped plugin.

Run order was BCA, CAB, ABC. Each block ran startup, four unchanged checks, a single overwrite, 100 overwrites with four writers, then one notification-driven write. For the two scan tests, a separate Windows process truncated and rewrote fixture files with new sizes. The harness held back watcher events from the reconciler and started scanning after the last writer returned. It retried incomplete scans after 40 ms for up to about 3.5 s. The event test enabled the real helper and 200 ms debounce, timing from the write request to adapter confirmation. All timings are medians.

| Measurement | Samples per arm | A | B | C |
| --- | ---: | ---: | ---: | ---: |
| Startup reconciliation (ms) | 3 | 10117.7 | 10813.8 | 9923.6 |
| Inventory within startup (ms) | 3 | 961.9 | 13.4 | 673.3 |
| Unchanged check (ms) | 12 | 2573.85 | 17.4 | 428.75 |
| CPU time per unchanged check (ms) | 12 | 1367.2 | 15.6 | 125.0 |
| Interface Rx + Tx per unchanged check (KiB) | 12 | 2785.0 | 0.4 | 1080.6 |
| One overwrite, end of write to scan confirmation (ms) | 3 | 2877.0 | 23.6 | 386.6 |
| 100 overwrites, end of writes to complete scan (ms) | 3 | 3045.4 | 1058.2 | 1117.3 |
| Live notification to index, including write and debounce (ms) | 3 | 249.7 | 288.6 | 300.9 |

All nine startups confirmed 2,546 items each. Startup ranges overlapped. B took another 1490.7 ms to create an index from scratch (12304.5 ms median combined). Each block saw 102 distinct paths through the watcher. For 100 overwrites, A and C confirmed all 300 across three first passes. B initially missed 38, 50 and 44, catching up in 8, 6 and 3 total attempts. B also needed two attempts for one single overwrite. All final indexed sizes matched. Repeated checks here are a measurement technique, not the plugin's default 180 s safety interval. The harness knows the expected changes, while a deployed plugin would not.

A's unchanged scans issued 4,004 reconciler lstat calls and 508 directory reads. C replaced that work with 507 Windows enumerations and one root probe. B queried its cached database and probed the root. Call counts do not measure SMB requests. Interface totals include other traffic, with a median 40.7 KiB per roughly 260 ms idle control and one A measurement above 15 MiB. Per-share counters stayed at zero. Do not attribute exact bytes to the plugin or extrapolate B's short query to ongoing index maintenance.

CPU is elapsed process CPU summed over the renderer, test worker and Everything where present (15.625 ms granularity). Median working sets in MiB for those same processes were A 232.5 / 26.4 / 0, B 261.3 / 24.8 / 17.1 and C 231.3 / 26.0 / 0. Worker instrumentation runs even in A. Renderer memory is shared across blocks and cannot establish an incremental memory cost. Neither measurement includes system or NAS CPU.

Separate checks and limits:

- A pilot used non-truncating Node writes, a 150 ms debounce and a logical offline/online transition. A and C found all 100 edits in one sweep. B still lacked all 100 at the 3.5 s retry limit. Each arm missed the separate live edit during a 4 s window. Reconnect after a further edit confirmed 2,546 items with no failures in A/B/C (11.10/10.62/11.84 s, one sample each). B deliberately fell back to A. This did not interrupt the NAS or exercise a real transport outage.
- A controlled follow-up reused ten files, increasing their size on every pass. With non-truncating writes from both Node and Python, the helper and B each observed 0/10 changes by 4 s. C then found all ten for each writer. With truncation both observers saw 10/10 by 1 s for each writer. In a separate mixed-write test the in-place edits were visible too. This is an observed risk, not a general miss rate or a diagnosis of the SMB server.
- In the mixed test B and C saw creates, renames and removals at three depths. These were inventory checks only. With the bridge disconnected from the adapter, the host alone did not show the new and renamed paths within the 2.2–2.5 s checks. For a same-size edit with restored mtime, the observed ctime also stayed unchanged. Neither inventory distinguished the content change. Preserve notification handling, active-note checks and manual forced reconciliation.
- Two interrupted harness attempts (input encoding and an unsupported worker command) were excluded and rerun. No NAS-local/Linux writes, physical disconnect, production UI acceptance or long-term maintenance cost were measured. Temporary vault, app profile and portable binary copies were removed.

**Recommendation.** Prototype C further for periodic checks (83.3% less elapsed time and 63.3% less post-write batch time versus A here). Retain A as a fallback and for forced recovery. Keep existing event handling. Before integration, preserve ancestor validation, cancellation, event servicing, partial-walk rejection and change-time coverage. B is suitable for hints only. Neither startup nor live notifications showed a reliable improvement.

## 0.6.0 — Windows SMB comparison (2026-12-28)

Based on `4e8faf8` with the 0.6.0 changes in this commit. Excludes unrelated AGENTS.md edits and test directories. Windows, Node.js 26.13.1, isolated Obsidian 1.16.2 renderer (matched app.js to the local ASAR), installer 1.13.7, TrueNAS SMB. No deployment to a personal vault.

The 0.5.1 baseline at `acd18d1` and candidate ran in order A/B/B/A in one disposable vault. Each stage reloaded the plugin and its Windows helper. The fixture had 500 generated 4 KiB notes in 25 four-level groups, one focus note and 77 folders. All writes originated on Windows. The harness suspended periodic timers during timed rounds, retained the real watcher, 200 ms debounce and Obsidian adapter, and counted only reconciler filesystem calls. Medians in milliseconds:

| Operation | Samples per version | 0.5.1 | 0.6.0 |
| --- | ---: | ---: | ---: |
| Startup reconciliation | 2 | 6146.5 | 5490 |
| Unchanged safety scan | 10 | 437.5 | 245 |
| Forced manual scan | 6 | 2224 | 2018 |
| Write during manual scan to completion of the matching event batch | 6 | 2671.5 | 273.5 |
| 100 writes through final confirmed index entry | 6 | 1293.5 | 1313.5 |

Each unchanged scan skipped 578 entries with zero failures. Reconciler lstat calls fell from 1155 to 928, with 79 directory reads on both versions. Forced scans confirmed all 578 entries and retained 2955 lstat calls. The event test began writing 60 ms into a forced scan and checked the final indexed size. This measures plugin event handling, not visible text latency. All six 100-file bursts per version saw 100 distinct notifications and confirmations using eight concurrent writes. Ranges overlapped (1104–1431 vs 1076–1466 ms). No burst speedup or reliable cold-start estimate is claimed. Do not extrapolate these numbers to another vault.

The performance build had main.js SHA-256 `9f0799e0244cd587dac031f8caf739f94c10211ccb9de58faa32b06e86c2ec80`. A controlled EIO test then exposed a CRLF baseline versus LF editor mismatch. Only the editor comparison changed after the benchmark. An injected retry test in the real host left one of two paths unresolved after one EACCES, then recovered both after three total path attempts.

Final main.js SHA-256 `4a2d299dbfb1ba61d3ca5594baa51ad47465c969cb1ed156cabe7f87be2273d8`. Windows `npm run check` passed 137/137 without skips, including the actual helper and Junction tests. In the isolated host a rejected first read followed by a queued refresh made two reads, updated the rendered DOM and clean editor, and preserved raw CRLF on disk and in the saved baseline. The scoped SMB acceptance passed 9/9 on the final build, including missed events, pending input, pause, reload, directory changes and note creation. An earlier run starting from an empty tab stopped because Obsidian reused that tab. Opening the fixture's focus note first fixed the setup. Scratch subtrees were removed. The package has 15 files including the helper. No production outage, NAS-local/Linux writer, hardware IME or concurrent merge was tested.

## 0.5.2 — failure isolation (2026-12-28)

Windows, Node.js 26.13.1, base `acd18d1` plus the 0.5.2 changes in this commit. Excluded unrelated AGENTS.md and test directories. All three reproductions failed on the baseline. After the fix, `npm run check` passed 133/133 without skips, including a separate share-root backoff test. Tested main.js SHA-256 `b8e97893169d4ae2ad5bcd19f9b75d2b2c2bd520fbf7b5a33515cc8f88c97928`. The tests inject read errors, permission failures and unload during startup in simulated hosts. Real Windows helper and Junction tests ran. No separate 0.5.2 UI acceptance or deployment.

## 0.5.1 — settings, measurement and pop-outs (2026-12-28)

Windows, Node.js 26.13.1, base `b3e5889` plus this commit's changes. Unrelated AGENTS.md edits, historical test files and disposable vaults were excluded. Tested main.js SHA-256 `4c8b834a53abd78b99e337a2d77909f20f719ad846b7b273f20f9cf5272b53b5`.

- `npm run check` passed 129/129 with no skips, including actual Windows helper and Junction checks. The installation ZIP contains 15 files, including the combined stylesheet and native helper.
- In an isolated Obsidian 1.16.2 profile, all seven settings groups retained expanded state on redraw. The three sections had no horizontal overflow at 603 and 340 px. Icon search, offset numbering, button size and live diagnostics were checked in the detached settings document.
- A main preview and a separate Markdown window each had one stylesheet and one button. The two windows reflected the same upper Roman numbering (3888, 190 px) and 68 px buttons. Disabling removed both sheets and the inline widths. Re-enabling restored them. Creating from a background pop-out used its own folder and left the main note intact. An external local write appeared in the pop-out editor and rendered DOM. Closing the pop-out released its resources. Unloading with both windows open left no owned styles or buttons.
- With a deterministic text-width stub, growing a 3,000-row table by 100 individual rows took 305,050 additional label measurements at the baseline and 100 in this build for both upper Roman and lower alphabetic formats. All 106 width samples per format matched, including shrink and regrowth. Decimal growth retained 200 measurements. In the actual preview, appending one row measured one new Roman label and removing it measured none. These are call counts, not UI timing estimates.
- The scoped local acceptance script passed 9/9, including a controlled stale-view fallback. The first disposable setup had an incorrect plugin folder and did not load the plugin. The checks used a fresh correctly structured vault. This stage did not repeat the SMB benchmark or deploy to a personal vault.

## 0.5.0 — TrueNAS SMB and Windows (2026-12-28)

Compared 0.4.2 at `313f239` with the working changes in this 0.5.0 commit. Excluded unrelated AGENTS.md edits and test files. The tested 0.5.0 main.js SHA-256 was `cde3eb9a3cedf0743b5beb09d76c38d921f7dfae6157d01d4bf0e7d1f17a740c`. Windows host tests with Node.js 26.13.1 passed 123/123, including PowerShell and Junction checks. The ZIP contains 15 files including the native helper.

### Workload and observations

An isolated Obsidian 1.16.2 profile opened the same disposable SMB vault for both versions. The vault contained 25 groups with one nested folder and 20 generated Markdown files of approximately 4 KiB each, plus a short active note and a 2 MiB ASCII note (552 entries). The native helper and real Obsidian adapter ran on Windows. No personal notes were used.

| Measurement | 0.4.2 | 0.5.0 |
| --- | ---: | ---: |
| 24 idle checks at 5 s intervals, observed long-note reads | 24 / 48 MiB | 5 / 10 MiB |
| Idle check median / p95 | 6.65 / 36.3 ms | 1.60 / 37.6 ms |
| 12 pairs of simultaneous focus refreshes, reads | 24 | 12 |
| 100 queued updates, median / lstat calls | 393.5 ms / 600 | 260.9 ms / 420 |
| 500 queued updates, median / lstat calls | 1675.7 ms / 3000 | 1266.9 ms / 2100 |
| 100 real writes through last confirmed index entry, median | 1221 ms | 1097 ms |
| 500 real writes through last confirmed index entry, median | 5870 ms | 5526 ms |
| 10 single writes to visible editor text, median / p95 | 271.5 / 275.3 ms | 272.8 / 340.1 ms |

- With normal plugin timers suspended, the harness invoked the active check 24 times, waiting five seconds after each completion. It counted all host `vault.read` calls for the long note. Four of the five candidate reads fell inside timed checks (1, 7, 13 and 19). The other read was outside a check. Bytes describe logical reads only. A separate short nested note sample took 0.7 ms to read versus 3.2 ms for a full parent-chain check, motivating the conservative 1 MiB cutoff.
- Queued updates injected sibling events and flushed the queue immediately, retaining real metadata I/O and host index updates. After one warm-up, medians used five runs of 100 or three of 500, baseline first. Stable safety scans kept 752 stat calls and 52 directory reads. Their seven-run medians were 228.1 and 183.6 ms. Manual scans kept 1652 stat calls and 52 directory reads. No full-scan speedup is inferred.
- Real bursts ran candidate first, then baseline. A Windows SMB writer used eight concurrent filesystem writes, varying file size per round. Timings include writes, notification delivery, debounce and adapter work. Every target had a native event and a confirmed matching index entry in all three rounds at each size. For 500 files the candidate ranged from 4528 to 6378 ms versus 5688 to 5958 ms before. Network and cache variance matter. Single-write timings polled editor text and DOM every 10 ms. No improvement was established for single-note latency or tail latency.
- The scoped live script passed 9/9 on SMB, covering external edits, missed notifications, file switching, pending edits, pause, reload, folder changes and sibling creation. An initial attempt using the local-disk stale-view option timed out waiting for Obsidian's own reload. With that option off, the actual timer recovered the change while plugin events were suppressed. Both runs removed their scratch subtrees.
- A separate 2 MiB active note test suppressed plugin notifications. With the normal signature the new editor text and DOM appeared in 5.086 s. With a deliberately fixed signature and an equal-length second edit they appeared in 30.101 s. Both updates were observed on the actual five-second timer.
- No NAS-local or Linux/NFS writer, production disconnect, hardware IME, concurrent multi-client merge or personal-vault deployment was exercised.

## 0.4.2 diagnostics checks (2026-12-28)

Windows, Node.js 26.13.1, base `035f483` plus the 0.4.2 changes in this commit. The unrelated AGENTS.md edits and disposable test harness were excluded. Tested main.js SHA-256 `f12a3356ccdd31433feae123eb2ab5c2f490f4381c9a7c7cb0410fb04206e7cb`.

- `npm run check` passed 116 tests with no skips, including real helper processes, Junction checks, counter updates, retry exhaustion, redaction, stale controls and clipboard failure.
- In Obsidian 1.16.2 on an isolated local vault, a controlled index failure and retry, slow creation during navigation and settings retry passed. The actual settings window displayed the collapsed summary, expanded counters and live manual scan. Pause, resume and panel callback release passed. At 603 px panel width there was no horizontal overflow.
- An early run timed out waiting for a notification during initial setup. A second run looked for the settings panel in the main window. The passing rerun started after layout and inspected the plugin tab in its own settings window. The copy button sent its expected redacted payload to an intercepted clipboard method. The OS clipboard was not exercised.
- The ZIP contains 15 files including the native helper. No deployment, live NAS outage, NAS-side writer, hardware IME or concurrent multi-client acceptance was attempted.

## 0.4.1 reliability checks (2026-12-28)

Windows, Node.js 26.13.1, base `ab63114` plus the 0.4.1 changes in this commit. The unrelated AGENTS.md edits and disposable test harness were excluded. Tested main.js SHA-256 `a70f6512d80d62e5502e31a22f68dde4ca812ddcff083888229201b42c0a0dc6`.

- The sandbox run reported HELPER_STDERR and skipped Junction creation. The Windows host rerun of `npm run check` passed all 114 tests with no skips, including real helper and Junction checks.
- In an isolated Obsidian 1.16.2 profile on local disk, a controlled unconfirmed index operation displayed one confirmed and one unconfirmed entry, then recovered on retry. A delayed create kept the newly selected note active and the notice opened the created note. A simulated first settings write failure recovered without further edits. The first startup-time notice assertion timed out. The rerun waited for startup to settle and captured the actual notice and counts.
- The installation ZIP contains 15 files including the helper. No personal vault installation, production outage, NAS-side writes or multi-client merge tests.

## 0.4.0 local acceptance (2026-12-28)

The runtime was built from `be03040c18dd70de5d3ebd129aab34b1188150fb` plus the uncommitted 0.4.0 version metadata, validation script, benchmark and documentation changes. The unrelated working-tree addition to AGENTS.md was excluded. Tests ran on Windows with Node.js 26.13.1. The installed test bundle and the release build of `main.js` shared SHA-256 `33977b13cb651188bc9f83525e18a0f4faf34695e64fe04f83346a8e8591aaf3`.

- `npm run check` passed 108 tests with zero failures and skips, including real Windows PowerShell processes and Junction handling.
- The scoped live script passed 9/9 checks in Obsidian 1.16.2 with an isolated profile and a local disposable vault. The script verified file creation, focused editor and DOM refresh, active fallback, file switching, typing during a read, pause, unload/reload, folder rename/deletion and sibling note creation. The test ran from 04:23:14 to 04:23:27 UTC and removed its scratch subtree.
- On local disk the host's own watcher won the initial fallback test. With `recreateStaleView: true`, the test recreated a clean stale view of its own fixture after the native host reload, suppressed the toolbox events for that fixture, and verified the real five-second active timer applied the disk text. This models a missed notification.
- Additional DOM checks covered a preview table (37 px for the default label and 247 px for upper Roman 3888 at 1.3em), observer and stylesheet removal, pointer hit testing, picker opening and closing, and seven simulated slider steps producing a 72 px button and one save. Changing the active interval preserved the helper PID. A hidden window initially suspended animation frames, so table scheduling now uses a cancellable timeout while hidden. Hit testing waited for the startup iframe to leave the button.
- The local ZIP contains 15 files under `rr_obsd/`, including seven guides and `native/watch.ps1`. The archive inventory and file bytes were checked against the build and source.
- No personal vault deployment, production SMB outage, NAS-side write, IME hardware input, concurrent save/merge, or detached-window acceptance was performed.

### Synthetic benchmark

`node scripts/benchmark.cjs` uses a synthetic tree of 200 folders and 2,333 files in memory. The baseline was the same workload run before the fixes at `a2f8ff4`. Each sample is the median of five runs after one warm-up. The mock host performs no disk I/O or UI rendering.

| Workload | Before | 0.4.0 |
| --- | ---: | ---: |
| Unchanged safety scan, lstat calls | 7,599 | 3,333 |
| Unchanged safety scan, directory reads | 202 | 202 |
| Unchanged safety scan, median ms | 24.16 | 13.93 |
| 500 file events, inventory reads | 500 | 1 |
| 500 file events, median ms | 585.73 | 9.59 |

The call counts describe this fixture. Timings vary by machine and do not predict SMB latency.

## Module reorganization (2026-12-28)

The working tree used commit `6639de34a196939834795a498fca4f2e0ef7f0f1` plus the uncommitted module, test, packaging and documentation changes. The manifest remains at 0.3.0. The checks used an isolated copy on Windows with Node.js 26.13.1.

- The first sandboxed run reported `HELPER_STDERR` and skipped the junction test. The normal Windows run of `npm run check` passed all 93 tests with zero skips, including two new table tests.
- In a simulated host, the previous and reorganized bundles produced matching settings, command IDs, rendered control names and values, table styles and widths for defaults, legacy migration, disabled modules and custom settings.
- `npm run package` produced a ZIP with 15 files under `rr_obsd/`, including seven Markdown guides in `docs/` and `native/watch.ps1`. The file list and contents were verified. The generated `main.js` SHA-256 was `1b78481ad218ecd66f813583037aaa359a3cf558c796358e5d23aa35230a24be`.
- No deployment, live Obsidian UI acceptance or network share test was performed for this reorganization. The earlier UI results below apply to the earlier bundle.

## Release validation for 0.3.0 (2026-09-08)

Validated on 2026-09-08 using Windows, Node.js 26.6.0, Windows PowerShell 5.1, and Obsidian app/installer 1.13.7. The source was base commit `ae76100cc9aa3227be2c8831e69370033306d1c3` plus the uncommitted 0.3.0 repair; the base commit alone does not identify this build.

| Check | Result |
| --- | --- |
| `npm run check`: syntax, tests and build | Passed: **91 tests, 0 failures, 0 skips**; build succeeded |
| `npm run package`: complete archive inventory | Passed; SHA-256 is printed by the command for the generated archive |
| Complete installation includes `native/watch.ps1` | Passed; installed plugin 0.3.0, matching built `main.js`, helper running |
| Clean open note receives external changes without reopening | Passed in the actual focused editor and rendered CodeMirror DOM |
| Typing during a pending read retains local input | Passed in the actual editor; dirty/saving/IME and split-view cases also covered by automated tests |
| File switch, pause, restart and unload cancel stale refresh work | Passed in the actual editor; helper released on pause/unload and restarted successfully |
| File/folder create, rename and delete reach the index/file explorer | Passed for file creation and directory creation/rename/deletion in the actual UI; file rename covered by automated tests |
| Active-note fallback with a missing native content event | Passed with this plugin's notifications suppressed for the test note; confirmed the fallback applied the refresh |
| NAS-side or Linux/NFS-side writes | **Not yet verified for this revision** |
| Floating New Note destination and ownership | Actual button created beside the active test note; root destination, ownership and unload cleanup passed automated tests |

Build identity and packaging:

- Built `main.js` SHA-256: `1b3f3cb4d91d5fe2d2056bbf9660b64736bb06b4bf9bef96ef28ec4aca7285bf`.
- Archive: `dist/rr_obsd-0.3.0.zip`. Its `rr_obsd/` directory contains `main.js`, `manifest.json`, `styles.css`, `versions.json`, `README.md`, `LICENSE`, `CHANGELOG.md`, `native/watch.ps1`, and all four documents in `docs/`.
- The archive hash is recorded by the packaging command outside the archive to avoid a self-referential checksum. Repackaging may change ZIP metadata and its hash without changing runtime code.

The opt-in `scripts/obsidian-live-acceptance.cjs` completed **9/9 checks** against an actual Obsidian session and TrueNAS SMB vault, from 03:58:11 to 03:58:27 UTC. All writes used the Windows SMB client and a unique child of the user's authorized scratch directory. The script checked real view objects, rendered editor content and file-explorer entries, and exercised typing/file-switch/pause/unload races with controlled pending reads. The missing-event check suppressed this plugin's events for one disposable note and used a shorter in-memory fallback interval; it validates the fallback path, not a fixed production latency guarantee.

Each UI check took between 54 ms and 5.85 s, including deliberate waits and multiple actions. These are check durations, not measured notification latencies. The native creation check took 466 ms and the focused-editor check took 1.63 s including a 1.5 s integrity wait.

The scratch directory and its index entries were removed. The script restored the original tab and in-memory settings, and the installed `data.json` matched the pre-repair backup byte for byte. A rollback copy of the installed plugin and a Git bundle of the previous source were retained outside the repository.

Limitations: actual root-level creation and IME composition were not exercised in the personal vault; their guards have automated coverage. No production NAS disconnection, NAS-local/Linux/NFS write, or simultaneous multi-client save/merge experiment was performed. Preserving input during refresh does not replace Obsidian's ordinary save/conflict behavior or provide conflict merging.

## Historical evidence

The following was carried forward from standalone Vault Watch 0.1.0's validation record. It provides provenance, not acceptance of the current implementation:

- On 2026-09-08, a scoped Windows .NET diagnostic on a TrueNAS SMB share reported create/update/delete events for three temporary files and recorded cleanup.
- Obsidian 1.13.7 adapter method bodies and plugin-directory resolution were inspected in the running application.
- The initial local Windows validation used Node.js 26.6.0 and system Windows PowerShell 5.1. Its `npm run check` recorded **39 passing tests**, no failures or skips, and a successful build.
- That record explicitly left installed-plugin UI acceptance and NAS-local/Linux/NFS write behavior unverified.

The original document is recoverable from the commits in [LEGACY-PLUGINS.md](LEGACY-PLUGINS.md). Do not combine an earlier native-notification probe, a simulated editor and a current build into a claim of end-to-end UI verification.

## Automated verification

Run `npm run check` and `npm run package` from the repository root. Tests use Node's built-in runner and unique temporary directories. Windows runs exercise the real PowerShell helper; other platforms skip those process tests. Syntax checking includes the opt-in UI acceptance script, but the ordinary test/build commands do not run it or modify a personal vault.

The final test review should cover:

- Real file and folder events, Unicode filenames, nested renames, burst/overflow, disconnect/reconnect and helper exit.
- Native bridge protocol framing, retry cancellation and invalid-output handling.
- Reconciliation ordering, rejected paths, incomplete scans, inaccessible roots and obsolete queued callbacks.
- Full-scan coalescing, metadata-only periodic updates and forced recovery/manual scans.
- Clean editor refresh, dirty/saving refusal, unknown baselines, typing during a read, file/editor identity changes and lifecycle invalidation.
- Per-file event coalescing, the active-note-only fallback and timers that stop with the module.
- Root-directory note creation, fallback destinations and cleanup of only the module's own UI resources.

Simulated-host tests verify the scheduling and safety contracts they model. Real-process tests with a disk-backed mock index verify transport and reconciliation. Neither proves the actual Obsidian editor's internal API behavior.

The installable ZIP must contain `main.js`, `manifest.json`, `styles.css` and `native/watch.ps1`, along with the release documentation and metadata. Build/test scripts do not perform production deployment.

## Scoped UI acceptance

Use an independent vault or a unique disposable directory within a location explicitly authorized by the user. Save a rollback copy of the installed plugin before replacing it. Existing authorization for one scratch location does not extend testing to unrelated notes or NAS configuration.

The optional UI script exports `start(app, { expectedVaultRoot, scratchParent, allowWrites: true })` and `status()`. Load it through Obsidian's developer environment, supplying the exact active vault root and an existing authorized parent relative to that root. It creates its own unique child, temporarily pauses/reloads this plugin, restores settings and the original tab, and removes only that child after validating its resolved path. It is intentionally excluded from ordinary automated tests and the installable runtime.

1. Install the complete plugin and confirm the helper starts. Record the exact app/installer version and plugin revision.
2. Open a disposable Markdown note, edit it externally through the actual AI/tool write path, and verify visible text without switching notes or reopening the vault.
3. With unsaved local input, repeat an external change. Confirm the refresh preserves the input and reports the conflict. Also type or switch files while an asynchronous read is pending.
4. Modify two open notes in quick succession. Verify per-file scheduling, then test the active-note fallback independently of native update delivery.
5. Create a file and nested folder, rename the file and parent, and delete only those disposable entries. Compare the visible tree with disk.
6. Observe a periodic scan and a forced manual scan. Record elapsed time without asserting an unconditional 5-second or 180-second delivery bound.
7. Pause, restart and unload the module during pending work. Check helper/timer cleanup and absence of stale editor updates.
8. Check root-level Floating New Note creation and independent module toggles. Ensure another module's or plugin's buttons remain intact.
9. Remove only the unique test directory after confirming its absolute path and contents. Record cleanup and any files retained for review.

Network-loss testing must be scoped to the test fixture or separately authorized; do not disconnect shared production services just to complete the checklist. SMB-client and NAS-local/Linux writes can have different notification behavior, so record the origin actually tested.
