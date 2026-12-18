/**
 * The reader's own navigation preferences.
 *
 * Four small choices, each saved where it belongs:
 *
 *   pinned desks     localStorage, because they are a standing choice
 *   open sections    localStorage, because they are a standing choice
 *   recent desks     sessionStorage, because they describe this visit
 *
 * Nothing here touches the book. The keys are namespaced and versioned like the
 * style preference, so a future change to their shape can land beside these
 * rather than on top of them.
 *
 * Every read is total: a browser with storage blocked, a value that is not the
 * shape we wrote, or a key from an older build all resolve to "nothing stored",
 * which the callers treat as "use the defaults". That is why a private window
 * still has a working rail.
 */

export const NAV_PINNED_KEY = "holdco-nav-pinned-v1"
export const NAV_SECTIONS_KEY = "holdco-nav-sections-v1"
export const NAV_RECENT_KEY = "holdco-nav-recent-v1"

function readString(key: string, storage: Storage | null): string | null {
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function writeString(key: string, value: string, storage: Storage | null) {
  if (!storage) return
  try {
    storage.setItem(key, value)
  } catch {
    // Private mode can block storage. The choice still applies for this visit.
  }
}

function local(): Storage | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function session(): Storage | null {
  if (typeof window === "undefined") return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Parse a stored JSON string list, dropping anything that is not a string. */
export function parseHrefList(raw: string | null): string[] | null {
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    return parsed.filter((row): row is string => typeof row === "string")
  } catch {
    return null
  }
}

export function readPinned(): string[] | null {
  return parseHrefList(readString(NAV_PINNED_KEY, local()))
}

export function writePinned(hrefs: string[]) {
  writeString(NAV_PINNED_KEY, JSON.stringify(hrefs), local())
}

export function readOpenSections(): string[] | null {
  return parseHrefList(readString(NAV_SECTIONS_KEY, local()))
}

export function writeOpenSections(ids: string[]) {
  writeString(NAV_SECTIONS_KEY, JSON.stringify(ids), local())
}

export function readRecent(): string[] {
  return parseHrefList(readString(NAV_RECENT_KEY, session())) ?? []
}

export function writeRecent(hrefs: string[]) {
  writeString(NAV_RECENT_KEY, JSON.stringify(hrefs), session())
}

/**
 * A tiny external store so the rail and the launcher read one live snapshot and
 * a pin toggled in one place is seen in the other without prop drilling.
 *
 * The snapshot is a string, because `useSyncExternalStore` compares by identity:
 * a fresh array on every read would re-render forever.
 */
type Listener = () => void

export function subscribeNavPrefs(listener: Listener) {
  if (typeof window === "undefined") return () => {}
  const onStorage = (event: StorageEvent) => {
    if (event.key === NAV_PINNED_KEY || event.key === NAV_SECTIONS_KEY || event.key === NAV_RECENT_KEY) listener()
  }
  window.addEventListener("holdco-nav-prefs", listener)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener("holdco-nav-prefs", listener)
    window.removeEventListener("storage", onStorage)
  }
}

/**
 * One announcement, through the window event, so a write in one component reaches
 * every subscriber exactly once — including the same tab's own listeners.
 */
function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("holdco-nav-prefs"))
}

export function setPinned(hrefs: string[]) {
  writePinned(hrefs)
  announce()
}

export function setOpenSections(ids: string[]) {
  writeOpenSections(ids)
  announce()
}

export function setRecent(hrefs: string[]) {
  writeRecent(hrefs)
  announce()
}

/** `pinned|sections|recent`, the one snapshot both surfaces subscribe to. */
export function navPrefsSnapshot(): string {
  return `${readString(NAV_PINNED_KEY, local()) ?? ""}|${readString(NAV_SECTIONS_KEY, local()) ?? ""}|${readString(NAV_RECENT_KEY, session()) ?? ""}`
}

export const NAV_PREFS_SERVER_SNAPSHOT = "||"

export function parseNavPrefs(snapshot: string): { pinned: string[] | null; sections: string[] | null; recent: string[] } {
  const [pinned, sections, recent] = snapshot.split("|")
  return {
    pinned: parseHrefList(pinned ?? null),
    sections: parseHrefList(sections ?? null),
    recent: parseHrefList(recent ?? null) ?? [],
  }
}
