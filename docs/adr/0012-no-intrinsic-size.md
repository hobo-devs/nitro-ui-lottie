# 0012. No intrinsic size

## Status

Proposed (pending maintainer confirmation)

## Context

NitroUI lays out views with a layout node. A view can give the node a measure function to report
its own size, as the renderer's `HybridLabel` does.

The Lottie view has no measure function. iOS uses `LayoutNode()` and Android uses
`ViewState(view)` without a `measure` argument. Unless the layout gives the view a size, its size
is zero and it shows nothing.

v7 and v8 also had no intrinsic size. Their wrappers pass `style` through with no default size,
and their native views do not override `intrinsicContentSize` or `onMeasure`.

## Decision

Keep the v7 and v8 behaviour. The view has no intrinsic size. Users give it a size with `layout`,
for example `layout={{ width: 200, height: 200 }}`, or let flex layout size it.

## Consequences

- Behaviour matches v7 and v8, so migrated layouts work as before.
- A view without a size is invisible. The README tells users to set `layout`.
- If we later add a measure function (for example from the composition's `w` and `h`), the size
  is known only after the animation loads, so layout would change after load.
