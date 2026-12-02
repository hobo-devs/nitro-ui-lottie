import { describe, expect, mock, spyOn, test } from 'bun:test'
import { clampProgress, isDotLottieURI, NativeEvents, parseSource } from '../src/internal'
import type { AnimationObject } from '../src/types'

describe('NativeEvents', () => {
  test('delivers events sent before attach once, in order, when it attaches', () => {
    const calls: string[] = []
    const events = new NativeEvents()
    events.latest = {
      onAnimationLoaded: () => calls.push('loaded'),
      onAnimationFailure: (error) => calls.push(`failure:${error}`),
      onAnimationFinish: (isCancelled) => calls.push(`finish:${isCancelled}`),
    }

    events.onAnimationLoaded()
    events.onAnimationFailure('bad')
    events.onAnimationFinish(true)
    expect(calls).toEqual([])

    events.attach()
    expect(calls).toEqual(['loaded', 'failure:bad', 'finish:true'])

    events.attach()
    expect(calls).toEqual(['loaded', 'failure:bad', 'finish:true'])
  })

  test('delivers events after attach straight away', () => {
    const onAnimationFinish = mock((_isCancelled: boolean) => {})
    const events = new NativeEvents()
    events.latest = { onAnimationFinish }
    events.attach()

    events.onAnimationFinish(false)
    expect(onAnimationFinish).toHaveBeenCalledTimes(1)
    expect(onAnimationFinish).toHaveBeenCalledWith(false)
  })

  test('queues again after detach, and the next attach flushes only the new queue', () => {
    const calls: string[] = []
    const events = new NativeEvents()
    events.latest = { onAnimationFailure: (error) => calls.push(error) }
    events.attach()
    events.onAnimationFailure('first')
    expect(calls).toEqual(['first'])

    events.detach()
    events.onAnimationFailure('second')
    events.onAnimationFailure('third')
    expect(calls).toEqual(['first'])

    events.attach()
    expect(calls).toEqual(['first', 'second', 'third'])
  })

  test('a queued event reaches the callbacks that are current when it flushes', () => {
    const callbacks = () => ({
      onAnimationFinish: mock((_isCancelled: boolean) => {}),
      onAnimationFailure: mock((_error: string) => {}),
      onAnimationLoaded: mock(() => {}),
    })
    const old = callbacks()
    const current = callbacks()
    const events = new NativeEvents()

    events.latest = old
    events.onAnimationFinish(true)
    events.onAnimationFailure('error')
    events.onAnimationLoaded()
    events.latest = current
    events.attach()

    expect(old.onAnimationFinish).not.toHaveBeenCalled()
    expect(old.onAnimationFailure).not.toHaveBeenCalled()
    expect(old.onAnimationLoaded).not.toHaveBeenCalled()
    expect(current.onAnimationFinish).toHaveBeenCalledWith(true)
    expect(current.onAnimationFailure).toHaveBeenCalledWith('error')
    expect(current.onAnimationLoaded).toHaveBeenCalledTimes(1)
  })

  test('an event with no callback set does nothing', () => {
    const events = new NativeEvents()
    events.attach()
    expect(() => events.onAnimationLoaded()).not.toThrow()
  })
})

describe('clampProgress', () => {
  test('gives 0 for values that are not finite', () => {
    expect(clampProgress(Number.NaN)).toBe(0)
    expect(clampProgress(Number.POSITIVE_INFINITY)).toBe(0)
    expect(clampProgress(Number.NEGATIVE_INFINITY)).toBe(0)
  })

  test('clamps values below 0 and above 1', () => {
    expect(clampProgress(-0.5)).toBe(0)
    expect(clampProgress(-100)).toBe(0)
    expect(clampProgress(1.5)).toBe(1)
    expect(clampProgress(100)).toBe(1)
  })

  test('passes 0, 0.5 and 1 through', () => {
    expect(clampProgress(0)).toBe(0)
    expect(clampProgress(0.5)).toBe(0.5)
    expect(clampProgress(1)).toBe(1)
  })
})

describe('isDotLottieURI', () => {
  test('detects .lottie paths, ignoring case', () => {
    expect(isDotLottieURI('https://a.com/a.lottie')).toBe(true)
    expect(isDotLottieURI('https://a.com/A.LOTTIE')).toBe(true)
  })

  test('detects a path with no scheme', () => {
    expect(isDotLottieURI('a.lottie')).toBe(true)
    expect(isDotLottieURI('animations/a.lottie')).toBe(true)
  })

  test('detects .lottie followed by a query or a fragment', () => {
    expect(isDotLottieURI('https://a.com/a.lottie?v=1')).toBe(true)
    expect(isDotLottieURI('https://a.com/a.lottie#x')).toBe(true)
  })

  test('detects file:// URIs', () => {
    expect(isDotLottieURI('file:///data/a.lottie')).toBe(true)
    expect(isDotLottieURI('file:///data/a.json')).toBe(false)
  })

  test('does not detect .json URIs', () => {
    expect(isDotLottieURI('https://a.com/a.json')).toBe(false)
    expect(isDotLottieURI('a.json')).toBe(false)
  })

  test('ignores the host', () => {
    expect(isDotLottieURI('https://assets5.lottiefiles.com/x.json')).toBe(false)
    expect(isDotLottieURI('https://a.lottie')).toBe(false)
    expect(isDotLottieURI('https://cdn.a.lottie/')).toBe(false)
  })

  test('ignores .lottie in the query or the fragment', () => {
    expect(isDotLottieURI('https://a.com/x.json?f=a.lottie')).toBe(false)
    expect(isDotLottieURI('https://a.com/x.json#a.lottie')).toBe(false)
  })
})

describe('parseSource', () => {
  const animation: AnimationObject = { v: '5.7.0', fr: 30, ip: 0, op: 60, w: 100, h: 100, assets: [], layers: [] }

  test('maps a string to sourceName', () => {
    expect(parseSource('hello')).toEqual({ sourceName: 'hello' })
  })

  test('maps a .lottie uri to sourceDotLottieURI', () => {
    expect(parseSource({ uri: 'https://a.com/a.lottie' })).toEqual({ sourceDotLottieURI: 'https://a.com/a.lottie' })
  })

  test('maps a .json uri to sourceURL', () => {
    expect(parseSource({ uri: 'https://a.com/a.json' })).toEqual({ sourceURL: 'https://a.com/a.json' })
  })

  test('maps an animation object to sourceJson', () => {
    expect(parseSource(animation)).toEqual({ sourceJson: JSON.stringify(animation) })
  })

  test('serializes the same animation object only once', () => {
    const shared: AnimationObject = { ...animation, nm: 'shared' }
    const stringify = spyOn(JSON, 'stringify')
    try {
      const first = parseSource(shared)
      const second = parseSource(shared)
      expect(stringify).toHaveBeenCalledTimes(1)
      expect(second.sourceJson).toBe(first.sourceJson!)
    } finally {
      stringify.mockRestore()
    }
  })

  test('every result has exactly one key', () => {
    const sources = ['hello', { uri: 'a.lottie' }, { uri: 'a.json' }, animation] as const
    for (const source of sources) {
      expect(Object.keys(parseSource(source))).toHaveLength(1)
    }
  })
})
