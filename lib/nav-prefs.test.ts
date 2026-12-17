import { describe, expect, it } from "vitest"
import { NAV_PREFS_SERVER_SNAPSHOT, parseHrefList, parseNavPrefs } from "./nav-prefs"

/**
 * The saved navigation preferences.
 *
 * Every read is total: a browser with storage blocked, a value that is not the
 * shape we wrote, or a key from an older build all resolve to "nothing stored",
 * which the rail treats as "use the defaults". That is the property these tests
 * pin, because it is what keeps a private window from having a broken rail.
 */
describe("saved navigation preferences", () => {
  it("treats an unreadable store as nothing stored", () => {
    expect(parseHrefList(null)).toBeNull()
    expect(parseHrefList("not json")).toBeNull()
    expect(parseHrefList('{"not":"a list"}')).toBeNull()
    expect(parseHrefList('["/","/books",3,null]')).toEqual(["/", "/books"])
  })

  it("keeps an empty list distinct from nothing stored", () => {
    expect(parseHrefList("[]")).toEqual([])
    expect(parseHrefList(null)).toBeNull()
  })

  it("splits the one snapshot back into pins, sections and recents", () => {
    const snapshot = `${JSON.stringify(["/", "/books"])}|${JSON.stringify(["money"])}|${JSON.stringify(["/bi"])}`
    expect(parseNavPrefs(snapshot)).toEqual({ pinned: ["/", "/books"], sections: ["money"], recent: ["/bi"] })
  })

  it("reads the server snapshot as nothing stored, so the first frame is the default rail", () => {
    expect(parseNavPrefs(NAV_PREFS_SERVER_SNAPSHOT)).toEqual({ pinned: null, sections: null, recent: [] })
  })
})
