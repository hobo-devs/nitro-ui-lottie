# 0007. Store props, apply in afterUpdate

## Status

Accepted

## Context

v7 applied each prop as it arrived. That built the animation more than once per commit and lost
state when props came in a different order. v8 changed this: setters only store, and
`afterUpdate()` applies everything once per batch.

v8 also used sentinels: `''` meant "no source" and `-1` meant "no frame" in `play`. React
Native sends `null` when a prop goes from set to unset, and Nitro's `std::optional` converter
throws on `null`, so v8 could not send "absent".

The NitroUI renderer calls each setter and then `afterUpdate()` once per React commit, also on
creation. NitroUI setters never send `null`.

## Decision

- Setters only store. In Swift and Kotlin the props are plain stored properties.
- `afterUpdate()` applies the batch. It sets the resize mode (and, on Android, the cache flag),
  picks the source, loads it if it changed, and otherwise calls `applyCompositionDependent()`.
  The composition-loaded hook also calls `applyCompositionDependent()`.
- `undefined` means absent. Optional props are `string | undefined` and native `nil` / `null`.
  `play(startFrame?, endFrame?)` takes optional numbers. The `''` and `-1` sentinels are gone.
- The wrapper always sends every prop, with defaults applied, so a prop that goes from set to
  unset resets native to the default.
- Source precedence when more than one is set is json > name > dotLottie > url
  (`pendingSource()` on both platforms).

## Consequences

- One load and one apply per commit, independent of setter order.
- New props need a stored property, a line in `afterUpdate()` or `applyCompositionDependent()`,
  and a setter in `nativePropSetters`. A missing setter fails typechecking.
- Array props are compared by value in the wrapper (`sameEntries`), because the renderer compares
  arrays by element identity.
- Phase 1: `renderMode`, `imageAssetsFolder`, the filters and the Android-only flags are stored
  but not yet applied in `afterUpdate()`. `cacheComposition` is applied on Android and for named
  sources on iOS.
