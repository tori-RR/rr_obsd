# Architecture

## Source ownership

| File | Responsibility |
| --- | --- |
| `src/main.js` | Plugin lifecycle and module composition |
| `src/settings.js` | Shared settings tab, loading and legacy migration |
| `src/settings-group.js`, `src/settings.css` | Native disclosure groups and responsive settings layout |
| `src/modules/table-row-number/` | Table numbering, styles and module-owned UI resources |
| `src/modules/floating-new-note/` | New-note button, destination resolution and module-owned UI resources |
| `src/modules/vault-watch/index.js` | Watcher lifecycle, commands and status |
| `src/modules/vault-watch/diagnostics.js` | In-memory status summary and allowlisted error codes for the settings panel and clipboard |
| `src/modules/vault-watch/scheduler.js` | Active-note and full-scan timers |
| `src/modules/*/settings.js` | Feature defaults and settings controls |
| `src/modules/vault-watch/native-bridge.js` | Hidden child process, bounded JSON stream, heartbeat and retry |
| `src/modules/vault-watch/reconciler.js` | Read-only enumeration, path validation and serial reconciliation plans |
| `src/modules/vault-watch/obsidian-adapter.js` | Guarded entry into Obsidian's adapter queue |
| `src/modules/vault-watch/editor-refresh.js` | Guarded refresh of open Markdown views |
| `native/watch.ps1` | .NET FileSystemWatcher, bounded event queue and native handle ownership |
| `native/inventory.ps1`, `src/modules/vault-watch/inventory.js` | One-shot Windows directory inventory and strict stream validation |

`src/` is the only maintained implementation. Earlier standalone plugins are recoverable from Git as described in [LEGACY-PLUGINS.md](LEGACY-PLUGINS.md). The JavaScript is bundled into `dist/rr_obsd/main.js`; Obsidian and Node built-ins remain external. The helper remains a separate file in the ZIP. No runtime package manager or downloaded native executable is required.

## Module lifecycle

A load generation invalidates continuations after settings reads, legacy migration and module startup. A late result cannot register new UI or start a helper after unload.

Each module owns its UI resources. When disabled, Vault Watch releases its helper and timers. The table and floating-button modules detach their observers and pane handlers. Commands remain available until plugin unload. Unload releases owned resources and must not remove another module's elements or leave a detached button capable of acting. Settings changes are applied locally, coalesced for 250 ms and saved serially. Closing settings or unloading flushes pending writes.

Floating New Note resolves an active note's root parent as the vault root, without manufacturing an absolute path. When there is no active note, it uses the configured fallback directory. The fixed-directory mode follows the same root-path rules.

The clicked Markdown pane supplies the preferred source file, including in a pop-out. Navigation during creation leaves the new file available from the notice. Each Markdown document owns a table stylesheet, observer, frame or hidden-window timeout and font listeners. Window closure or disable releases those resources and restores inline widths still owned by the module.

The per-document measurement cache keeps 16 recent font and numbering combinations. For alphabetic and Roman counters it retains only the row positions where the maximum grew. Shorter tables use the previous maximum and longer ones measure just the missing suffix. Decimal counters cache up to 64 endpoint results per combination. Font loading and theme changes invalidate measurements.

## Notification transport

The parent passes the absolute vault path and its PID as environment data, never as interpolated PowerShell source. System Windows PowerShell receives an encoded copy of the fixed helper. It runs hidden, without a shell wrapper or user profile.

The protocol is UTF-8 newline-delimited JSON:

```json
{"type":"ready"}
{"type":"change","kind":"update","path":"folder/note.md"}
{"type":"change","kind":"rename","path":"new.md","oldPath":"old.md"}
{"type":"offline","reason":"IOException"}
{"type":"rescan","reason":"reconnected"}
{"type":"rescan","reason":"overflow"}
{"type":"heartbeat"}
```

Change kinds are `create`, `update`, `delete` and `rename`. `ready` follows successful attachment and occurs once per helper process. Reattachment emits `rescan/reconnected`. Starting reconciliation after attachment allows incoming events to be retained during the initial scan.

The helper uses a 16 KiB notification buffer and an event queue capped at 2,048. Buffer loss or queue overflow requests reconciliation. Heartbeats occur every two seconds, and a root-access probe occurs every five seconds. Attachment retries back off from one to thirty seconds. These probes do not enumerate the vault.

The bridge limits pending output to 1 MiB, checks liveness every five seconds and terminates its own helper after thirty seconds without a protocol message. Exits and helper-source read failures receive bounded-backoff retries. Pausing closes stdin; after a two-second grace period the bridge terminates only its own child. Helper threads observe stdin EOF and the original parent process handle, including when a network operation is blocked.

## Index reconciliation

Startup and safety scans run a hidden, disposable reader with four concurrent directory handles. It checks attributes and resolved paths on opened handles, skips reparse points and reads FILE_FULL_DIR_INFO pages including change time. A nonzero exit, 60 s timeout, output over 16 MiB, invalid path, duplicate or missing count trailer discards the batch. The standard JavaScript walk then starts from the root. Stop and disconnect cancel the child. Due events can run on the serialized queue while the reader is working.

Startup reuses loaded entries with exact paths, matching types and valid timestamps. Files also require matching size and mtime, including Obsidian's millisecond rounding. Safety checks additionally require an unchanged previously confirmed signature. Standard walks check files separately. All updates retain ancestor checks and adapter queue guards. Startup falls back to full confirmation if the reader fails.

