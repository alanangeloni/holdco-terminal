"use client"

import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"
import { Input } from "@/components/ui/input"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Menu, Search, TerminalSquare, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { OperatorConsole } from "@/components/warroom/console"
import { SoundToggle } from "@/components/warroom/sound-toggle"
import { Classification, KeyCap, StatusPip } from "@/components/warroom/kit"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { navActive, navFor } from "@/lib/nav"
import { deriveAlerts } from "@/lib/alerts"
import { compact, compactMoney, monthLabel, todayISO } from "@/lib/format"
import { usePortfolio } from "@/lib/store"
import { filterBook, type ScopeValue } from "@/lib/scope"
import { pastDueTotal, snapshotFor } from "@/lib/view"
import {
  applyStyle,
  parseStyleSnapshot,
  readStored,
  STYLE_SERVER_SNAPSHOT,
  styleSnapshot,
  subscribeStyle,
  wordmarkFor,
} from "@/lib/style"

function useHoldcoStyle() {
  const snapshot = useSyncExternalStore(subscribeStyle, styleSnapshot, () => STYLE_SERVER_SNAPSHOT)
  return parseStyleSnapshot(snapshot)
}

function RailLinks({ onNavigate, holdcoWide, companyIds }: { onNavigate?: () => void; holdcoWide: boolean; companyIds: string[] | null }) {
  const pathname = usePathname()
  const alerts = usePortfolio((state) => deriveAlerts(filterBook(state, companyIds), todayISO()).length)
  const groups = useMemo(() => navFor(holdcoWide), [holdcoWide])
  return (
    <nav className="flex flex-col gap-3 px-2 py-3">
      {groups.map((group) => (
        <div key={group.group}>
          <div className="px-2 pb-1 text-[10px] tracking-[0.16em] text-muted-foreground uppercase">{group.group}</div>
          {group.items.map((item) => {
            const on = navActive(pathname, item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                data-active={on ? "true" : "false"}
                className={`rail-link flex items-center gap-2 px-2 py-1 text-xs ${on ? "bg-amber/15 text-amber" : "text-foreground/80 hover:bg-accent"}`}
              >
                <span className="w-8 font-mono text-[10px] text-amber">{item.code}</span>
                <span>{item.label}</span>
                {item.code === "ALR" && alerts > 0 ? (
                  <span className="ml-auto font-mono text-[10px] text-down">{alerts}</span>
                ) : null}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

export function Shell({ children, scope }: { children: React.ReactNode; scope: ScopeValue }) {
  const ready = useSyncExternalStore(
    (notify) => usePortfolio.persist.onFinishHydration(() => notify()),
    () => usePortfolio.persist.hasHydrated(),
    () => false,
  )
  const [menu, setMenu] = useState(false)
  const [palette, setPalette] = useState(false)
  const [operator, setOperator] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [clock, setClock] = useState("")
  const router = useRouter()
  const pathname = usePathname()
  const full = usePortfolio()
  const book = useMemo(() => filterBook(full, scope.companyIds), [full, scope.companyIds])
  const holdcoWide = scope.companyIds === null
  const reset = usePortfolio((state) => state.reset)
  const setAsOf = usePortfolio((state) => state.setAsOf)
  const replyActivity = usePortfolio((state) => state.replyActivity)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [replyText, setReplyText] = useState("")
  const { style, mode } = useHoldcoStyle()

  useLayoutEffect(() => {
    const stored = readStored()
    applyStyle(stored.style, stored.mode)
  }, [style, mode])

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString([], { hour12: false }))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      if ((event.metaKey || event.ctrlKey) && key === "k") {
        event.preventDefault()
        setOperator((open) => !open)
        return
      }
      // A bare "/" is the old quick search; it now opens the same console.
      if (key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null
        const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
        if (typing) return
        event.preventDefault()
        setOperator(true)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const periods = useMemo(
    () => [...new Set(book.statements.map((statement) => statement.period))].sort().reverse(),
    [book.statements],
  )
  const snap = useMemo(() => snapshotFor(book, book.companies, "full"), [book])
  const alerts = useMemo(() => deriveAlerts(book, todayISO()), [book])
  const currency = book.holdcos[0]?.currency ?? "USD"
  /**
   * The tape. Each item is a real figure from the current close with its own
   * label, so it reads as a feed rather than a string of loose numbers. Directional
   * items are green for up and red for down, and nothing here is ever blue.
   */
  const tape: { label: string; text: string; tone?: "up" | "down" }[] = [
    { label: "REV", text: compactMoney(snap.revenue, currency) },
    { label: "NI", text: compactMoney(snap.netIncome, currency), tone: snap.netIncome < 0 ? "down" : "up" },
    { label: "COSTS", text: compactMoney(snap.totalCosts, currency) },
    { label: "CASH", text: compactMoney(snap.cash, currency) },
    { label: "SESS", text: compact(snap.sessions) },
    { label: "HC", text: String(snap.headcount) },
    { label: "AR DUE", text: compactMoney(pastDueTotal(book), currency) },
    { label: "ALERTS", text: String(alerts.length), tone: alerts.some((alert) => alert.severity === "high") ? "down" : "up" },
    ...(holdcoWide ? [] : [{ label: "SCOPE", text: `${book.companies.length} COMPAN${book.companies.length === 1 ? "Y" : "IES"}` }]),
  ]

  if (!ready) {
    return (
      <div className="grid h-screen place-items-center bg-background font-mono text-xs tracking-[0.2em] text-amber">
        HOLDCO WAR ROOM · LOADING BOOK
      </div>
    )
  }

  const brandLine = holdcoWide
    ? book.holdcos[0]?.name ?? "Portfolio"
    : book.companies.length === 1
      ? book.companies[0].name
      : `${book.companies.length} companies`

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      {operator ? <OperatorConsole onClose={() => setOperator(false)} /> : null}
      <header className="term-header no-print flex items-center gap-2 border-b border-border bg-card px-2 py-1.5">
        <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setMenu(true)} aria-label="Open navigation">
          <Menu />
        </Button>
        <div className="min-w-0">
          <div className="wordmark font-mono text-[11px] tracking-[0.18em] text-amber">{wordmarkFor(style)}</div>
          <div className="truncate text-[10px] text-muted-foreground">{brandLine}</div>
        </div>
        <div className="ml-2 hidden min-w-0 flex-1 overflow-hidden md:block">
          {pathname === "/" ? (
            // The Command war room carries its own richer feed; one ribbon, not two.
            <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
              <StatusPip tone="up" live label="Close loaded" />
              <span className="tracking-[0.18em] uppercase">Situation room</span>
              <span className="text-border">/</span>
              <span>{book.companies.length} units</span>
              <span className="text-border">/</span>
              <span>{alerts.length} alerts</span>
            </div>
          ) : (
            <div className="tape-track font-mono text-[11px] text-steel">
              {[...tape, ...tape].map((item, index) => (
                <span key={`${item.label}-${index}`} className="flex items-center gap-1.5 px-4 whitespace-nowrap">
                  <span className="text-[9px] tracking-[0.14em] text-muted-foreground">{item.label}</span>
                  <span className={item.tone === "up" ? "text-up" : item.tone === "down" ? "text-down" : ""}>{item.text}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">AS OF</span>
          <Select value={book.asOf} onValueChange={setAsOf}>
            <SelectTrigger size="sm" className="font-mono" aria-label="As-of month">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(periods.length ? periods : [book.asOf]).map((period) => (
                <SelectItem key={period} value={period}>
                  {monthLabel(period)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={() => setOperator(true)}
            aria-label="Open the operator console"
            aria-keyshortcuts="Control+K"
            title="Operator console (Ctrl K)"
            className="flex items-center gap-1.5 border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber"
          >
            <TerminalSquare className="size-3" />
            <span className="hidden sm:inline">Console</span>
            <KeyCap>⌘K</KeyCap>
          </button>
          <Button variant="outline" size="sm" onClick={() => setPalette(true)}>
            <Search />
            <span className="hidden sm:inline">Search</span>
          </Button>
          <SoundToggle />
          <Link
            href="/switch"
            className="hidden items-center gap-1.5 border border-border px-2 py-1 text-[10px] tracking-wider uppercase hover:border-amber hover:text-amber sm:flex"
            title="Demo user switcher"
          >
            <UserRound className="size-3" />
            <span className="max-w-28 truncate">{scope.name}</span>
            <span className="font-mono text-[9px] text-amber">{holdcoWide ? scope.role.toUpperCase() : "COMPANY"}</span>
          </Link>
          <span className="hidden font-mono text-[11px] text-amber md:inline">{clock}</span>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="no-print hidden w-52 shrink-0 overflow-y-auto border-r border-border bg-sidebar lg:block">
          <RailLinks holdcoWide={holdcoWide} companyIds={scope.companyIds} />
        </aside>
        <main className="min-w-0 flex-1 overflow-auto">{children}</main>
      </div>
      <footer className="term-footer no-print flex items-center justify-between gap-3 border-t border-border px-3 py-1 text-[10px] text-muted-foreground">
        <button type="button" className="flex min-w-0 items-center gap-2 truncate text-left hover:text-foreground" onClick={() => setActivityOpen(true)}>
          <StatusPip tone={alerts.some((alert) => alert.severity === "high") ? "down" : "up"} live label="Activity feed" />
          <span className="truncate">{book.activity[0]?.message ?? "No activity yet."}</span>
        </button>
        <span className="hidden shrink-0 items-center gap-3 sm:flex">
          <Classification>{holdcoWide ? "holdco-wide" : "company scope"}</Classification>
          <span className="font-mono">{alerts.length} alerts</span>
          <Classification>close {book.asOf}</Classification>
        </span>
        <button
          type="button"
          className="shrink-0 font-mono tracking-wider uppercase hover:text-amber"
          onClick={() => {
            if (window.confirm("Reset the book to the seeded September close? Local edits will be replaced.")) reset()
          }}
        >
          Reset book
        </button>
      </footer>

      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="w-64 gap-0 bg-sidebar p-0">
          <SheetHeader className="border-b border-border px-3 py-3">
            <SheetTitle className="font-mono text-xs tracking-[0.16em] text-amber">HOLDCO TERMINAL</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <RailLinks onNavigate={() => setMenu(false)} holdcoWide={holdcoWide} companyIds={scope.companyIds} />
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={activityOpen} onOpenChange={setActivityOpen}>
        <SheetContent className="w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="font-mono text-xs tracking-[0.16em] text-amber">ACTIVITY</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-2 overflow-y-auto px-4 pb-6">
            {book.activity.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : null}
            {book.activity.map((event) => (
              <div key={event.id} className={`border-b border-border py-2 ${event.replyToId ? "pl-4" : ""}`}>
                <div className="font-mono text-[10px] text-muted-foreground">{event.at.replace("T", " ").slice(0, 19)}</div>
                {event.replyToId ? <div className="font-mono text-[10px] text-amber">Reply</div> : null}
                <div className="text-sm">{event.message}</div>
                <button type="button" className="mt-1 font-mono text-[10px] text-muted-foreground hover:text-amber" onClick={() => setReplyTo(event.id)}>Reply</button>
                {replyTo === event.id ? (
                  <form
                    className="mt-1 flex gap-2"
                    onSubmit={(submit) => {
                      submit.preventDefault()
                      if (!replyText.trim()) return
                      replyActivity(event.id, replyText.trim())
                      setReplyText("")
                      setReplyTo(null)
                    }}
                  >
                    <Input value={replyText} onChange={(change) => setReplyText(change.target.value)} className="h-8 font-mono text-xs" />
                    <Button size="sm" type="submit">Send</Button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>

      <CommandDialog open={palette} onOpenChange={setPalette} title="Jump" description="Search the portfolio">
        <CommandInput placeholder="Company, person, customer, invoice, page…" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Desks">
            {navFor(holdcoWide).flatMap((group) => group.items).map((item) => (
              <CommandItem key={item.href} onSelect={() => { setPalette(false); router.push(item.href) }}>
                <span className="font-mono text-[10px] text-amber">{item.code}</span>
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Companies">
            {book.companies.map((company) => (
              <CommandItem key={company.id} onSelect={() => { setPalette(false); router.push(`/companies/${company.id}`) }}>
                {company.name}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="People and agents">
            {book.people.map((person) => (
              <CommandItem key={person.id} onSelect={() => { setPalette(false); router.push(holdcoWide ? "/people" : "/operations/team") }}>
                {person.name}
                <span className="text-muted-foreground">{person.kind}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Customers">
            {book.customers.map((customer) => (
              <CommandItem key={customer.id} onSelect={() => { setPalette(false); router.push(`/companies/${customer.companyId}?tab=receivables`) }}>
                {customer.name}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Invoices">
            {book.invoices.map((invoice) => (
              <CommandItem key={invoice.id} onSelect={() => { setPalette(false); router.push(`/companies/${invoice.companyId}?tab=receivables`) }}>
                {invoice.number}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Vendors">
            {book.vendors.map((vendor) => (
              <CommandItem key={vendor.id} onSelect={() => { setPalette(false); router.push(`/companies/${vendor.companyId}?tab=payables`) }}>
                {vendor.name}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Wiki">
            {book.pages.map((page) => (
              <CommandItem key={page.id} onSelect={() => { setPalette(false); router.push(`/companies/${page.companyId}?tab=wiki`) }}>
                {page.title}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  )
}
