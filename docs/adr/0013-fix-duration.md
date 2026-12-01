# 0013. Fix `duration`

## Status

Accepted

## Context

`duration` sets how long one run of the animation takes, in milliseconds. v7 computes:

```ts
speed = Math.round(((source.op / source.fr) * 1000) / duration)
```

v8 copied this on purpose and lists it as bug 1 in its `ARCHITECTURE.md`:

- Speed is rounded to an integer. Any `duration` that does not divide the natural length gives
  the wrong speed. A `duration` longer than twice the natural length rounds to `0` and freezes
  the animation.
- It works only for animation objects. For names and URLs, `duration` does nothing.

The formula also uses `op / fr` and ignores `ip`, so it is wrong when the animation does not
start at frame 0. v8 does not list this.

For names, URLs and dotLottie, only native code knows the composition, and only after it loads.

## Decision

`duration` is a native prop: `duration: number | undefined`, in milliseconds.

- `undefined` means "use `speed`".
- The wrapper passes `duration` through. It sends `undefined` for `0`, negative and non-finite
  values. The v7 speed math is removed from `src/LottieView.tsx`.
- When `duration` is set, native code ignores `speed` and uses:

  ```text
  effectiveSpeed = compositionDurationMs / duration
  ```

  with no rounding, for every source kind.
- `compositionDurationMs` is the real length of the loaded composition. It is
  `(endFrame - startFrame) / frameRate`, so it already accounts for `ip` and `op`:
  - iOS: `LottieAnimation.duration` is in seconds, so use `animation.duration * 1000`.
  - Android: `LottieComposition.getDuration()` is already in milliseconds.
- Native code applies `effectiveSpeed` where it applies `speed`, with the other
  composition-dependent props. A newly loaded composition and a change of `duration` or `speed`
  both recompute it. A run in flight takes the new speed.
- `play(startFrame, endFrame)` does not change the formula. `duration` is the length of the whole
  composition, not of the played range.
- On Android a reversed range plays with a negative applied speed (see the spec). The sign comes
  from the range; `effectiveSpeed` gives the magnitude.

## Consequences

- This is a breaking change from v7 and v8 and must be noted in the changelog: the speed is no
  longer rounded, uses `ip`, and works for every source kind.
- Until a composition is loaded, `duration` has no effect, because there is nothing to play.
