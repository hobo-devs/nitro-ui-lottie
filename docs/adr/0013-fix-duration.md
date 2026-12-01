# 0013. Fix `duration`

## Status

Proposed (pending maintainer confirmation)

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

This port also notes that the formula uses `op / fr` and ignores `ip`, so it is wrong when the
animation does not start at frame 0. v8 does not list this.

The current port keeps the v7 behaviour. `src/LottieView.tsx` computes the same rounded value,
only when `source` is an object with `fr`, and skips `duration === 0`.

## Decision

Proposed: compute `speed = compositionDuration / duration` with no rounding, for every source
kind. `compositionDuration` is the natural length of the composition in milliseconds.

Open point: use `(op - ip) / fr * 1000` (the real length) or keep `op / fr * 1000` (as v7).

## Consequences

- This is a breaking change from v7 and v8 and must be noted in the changelog.
- For animation objects, JavaScript can compute the speed.
- For names, URLs and dotLottie, only native code knows the composition after load. This needs a
  native `duration` prop in the spec, applied in `applyCompositionDependent()` on both platforms.
- Until then, `duration` works only with animation objects.
