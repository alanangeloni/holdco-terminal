/**
 * Colour arithmetic for the charts.
 *
 * The terminal's colour rule is narrow and absolute: green means up, red means
 * down, and nothing categorical is ever blue or cyan. That rule is only as good as
 * the checks behind it, so the hue math lives here — pure, testable, and shared by
 * the palette guard in `lib/charts.test.ts` and by the chart components that have
 * to sanitise a colour they were handed.
 *
 * Blue is the band that runs from about 195° to 252° on the wheel. Violet at ~255°
 * sits just past it and is deliberately on the palette; teal at ~172° is on the
 * green side of cyan and is deliberately on the palette too. Cyan proper — the
 * 180–195° sliver — is treated as blue, because a cyan series reads as a blue one
 * at terminal size.
 */

/** Hue in degrees for a `#rrggbb` colour, or null when it carries no useful hue. */
export function hueOf(hex: string): number | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim())
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  // A near-grey has no hue worth judging: slate and white are palette slots.
  if (max === 0 || delta / max < 0.2) return null
  let hue: number
  if (max === r) hue = ((g - b) / delta) % 6
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  return (hue * 60 + 360) % 360
}

/** Saturation of a `#rrggbb` colour, 0..1, as HSV saturation. */
export function saturationOf(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim())
  if (!match) return 0
  const value = Number.parseInt(match[1], 16)
  const r = ((value >> 16) & 255) / 255
  const g = ((value >> 8) & 255) / 255
  const b = (value & 255) / 255
  const max = Math.max(r, g, b)
  if (max === 0) return 0
  return (max - Math.min(r, g, b)) / max
}

/** Blue and cyan: the band no categorical series may occupy. */
export const BLUE_BAND: readonly [number, number] = [176, 252]
/** The up green, as a band rather than an exact value, so a style can retune it. */
export const UP_BAND: readonly [number, number] = [130, 168]
/** The down red, wrapped around zero. */
export const DOWN_BAND: readonly [number, number] = [345, 18]

function within(hue: number, band: readonly [number, number]) {
  const [low, high] = band
  return low <= high ? hue >= low && hue <= high : hue >= low || hue <= high
}

export function isBlueHue(hex: string) {
  const hue = hueOf(hex)
  return hue !== null && within(hue, BLUE_BAND)
}

export function isUpHue(hex: string) {
  const hue = hueOf(hex)
  return hue !== null && within(hue, UP_BAND)
}

export function isDownHue(hex: string) {
  const hue = hueOf(hex)
  return hue !== null && within(hue, DOWN_BAND)
}

/**
 * True when a colour may be used as a category.
 *
 * Directional colours are refused on purpose: a green slice in a donut reads as
 * "this one went up" when it only means "this one is venture". The callers that
 * genuinely need a directional fill — a waterfall step, a delta chip — do not go
 * through this function.
 */
export function isCategoricalColor(hex: string) {
  return !isBlueHue(hex) && !isUpHue(hex) && !isDownHue(hex)
}

/**
 * The first palette colour at or after `index` that is safe to use as a category.
 *
 * A call site that hands a chart a colour from somewhere else should not be able
 * to break the rule, so an unusable colour is replaced rather than drawn. The
 * palette itself is already clean, which is why the scan almost always returns
 * the slot it was asked for on the first try.
 */
export function safeCategorical(palette: string[], index: number) {
  if (!palette.length) return "#e8edf2"
  for (let offset = 0; offset < palette.length; offset += 1) {
    const candidate = palette[(index + offset) % palette.length]
    if (isCategoricalColor(candidate)) return candidate
  }
  // Nothing on offer is usable, so the caller gets a neutral ink rather than a
  // blue. This is the one case where a colour is chosen for the caller.
  return "#e8edf2"
}

/** Every colour in a list that breaks the category rule. Used by the guard test. */
export function offendingCategories(palette: string[]) {
  return palette.filter((color) => !isCategoricalColor(color))
}
