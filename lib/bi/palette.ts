/**
 * The BI categorical palette.
 *
 * Deliberately no blue, and deliberately no pure red or pure green. Alan reads red
 * as "down" and green as "up" everywhere else in the terminal, so a series drawn in
 * either would read as a direction rather than as a company. Green and red are kept
 * for deltas only.
 *
 * The hues instead are amber, violet, teal, pink, slate, lime, orange and white:
 * eight slots, spread round the wheel, none of them mistakable for the up/down pair.
 * Lime sits late and is a yellow-green (about 83°) rather than a signal green (about
 * 151°), so it separates from the delta colour.
 */
export const BI_PALETTE = [
  "#f5a524", // amber    ~37°
  "#a78bfa", // violet   ~255°
  "#2dd4bf", // teal     ~172°
  "#f472b6", // pink     ~329°
  "#8b95a3", // slate    neutral, low saturation
  "#a3e635", // lime     ~83°
  "#f97316", // orange   ~25°
  "#e6e8eb", // white    achromatic
] as const

export const BI_PALETTE_LABEL = ["Amber", "Violet", "Teal", "Pink", "Slate", "Lime", "Orange", "White"]

/** Hue in degrees, or `null` for a grey that carries no hue worth reading. */
function hueOf(hex: string): number | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  // Grey, slate and white carry no hue worth flagging.
  if (max === 0 || delta / max < 0.25) return null
  let hue: number
  if (max === r) hue = ((g - b) / delta) % 6
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  return (hue * 60 + 360) % 360
}

/**
 * Reject a colour that reads as blue, so a chart can never drift off the palette
 * even when a spec arrives from the model. A violet (about 255°) or a teal (about
 * 172°) is on the palette; a blue (about 195–250°) is not.
 */
export function isBlue(hex: string) {
  const hue = hueOf(hex)
  if (hue === null) return false
  // Violet at 255° sits just past the blue band and is on the palette.
  return hue >= 195 && hue < 252
}

/**
 * Reject a colour that reads as up or down, which would make a company look like a
 * direction. The terminal's own pair sit at about 0° (down, `#ff5d5d`) and about
 * 151° (up, `#3dd68c`), so those two bands are out; lime at 83° and teal at 172°
 * are clear of both.
 */
export function isDirectional(hex: string) {
  const hue = hueOf(hex)
  if (hue === null) return false
  const red = hue >= 345 || hue <= 18
  const green = hue >= 130 && hue <= 168
  return red || green
}

/** A colour is usable as a categorical series when it is neither blue nor a delta. */
export function isPaletteColor(hex: string) {
  return !isBlue(hex) && !isDirectional(hex)
}

export function colorFor(index: number) {
  return BI_PALETTE[index % BI_PALETTE.length]
}

/**
 * Green for up, red for down, nothing else. Kept for the delta readouts that sit
 * beside a chart; never used as a series colour.
 */
export function toneFor(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return "flat"
  return value > 0 ? "up" : "down"
}
