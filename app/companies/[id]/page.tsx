import { Suspense } from "react"
import { Cockpit } from "@/components/desks/cockpit"
import { CompanyGate } from "@/components/ops/company-gate"

export default async function Page({ params }: PageProps<"/companies/[id]">) {
  const { id } = await params
  return (
    <CompanyGate companyId={id}>
      <Suspense fallback={<div className="p-6 font-mono text-xs tracking-[0.16em] text-amber">LOADING COMPANY</div>}>
        <Cockpit id={id} />
      </Suspense>
    </CompanyGate>
  )
}
