# 0019. Performance test methodology

## Status

Accepted

## Context

NitroUI runs JavaScript on the main thread and binds native list cells synchronously. The port
claims that `LottieView` is correct in recycled lists and cheap on the main thread. Phase 3 makes
the claim measurable with the example app's Performance tab. This record says what the tests
measure, how, on which devices, and what the numbers do not tell.

## Decision

**Tools.**

- `example/Modules/PerfHud` is an app-local Nitro module. It is not part of the package. One
  native monitor is shared by all callers.
  - Frames: iOS `CADisplayLink` (`.common` mode, preferred rate = maximum), Android
    `Choreographer.FrameCallback`. A frame interval is the time between two callbacks. A dropped
    frame is a refresh period with no callback: `round(interval / period) - 1`. The callbacks run
    on the main thread, so the numbers show main-thread stalls. They do not show render-server or
    GPU stalls.
  - Main-thread busy time: iOS, a main run loop observer (time from `afterWaiting` to
    `beforeWaiting`); Android, the main `Looper`'s message logging (time between
    `>>>>> Dispatching` and `<<<<< Finished`). The Android printer costs a string per message.
  - Memory: iOS `phys_footprint` (`task_info`), Android `Debug.getPss()`. The HUD reads Android
    PSS on a background thread once a second; a recording reads it at its start and end.
  - Auto-scroll moves the largest visible `UICollectionView` or `RecyclerView` by
    `speed × frame interval` on each frame callback, so the distance per second is fixed even when
    frames drop. There is no scroll API in `List`, so the module finds the native view.
- The library's debug counters (ADR 0018) give parse, cache, stale-result and view counts.
- JavaScript measures what React does: bind time is row render start to the row's layout effect,
  which includes the native setters and `afterUpdate()`. Event counts come from the callbacks.
- Each Run logs one `[perf-result] {json}` line (`os_log` category `JavaScript` on iOS, logcat
  tag `NitroUI` on Android). The baseline below comes from these lines.

**Tests** (Performance tab, each with a Run button and a summary card):

