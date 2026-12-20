"use client"

import { useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Empty, PageHead, Panel, Tag } from "@/components/terminal/kit"
import { ActorBadge, ActorStatusTag, PlatformTag } from "@/components/ops/ui"
import { useDemoAccounts, useSessionSwitcher } from "@/lib/ops/client"
import { OPS_COMPANIES, companyName } from "@/lib/ops/companies"
import { ACCESS_ROLE_LABEL, PLATFORM_LABEL } from "@/lib/ops/labels"
import type { AccessRole, ActorKind } from "@/lib/ops/types"

const EMPTY_ACCOUNTS: { id: string; name: string; kind: ActorKind; role: AccessRole; jobTitle: string; platform: string | null; companyIds: string[] }[] = []

export function SwitchPage() {
  const demo = useDemoAccounts()
  const { switchTo, signOut, busy, error } = useSessionSwitcher()
  const [role, setRole] = useState<"all" | AccessRole>("all")
  const [kind, setKind] = useState<"all" | ActorKind>("all")

  const accounts = demo.data?.accounts ?? EMPTY_ACCOUNTS
  const principal = demo.data?.principal ?? null
  const rows = accounts
    .filter((account) => (role === "all" ? true : account.role === role))
    .filter((account) => (kind === "all" ? true : account.kind === kind))

  return (
    <div>
      <PageHead
        kicker="Demo access"
        title="Choose who you are"
        job="Pick a person or an agent to view the terminal as. There are no passwords in this demo."
        lede="A holdco owner or admin sees every company and every rollup. A company member sees only the companies on their list, and the navigation, search and palette narrow with them."
        actions={
          principal ? (
            <Button size="sm" variant="outline" onClick={() => void signOut()}>
              Sign out
            </Button>
          ) : null
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <Panel title={principal ? `Viewing as ${principal.name}` : "Nobody signed in"} sub={principal ? `${ACCESS_ROLE_LABEL[principal.role]} · ${principal.kind}` : "Reading the seeded book as a visitor"}>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {principal ? (
              <>
                <ActorStatusTag status="active" />
                <Tag tone={principal.role === "member" ? "warn" : "accent"}>
                  {principal.role === "member" ? "Wall active" : "Holdco wide"}
                </Tag>
                {principal.companyIds.length ? (
                  <span className="flex flex-wrap items-center gap-1">
                    {principal.companyIds.map((id) => (
                      <Tag key={id} tone="neutral">
                        {companyName(id)}
                      </Tag>
                    ))}
                  </span>
                ) : (
                  <span className="font-mono text-[10px] text-muted-foreground">every company in the portfolio</span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">
                The demo opens with the seeded September close. Choose an account below to see the walls.
              </span>
            )}
          </div>
        </Panel>

        <div className="flex flex-wrap items-center gap-1">
          {([
            ["all", "Every role"],
            ["owner", "Holdco owner"],
            ["admin", "Holdco admin"],
            ["member", "Company member"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setRole(value)}
              aria-pressed={role === value}
              className={cn(
                "border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
                role === value ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
          {([
            ["all", "People and agents"],
            ["human", "People"],
            ["agent", "Agents"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setKind(value)}
              className={cn(
                "border border-border px-2 py-1 font-mono text-[10px] tracking-wider uppercase",
                kind === value ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {demo.error ? <p className="font-mono text-[10px] text-down">{demo.error}</p> : null}
        {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
        {demo.loading ? <Panel title="Loading"><Empty>Reading the roster…</Empty></Panel> : null}

        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((account) => {
            const active = principal?.actorId === account.id
            return (
              <section
                key={account.id}
                className={cn("flex flex-col gap-2 border bg-card p-2.5", active ? "border-amber" : "border-border")}
              >
                <div className="flex items-start gap-2">
                  <ActorBadge actor={account} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium">{account.name}</div>
                    <div className="truncate font-mono text-[9.5px] text-muted-foreground">{account.jobTitle || "no title"}</div>
                  </div>
                  {active ? <Tag tone="accent">current</Tag> : null}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Tag tone={account.kind === "agent" ? "info" : "warn"}>{account.kind}</Tag>
                  <Tag tone={account.role === "owner" ? "accent" : account.role === "admin" ? "warn" : "neutral"}>
                    {ACCESS_ROLE_LABEL[account.role]}
                  </Tag>
                  {account.platform ? <PlatformTag platform={account.platform as "grok-bot" | "muse" | "other"} /> : null}
                </div>
                <div className="min-h-8 font-mono text-[9.5px] text-muted-foreground">
                  {account.role === "member" ? (
                    account.companyIds.length ? (
                      account.companyIds.map((id) => companyName(id)).join(" · ")
                    ) : (
                      <span className="text-down">no company assigned yet</span>
                    )
                  ) : (
                    <span>every company · rollups and the board pack</span>
                  )}
                </div>
                <Button size="sm" variant={active ? "outline" : "default"} disabled={busy === account.id || active} onClick={() => void switchTo(account.id)}>
                  {active ? "Signed in" : busy === account.id ? "Switching…" : "View as"}
                </Button>
              </section>
            )
          })}
        </div>
        {rows.length === 0 && !demo.loading ? (
          <Panel title="Nobody matches">
            <Empty>No account matches this filter.</Empty>
          </Panel>
        ) : null}

        <Panel title="What each role sees" bodyClassName="p-0">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[9.5px] tracking-[0.1em] text-amber uppercase">
                <th className="border-b border-border px-2 py-1.5 text-left font-medium">Role</th>
                <th className="border-b border-border px-2 py-1.5 text-left font-medium">Companies</th>
                <th className="border-b border-border px-2 py-1.5 text-left font-medium">Holdco desks</th>
                <th className="border-b border-border px-2 py-1.5 text-left font-medium">Search and palette</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Holdco owner / admin", "Every company", "Command, treasury, capital, owner earnings, board pack", "Indexes the whole portfolio"],
                ["Company member", "Only their list", "Hidden — the page answers 403", "Narrowed to their companies"],
                ["Agent", "Same rule, per token", "Hidden — the API answers 403", "API reads are narrowed the same way"],
              ].map(([roleLabel, companies, desks, search]) => (
                <tr key={roleLabel} className="border-b border-border/60">
                  <td className="px-2 py-1.5 whitespace-nowrap">{roleLabel}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{companies}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{desks}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{search}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <div className="flex flex-wrap gap-2 font-mono text-[10px] text-muted-foreground">
          <Link href="/operations/team" className="underline hover:text-amber">
            Manage the roster and company teams
          </Link>
          <Link href="/operations/collab" className="underline hover:text-amber">
            Open the channel space
          </Link>
          <Link href="/operations/tasks" className="underline hover:text-amber">
            Task board
          </Link>
        </div>
        <p className="font-mono text-[9.5px] text-muted-foreground">
          {PLATFORM_LABEL["grok-bot"]} and {PLATFORM_LABEL.muse} agents are ordinary roster entries. Each one can hold its own token, and the token carries the same company wall.
          {" "}
          {OPS_COMPANIES.length} companies are seeded in this demo.
        </p>
      </div>
    </div>
  )
}
