/**
 * Company ids the command center seeds against. They must match the demo book in
 * `lib/seed.ts`; `lib/ops/seed.test.ts` fails if the two ever drift apart.
 */
export const OPS_COMPANIES = [
  { id: "c_northglass", name: "Northglass Systems", code: "NGL" },
  { id: "c_helio", name: "Helio Freight", code: "HLF" },
  { id: "c_vesper", name: "Vesper & Rye Coffee", code: "VRC" },
  { id: "c_lumen", name: "Lumen Field Co.", code: "LFC" },
  { id: "c_atlas", name: "Atlas Field Notes", code: "AFN" },
  { id: "c_kite", name: "Kite & Co.", code: "KIT" },
] as const

export type OpsCompanyId = (typeof OPS_COMPANIES)[number]["id"]

export function companyName(id: string | null | undefined) {
  if (!id) return "Holdco"
  return OPS_COMPANIES.find((company) => company.id === id)?.name ?? id
}

export function companyCode(id: string | null | undefined) {
  if (!id) return "HOLD"
  return OPS_COMPANIES.find((company) => company.id === id)?.code ?? "—"
}
