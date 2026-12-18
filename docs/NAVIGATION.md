# Navigation

The terminal has thirty-eight desks. Getting to any of them should take one click
or two keystrokes, and the way there should never depend on remembering where a
desk was filed. This is how that is arranged, and which file owns which part of it.

## The one list, and the shape on top of it

`lib/nav.ts` is still the only place a desk is listed. It holds the section a desk
belongs to, its code, its label, its one-line hint, and whether it is `ownerOnly`.
Everything else — the rail, the mobile sheet, the sub-tab strip, the breadcrumbs,
the launcher, the scope switcher — is derived from it, so a desk cannot exist in
one surface and be missing from another.

`lib/nav-desks.ts` adds the *shape* a reader moves through and never adds a desk:

| Export | What it answers |
| --- | --- |
| `FAMILIES` | Which desks belong side by side in one workspace strip |
| `deskForPath` | Which desk a URL belongs to, detail pages included |
| `familyForPath` / `familyTabs` | The strip for a route, filtered to what the session may open |
| `DEFAULT_PINS` / `resolvePinned` / `togglePinned` | The desks at the top, and what a stored pin means |
| `resolveOpenSections` / `toggleOpenSection` | Which accordion sections are open |
| `resolveRecent` / `pushRecentDesk` | The last four desks visited |
| `trailFor` | `HoldCo › Money › Books` |
| `filterDesks` / `deskMatches` | The rail's live filter |

`lib/launcher.ts` is the same idea for the `Ctrl/Cmd K` surface: `idleGroups` for
what is shown before a key is pressed, `searchGroups` for what is ranked after.

## The two walls

There are two, and they are different:

- **The company wall.** A company member sees only their own companies. It is
  carried by `NavScope.holdcoWide` and the `HOLDCO_ONLY` set in `lib/nav.ts`, and
  by `filterBook` for the records behind the desks.
- **The ratings wall.** Only the holdco owner sees `/front-office` and
  `/front-office/cards`. It is carried by `NavItem.ownerOnly`, and it is narrower
  than the company wall: a holdco *admin* is holdco-wide everywhere else and still
  must not see that anyone is being graded.

Every derived list filters through `allNavItems(scope)` or `navFor(scope)`, which
apply both walls. That is deliberate: a wall applied in the rail but not in the
launcher is not a wall. `lib/nav-desks.test.ts` and `lib/launcher.test.ts` assert
the omission in each surface by name, code, hint and href — including for a fuzzy
query that spells the desk out.

A saved pin is filtered the same way. A pin written by an owner is stored as a
path, and `resolvePinned` drops any path the current session cannot open, so
signing in as a member on the same browser cannot surface the front office.

## What is saved, and where

`lib/nav-prefs.ts` owns all of it. Two are standing choices and live in
`localStorage`; one describes the visit and lives in `sessionStorage`.

| Key | Storage | Meaning |
| --- | --- | --- |
| `holdco-nav-pinned-v1` | `localStorage` | The pinned hrefs, in the operator's own order. Absent means "use the defaults"; `[]` means "pinned nothing". |
| `holdco-nav-sections-v1` | `localStorage` | The open accordion sections. Absent means "open the one I am in". |
| `holdco-nav-recent-v1` | `sessionStorage` | The last six desks visited; four are shown. |

Every read is total. Corrupt JSON, a value of the wrong shape, a key from an older
build and a browser that blocks storage all resolve to "nothing stored", and every
caller treats that as "use the defaults". That is what keeps a private window from
having a broken rail, and it is pinned in `lib/nav-prefs.test.ts`.

The three keys are read through one external store (`subscribeNavPrefs`,
`navPrefsSnapshot`) so a pin toggled in the rail is seen by the launcher and the
recent list without prop drilling, and the snapshot is a string so
`useSyncExternalStore` can compare it by identity.

## The rail

`components/shell/rail.tsx`, rendered in the desktop aside and in the mobile
sheet.

- **Pinned** first, then the sections. Pinning is a hover star on every row; the
  star is visible without hover on a narrow rail, because a touch screen never
  hovers.
- **Accordion.** The effective open set is *derived* —
  `draft ?? resolveOpenSections(stored, active)` — rather than written into state
  from an effect, so a route change cannot cascade an extra render. Once the
  operator opens or closes a section themselves, that is kept, including a fully
  collapsed rail.
- **Filter.** Live, across every section. `/` focuses it when the reader is not
  typing and no dialog is open; `Escape` clears it. The filter temporarily opens
  every section that has a match and hides the rest.

## The workspace bar

`components/shell/workspace-bar.tsx`, mounted inside `<main>` above the page.

Two rows: the family's tabs, then the breadcrumb and the recent pills. It returns
`null` for a route with no family (`/switch`, `/styles`), so those pages are
unchanged apart from the rail.

The recent list is written from an effect on the settled route, and only when the
path is a desk the reader may open.

## The scope switcher

`components/shell/scope-switcher.tsx`, with `lib/scope-options.ts` behind it.

A holdco-wide session gets a `HOLDCO-WIDE` pill and a dropdown with the holdco row
plus every company, ordered by revenue, each with its own health dot and three
destinations. A company member's pill names their company (or their count) and the
dropdown lists only their companies, with no holdco row to pick. The narrowing
uses the same `companyIds` the page gate uses, so the control cannot offer a
company the rest of the app would refuse.

## The launcher

`components/shell/search-all.tsx`, with `lib/launcher.ts` behind it.

It opens on three groups — Pinned, Recent, Instant actions — and switches to
ranked search on the first keystroke. Shortcut pills come from `JUMP_MAP` in
`lib/hotkeys.ts`, so a pill is only ever printed for a jump that actually works.

`lib/hotkeys.ts` is still the one hotkey table, read by the `?` sheet, the shell's
listener, the launcher and the tests. Two keys moved in this pass:

- `G D` is the Executive desk (it was `G W`), so the launcher's pill and the jump
  agree. `G R` is the Daily brief.
- `/` focuses the rail filter rather than opening the console; `Ctrl/Cmd J` is
  still the console.

## Verification

- `lib/nav-desks.test.ts`, `lib/launcher.test.ts`, `lib/scope-options.test.ts` and
  `lib/nav-prefs.test.ts` cover the model and the walls.
- `lib/preserved.test.ts` still proves that no route, seed field, display label or
  nav target was lost.
- `scripts/shots-v8.mjs` walks the four surfaces in Chromium as both the owner and
  a company member, asserts the wiring (a pin survives a reload, the section choice
  is written, `/` focuses the filter, a sub-tab moves in one click, the switcher's
  row count, the launcher's groups and pills, and the member's surfaces being free
  of owner-only desks), and writes the four screenshots.
