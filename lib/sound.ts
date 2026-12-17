/**
 * Optional sound design. Off until the operator turns it on, kept to short
 * synthesised blips so there is no audio file to ship and nothing to decode.
 *
 * Every cue is a small, deliberately dry mechanical sound: a tick when a panel
 * opens, a two-note chord when a mission clears, a low hum when Lock-In engages, a
 * warning ping for an alert, and a rising chirp through the boot handshake. A
 * browser with no audio, or one that blocks autoplay, stays silent rather than
 * throwing, so a headless run never fails on this file.
 */

export const SOUND_KEY = "holdco-sound"

export type Cue = "boot" | "open" | "run" | "commit" | "alarm" | "tick" | "clear" | "lockin" | "release" | "warning"

interface Note {
  frequency: number
  duration: number
  type: OscillatorType
  gain: number
  /** Seconds to wait before this note starts. */
  delay?: number
  /** Slide to this frequency across the note. */
  glideTo?: number
}

const CUES: Record<Cue, Note[]> = {
  boot: [
    { frequency: 132, duration: 0.16, type: "sine", gain: 0.05 },
    { frequency: 264, duration: 0.12, type: "sine", gain: 0.04, delay: 0.1 },
    { frequency: 396, duration: 0.1, type: "triangle", gain: 0.03, delay: 0.19 },
  ],
  open: [{ frequency: 660, duration: 0.06, type: "square", gain: 0.03 }],
  run: [{ frequency: 880, duration: 0.05, type: "triangle", gain: 0.035 }],
  commit: [{ frequency: 320, duration: 0.12, type: "triangle", gain: 0.05 }],
  alarm: [{ frequency: 196, duration: 0.2, type: "sawtooth", gain: 0.04 }],
  /** A keystroke tick: shorter and drier than the panel-open cue. */
  tick: [{ frequency: 1240, duration: 0.028, type: "square", gain: 0.018 }],
  /** Mission cleared: a clean rising fifth, low gain so it does not shout. */
  clear: [
    { frequency: 523.25, duration: 0.09, type: "triangle", gain: 0.04 },
    { frequency: 783.99, duration: 0.16, type: "triangle", gain: 0.035, delay: 0.07 },
  ],
  /** Lock-In engaged: a low, short hum that resolves upward. */
  lockin: [
    { frequency: 88, duration: 0.42, type: "sine", gain: 0.055, glideTo: 132 },
    { frequency: 264, duration: 0.22, type: "sine", gain: 0.022, delay: 0.18 },
  ],
  /** Lock-In released: the same hum falling away. */
  release: [{ frequency: 132, duration: 0.28, type: "sine", gain: 0.04, glideTo: 82 }],
  /** A warning ping, for an alert landing in the feed. */
  warning: [
    { frequency: 740, duration: 0.07, type: "square", gain: 0.03 },
    { frequency: 740, duration: 0.07, type: "square", gain: 0.03, delay: 0.12 },
  ],
}

export function soundEnabled() {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(SOUND_KEY) === "on"
  } catch {
    return false
  }
}

export function writeSound(on: boolean) {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? "on" : "off")
  } catch {
    // Private mode: the toggle still applies for this visit through the event below.
  }
  window.dispatchEvent(new Event("holdco-sound"))
}

export function subscribeSound(onChange: () => void) {
  window.addEventListener("holdco-sound", onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener("holdco-sound", onChange)
    window.removeEventListener("storage", onChange)
  }
}

let context: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (context) return context
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    context = new Ctor()
    return context
  } catch {
    return null
  }
}

/** Play a cue when sound is on. A blocked autoplay policy is not an error. */
export function cue(kind: Cue) {
  if (!soundEnabled()) return
  const synth = audio()
  if (!synth) return
  const notes = CUES[kind]
  try {
    void synth.resume()
    for (const note of notes) {
      const start = synth.currentTime + (note.delay ?? 0)
      const oscillator = synth.createOscillator()
      const gain = synth.createGain()
      oscillator.type = note.type
      oscillator.frequency.setValueAtTime(note.frequency, start)
      if (note.glideTo) oscillator.frequency.linearRampToValueAtTime(note.glideTo, start + note.duration)
      gain.gain.setValueAtTime(note.gain, start)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration)
      oscillator.connect(gain).connect(synth.destination)
      oscillator.start(start)
      oscillator.stop(start + note.duration)
    }
  } catch {
    // A browser that refuses audio simply stays quiet.
  }
}

/**
 * Whether the tactical cue can run at all in this browser.
 *
 * Used by a test to prove the guard: with no `AudioContext`, no `localStorage`,
 * or sound switched off, a cue is a no-op rather than an exception.
 */
export function canPlay(): boolean {
  if (typeof window === "undefined") return false
  if (!soundEnabled()) return false
  return audio() !== null
}
