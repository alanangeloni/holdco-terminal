"use client"

import { useEffect, useState } from "react"

/**
 * The chart palette and theme, kept apart from the chart library itself.
 *
 * Everything in here is plain DOM: a colour lookup and a MutationObserver. It
 * does not import the charting library, so a desk that only needs `usePalette`
 * (the holdings tree, the cockpit sparkline legend) never pulls the chart weight
 * into its chunk. `components/charts/charts.tsx` is the facade that adds the
 * charts themselves, lazily.
 *
 * Colour rule, unchanged everywhere: change and growth read green for up and red
 * for down, and nothing directional is ever blue. Slot 4 is a warm clay rather
 * than a blue so a third series still separates from the up/down pair.
 */
export const PALETTE = ["#f5a524", "#3dd68c", "#8aa0b4", "#c98b6b", "#ff5d5d", "#d6d3d1", "#5c6b7a"]

export interface ChartTheme {
  palette: string[]
  border: string
  card: string
  foreground: string
  muted: string
  amber: string
  up: string
  down: string
  radius: string
  font: string
  curve: "monotone" | "stepAfter"
}

export const CHART_FALLBACK: ChartTheme = {
  palette: PALETTE,
  border: "#2a2f36",
  card: "#101318",
  foreground: "#e6e8eb",
  muted: "#8b95a3",
  amber: "#f5a524",
  up: "#3dd68c",
  down: "#ff5d5d",
  radius: "0px",
  font: "IBM Plex Mono, ui-monospace, monospace",
  curve: "monotone",
}

export function readChartTheme(): ChartTheme {
  const style = getComputedStyle(document.documentElement)
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    palette: [1, 2, 3, 4, 5, 6, 7].map((slot, index) => pick(`--chart-${slot}`, PALETTE[index])),
    border: pick("--border", CHART_FALLBACK.border),
    card: pick("--card", CHART_FALLBACK.card),
    foreground: pick("--foreground", CHART_FALLBACK.foreground),
    muted: pick("--muted-foreground", CHART_FALLBACK.muted),
    amber: pick("--amber", CHART_FALLBACK.amber),
    up: pick("--up", CHART_FALLBACK.up),
    down: pick("--down", CHART_FALLBACK.down),
    radius: pick("--radius", CHART_FALLBACK.radius),
    font: pick("--app-font-mono", CHART_FALLBACK.font),
    curve: document.documentElement.dataset.style === "gameboy" ? "stepAfter" : "monotone",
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
