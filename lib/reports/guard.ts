/**
 * The report copy guard.
 *
 * An institutional report leaves the building, so it is held to a stricter rule
 * than any desk inside it: no Front Office vocabulary can survive into a page even
 * when the holdco owner generates the file. The rating engine is never imported by
 * this module or anything under `lib/reports` — and this guard is the second line,
 * because a *seeded record* could still carry one of those words. "Delaware
 * franchise tax" is a real filing on the book, and "franchise" is also a rating
 * tier, so the word is neutralised on the way onto paper.
 *
 * Every string that reaches a page goes through `reportText`. Nothing writes a raw
 * book string into the document.
 */

/** Words that must never appear on a report, with the neutral replacement. */
const REPLACEMENTS: { pattern: RegExp; replace: string }[] = [
  { pattern: /\bfront[\s-]?office\b/gi, replace: "the desk" },
  { pattern: /\bcut\s*risk\b/gi, replace: "watch" },
  { pattern: /\bovr\b/gi, replace: "" },
  { pattern: /\bscout(ing|ed|s)?\b/gi, replace: "research" },
  { pattern: /\bfranchise\b/gi, replace: "state" },
  { pattern: /\bsub-?scores?\b/gi, replace: "measures" },
  { pattern: /\bplayer cards?\b/gi, replace: "profile" },
  { pattern: /\bhot streak\b/gi, replace: "strong run" },
  { pattern: /\bunderutilized\b/gi, replace: "underused" },
]

/** The words a test searches for in a generated page. */
export const FORBIDDEN_REPORT_WORDS = ["OVR", "Scout", "Franchise", "Cut Risk", "Front Office"] as const

export function reportText(value: string): string {
  let out = value
  for (const rule of REPLACEMENTS) out = out.replace(rule.pattern, rule.replace)
  // A replacement can leave a double space or a space before punctuation behind.
  return out.replace(/\s{2,}/g, " ").replace(/\s+([,.;:])/g, "$1").trim()
}

/** True when a string is safe to print, used by the tests and by `assertReportSafe`. */
export function isReportSafe(value: string): boolean {
  return FORBIDDEN_REPORT_WORDS.every((word) => !new RegExp(`\\b${word.replace(/ /g, "\\s+")}\\b`, "i").test(value))
}
