# 0014. Callback timing

## Status

Accepted

## Context

NitroUI renders synchronously on the main thread. On creation the renderer calls the prop
setters and `afterUpdate()` from `createInstance`, in React's render phase. Refs attach later, in
the commit phase. A synchronous load (iOS JSON or name, or an Android cache hit) therefore reports
`onAnimationLoaded` or `onAnimationFailure` before the wrapper's ref exists, and
`ref.current?.play()` inside the callback does nothing.

We looked for a native post-commit or ref-attach hook in `nitro-ui-renderer`
(`src/NitroRendererHostConfig.ts`). There is none: `finalizeInitialChildren()` returns `false`, so
React never calls `commitMount`, and `resetAfterCommit()` only runs layout. The `View` spec has
only `afterUpdate()`.

React itself has a synchronous hook that runs after refs attach: layout effects. They run in the
commit phase, in the same main-thread turn as the render.

The maintainer prefers synchronous mechanisms. Native lists bind cells synchronously while the
user scrolls (`List.tsx` calls `renderer.flushSync` from the native cell callback), so a callback
posted to a later turn would arrive after the cell is on screen, possibly for a cell that was
already bound again to another item.

## Decision

Callbacks are synchronous. The wrapper handles the case where the ref is not attached yet.

Native code (both platforms):

- Calls `onAnimationFinish`, `onAnimationFailure` and `onAnimationLoaded` synchronously on the
  main thread when the event happens, also from inside `afterUpdate()` or a method. It never
  posts a callback to a later main-loop turn.
- Reads the callback property when the event happens. The wrapper sets the properties to
  `undefined` on unmount, so an event after unmount reaches nothing.
- Keeps a `loadGeneration` counter, increased on every source change (also a clear). An
  asynchronous load result, success or failure, is applied and reported only when its generation
  is still current. A stale result is dropped without a callback.
- Calls a callback this way:
  - iOS: `do { try callback.callSync(arguments) } catch { UIErrorHandler.report(error) }`.
    `UIErrorHandler` is public in `NitroUIRenderer`.
  - Android: `callback.callOnUI(arguments)` from `com.margelo.nitro.core` (`CallbackDispatch.kt`).
    It runs `RuntimeResources.whenActive { callSync(...) }` and reports a thrown error to
    `GlobalErrorHandler` as `NATIVE_CALLBACK`. `whenActive` runs the call at once while the
    runtime is active, queues it while the runtime is detached, and drops it once the runtime is
    closing or closed. `callOnUI` is `internal` to nitro-ui-core, but `nitro-ui-runtime` compiles
    every module's Kotlin into one Gradle module, so it is visible here. nitro-ui-navigation uses
    it the same way (`HybridNavigationStack.kt`).

The wrapper (`src/LottieView.tsx`, `NativeEvents`):

- Passes three stable functions to native, once.
- Queues events until a layout effect attaches the native view. The effect runs again whenever
  the native view is created or removed (the wrapper renders no native view while `source` is
  missing). It is declared after `useImperativeHandle`, so the user's ref is set when it delivers
  the queue.
- After that, it calls the latest user callbacks at once. It stores them during render, because
  a rebind commit can fire an event from `commitUpdate`, before any effect of that commit runs.
- When the native view goes away (unmount, or `source` becomes missing), it clears the native
  callback properties, to break a cycle through a callback that captures the view, and queues
  again for a native view created later. It sets the properties again on a remount.

Prop application and rendering stay synchronous. Nothing here posts work to a later turn.

## Consequences

- `onAnimationLoaded` can call `ref.current?.play()`, also for a synchronous load on creation.
- Native agents have one rule: call at once, guard asynchronous results with `loadGeneration`.
- A callback can run while JavaScript is inside a native call (for example `onAnimationFinish(true)`
  from inside `play()`). A handler that calls `play()` again from `onAnimationFinish(true)`
  recurses. This is a user error, but the README must say it.
- If a render is computed but not committed, the stored "latest" callbacks belong to that render
  until the next one. NitroUI renders synchronously, so this window is small.
- If a later nitro-ui-renderer adds a native post-commit hook, we can revisit this record.