| Test | Scenario | Pass criteria |
| --- | --- | --- |
| Recycled list | 600 rows, `autoPlay` + `loop`, `recyclingKey` = the row index, sources from a hash of the index (3 JSON files, a remote JSON URL in 1 of 10 rows, a broken URL in 1 of 25); auto-scroll 1500 pt/s for 10 s | 0 stale events: a finish, a second load for one binding, a load for the broken URL, a failure for a good source. Every same-source rebind (a row with the same source as the cell's previous row) gets its own load or failure event, so it replays. Off-screen playing 1 s after the scroll stops: 0 on Android, at most 1 on iOS (see below). |
| Recycled list, control | The same run with a plain view in place of each LottieView (the LottieView toggle) | Comparison only |
| Cache on vs off | Same list, JSON rows only, once with `cacheComposition` on and once off | Comparison only |
| Grid stress | N looping Watermelon views, N = 1, 10, 25, 50, 100; 4 s each after 1.5 s | Comparison only |
| Mount/unmount churn | 50 cycles: mount 50 views, 2 frames, unmount, 1 frame | No view left in the window; none playing when not visible |
| Prop storm | `progress` set from `requestAnimationFrame` on 1 and 10 views for 10 s | Comparison only |
| Source swap | One view; source changes every 50 ms (and 16 ms) for 10 s between JSON, URL, dotLottie, name, bundle-relative dotLottie and a broken URL; `cacheComposition` off; 4 s to settle | 0 stale or out-of-order events; the last source loads exactly once |
| Render modes | 9 LottieLogo1 views in AUTOMATIC, HARDWARE, SOFTWARE; 5 s each | Comparison only |

**Devices.** iPhone 17 simulator (iOS 27.2) and a Pixel 9 Pro emulator (Android 17, API 37),
both on an Apple M1 Pro Mac with 32 GB. Debug builds, Metro dev server attached. Both simulators
run at 60 Hz. Each test ran once per platform unless noted; the two devices did not run tests at
the same time.

## Baseline (2026-12-02, debug, simulator and emulator)

One clean pass per platform after the last code change: each app relaunched, each test run once.
The Android recycled-list rows come from a second run, because the first runs after a launch
showed 79 to 100% main-thread busy time on Android, also for the control without Lottie
(start-up work, not the test). That second run came after the churn test, with about 1,000
unmounted views still alive and 458 MB in use.

The "Recycled list" rows (with Lottie) were measured again on the same day, after the rows started
to pass `recyclingKey` and after the iOS review fixes (ADR 0017). Each app was relaunched; iOS
uses one run, Android the second run after a launch, for the reason above. The control and the
cache on/off rows are from the first pass, before the rows passed `recyclingKey`.

| Test | Metric | iOS simulator | Android emulator |
| --- | --- | --- | --- |
| Recycled list | FPS · dropped frames · main thread busy | 56.8 · 35 · 28% | 59.9 · 1 · 30% |
| | Bind time avg / p95 / max | 2.1 / 2.8 / 3.9 ms | 3.4 / 5.2 / 6.2 ms |
| | Rows bound | 198 | 198 |
| | Same-source rebinds · replayed | 13 · 13 | 119 · 119 |
| | Loaded / failed events | 190 / 8 | 190 / 8 |
| | Stale events | 0 | 0 |
| | Off-screen playing: max while scrolling / 1 s after | 2 / 1 (1 s after was 2 in 4 of 6 runs) | 1 / 0 |
| | Loads: main thread / background / cache hit | 0 / 8 / 190 | 0 / 8 / 190 |
| Recycled list, control (plain view, no Lottie) | FPS · dropped · busy | 60.1 · 0 · 19% | 60.1 · 0 · 22% |
| | Bind time avg / p95 / max | 2.2 / 3.4 / 3.8 ms | 1.7 / 2.6 / 4.3 ms |
| Cache on | FPS · dropped · busy | 57.5 · 27 · 27% | 59.9 · 1 · 27% |
| | Bind avg / p95 | 2.1 / 2.8 ms | 2.7 / 5.2 ms |
| | Load latency p50 / p95 | 1.5 / 2.2 ms | 3.4 / 5.1 ms |
| | Main-thread loads (time) | 0 (0 ms) | 0 (0 ms) |
| Cache off | FPS · dropped · busy | 54.1 · 63 · 38% | 59.9 · 1 · 27% |
| | Bind avg / p95 | 7.1 / 11.8 ms | 1.9 / 2.7 ms |
| | Load latency p50 / p95 | 6.6 / 11.1 ms | 18.7 / 21.9 ms |
| | Main-thread loads (time) | 182 (1,008 ms) | 0 (80 background loads) |
| Grid stress | N = 1 / 10 / 25 / 50 / 100: FPS | 60.0 / 60.0 / 60.2 / 59.2 / 60.0 | 60.0 / 60.2 / 60.0 / 60.2 / 59.9 |
| | N = 1 / 10 / 25 / 50 / 100: main thread busy | 2 / 2 / 1 / 3 / 2% | 17 / 17 / 20 / 29 / 71% |
| Mount/unmount churn | Cycle time avg (50 views) | 310 ms | 100 ms |
| | FPS · dropped · busy | 9.7 · 781 · 92% | 29.9 · 153 · 83% |
| | In window before → after · playing but not visible after | 0 → 0 · 0 | 1 → 1 (the Playground tab) · 0 |
| | Views alive before → after → +3 s | 101 → 1,104 → 1,104 | 125 → 1,038 → 1,038 |
| | Memory before → +3 s after | 154 → 626 MB | 246 → 445 MB |
| Prop storm, 1 view | Update avg / p95 / max | 2.3 / 3.7 / 5.7 ms | 2.6 / 3.5 / 6.1 ms |
| | FPS · dropped | 60.1 · 0 | 60.0 · 0 |
| Prop storm, 10 views | Update avg / p95 (per view avg) | 2.4 / 2.9 ms (0.24 ms) | 3.8 / 4.9 ms (0.38 ms) |
| | FPS · dropped | 59.6 · 5 | 59.9 · 1 |
| Source swap, 50 ms | Changes · loaded / failed | 200 · 171 / 28 | 196 · 164 / 27 |
| | Stale events · last source loaded once | 0 · yes | 0 · yes |
| | Loads abandoned / stale results dropped | 1 / 1 | 5 / 0 |
| | Main-thread loads (time) | 86 (352 ms) | 0 |
| Source swap, 16 ms (Android only) | Stale events | not run | 0 in 11 runs after the fix (about 4,000 changes) |
| Render modes | AUTOMATIC / HARDWARE / SOFTWARE main thread busy | 1 / 1 / 18% | 14 / 13 / 21% |
| | FPS, every mode | 60.0 | 60.0 to 60.2 |

## Release build, Pixel 7a (2026-12-02)

**Device.** Google Pixel 7a (Tensor G2), Android 17 (API 37), user build `DP11.261030.003`.
Smooth Display is on: the panel changes between 60 and 90 Hz. The HUD read 90 Hz at the start of
every run below. At 90 Hz one frame is 11.1 ms, so FPS and dropped frames are not directly
comparable with the 60 Hz baseline. The HUD counts a dropped frame against the 90 Hz period, so
a 16.7 ms interval while the panel is briefly at 60 Hz also counts as one drop.

**Build.** `bun run nitro-ui android --build-only --release --abi arm64-v8a` from `example/`
(commit `7fba622`), then `adb install -r`. Release variant, Hermes bytecode bundle embedded in
the APK, no dev server. The release build type signs with the debug keystore (template default).
Build time 2 min 13 s; the APK is 31 MB (arm64-v8a only).

**Two kinds of runs.**

- **Release.** The APK as built. Every timing, frame, memory and JavaScript-counted value
  (stale events, rebinds, loaded/failed, last source loaded once) comes from these runs.
- **Release, debuggable.** The same build with `isDebuggable = true` added for this run only
  (not committed). The debug counters (ADR 0018) are on only in a debuggable app, so the rows
  marked "(debuggable)" come from this build: off-screen playing, views in window and alive, and
  load counts. Timing from this build is not used: the churn cycle took about 118 ms against
  54 ms in the release build.

Each test ran once in the release build, in the order of the table. The app was relaunched
after the Playground smoke test, so the list row is the first run after a launch (the emulator
baseline used the second). Render modes ran three times (see the findings).

| Test | Metric | Pixel 7a, release (90 Hz) | Android emulator, debug (60 Hz) |
| --- | --- | --- | --- |
| Recycled list | FPS · dropped frames · main thread busy | 90.0 · 3 · 41% | 59.9 · 1 · 30% |
| | Bind time avg / p95 / max | 3.8 / 6.2 / 15.0 ms | 3.4 / 5.2 / 6.2 ms |
| | Rows bound | 194 | 198 |
| | Same-source rebinds · replayed | 117 · 117 | 119 · 119 |
| | Loaded / failed events | 186 / 8 | 190 / 8 |
| | Stale events | 0 | 0 |
| | Off-screen playing: max while scrolling / 1 s after (debuggable) | 0 / 0 | 1 / 0 |
| | Loads: main thread / background / cache hit (debuggable) | 0 / 8 / 186 | 0 / 8 / 190 |
| Recycled list, control (plain view, no Lottie) | FPS · dropped · busy | 90.0 · 4 · 25% | 60.1 · 0 · 22% |
| | Bind time avg / p95 / max | 1.7 / 2.7 / 3.6 ms | 1.7 / 2.6 / 4.3 ms |
| Cache on | FPS · dropped · busy | 90.3 · 1 · 40% | 59.9 · 1 · 27% |
| | Bind avg / p95 | 3.6 / 5.7 ms | 2.7 / 5.2 ms |
| | Load latency p50 / p95 | 2.4 / 4.8 ms | 3.4 / 5.1 ms |
| Cache off | FPS · dropped · busy | 90.0 · 3 · 46% | 59.9 · 1 · 27% |
| | Bind avg / p95 | 1.8 / 2.5 ms | 1.9 / 2.7 ms |
| | Load latency p50 / p95 | 14.5 / 21.3 ms | 18.7 / 21.9 ms |
| Grid stress | N = 1 / 10 / 25 / 50 / 100: FPS | 90.5 / 90.2 / 90.2 / 90.4 / 90.2 | 60.0 / 60.2 / 60.0 / 60.2 / 59.9 |
| | N = 1 / 10 / 25 / 50 / 100: main thread busy | 18 / 35 / 41 / 56 / 73% | 17 / 17 / 20 / 29 / 71% |
| Mount/unmount churn | Cycle time avg (50 views) | 54 ms (57 and 55 ms in 2 later runs) | 100 ms |
| | FPS · dropped · busy | 56.0 · 107 · 91% | 29.9 · 153 · 83% |
| | In window before → after · playing but not visible after (debuggable) | 1 → 1 · 0 (2 runs) | 1 → 1 · 0 |
| | Views alive before → after → +3 s (debuggable) | 1 → 553 → 553; 1 → 939 → 939 | 125 → 1,038 → 1,038 |
| | Memory (PSS) before → +3 s after | 240 → 374 MB | 246 → 445 MB |
| Prop storm, 1 view | Update avg / p95 / max | 2.7 / 4.0 / 15.7 ms | 2.6 / 3.5 / 6.1 ms |
| | FPS · dropped | 90.2 · 2 | 60.0 · 0 |
| Prop storm, 10 views | Update avg / p95 (per view avg) | 3.5 / 4.4 ms (0.35 ms) | 3.8 / 4.9 ms (0.38 ms) |
| | FPS · dropped | 90.2 · 5 | 59.9 · 1 |
| Source swap, 50 ms | Changes · loaded / failed | 198 · 157 / 27 | 196 · 164 / 27 |
| | Stale events · last source loaded once | 0 · yes | 0 · yes |
| Source swap, 16 ms | Changes · stale events · last source loaded once | 450 · 0 · yes | 0 in 11 runs |
| Render modes | AUTOMATIC / HARDWARE / SOFTWARE main thread busy | 27 / 26 / 48% (2nd run 31 / 29 / 45%) | 14 / 13 / 21% |
| | AUTOMATIC / HARDWARE / SOFTWARE FPS · dropped | 85.0 · 54 / 86.2 · 43 / 90.3 · 2 (2nd run 86.2 · 39 / 87.0 · 29 / 89.6 · 5; 3rd run 86.0 · 42 / 88.4 · 16 / 89.8 · 3) | 60.0 to 60.2 |

Screenshots: `docs/screenshots/pixel7a-playground.png`, `pixel7a-recycled-midscroll.png`,
`pixel7a-recycled-result.png` and `pixel7a-grid.png`. The status bar is cropped. The result
screenshot is from the release build, so its green "Off-screen playing 0 / 0" is not a
measurement (see "Release harness" below); the measured 0 / 0 comes from the debuggable build.

### Findings on the device

- **Pass criteria.** All pass. Recycled list: 0 stale events, 117 of 117 same-source rebinds
  replayed, 0 off-screen views playing while scrolling and 1 s after (debuggable build). Churn: 1
  view in the window before and after (the Playground), none playing when not visible. Source
  swap: 0 stale or out-of-order events at 50 ms and 16 ms, and the last source loaded once.
- **Smoke test.** The JSON source plays; remote JSON URL and remote dotLottie load; `colorFilters`
  `'**'` and per-keypath both render; `pause()` holds the frame (two screenshots 1 s apart match),
  `resume()` and `reset()` work; `play(120, 30)` with loop off plays backwards and sends
  `onAnimationFinish(false)` after 3.0 s (90 frames at 30 fps). No crash and no error from the app
  process in any run.
- **Frames.** Every list, grid, prop-storm and swap run holds 90 fps with at most 5 dropped frames
  in 10 to 14 s. The phone does 1.5 times as many frames per second as the emulator, so the busy
  time is higher: 41% for the list against 30%.
- **Lottie's share of the list cost.** Same as on the emulator: with Lottie the bind takes
  2.1 ms more (3.8 against 1.7 ms) and the main thread is 16 points busier (41% against 25%), but
  the dropped frames are the same (3 against 4).
- **Cache.** As on the emulator, a miss parses in the background: the bind stays cheap (1.8 ms)
  and only the load latency grows (14.5 ms p50). A cache hit binds slower (3.6 ms), likely because the
  load finishes inside the bind (not measured).
- **Grid stress.** 100 looping views hold 90 fps, with the main thread 73% busy. That leaves little
  room for other work at 100 views.
- **Churn.** A cycle of 50 views takes about 55 ms (1.1 ms per view mounted and removed). Mounting
  50 views in one commit still drops frames, as on the emulator.
- **Render modes.** SOFTWARE costs the main thread most (43 to 48%) and drops almost no frames.
  AUTOMATIC and HARDWARE show 16 to 54 "dropped" frames in 5 s in all three runs, with only 26 to
  31% busy time and a p95 of 16.7 ms, which is one 60 Hz period. The numbers fit 16.7 ms
  intervals, not missed frames: 54 such intervals give 85 fps (measured 85.0), while 54 missed
  frames would give 79 fps. A poll of the active display mode during the third run saw the panel
  at 60 Hz in 5 of 60 samples. So most of these drops are Smooth Display changing to 60 Hz for
  short periods, not main-thread stalls. We did not find why this happens with the hardware
  paths and not with SOFTWARE. The emulator runs at a fixed 60 Hz and cannot show it.
- **Example app, not the library.** On this phone the section headers "SOURCE" and "METHODS" in
  the Playground lose their last letter ("SOURC", "METHOD"). The accessibility text is complete.
  This is text measurement in the renderer or the example's `Section`. We did not look into it.
- **Release harness.** In a release build the counters are off. The list summary then shows
  "Off-screen playing 0 / 0" with a green verdict, and the churn rows show "–" with a green verdict.
  These are not measurements. Use a debuggable build for those rows, as above.

### Renderer `dispose()` experiment

Data for margelo/nitro-ui#423. The renderer's `detachDeletedInstance` has `instance.dispose()`
commented out. For this experiment only, the call was turned on in the installed copy of
`nitro-ui-renderer` (`src/NitroRendererHostConfig.ts`) and the release app was built again. A plain
JS bundle confirmed that the call was in the build. The patch is not committed, and the phone ends
on the unpatched build (the bundle hash matches the first release build). The app was relaunched
before each churn run. Memory is PSS. "+15 s" is `dumpsys meminfo` about 15 s after the run.

| Churn, 50 × 50 views | Without `dispose()` (2 runs) | With `dispose()` (2 runs) |
| --- | --- | --- |
| Cycle time avg (release) | 56.9 / 55.2 ms | 60.1 / 57.7 ms |
| FPS · dropped · busy (release) | 52.7 · 116 · 92%; 54.3 · 110 · 93% | 49.9 · 135 · 90%; 51.9 · 119 · 92% |
| Memory before → +3 s after (release) | 149 → 324 MB; 149 → 297 MB | 148 → 234 MB; 148 → 459 MB |
| Memory (PSS) at +15 s (release) | 291 MB; 305 MB | 223 MB; 209 MB |
| Views alive before → after → +3 s (debuggable) | 1 → 553 → 553; 1 → 939 → 939 | 1 → 931 → 931; 1 → 488 → 488 |
| In window after · playing but not visible (debuggable) | 1 · 0 | 1 · 0 |
| Recycled list with `dispose()` (debuggable, then release) | | 0 stale, 117 of 117 replayed, off-screen 0 / 0; release 90.3 fps, 1 dropped |

- **Memory.** At +15 s the app used about 80 MB less PSS with `dispose()` (216 against 298 MB
  average, 2 runs each). The +3 s values vary too much to compare (234 and 459 MB with the
  patch). Two runs per side is not enough to state a size; it shows a direction.
- **Cost.** A cycle takes about 3 ms longer with `dispose()` (about 5%), with a few more dropped
  frames. This is within the run-to-run spread of 2 runs.
- **Views alive.** The counter does not change. It counts the Kotlin view objects, which likely
  stay until the Java garbage collector runs, with or without `dispose()` (not verified). The Lottie view's
  `dispose()` releases its composition at once, which would fit the lower PSS. We did not check
  in a trace that each removed view got the call.
- **Errors.** None. No crash, no exception and no error or warning on the `NitroUI` tag in any
  run, and no sign of the yoga-node problem of the earlier attempt (PR #345). The recycled list
  kept 0 stale events with the patch.

### Not covered

- iOS on a device. There is no physical iPhone here, so iOS has only simulator numbers.
- Other Android phones, a 60 Hz panel, low-end devices, and long runs with heat build-up. The
  thermal status, read once after the render-modes runs, was 0 (none).
- Repeated runs: each test ran once in the release build, except render modes (3) and churn (3
  without the patch).
- Render-thread and GPU frame drops: the HUD sees the main thread only. No Perfetto trace was
  taken.
- The counter rows come from a debuggable build of the same code, not from the shipped build.

## Findings

- **Recycling is correct.** No stale event in any list run on either platform, and none in the
  swap runs after the Android listener fix. A rebind shows the new animation or nothing while it
  loads; the screenshots show no old frame. The stale-event checks are invariants (one load per
  binding, no load for the broken URL, no failure for a good source, no finish for a looping
  row). The row-index check cannot fire by construction: the wrapper always calls the callbacks
  of the latest render. With `recyclingKey`, every same-source rebind reloaded and got its own
  `onAnimationLoaded` (13 of 13 on iOS, 119 of 119 on Android). An iOS run with the key removed
  gave 13 · 0, so the check finds a row that keeps the previous item's run.
- **Lottie's share of the list cost** (first pass, before `recyclingKey`). The control list (same
  rows, a plain view in place of the LottieView) binds in about the same time on iOS (2.2 ms
  against 2.0 ms), so the bind cost is the
  row's React work. With Lottie, iOS drops 27 frames in 10 s against 0 and the main thread is 6
  points busier; that work happens outside the bind (likely Core Animation setup when the new layers are
  first displayed; not measured). On Android a Lottie row binds about 1 ms slower and drops 1 frame.
  With `recyclingKey` the Android bind average went from 2.6 to 3.4 ms, and 119 of 198 binds
  now reload the same source; we did not measure how much of the difference comes from the reload.
  The iOS bind time did not change (13 reloads).
- **Off-screen rows.** Android pauses every reused row. On iOS the list keeps about one more cell
  in the window than it shows (at rest: 9 cells bound, 8 visible), and that cell plays. While
  scrolling at most 2 such views played at once. A second after the scroll stopped, the first pass
  saw 1; in the second pass 4 of 6 runs saw 2 (with and without `recyclingKey`), which is above
  the target of 1. We did not find which cell the second one is. The off-screen work stays
  bounded and does not grow with the list. We did not determine whether that
  cell is a prefetched cell or a reused cell that UIKit keeps hidden in the window (ADR 0015 asked
  this): the counters cannot tell them apart. After the list gets shorter (the summary card pushes
  it down), up to 5 cells stay in the window outside the list's bounds and play until the next
  scroll. With the default Core Animation engine this costs the main
  thread nothing; with `renderMode: 'SOFTWARE'` it does. The library has no signal for it.
- **Cache.** On iOS a cache miss parses on the main thread: about 5.5 ms per JSON row in the
  simulator, which raises the bind time from 2 to 7 ms and doubles the dropped frames. Android
  parses misses in the background, so the bind stays cheap and only the load latency grows.
- **Mount cost.** Creating and removing a view costs about 6 ms on iOS (simulator) and 2 ms on
  Android (emulator). Mounting 50 views in one commit drops frames on both.
- **Memory after unmount.** The renderer does not call `dispose()`, so unmounted views stay
  alive until the JavaScript garbage collector frees their hybrid objects. After the churn test
  about 1,000 views (of 2,500) were still alive on both platforms, an estimated 0.5 MB each on iOS (memory delta divided by alive views). None
  of them were in a window or playing. The count drops when the collector runs: in two earlier
  back-to-back iOS runs it went 142 → 673 → 623, then 623 → 627, so it stays bounded, but the
  memory peak is high. A renderer that calls `dispose()` (ADR 0017) would release the
  composition at unmount.
- **Bugs found and fixed** (each in its own library commit):
  - Android: views of a popped navigation screen kept animating with no window (12 views seen).
    ADR 0016 has the cause and the fix.
  - Android: a load that finished just before `addListener()` sent `onAnimationLoaded` twice
    (seen twice in about 3,000 swaps). ADR 0016. The fix follows from the `LottieTask` source.
    In 11 later runs of the 16 ms swap the race path did not occur again (the debug counters
    showed no task that finished inside `addListener()`), so the runs show no regression but do
    not prove the fix.
  - Android: `textFiltersAndroid` crashed the app when the font was not in `assets/fonts/`.
    ADR 0016.
  - Android: `resume()` on a run in flight restarted the animator's clock. ADR 0016.
  - Android emulator, development only: after a hot update, an imported JSON module was
    `undefined` once (`LottieView needs source`). A relaunch fixed it. Not a library problem.

## Consequences

- Run the tests again after a change to the view, the wrapper or the renderer, on the same
  devices and build type, and compare with this table.
- Simulator and emulator numbers are not device numbers. The host CPU is much faster than a
  phone's, the simulator renders on the Mac GPU, both run at 60 Hz, and debug builds run
  unoptimized JavaScript with the development tools on. Use them to compare runs and to find
  regressions, not as absolute costs. Device numbers need a Release build on a physical phone
  (the `nitro-ui-performance` skill describes Instruments runs for iOS).
- The frame callbacks measure the main thread only. A frame that the render server or the GPU
  drops is not counted. Main-thread busy time on Android includes view drawing (the render thread
  is not counted).
- Memory readings depend on when the JavaScript and Java garbage collectors run. Compare trends
  across repeated runs, not one delta.
- The off-screen count uses geometry (window and clipping ancestors). Views covered by other
  views count as visible.
