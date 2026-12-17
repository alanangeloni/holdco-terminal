"use client"

import { useEffect, useState } from "react"

/**
 * The chart palette and theme, kept apart from the chart library itself.
 *
 * Everything in here is plain DOM: a colour lookup and a MutationObserver. It
 * does not import the charting library, so a desk that only needs `usePalette`
 * (the holdings tree, the cockpit sparkline legend) never pulls the chart weight
 * into its chunk. `components/charts/impl.tsx` is the module that adds the charts
 * themselves, lazily.
 *
 * Colour rule, unchanged everywhere and now checked by `lib/charts.test.ts`:
 * change and growth read green for up and red for down, and no categorical series
 * is ever red, green or blue. The categorical order — amber, violet, teal, pink,
 * slate, lime, orange, white — is the same one the analyst desk draws with, so a
 * chart from either side of the app looks like the same app.
 */

/** The categorical slots, in the order series take them. No red, green or blue. */
export const PALETTE = [
  "#ffb020", // amber
  "#c4b5fd", // violet
  "#2dd4bf", // teal
  "#f472b6", // pink
  "#93a1b0", // slate
  "#a3e635", // lime
  "#fb923c", // orange
  "#e8edf2", // white
]

export interface ChartTheme {
  palette: string[]
  border: string
  card: string
  foreground: string
  muted: string
  amber: string
  up: string
  down: string
  /** The colour the chart sits on, used to halve an area fill toward the panel. */
  surface: string
  radius: string
  font: string
  curve: "monotone" | "stepAfter"
  /** True for a light style, where the white slot would vanish into the page. */
  light: boolean
}

export const CHART_FALLBACK: ChartTheme = {
  palette: PALETTE,
  border: "#1e2833",
  card: "#0b0f14",
  foreground: "#e8edf2",
  muted: "#93a1b0",
  amber: "#ffb020",
  up: "#3dd68c",
  down: "#ff5d5d",
  surface: "#0b0f14",
  radius: "0px",
  font: "IBM Plex Mono, ui-monospace, monospace",
  curve: "monotone",
  light: false,
}

/** Relative luminance of a `#rrggbb` colour, so a light style can be detected. */
function luminance(hex: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return 0
  const value = Number.parseInt(match[1], 16)
  const channel = (raw: number) => {
    const part = raw / 255
    return part <= 0.03928 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255)
}

export function readChartTheme(): ChartTheme {
  const style = getComputedStyle(document.documentElement)
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const card = pick("--card", CHART_FALLBACK.card)
  const light = luminance(card) > 0.45
  const palette = PALETTE.map((fallback, index) => pick(`--cat-${index + 1}`, fallback))
  // On a light style the "white" slot is the page itself, so it becomes an ink.
  const adjusted = light ? palette.map((color, index) => (index === 7 ? "#4b5563" : color)) : palette
  return {
    palette: adjusted,
    border: pick("--border", CHART_FALLBACK.border),
    card,
    foreground: pick("--foreground", CHART_FALLBACK.foreground),
    muted: pick("--muted-foreground", CHART_FALLBACK.muted),
    amber: pick("--amber", CHART_FALLBACK.amber),
    up: pick("--up", CHART_FALLBACK.up),
    down: pick("--down", CHART_FALLBACK.down),
    surface: card,
    radius: pick("--radius", CHART_FALLBACK.radius),
    font: pick("--app-font-mono", CHART_FALLBACK.font),
    curve: document.documentElement.dataset.style === "gameboy" ? "stepAfter" : "monotone",
    light,
  }
}

export function useChartTheme() {
  const [theme, setTheme] = useState<ChartTheme>(CHART_FALLBACK)
  useEffect(() => {
    const read = () => setTheme(readChartTheme())
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-style", "data-mode", "class"] })
    return () => observer.disconnect()
  }, [])
  return theme
}

/**
 * The palette a desk passes into a series. Reads the same tokens the charts do,
 * so a series colour and its chart axis can never disagree.
 */
export function usePalette() {
  return useChartTheme().palette
}

/** Green for up, red for down, muted for flat. Never used as a series colour. */
export function toneColor(theme: ChartTheme, value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return theme.muted
  return value > 0 ? theme.up : theme.down
}
