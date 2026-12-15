import { DocumentsDesk } from "@/components/desks/documents-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/documents", <DocumentsDesk />)
}
