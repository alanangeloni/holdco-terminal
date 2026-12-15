import type { ReactNode } from "react"
import { Panel, Tag } from "@/components/terminal/kit"
import { roleCan, type BooksCapability } from "@/lib/books/access"
import type { BooksRole } from "@/lib/books/types"

/**
 * A form that is only rendered when the session may actually use it.
 *
 * A company member is read-only in Books by default, so most visitors to these desks
 * cannot post. Rendering the form anyway and letting the server reject the submission
 * is a worse experience than not offering it — but the two must never disagree, so
 * both sides read the same table: this calls `roleCan`, and the action calls
 * `assertBooksCapability`.
 *
 * The refusal is still the server's. If this component were bypassed entirely, the
 * action would refuse the write.
 */
export function CanWrite({
  role,
  capability = "books.write",
  what,
  children,
}: {
  role: BooksRole | null
  capability?: BooksCapability
  /** The role a session would need, named for the reader. */
  what?: string
  children: ReactNode
}) {
  if (roleCan(role, capability)) return <>{children}</>
  const needed = capability === "books.period.close" || capability === "books.void" ? "accountant" : capability === "books.role.manage" ? "approver" : "bookkeeper"
  return (
    <Panel
      title="Read-only"
      sub="Your role on these books lets you read them and nothing more."
      action={<Tag tone="neutral">{role ?? "no role"}</Tag>}
    >
      <p className="text-xs text-muted-foreground">
        {what ?? "Changing the books"} needs the <span className="font-mono text-amber">{needed}</span> role. A holdco owner or admin can grant it on the
        Setup screen. The server refuses the write regardless of what is rendered here, so nothing on this page can be posted by a read-only session.
      </p>
    </Panel>
  )
}
