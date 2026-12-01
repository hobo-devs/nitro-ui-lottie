# 0006. No thread hops

## Status

Accepted. ADR 0014 sets how callbacks are called (Android `callOnUI`, which queues while the
runtime is detached). ADR 0015 lets a composition parse off the main thread; its result is still
applied on the main thread.

## Context

In React Native, Nitro methods are direct JSI calls on the JS thread. Lottie calls must run on
the main thread. So v8 wrapped the four imperative commands (`play`, `reset`, `pause`,
`resume`) in a helper: `onMain` with `DispatchQueue.main.async` on iOS, and `onUiThread` with
`Handler(Looper.getMainLooper()).post` on Android. The helpers ran the body directly when the
call was already on the main thread, and hopped only when it was not. v8 prop setters and
`afterUpdate()` already ran on the main thread.

In NitroUI, JavaScript runs on the UI thread. Setters, `afterUpdate()`, methods and callbacks
all run there, synchronously.

## Decision

Remove the hops. The native files call Lottie directly from setters, `afterUpdate()` and the
methods. The spec comment in `NativeLottieView.nitro.ts` states the rule: "Never hop threads to
apply a prop or run a method."

## Consequences

- A method takes effect before it returns. For example, `pause()` stops the animation before the
  next line of JavaScript runs.
- Callbacks are called with `callSync` (iOS) and `callSync()` (Android), with no queueing.
- Code that blocks in a setter, a method or a callback blocks the UI. Keep that code short.
- If NitroUI ever runs JavaScript off the UI thread, this decision must be revisited.
