/**
 * Starter questions for the desk.
 *
 * Built from the company names the session can actually see, so a member is never
 * offered a prompt the wall would refuse. Kept isomorphic — this module imports
 * nothing server-side — because the desk renders it in the browser.
 */

export interface Suggestion {
  label: string
  prompt: string
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

export function suggestionsFor(companyNames: string[]): Suggestion[] {
  const three = companyNames.slice(0, 3)
  const two = companyNames.slice(0, 2)
  const first = companyNames[0]
  return [
    {
      label: `Plot revenue · ${three.length || 1} compan${three.length === 1 ? "y" : "ies"}`,
      prompt: three.length ? `Plot revenue for ${joinNames(three)} last 12 months` : "Plot revenue last 12 months",
    },
    { label: "Compare expenses YTD", prompt: "Compare expenses YTD" },
    { label: "Margin trend", prompt: two.length ? `Margin trend for ${joinNames(two)}` : "Margin trend" },
    { label: "Cash and runway", prompt: "What is cash and runway by company" },
    { label: "What needs attention", prompt: "What are the alerts" },
    first
      ? { label: `${first} check-in`, prompt: `How is ${first} doing` }
      : { label: "Portfolio check-in", prompt: "Which companies are in scope" },
  ]
}
