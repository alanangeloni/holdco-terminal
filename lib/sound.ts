/**
 * Optional sound design. Off until the operator turns it on, kept to short
 * synthesised blips so there is no audio file to ship and nothing to decode.
 */

export const SOUND_KEY = "holdco-sound"

export type Cue = "boot" | "open" | "run" | "commit" | "alarm"

const CUES: Record<Cue, { frequency: number; duration: number; type: OscillatorType; gain: number }> = {
  boot: { frequency: 132, duration: 0.16, type: "sine", gain: 0.05 },
  open: { frequency: 660, duration: 0.06, type: "square", gain: 0.03 },
  run: { frequency: 880, duration: 0.05, type: "triangle", gain: 0.035 },
  commit: { frequency: 320, duration: 0.12, type: "triangle", gain: 0.05 },
  alarm: { frequency: 196, duration: 0.2, type: "sawtooth", gain: 0.04 },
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
  const spec = CUES[kind]
  try {
    void synth.resume()
    const oscillator = synth.createOscillator()
    const gain = synth.createGain()
    oscillator.type = spec.type
    oscillator.frequency.setValueAtTime(spec.frequency, synth.currentTime)
    gain.gain.setValueAtTime(spec.gain, synth.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, synth.currentTime + spec.duration)
    oscillator.connect(gain).connect(synth.destination)
    oscillator.start()
    oscillator.stop(synth.currentTime + spec.duration)
  } catch {
    // A browser that refuses audio simply stays quiet.
  }
}
