import { execSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"

/**
 * Capture every display label the desks rendered at the branch point.
 *
 * Run against a checkout of the base commit; writes `lib/display-baseline.json`,
 * which `lib/preserved.test.ts` then holds this pass to. The labels are the `Stat`
 * labels, the panel titles, the table column headers and the readout labels: the
 * things a reader actually sees as a named fact.
 */

const ROOT = process.cwd()

const FILES = execSync("git ls-files 'components/**/*.tsx' 'app/**/*.tsx'", { cwd: ROOT }).toString().trim().split("\n")

const ROUTE_COMPONENTS = [
  ["/", ["components/warroom/command.tsx", "components/desks/command-desk.tsx", "components/desks/shared.tsx"]],
  ["/financials", ["components/desks/finance-desks.tsx"]],
  ["/treasury", ["components/desks/finance-desks.tsx"]],
  ["/customers", ["components/desks/finance-desks.tsx"]],
  ["/vendors", ["components/desks/finance-desks.tsx"]],
  ["/capital", ["components/desks/capital-desk.tsx", "components/warroom/allocation.tsx"]],
  ["/owner", ["components/desks/owner-desk.tsx"]],
  ["/demand", ["components/desks/customer-desk.tsx"]],
  ["/week", ["components/desks/operator-desk.tsx"]],
  ["/holdings", ["components/desks/holdings-desk.tsx"]],
  ["/holdings/:id", ["components/desks/record-desks.tsx"]],
  ["/ideas", ["components/desks/origination-desk.tsx"]],
  ["/alerts", ["components/desks/record-desks.tsx"]],
  ["/corporate", ["components/desks/record-desks.tsx"]],
  ["/scorecard", ["components/desks/record-desks.tsx"]],
  ["/reports", ["components/desks/record-desks.tsx"]],
  ["/people", ["components/desks/firm-desks.tsx"]],
  ["/assets", ["components/desks/firm-desks.tsx"]],
  ["/work", ["components/desks/firm-desks.tsx"]],
  ["/wiki", ["components/desks/firm-desks.tsx"]],
  ["/audience", ["components/desks/firm-desks.tsx"]],
  ["/companies/:id", ["components/desks/cockpit.tsx"]],
  ["/operations/who", ["components/ops/who-board.tsx", "components/ops/team-page.tsx"]],
  ["/operations/tasks", ["components/ops/tasks-page.tsx"]],
  ["/operations/collab", ["components/ops/collab-page.tsx"]],
  ["/operations/team", ["components/ops/team-page.tsx"]],
  ["/operations/activity", ["components/ops/activity-feed.tsx"]],
  ["/styles", ["components/desks/style-desk.tsx"]],
]

const PATTERNS = [
  /\b(?:label|title)="([^"]{2,60})"/g,
  /\{ key: "[^"]+", header: "([^"]{2,60})"/g,
]

const labelsByRoute = {}
for (const [route, files] of ROUTE_COMPONENTS) {
  const seen = new Set()
  for (const file of files) {
    if (!FILES.includes(file)) continue
    const text = readFileSync(`${ROOT}/${file}`, "utf8")
    for (const pattern of PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        const label = match[1].trim()
        if (!label || label.includes("${") || label.length < 2) continue
        seen.add(label)
      }
    }
  }
  labelsByRoute[route] = [...seen].sort()
}

const payload = {
  capturedFrom: process.env.BASE_COMMIT ?? "main",
  note: "Every display label the desks rendered at the branch point. lib/preserved.test.ts fails if one stops being rendered anywhere.",
  routes: labelsByRoute,
}

writeFileSync(`${ROOT}/lib/display-baseline.json`, `${JSON.stringify(payload, null, 2)}\n`)
const total = Object.values(labelsByRoute).reduce((sum, rows) => sum + rows.length, 0)
console.log(`captured ${total} labels across ${Object.keys(labelsByRoute).length} routes`)
