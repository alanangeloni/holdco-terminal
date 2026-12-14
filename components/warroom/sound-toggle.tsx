"use client"

import { useSyncExternalStore } from "react"
import { Volume2, VolumeX } from "lucide-react"
import { cue, soundEnabled, subscribeSound, writeSound } from "@/lib/sound"

const subscribe = (onChange: () => void) => subscribeSound(onChange)
const snapshot = () => (soundEnabled() ? "on" : "off")
const serverSnapshot = () => "off"

/**
 * Sound is off until an operator turns it on. The toggle is the only place the
 * preference is written, and the client stays silent when it is off.
 */
export function SoundToggle({ compact = false }: { compact?: boolean }) {
  const value = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  const on = value === "on"
  const label = on ? "Sound on" : "Sound off"
  return (
    <button
      type="button"
      onClick={() => {
        writeSound(!on)
        if (!on) cue("open")
      }}
      aria-pressed={on}
      aria-label={`${label} — toggle interface sound`}
      title={`${label}. Click to turn ${on ? "off" : "on"}.`}
      className="flex items-center gap-1 border border-border px-1.5 py-1 font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase hover:border-amber hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber"
    >
      {on ? <Volume2 className="size-3" /> : <VolumeX className="size-3" />}
      {compact ? null : <span className="hidden sm:inline">{on ? "SND ON" : "SND OFF"}</span>}
    </button>
  )
}
