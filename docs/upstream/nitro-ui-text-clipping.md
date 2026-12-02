# Upstream bug report draft: Android Text loses its last letter at a half-pixel left edge

Status: draft for margelo/nitro-ui. Not posted.

## Title

Android: `Text` drops its last glyph when its left edge falls on a half pixel (420 dpi)

## Summary

On a Pixel 7a (420 dpi, density 2.625), a single-line `Text` sometimes gets a frame that is
1 px narrower than the width its measure function returned. When the text does not fit in that
width, the `TextView` wraps the last glyphs to a second line, and the frame height hides that
line. "SOURCE" shows as "SOURC" and "METHODS" as "METHOD". The same screen is correct on iOS and
on a 480 dpi emulator. Seen on NitroUI 0.2.0 and 0.2.1.

## Cause

The frame numbers from the device (see "Device results") confirm the rounding in steps 2 and 3.
The float error in step 1 was not observed directly. It comes from the 0.2.1 source and a float
simulation, and the device numbers agree with the simulation for every width that we measured.

1. `textMeasure` (`nitro-ui-renderer/android/.../TextMeasurement.kt`) measures the `TextView` in
   whole pixels and returns `measuredWidth / density` as a `Float`. For a width of `W` px this is
   not exact at density 2.625.
2. Starlight `LayoutObject::RoundToPixelGrid` (`nitro-ui-layout-starlight/lynx/core/renderer/
   starlight/layout/layout_object.cc`) rounds the left and the right edge separately:
   `width = roundf((left + w) * s) / s - roundf(left * s) / s`. It has no special case for
   measured (text) nodes. Yoga does have one: `roundLayoutResultsToPixelGrid` in
   `yoga/algorithm/PixelGrid.cpp` floors the left edge of a `NodeType::Text` node and ceils a
   fractional width.
3. When `left * s` is exactly `x.5` (for example 20 dp × 2.625 = 52.5 px), `roundf` rounds the
   left edge up. The right edge is `x.5 + W - ε` because of the float error in step 1, so it
   rounds down. The frame is `W - 1` px.
4. `ViewState.setFrame` measures the `TextView` with `EXACTLY (W - 1)` px. If the text no longer
   fits on one line, the last glyphs wrap to a line that the frame height clips. A lost pixel does
   not always clip: on the device, Title case "Playback" goes from 140 px to 139 px and still
   shows in full.

A float simulation of step 2 and 3 with density 2.625 and a left edge at 20 dp loses 1 px for
these measured widths (px) below 400: 33 38 49 54 59 70 75 118 119 129 139 140 150 160 161 181
186 202 299 300 301 320 321 322 341 351 362 372 383 393. At 16, 20.5, 21 and 24 dp it loses
none. At an integer density (480 dpi = 3.0, the emulator; 3.0 on most iPhones) a dp offset never
lands on a half pixel, which is why those devices show the full text.

## Repro

The Playground header puts the `Text` in a row with `alignItems: 'center'`, so the label keeps
its measured width. This screen does the same, and prints each label's frame in pixels.

```tsx
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'

const DENSITY = 2.625 // Pixel 7a, 420 dpi
const WORDS = ['SOURCE', 'METHODS', 'PLAYBACK', 'DISPLAY', 'FILTERS']

function Probe({ text, weight = 'semibold', lines = 0, height }: {
  text: string
  weight?: 'regular' | 'semibold'
  lines?: number
  height?: number
}) {
  const ref = useRef<any>(null) // the Label instance type is not exported
  const [info, setInfo] = useState('')
  useEffect(() => {
    const id = setTimeout(() => {
      const frame = ref.current?.getFrameInWindow()
      if (frame === undefined) return
      setInfo(`x ${(frame.x * DENSITY).toFixed(2)}px  w ${(frame.width * DENSITY).toFixed(2)}px`)
    }, 800)
    return () => clearTimeout(id)
  }, [])
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
      <Text
        ref={ref}
        color="#ffffff"
        fontSize={13}
        fontWeight={weight}
        numberOfLines={lines}
        layout={height === undefined ? undefined : { height }}
        style={{ background: '#a03030' }}
      >
        {text}
      </Text>
      <Text color="#98989f" fontSize={11} layout={{ marginLeft: 8 }}>{info}</Text>
    </View>
  )
}

function Group({ title, left, children }: { title: string; left: number; children: ReactNode }) {
  return (
    <View layout={{ marginTop: 12 }}>
      <Text color="#3d9bff" fontSize={12} layout={{ marginLeft: 16, marginBottom: 4 }}>{title}</Text>
      <View layout={{ marginLeft: left }}>{children}</View>
    </View>
  )
}

export function TextClipRepro() {
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: '#000000' }}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingBottom: 64, paddingTop: 8 }}>
          {[16, 20, 20.5, 21].map((left) => (
            <Group key={left} title={`left ${left}dp = ${left * DENSITY}px, uppercase semibold 13`} left={left}>
              {WORDS.map((word) => <Probe key={word} text={word} />)}
            </Group>
          ))}
          <Group title="left 16dp, Title case semibold" left={16}>
            {WORDS.map((word) => <Probe key={word} text={word[0] + word.slice(1).toLowerCase()} />)}
          </Group>
          <Group title="left 16dp, uppercase regular" left={16}>
            {WORDS.map((word) => <Probe key={word} text={word} weight="regular" />)}
          </Group>
          <Group title="left 20dp, Title case semibold" left={20}>
            {WORDS.map((word) => <Probe key={word} text={word[0] + word.slice(1).toLowerCase()} />)}
          </Group>
          <Group title="left 20dp, uppercase regular" left={20}>
            {WORDS.map((word) => <Probe key={word} text={word} weight="regular" />)}
          </Group>
          <Group title="left 20dp, uppercase semibold, height 40 (wrap shows)" left={20}>
            {WORDS.map((word) => <Probe key={word} text={word} height={40} />)}
          </Group>
          <Group title="left 20dp, uppercase semibold, numberOfLines 1" left={20}>
            {WORDS.map((word) => <Probe key={word} text={word} lines={1} />)}
          </Group>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
```

