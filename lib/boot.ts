/**
 * Boot-sequence bookkeeping.
 *
 * The inline script below runs in `<head>` before first paint, so the operator
 * overlay never flashes for someone who has already been through it. The state
 * lives on `<html data-boot="mode:nonce">` for one document load:
 *
 * - `full`  first visit on this browser: the whole sequence.
 * - `quick` seen before, new tab: a short confirmation strip.
 * - `skip`  already booted in this tab, or off the Command page: nothing at all.
 *
 * The nonce is what lets the switcher ask for the sequence again in the same tab:
 * a new nonce is a new request, and the overlay remounts for it.
 */

export const BOOT_SEEN_KEY = "holdco-boot-seen"
export const BOOT_TAB_KEY = "holdco-boot-tab"

export const BOOT_SCRIPT = `(function(){try{var root=document.documentElement;if(sessionStorage.getItem(${JSON.stringify(
  BOOT_TAB_KEY,
)})==="1"){root.dataset.boot="skip:0";return}root.dataset.boot=(localStorage.getItem(${JSON.stringify(
  BOOT_SEEN_KEY,
)})==="1"?"quick":"full")+":0";}catch(e){document.documentElement.dataset.boot="quick:0"}})();`

export type BootMode = "full" | "quick" | "skip"

function raw(): string {
  if (typeof document === "undefined") return "skip:0"
  return document.documentElement.dataset.boot ?? "skip:0"
}

export function readBootMode(): BootMode {
  const value = raw().split(":")[0]
  if (value === "full" || value === "quick" || value === "skip") return value
  return "quick"
}

/** The nonce is part of the key, so a re-request remounts the overlay cleanly. */
export function readBootToken() {
  return raw()
}

/** Called once the overlay has played, so a reload in this tab is quiet. */
export function markBooted() {
  try {
    sessionStorage.setItem(BOOT_TAB_KEY, "1")
    localStorage.setItem(BOOT_SEEN_KEY, "1")
  } catch {
    // Private mode can block storage. The sequence still runs, it just is not remembered.
  }
}

export function clearBootMode() {
  if (typeof document === "undefined") return
  document.documentElement.dataset.boot = "skip:0"
}

/**
 * Ask the overlay to play on the next document load.
 *
 * A session change navigates to a fresh document, so this only has to clear the
 * "already booted in this tab" flag and let the head script decide between the
 * full sequence (first visit) and the short one (a returning operator).
 */
export function requestBoot() {
  if (typeof document === "undefined") return
  try {
    sessionStorage.removeItem(BOOT_TAB_KEY)
  } catch {
    // Storage blocked: the sequence still plays once for this document.
  }
}

export function prefersReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

/**
 * The boot mode is read from an attribute on `<html>` that changes only when a
 * boot is requested, but subscribing keeps the overlay a normal external-store
 * reader rather than a render-time DOM peek.
 */
export function subscribeBoot(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-boot"] })
  return () => observer.disconnect()
}
