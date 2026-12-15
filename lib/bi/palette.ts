/**
 * The BI categorical palette. Deliberately no blue: amber, green, red, violet,
 * teal, slate, white. Green and red keep their directional meaning on deltas and
 * sparklines, so the first slot is amber and a multi-series chart reads in the
 * order the desk declares.
 */
export const BI_PALETTE = ["#f5a524", "#3dd68c", "#ff5d5d", "#a78bfa", "#2dd4bf", "#8b95a3", "#e6e8eb"] as const

export const BI_PALETTE_LABEL = ["Amber", "Green", "Red", "Violet", "Teal", "Slate", "White"]

/**
 * Reject a colour that reads as blue, so a chart can never drift off the palette
 * even when a spec arrives from the model. Hue decides it: a violet (about 258°) or
 * a teal (about 175°) is on the palette; a blue (about 200–245°) is not.
 */
export function isBlue(hex: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return false
  const value = Number.parseInt(match[1], 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  // Grey, slate and white carry no hue worth flagging. The slate in the palette
  // sits at about 0.2 saturation, under this floor.
  if (max === 0 || delta / max < 0.25) return false
  let hue: number
  if (max === r) hue = ((g - b) / delta) % 6
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  hue = (hue * 60 + 360) % 360
  return hue >= 195 && hue <= 250
}

export function colorFor(index: number) {
  return BI_PALETTE[index % BI_PALETTE.length]
}

/** Green for up, red for down, nothing else. */
export function toneFor(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return "flat"
  return value > 0 ? "up" : "down"
}
