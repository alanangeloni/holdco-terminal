"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Building2, Check, ChevronDown, Lock } from "lucide-react"
import { cn } from "cn"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { StatusPip } from "@/components/warroom/kit"
import { compactMoney } from "@/lib/format"
import { useScopedBook, useScope } from "@/lib/scope"
import { healthTone, scopeLabel, scopeOptions } from "@/lib/scope-options"

/**
 * The global scope switcher.
 *
 * The pill states the scope the whole terminal is reading. Opening it lists the
 * holdco row and every company in scope, each with its own revenue and health
 * dot, and each with the three places a reader actually wants to go: the company
 * overview, its books, and the analyst.
 *
 * A company member's pill is locked to their own companies: the dropdown still
 * opens, but there is no holdco row to pick and no company outside their wall to
 * see. The narrowing is `lib/scope-options`, which filters on the same company ids
 * the page gate uses.
 */
export function ScopeSwitcher() {
  const book = useScopedBook()
  const scope = useScope()
  const router = useRouter()
  const [open, setOpen] = useState(false)

  const options = useMemo(() => scopeOptions(book, scope.companyIds), [book, scope.companyIds])
  const label = useMemo(() => scopeLabel(scope, book), [scope, book])
  const holdcoWide = scope.companyIds === null
  const currency = book.holdcos[0]?.currency ?? "USD"

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    if (!open) return
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Scope: ${label}. Open the scope switcher.`}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={holdcoWide ? "Reading the whole holding company" : "Locked to your own companies"}
          className={cn(
            "flex shrink-0 items-center gap-1.5 border px-1.5 py-1 font-mono text-[10px] tracking-[0.14em] uppercase",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber",
            open ? "border-amber text-amber" : "border-border text-muted-foreground hover:border-amber hover:text-amber",
          )}
        >
          {holdcoWide ? <Building2 className="size-3" /> : <Lock className="size-2.5" />}
          <span className="max-w-36 truncate">{label}</span>
          <ChevronDown className={cn("size-3 transition-transform", open ? "rotate-180" : "")} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-[22rem] border border-amber/30 bg-card p-0 text-foreground shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
          <span className="font-mono text-[9px] tracking-[0.2em] text-amber uppercase">Scope</span>
          <span className="h-px flex-1 bg-border/60" />
          <span className="font-mono text-[9px] text-muted-foreground">
            {options.length} {holdcoWide ? "row" : "company"}
          </span>
        </div>
        <div className="max-h-[60vh] overflow-y-auto py-1">
          {options.map((option) => {
            const tone = healthTone(option.health)
            return (
              <div key={option.id} className="border-b border-border/40 px-1.5 py-1 last:border-b-0">
                <div className="flex items-center gap-1.5">
                  <StatusPip tone={tone} label={`${option.health} health`} />
                  <Link
                    href={option.href}
                    onClick={() => setOpen(false)}
                    className="min-w-0 flex-1 truncate text-[11.5px] hover:text-amber"
                  >
                    {option.name}
                  </Link>
                  <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-muted-foreground">
                    {compactMoney(option.revenue, currency)}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1 pl-3">
                  <span className="mr-auto truncate font-mono text-[8.5px] tracking-[0.1em] text-muted-foreground/80 uppercase">
                    {option.industry}
                  </span>
                  <ScopeJump label="Overview" onClick={() => go(option.href)} />
                  <ScopeJump label="Books" onClick={() => go(option.booksHref)} />
                  <ScopeJump label="Ask BI" onClick={() => go(option.biHref)} />
                </div>
              </div>
            )
          })}
        </div>
        <div className="flex items-center gap-2 border-t border-border px-2.5 py-1 font-mono text-[8.5px] text-muted-foreground">
          {holdcoWide ? (
            <>
              <Check className="size-2.5 text-up" aria-hidden />
              <span>Every company and every rollup is in scope.</span>
            </>
          ) : (
            <>
              <Lock className="size-2.5 text-amber" aria-hidden />
              <span>Locked to your own companies. Holdco rollups are outside this session.</span>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function ScopeJump({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="border border-border/70 px-1 py-px font-mono text-[8.5px] tracking-wide text-muted-foreground uppercase hover:border-amber/60 hover:text-amber"
    >
      {label}
    </button>
  )
}
