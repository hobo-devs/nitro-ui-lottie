# Upstream bug report draft: Android Text loses its last letter at a half-pixel left edge

Status: draft for margelo/nitro-ui. Not posted.

## Title

Android: `Text` drops its last glyph when its left edge falls on a half pixel (420 dpi)

## Summary

On a Pixel 7a (420 dpi, density 2.625), a single-line `Text` sometimes gets a frame that is
1 px narrower than the width its measure function returned. The `TextView` then wraps the last
word part to a second line, and the frame height hides that line. "SOURCE" shows as "SOURC" and
"METHODS" as "METHOD". The same screen is correct on iOS and on a 480 dpi emulator.

## Cause (from the 0.2.1 sources)

1. `textMeasure` (`nitro-ui-renderer/android/.../TextMeasurement.kt`) measures the `TextView` in
   whole pixels and returns `measuredWidth / density` as a `Float`. For a width of `W` px this is
   not exact at density 2.625.
2. Starlight `LayoutObject::RoundToPixelGrid` (`nitro-ui-layout-starlight/lynx/core/renderer/
   starlight/layout/layout_object.cc`) rounds the left and the right edge separately:
   `width = roundf((left + w) * s) / s - roundf(left * s) / s`. It has no special case for
   measured (text) nodes. Yoga ceils the right edge of text nodes for this reason.
3. When `left * s` is exactly `x.5` (for example 20 dp × 2.625 = 52.5 px), `roundf` rounds the
   left edge up. The right edge is `x.5 + W - ε` because of the float error in step 1, so it
   rounds down. The frame is `W - 1` px.
4. `ViewState.setFrame` measures the `TextView` with `EXACTLY (W - 1)` px. The text no longer
   fits on one line, so the last glyphs wrap to a line that the frame height clips.

A float simulation of step 2 and 3 with density 2.625 and a left edge at 20 dp loses 1 px for
these measured widths (px) below 400: 33 38 49 54 59 70 75 118 119 129 139 140 150 160 161 181
186 202 299 300 301 320 321 322 341 351 362 372 383 393. At 16, 21 and 24 dp it loses none. At
an integer density (480 dpi = 3.0, the emulator; 3.0 on most iPhones) a dp offset never lands
on a half pixel, which is why those devices show the full text.

## Repro

```tsx
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'

const WORDS = ['SOURCE', 'METHODS', 'PLAYBACK', 'DISPLAY', 'FILTERS']

export function TextClipRepro() {
  return (
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent>
        {[16, 20, 20.5, 21].map((left) => (
          <View key={left} layout={{ marginLeft: left, marginTop: 12 }}>
            {WORDS.map((word) => (
              <Text key={word} fontSize={13} fontWeight="semibold" style={{ background: '#a03030' }}>
                {word}
              </Text>
            ))}
          </View>
        ))}
      </ScrollViewContent>
    </ScrollView>
  )
}
```

Run it on a 420 dpi Android device (Pixel 7a, or an emulator with `hw.lcd.density = 420`).
Compare the 20 dp group with the other groups. A label with `layout={{ height: 40 }}` shows the
lost glyphs on a second line. `letterSpacing` and `textTransform` are not `Text` props, so they
cannot be the cause. Our app applies `toUpperCase()` in JavaScript, so the native view measures
the same string that it draws.

## Expected

Each label shows its full text at any left offset, as on iOS and on the 480 dpi emulator.

## Actual

At a left edge of 20 dp, some labels lose their last glyph: "SOURC", "METHOD". "PLAYBACK"
in the same column is correct.

Screenshot (Pixel 7a, release build, 0.2.0):
`docs/screenshots/pixel7a-playground.png` in hobo-devs/nitro-ui-lottie.

## Environment

- Device: Pixel 7a, Android 17, 1080 × 2400, 420 dpi (density 2.625), font scale 1.0, 90 Hz.
- Not reproduced: Pixel 9 Pro emulator (480 dpi), iPhone 17e simulator (iOS 27.2).
- NitroUI: seen on 0.2.0. 0.2.1 changes no text or layout rounding code (its Android changes are
  ScrollView clipping only), so we expect 0.2.1 to behave the same.
- Release build (`nitro-ui android --release --abi arm64-v8a`).

## Possible fixes

- Starlight: for a node with a measure function, ceil the rounded right edge (as Yoga does for
  text), or round the size on its own instead of as `round(right) - round(left)`.
- Renderer: in `textMeasure`, return a width a little above `measuredWidth / density`, so that
  the right edge never rounds below the measured pixel width.

## Open items before posting

- The on-device run of the repro screen (frame widths × 2.625 next to each label) is not done
  yet. The device was busy. Add its screenshot and the numbers.
- Confirm on 0.2.1 on the Pixel 7a.