After enumeration succeeds, the scan services expired debounce batches between sibling checks and every 16 entries during application. This runs inside the same serialized operation. Event batches cannot interrupt themselves. Events arriving at the end drain after the scan. Forced scans retain their own plan and counts, so they can confirm the same file again. Scan duration includes any interleaved event work.

Paths retain their real filename case and are supplied separately in Obsidian's normalized form. The engine rejects absolute paths, traversal, Windows alternate streams, control characters and ambiguous trailing dots/spaces. It ignores dot-prefixed path components and excludes symlinks and junctions by checking ancestors with `lstat`.

File events are debounced into one work queue. Each batch partitions one inventory by the outermost affected paths. Standard periodic checks inspect up to 16 sibling files after validating the parent chain. Any file requiring reconciliation gets a fresh full path check. Directory events include descendants because native notifications need not enumerate every child of a renamed directory. Reconnect, overflow and manual requests force a complete reconciliation. A directory changing during enumeration can request a bounded retry.

Event planning also checks up to 16 consecutive siblings together. It validates the shared parent chain first, settles outstanding reads on error and keeps the original event order. Actual adapter updates remain serialized, with a fresh full path check per entry.

The periodic safety scan defaults to **180 seconds after the previous scheduled scan finishes**. Its interval is configurable, and zero disables it. It enumerates the vault but applies only entries whose metadata changed, are absent, or are missing from the loaded index. This avoids repeatedly sending unchanged files through the host adapter. Metadata comparison is an optimization, not content hashing: a change that preserves compared metadata can require an event or a forced manual scan.

At most one full scan is in flight and one follow-up request is retained. Concurrent requests are coalesced; a forced manual/recovery request cannot be weakened into a metadata-only periodic request. A slow scan must not create an unbounded backlog.

Unconfirmed paths share one retry timer with delays of 1, 3 and 10 seconds. Each attempt enters the same serialized queue and checks the root, path and lifecycle again. Exhausted paths keep the result partial until resolved or invalidated. Timing uses a monotonic clock from the start of enumeration through index application. The panel consumes existing status changes and releases its callback when hidden.

A complete enumeration must succeed before its plan is applied. Missing entries are processed child-first and present entries parent-first. Root accessibility is checked before treating a path as absent. Permission errors, disconnects and partial traversal are not evidence of deletion. Disconnect, restart and unload invalidate the epoch, which is checked again inside each queued host operation.

The host integration uses `adapter.queue` and `adapter.reconcileFile` to update file inventory, metadata and views through Obsidian's normal pipeline. Only confirmed index entries (kind and file size/mtime where applicable) qualify for the next metadata shortcut. External renames are reconciled as disk state; they are not user-initiated Obsidian rename operations and do not promise internal-link rewriting.

## Open-note refresh

The active check starts when the helper is ready, including on reconnect. Only the safety timer waits for the initial inventory and open-view refresh. A failed read still permits a queued newer request in the same generation. CodeMirror can expose LF for CRLF files. Comparisons allow this representation while preserving raw disk data and exact edit, document and baseline identity checks.

The index and the visible editor can become stale independently. Content-change events schedule refreshes per open file, so an event for one note does not discard another note's pending refresh. A separate check **defaults to 5 seconds and inspects only the current active Markdown note**. Its interval is configurable, and zero disables it. It does not enumerate the vault or periodically read every open note.

Only a timer check of a single source view at least 1 MiB in size can reuse a clean disk comparison. A weak entry keyed by editor binds the saved baseline, file, view, document, edit version and metadata signature. The first check after 30 seconds reads the full content again even if the signature matches. Loss of connectivity invalidates the entries. Focus requests on the same editor share an in-flight focus read. Explicit refreshes and native events still supersede a pending read and bypass reuse.

The editor refresh captures the view, file and editor identities, the saved-content baseline and an edit-version marker before asynchronous disk access. It checks dirty/saving state and available host baseline information, including `lastSavedData`, and verifies the identities, baseline, edit version and plugin lifecycle again before applying the result. A switch to another note, typing during the read, save in progress or lifecycle change invalidates that attempt.

For a view that is still safe to refresh, the plugin calls the host's `setData(fresh, false)` path. It does not force replacement with `editor.setValue`. If local input is dirty or its safety baseline cannot be established, it preserves the input and skips the refresh. It reports a conflict only when a known baseline allows it to confirm differing disk content. This is conflict avoidance, not a merge or a guarantee that other software cannot write the file.

The host interfaces were exercised with Obsidian 1.13.7 and 1.16.2 on different plugin revisions. Method-presence checks cannot prove semantic compatibility with future versions. Actual UI acceptance remains separate from simulated-host tests; see [VALIDATION.md](VALIDATION.md).

## Data boundaries

The native protocol contains relative paths and status, not document text. Index reconciliation reads directory entries and metadata; the guarded editor refresher reads the affected note. Obsidian may read content while updating its index. Vault Watch does not directly write, move or delete source notes. Floating New Note creates a note only in response to the user's button action.

Settings use Obsidian's plugin data mechanism. Diagnostics use short error codes; raw helper stderr is discarded to avoid displaying private paths. The plugin does not alter NAS configuration, synchronization services, registry keys, PowerShell execution policy or network credentials.

Lifecycle checks cannot retract an operation already inside Obsidian, and this is not a filesystem transaction. A network failure can still race with host work. Validation must preserve this limitation rather than infer universal reliability from one successful run.