Run it on a 420 dpi Android device (Pixel 7a, or an emulator with `hw.lcd.density = 420`).
Compare each 20 dp group with the 16 dp group of the same style. Some labels at 20 dp get a
frame 1 px narrower than the same word at 16 dp, and most of those lose their last glyph. With
`height: 40` the lost glyphs show on a second line. With `numberOfLines: 1` the label shows an
ellipsis. `letterSpacing` and `textTransform` are not `Text` props, so they
cannot be the cause. Our app applies `toUpperCase()` in JavaScript, so the native view measures
the same string that it draws.

## Device results

Pixel 7a, release build, NitroUI 0.2.1. Frame x and width in px from `getFrameInWindow()` × 2.625.
The x values: 42 at 16 dp, 53 at 20 dp (52.5 rounds up), 54 at 20.5 dp (53.8125) and 55 at
21 dp (55.125).

| Label | 16 dp | 20 dp | 20.5 dp | 21 dp | In the lost list | Visible at 20 dp |
| --- | --- | --- | --- | --- | --- | --- |
| SOURCE (semibold) | 129 | **128** | 129 | 129 | yes | "SOURC" |
| METHODS (semibold) | 161 | **160** | 161 | 161 | yes | "METHOD" |
| PLAYBACK (semibold) | 172 | 172 | 172 | 172 | no | full |
| DISPLAY (semibold) | 136 | 136 | 136 | 136 | no | full |
| FILTERS (semibold) | 127 | 127 | 127 | 127 | no | full |
| Source (Title case) | 107 | 107 | | | no | full |
| Methods (Title case) | 133 | 133 | | | no | full |
| Playback (Title case) | 140 | **139** | | | yes | full |
| Display (Title case) | 111 | 111 | | | no | full |
| Filters (Title case) | 95 | 95 | | | no | full |
| SOURCE (regular) | 127 | 127 | | | no | full |
| METHODS (regular) | 159 | 159 | | | no | full |
| PLAYBACK (regular) | 167 | 167 | | | no | full |
| DISPLAY (regular) | 132 | 132 | | | no | full |
| FILTERS (regular) | 122 | 122 | | | no | full |

- Every width that the simulation puts in the lost list (129, 161, 140) lost 1 px at 20 dp, and
  no other width did. The simulation also predicts no loss at 16, 20.5 and 21 dp, which matches.
- With `height: 40`, "SOURCE" and "METHODS" wrap to "SOURC / E" and "METHOD / S". With
  `numberOfLines: 1` they show "SOUR…" and "METHO…".
- Title case "Playback" loses 1 px but still fits on one line.

Screenshots in hobo-devs/nitro-ui-lottie:
- `docs/screenshots/pixel7a-text-clip-repro.png`: the 16, 20, 20.5 and 21 dp groups;
- `docs/screenshots/pixel7a-text-clip-repro-wrap.png`: the `height: 40` and `numberOfLines: 1`
  groups;
- `docs/screenshots/pixel7a-text-clip-repro-baselines.png`: the 16 dp Title case and regular
  groups next to their 20 dp groups.

## Expected

Each label shows its full text at any left offset, as on iOS and on the 480 dpi emulator.

## Actual

At a left edge of 20 dp, some labels lose their last glyph: "SOURC", "METHOD". "PLAYBACK"
in the same column is correct.

Screenshots of our Playground (Pixel 7a, release build) in hobo-devs/nitro-ui-lottie:
`docs/screenshots/pixel7a-playground.png` (0.2.0) and
`docs/screenshots/pixel7a-renderer-0.2.1-url.png` (0.2.1).

## Environment

- Device: Pixel 7a, Android 17, 1080 × 2400, 420 dpi (density 2.625), font scale 1.0, 90 Hz.
- Not reproduced: Pixel 9 Pro emulator (480 dpi), iPhone 17e simulator (iOS 27.2).
- NitroUI: seen on 0.2.0 and 0.2.1. The repro numbers above are from 0.2.1.
- Release build (`nitro-ui android --release --abi arm64-v8a`).

## Possible fixes

- Starlight: for a node with a measure function, floor the left edge and ceil a fractional width,
  as Yoga does for text nodes.
- Renderer: in `textMeasure`, return a width a little above `measuredWidth / density`, so that
  the right edge never rounds below the measured pixel width.

## Separate note for the same upstream (CLI 0.2.1)

`generateModules` now hashes `**/*.{ts,tsx}` under the module directory and skips only the
top-level `node_modules/` and `nitrogen/`. It does not read `ignorePaths` in `nitro.json`. Our
module is the repository root, and the example app is in `example/`, so every edit in
`example/src` changes the module fingerprint and runs Nitrogen again for the module. The output
is the same, so this costs only time (about 0.3 s per prepare) and may touch generated files.
