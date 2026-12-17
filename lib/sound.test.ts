import { afterEach, describe, expect, it, vi } from "vitest"
import { SOUND_KEY, canPlay, cue, soundEnabled, subscribeSound, writeSound } from "./sound"

/**
 * The sound engine has to be provably safe in a headless browser: no
 * `AudioContext`, no `localStorage`, sound switched off, or an autoplay policy
 * that refuses. None of those may throw, and none may make a noise.
 */

const store = new Map<string, string>()

function stubWindow(options: { audio?: boolean; storage?: boolean } = {}) {
  const { audio = false, storage = true } = options
  const listeners = new Map<string, Set<() => void>>()
  const win = {
    localStorage: storage
      ? {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => store.set(key, value),
        }
      : undefined,
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener)
    },
    dispatchEvent: (event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) listener()
      return true
    },
    AudioContext: audio
      ? class {
          currentTime = 0
          destination = {}
          resume = async () => {}
          createOscillator() {
            return {
              type: "sine",
              frequency: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
              connect: () => ({ connect: () => {} }),
              start: () => {},
              stop: () => {},
            }
          }
          createGain() {
            return {
              gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
              connect: () => ({ connect: () => {} }),
            }
          }
        }
      : undefined,
  }
  vi.stubGlobal("window", win)
  return win
}

afterEach(() => {
  vi.unstubAllGlobals()
  store.clear()
})

describe("the sound engine", () => {
  it("is silent with no window at all", () => {
    vi.stubGlobal("window", undefined)
    expect(soundEnabled()).toBe(false)
    expect(canPlay()).toBe(false)
    expect(() => cue("clear")).not.toThrow()
  })

  it("is off until the operator turns it on", () => {
    stubWindow()
    expect(soundEnabled()).toBe(false)
    writeSound(true)
    expect(store.get(SOUND_KEY)).toBe("on")
    expect(soundEnabled()).toBe(true)
    writeSound(false)
    expect(soundEnabled()).toBe(false)
  })

  it("stays quiet when storage is blocked", () => {
    stubWindow({ storage: false })
    expect(soundEnabled()).toBe(false)
    expect(() => writeSound(true)).not.toThrow()
    expect(() => cue("boot")).not.toThrow()
  })

  it("cannot play with sound on but no audio context", () => {
    stubWindow({ audio: false })
    writeSound(true)
    expect(soundEnabled()).toBe(true)
    expect(canPlay()).toBe(false)
    expect(() => cue("alarm")).not.toThrow()
  })

  it("plays every cue without throwing when the browser allows audio", () => {
    stubWindow({ audio: true })
    writeSound(true)
    expect(canPlay()).toBe(true)
    for (const kind of ["boot", "open", "run", "commit", "alarm", "tick", "clear", "lockin", "release", "warning"] as const) {
      expect(() => cue(kind)).not.toThrow()
    }
  })

  it("tells subscribers when the toggle changes", () => {
    stubWindow({ audio: true })
    let calls = 0
    const unsubscribe = subscribeSound(() => {
      calls += 1
    })
    writeSound(true)
    writeSound(false)
    expect(calls).toBe(2)
    unsubscribe()
    writeSound(true)
    expect(calls).toBe(2)
  })

  it("does not throw when the audio context itself refuses", () => {
    const win = stubWindow({ audio: true })
    ;(win as unknown as { AudioContext: unknown }).AudioContext = class {
      constructor() {
        throw new Error("autoplay blocked")
      }
    }
    writeSound(true)
    expect(() => cue("lockin")).not.toThrow()
  })
})
