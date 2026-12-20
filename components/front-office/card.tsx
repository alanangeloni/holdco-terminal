"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { usePalette } from "@/components/charts/charts"
import { ChartPanel } from "@/components/charts/frame"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Empty, PageHead, Panel, SegTabs, Stat, StatStrip, Tag } from "@/components/terminal/kit"
import { compactMoney, money, num, pct } from "@/lib/format"
import { api, useOpsData } from "@/lib/ops/client"
import { companyName } from "@/lib/ops/companies"
import type { RatedSeat } from "@/lib/front-office/repo"
import { BADGE_LABEL, BADGE_NOTE, DEPARTMENT_LABEL, FORM_LABEL, FORM_NOTE, SUB_SCORE_LABEL, TIER_BAND, TIER_LABEL } from "@/lib/front-office/types"
import { ROLE_PROFILE_LABEL } from "@/lib/front-office/roles"
import type { SubScoreLine } from "@/lib/front-office/explain"
import type { Snapshot } from "@/lib/front-office/types"
import { BackToBoard, formTone, SubScoreBars, TierLadder, tierTone } from "@/components/front-office/kit"

/**
 * A performance card.
 *
 * The card is the whole reading of one seat: the rating, the tier, the six sub-scores
 * with their weights, the badges, the points ledger split solo against agent, the
 * score over time, and the owner's evaluation beside the telemetry rather than in
 * place of it.
 *
 * The owner override is the only write on this page. It posts to `/api/ratings/seat`,
 * which refuses a non-owner with the fixed `403`, and the computed rating on the card is
 * never touched by it.
 */

interface CardPayload {
  subject: RatedSeat["subject"]
  rating: RatedSeat["rating"]
  scout: RatedSeat["scout"]
  explain: SubScoreLine[]
  history: {
    periods: string[]
    monthly: Snapshot[]
    weekly: Snapshot[]
    move: { delta: number; tone: "up" | "down" | "flat" } | null
    extremes: { peak: Snapshot; slump: Snapshot; latest: Snapshot } | null
    mover: { key: string; delta: number } | null
  }
  events: number
}

type Span = "3M" | "6M" | "12M" | "ALL"

export function PlayerCard({ subjectId }: { subjectId: string }) {
  const card = useOpsData<CardPayload>(`/api/ratings/seat?id=${encodeURIComponent(subjectId)}`, `ratings-seat:${subjectId}`)
  const [span, setSpan] = useState<Span>("6M")
  // The drafts are keyed by the stored value they came from, so a refresh resets them
  // without a state write inside an effect: a new stored value is a new draft.
  const [draft, setDraft] = useState<{ key: string; ovr: string; note: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const palette = usePalette()

  const data = card.data
  const scout = data?.scout ?? null
  const draftKey = scout ? `${scout.updatedAt}:${scout.scoutOvr}` : "none"
  const activeDraft = draft && draft.key === draftKey ? draft : { key: draftKey, ovr: scout ? String(scout.scoutOvr) : "", note: scout?.note ?? "" }
  const scoutDraft = activeDraft.ovr
  const noteDraft = activeDraft.note
  const setScoutDraft = (value: string) => setDraft({ ...activeDraft, ovr: value })
  const setNoteDraft = (value: string) => setDraft({ ...activeDraft, note: value })

  const series = useMemo(() => {
    if (!data) return []
    const monthly = data.history.monthly
    const count = span === "3M" ? 3 : span === "6M" ? 6 : span === "12M" ? 12 : monthly.length
    return monthly.slice(Math.max(0, monthly.length - count))
  }, [data, span])

  const chart = useMemo(() => {
    if (!series.length) return null
    const width = 720
    const height = 240
    const pad = { left: 34, right: 14, top: 14, bottom: 26 }
    const plotW = width - pad.left - pad.right
    const plotH = height - pad.top - pad.bottom
    const values = series.map((snapshot) => snapshot.ovr)
    const min = Math.max(40, Math.min(...values) - 4)
    const max = Math.min(99, Math.max(...values) + 4)
    const x = (index: number) => pad.left + (series.length === 1 ? plotW / 2 : (index / (series.length - 1)) * plotW)
    const y = (value: number) => pad.top + plotH - ((value - min) / Math.max(1, max - min)) * plotH
    const points = series.map((snapshot, index) => ({ x: x(index), y: y(snapshot.ovr), snapshot }))
    const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ")
    const ticks = [min, Math.round((min + max) / 2), max]
    return { width, height, pad, plotW, plotH, points, path, ticks, y, x, min, max }
  }, [series])

  const submit = async () => {
    const value = Number(scoutDraft)
    if (!Number.isFinite(value) || value < 0 || value > 99) {
      setError("A benchmark rating is a whole number from 0 to 99.")
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api("/api/ratings/seat", {
        method: "POST",
        body: JSON.stringify({ subjectId, scoutOvr: Math.round(value), note: noteDraft }),
      })
      card.refresh()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const clear = async () => {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/ratings/seat?id=${encodeURIComponent(subjectId)}`, { method: "DELETE" })
      card.refresh()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (card.loading) {
    return (
      <div className="p-6 font-mono text-[11px] tracking-[0.16em] text-amber uppercase">Loading the card</div>
    )
  }
  if (card.error || !data) {
    return (
      <div className="p-4">
        <Panel title="Card unavailable">
          <Empty>{card.error ?? "That seat is not on the register."}</Empty>
          <div className="pt-2">
            <BackToBoard />
          </div>
        </Panel>
      </div>
    )
  }

  const { subject, rating } = data
  const scoutDelta = scout ? scout.scoutOvr - rating.ovr : null

  return (
    <div>
      <PageHead
        kicker="Owner only · Performance card"
        title={subject.name}
        job={`${subject.role} · ${ROLE_PROFILE_LABEL[subject.profile]} profile · ${DEPARTMENT_LABEL[subject.department]}`}
        lede="A reading off verified events, not a review. The owner override is the owner's own evaluation, shown beside the telemetry and never in place of it."
        meta={
          <>
            <span>{subject.kind === "agent" ? "Agent" : "Person"}</span>
            <span>·</span>
            <span>{subject.companyIds.map(companyName).join(", ")}</span>
            <span>·</span>
            <span>{rating.verifiedEvents} verified of {rating.attempted} attempted</span>
            <span>·</span>
            <span>{data.events} events in the window</span>
          </>
        }
        actions={<BackToBoard />}
      />

      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat
            label="Telemetry Rating"
            value={<span className="font-mono text-[18px] tabular-nums">{rating.ovr}</span>}
            sub={`${TIER_LABEL[rating.tier]} · ${TIER_BAND[rating.tier]}`}
            delta={data.history.move ? `${data.history.move.delta > 0 ? "+" : ""}${data.history.move.delta}` : undefined}
            deltaTone={data.history.move?.tone}
          />
          <Stat
            label="Benchmark Rating"
            value={<span className="font-mono text-[18px] tabular-nums">{scout ? scout.scoutOvr : "—"}</span>}
            sub={scoutDelta === null ? "no override on file" : `${scoutDelta >= 0 ? "+" : ""}${scoutDelta} against telemetry`}
          />
          <Stat label="Points banked" value={<span className="font-mono tabular-nums">{num(rating.points.net)}</span>} sub={`${num(rating.points.clawback)} clawed back · ${num(rating.points.capped)} capped`} />
          <Stat label="On time" value={<span className="font-mono tabular-nums">{pct(rating.onTimeRate, 0)}</span>} sub={`${pct(rating.reworkRate, 0)} came back for rework`} />
          <Stat label="Agent share" value={<span className="font-mono tabular-nums">{pct(rating.agentShare, 0)}</span>} sub="of verified output shipped with an agent" />
          <Stat label="All-in cost" value={<span className="font-mono tabular-nums">{compactMoney((subject.annualCost ?? 0) + subject.agentSpend)}</span>} sub={`${compactMoney(subject.agentSpend)} of it agents`} />
        </StatStrip>

        <div className="grid gap-2 xl:grid-cols-[1.15fr_1fr]">
          <Panel title="The Card" sub="Six role-weighted readings. The weight beside each one is its share of the rating under this seat's profile.">
            <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
              <div className="flex flex-col items-center justify-start gap-1 border border-border bg-background/40 px-2 py-3">
                <span className="font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase">Rating</span>
                <span className="font-mono text-5xl leading-none tabular-nums text-amber">{rating.ovr}</span>
                <Tag tone={tierTone(rating.tier)}>{TIER_LABEL[rating.tier]}</Tag>
                {rating.provisional ? <Tag tone="neutral" title="Fewer than ten verified events">Provisional</Tag> : null}
                <span className="mt-1 text-center font-mono text-[9px] text-muted-foreground">
                  {rating.verifiedEvents} verified
                  <br />
                  {rating.attempted} attempted
                </span>
              </div>
              <div className="grid gap-2">
                <SubScoreBars lines={data.explain} />
                <div className="grid gap-0.5 border-t border-border pt-1.5 font-mono text-[9.5px] text-muted-foreground">
                  <span>Weighted total {data.explain.reduce((sum, line) => sum + line.contribution, 0).toFixed(1)} of 100, compressed into a 46–99 band.</span>
                  <span>The compression is the anti-inflation clamp: a full book of ordinary work lands in the 70s, and 100 is not reachable.</span>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="Owner Override" sub="The owner's own read. Stored apart from the telemetry, shown beside it, and logged in the rating audit trail.">
            <div className="grid gap-2">
              <div className="grid grid-cols-[6rem_1fr] items-end gap-2">
                <label className="grid gap-1">
                  <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Benchmark Rating</span>
                  <Input
                    value={scoutDraft}
                    onChange={(event) => setScoutDraft(event.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                    className="h-8 font-mono text-xs tabular-nums"
                    inputMode="numeric"
                    placeholder="0–99"
                    aria-label="Benchmark Rating"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void submit()} disabled={busy}>
                    {scout ? "Update evaluation" : "Set evaluation"}
                  </Button>
                  {scout ? (
                    <Button size="sm" variant="ghost" className="text-down" onClick={() => void clear()} disabled={busy}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>
              <label className="grid gap-1">
                <span className="font-mono text-[9px] tracking-[0.12em] text-amber uppercase">Evaluation Note</span>
                <Textarea
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value)}
                  className="min-h-16 text-xs"
                  placeholder="What the telemetry does not show."
                  aria-label="Evaluation note"
                />
              </label>
              {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
              <div className="grid gap-1 border-t border-border pt-1.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="text-muted-foreground">Telemetry</span>
                  <span className="tabular-nums">{rating.ovr}</span>
                </div>
                <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="text-muted-foreground">Benchmark</span>
                  <span className="tabular-nums text-amber">{scout ? scout.scoutOvr : "not set"}</span>
                </div>
                {scout?.note ? <p className="text-[10.5px] text-muted-foreground">“{scout.note}”</p> : null}
                <p className="font-mono text-[9px] text-muted-foreground">
                  The telemetry rating is never overwritten. Clearing the override leaves it exactly where it was.
                </p>
              </div>
            </div>
          </Panel>
        </div>

        <div className="grid gap-2 xl:grid-cols-[1.2fr_1fr]">
          <ChartPanel
            title="Score over time"
            code="RATE"
            sub="Monthly snapshots, read off the events that had occurred by each close. The last point is the rating on the card."
            value={<span className="font-mono tabular-nums">{rating.ovr}</span>}
            delta={data.history.move ? data.history.move.delta / 100 : null}
            deltaNote="vs prior close"
            exportName={`front-office-${subject.id}-ovr`}
            csv={["period,ovr", ...series.map((snapshot) => `${snapshot.period},${snapshot.ovr}`)].join("\n")}
            table={
              <table className="w-full border-collapse text-[10.5px]">
                <thead>
                  <tr className="text-amber">
                    <th className="border-b border-border px-2 py-1 text-left">Close</th>
                    <th className="border-b border-border px-2 py-1 text-right">Rating</th>
                  </tr>
                </thead>
                <tbody>
                  {series.map((snapshot) => (
                    <tr key={snapshot.period}>
                      <td className="border-b border-border/50 px-2 py-1 font-mono">{snapshot.period}</td>
                      <td className="border-b border-border/50 px-2 py-1 text-right font-mono tabular-nums">{snapshot.ovr}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
            toolbar={
              <SegTabs
                value={span}
                onChange={setSpan}
                options={[
                  { value: "3M", label: "3M" },
                  { value: "6M", label: "6M" },
                  { value: "12M", label: "12M" },
                  { value: "ALL", label: "All" },
                ]}
              />
            }
            height="h-60"
          >
            {chart ? (
              <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="h-full w-full" role="img" aria-label={`${subject.name} rating over time`}>
                {chart.ticks.map((tick) => (
                  <g key={tick}>
                    <line x1={chart.pad.left} y1={chart.y(tick)} x2={chart.width - chart.pad.right} y2={chart.y(tick)} stroke="var(--border)" strokeDasharray="1 3" />
                    <text x={chart.pad.left - 6} y={chart.y(tick) + 3} fill="var(--muted-foreground)" fontSize={8.5} fontFamily="var(--app-font-mono)" textAnchor="end">
                      {tick}
                    </text>
                  </g>
                ))}
                <path d={chart.path} fill="none" stroke={palette[0]} strokeWidth={1.8} />
                {chart.points.map((point, index) => {
                  const prior = index > 0 ? chart.points[index - 1].snapshot.ovr : null
                  const up = prior === null ? null : point.snapshot.ovr >= prior
                  const colour = up === null ? palette[0] : up ? "var(--up)" : "var(--down)"
                  return (
                    <g key={point.snapshot.period}>
                      <circle cx={point.x} cy={point.y} r={3} fill={colour} stroke="var(--card)" strokeWidth={1.2} />
                      {index === chart.points.length - 1 ? (
                        <text x={point.x - 4} y={point.y - 8} fill="var(--amber)" fontSize={9} fontFamily="var(--app-font-mono)" textAnchor="end">
                          {point.snapshot.ovr}
                        </text>
                      ) : null}
                      {index % Math.ceil(chart.points.length / 6) === 0 || index === chart.points.length - 1 ? (
                        <text x={point.x} y={chart.height - 8} fill="var(--muted-foreground)" fontSize={8} fontFamily="var(--app-font-mono)" textAnchor="middle">
                          {point.snapshot.period.slice(2)}
                        </text>
                      ) : null}
                    </g>
                  )
                })}
              </svg>
            ) : (
              <Empty>No closed month in this window.</Empty>
            )}
          </ChartPanel>

          <div className="grid gap-2">
            <Panel title="Badges" sub="Earned from the readings on this card, not from a list.">
              {rating.badges.length === 0 ? (
                <Empty>No badge earned in this window.</Empty>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {rating.badges.map((badge) => (
                    <Tag key={badge} tone={badge === "bottleneck" ? "down" : badge === "underutilized" ? "warn" : "up"} title={BADGE_NOTE[badge]}>
                      {BADGE_LABEL[badge]}
                    </Tag>
                  ))}
                </div>
              )}
            </Panel>
            <Panel title="Solo vs. agent" sub="Up to all of a human's credit can come from work an agent shipped under them. The split is the point.">
              <div className="grid gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="border border-border bg-background/40 px-2 py-1.5">
                    <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Solo</div>
                    <div className="font-mono text-lg tabular-nums">{num(rating.points.solo.points)}</div>
                    <div className="font-mono text-[9px] text-muted-foreground">{rating.points.solo.events} events</div>
                  </div>
                  <div className="border border-border bg-background/40 px-2 py-1.5">
                    <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Agent</div>
                    <div className="font-mono text-lg tabular-nums text-amber">{num(rating.points.agent.points)}</div>
                    <div className="font-mono text-[9px] text-muted-foreground">{rating.points.agent.events} events</div>
                  </div>
                </div>
                <div className="h-1.5 bg-border">
                  <div
                    className="h-1.5"
                    style={{
                      width: `${rating.points.net > 0 ? (rating.points.agent.points / Math.max(rating.points.net, 1)) * 100 : 0}%`,
                      background: "var(--amber)",
                    }}
                  />
                </div>
                <div className="grid gap-0.5 font-mono text-[9.5px] text-muted-foreground">
                  <span>{num(rating.points.gross)} gross · {num(rating.points.clawback)} clawback · {num(rating.points.capped)} capped</span>
                  <span>The small-task cap banks at most two S awards a day; rework gives back half of an award.</span>
                </div>
              </div>
            </Panel>
            <Panel title="Tier" sub="Where the card sits on the scale.">
              <TierLadder ovr={rating.ovr} scout={scout?.scoutOvr ?? null} />
            </Panel>
          </div>
        </div>

        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Form" sub="Load against efficiency, which is the diagnostic the board plots.">
            <div className="grid gap-1.5">
              <Tag tone={formTone(rating.form)}>{FORM_LABEL[rating.form]}</Tag>
              <p className="text-xs text-muted-foreground">{FORM_NOTE[rating.form]}</p>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className="flex items-center justify-between border border-border px-2 py-1">
                  <span className="text-muted-foreground">Load</span>
                  <span className="tabular-nums">{Math.round(rating.load)}</span>
                </div>
                <div className="flex items-center justify-between border border-border px-2 py-1">
                  <span className="text-muted-foreground">Efficiency</span>
                  <span className="tabular-nums">{Math.round(rating.efficiency)}</span>
                </div>
              </div>
            </div>
          </Panel>
          <Panel title="Trajectory" sub="The peak and the slump in the window, so a card has a history and not only a number.">
            {data.history.extremes ? (
              <div className="grid gap-1.5 font-mono text-[10.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Peak</span>
                  <span className="tabular-nums text-up">{data.history.extremes.peak.ovr} · {data.history.extremes.peak.period}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Slump</span>
                  <span className="tabular-nums text-down">{data.history.extremes.slump.ovr} · {data.history.extremes.slump.period}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Latest</span>
                  <span className="tabular-nums">{data.history.extremes.latest.ovr} · {data.history.extremes.latest.period}</span>
                </div>
                {data.history.mover ? (
                  <p className="border-t border-border pt-1.5 text-[10px] text-muted-foreground">
                    Biggest mover: {SUB_SCORE_LABEL[data.history.mover.key as keyof typeof SUB_SCORE_LABEL] ?? data.history.mover.key}{" "}
                    <span className={data.history.mover.delta >= 0 ? "text-up" : "text-down"}>
                      {data.history.mover.delta >= 0 ? "+" : ""}
                      {Math.round(data.history.mover.delta)}
                    </span>{" "}
                    over the window.
                  </p>
                ) : null}
              </div>
            ) : (
              <Empty>Not enough closes yet for a trajectory.</Empty>
            )}
          </Panel>
        </div>

        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Points ledger" sub="Every point is awarded on verified output, and the three rules that keep it honest are visible here.">
            <div className="grid gap-1 font-mono text-[10.5px]">
              <Row label="Gross awarded" value={num(rating.points.gross)} />
              <Row label="Rework clawback" value={`−${num(rating.points.clawback)}`} tone="down" />
              <Row label="Small-task cap" value={`−${num(rating.points.capped)}`} tone="down" />
              <Row label="Net banked" value={num(rating.points.net)} strong />
              <div className="mt-1 grid gap-0.5 border-t border-border pt-1.5 text-[9.5px] text-muted-foreground">
                <span>Tiers: S 10, M 30, L 100, XL 250–500. A seat banks at most two S awards a day.</span>
                <span>Rework gives back half of an award, so a piece that came back is not free.</span>
              </div>
            </div>
          </Panel>
          <Panel title="Seat" sub="The economics behind the card, read from the people register.">
            <div className="grid gap-1 font-mono text-[10.5px]">
              <Row label="Profile" value={ROLE_PROFILE_LABEL[subject.profile]} />
              <Row label="Department" value={DEPARTMENT_LABEL[subject.department]} />
              <Row label="Companies" value={subject.companyIds.map(companyName).join(", ")} />
              <Row label="Annual cost" value={money(subject.annualCost ?? 0)} />
              <Row label="Agent spend" value={money(subject.agentSpend)} />
              <Row label="Monthly runs" value={subject.kind === "agent" ? `${subject.runtime} · ${num(subject.monthlyRuns)}` : "—"} />
              <div className="mt-1 border-t border-border pt-1.5">
                <Link href="/people" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                  People economics →
                </Link>
                {subject.actorId ? (
                  <>
                    {" · "}
                    <Link href={`/operations/team/${subject.actorId}`} className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                      Roster profile →
                    </Link>
                  </>
                ) : null}
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value, tone, strong }: { label: string; value: React.ReactNode; tone?: "up" | "down"; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/40 py-0.5">
      <span className="text-muted-foreground">{label}</span>
      <span className={`tabular-nums ${tone === "down" ? "text-down" : tone === "up" ? "text-up" : ""} ${strong ? "text-foreground" : ""}`}>{value}</span>
    </div>
  )
}

/** A card's small rating chip, used where a list needs one number and no card. */
export function OvrChip({ ovr }: { ovr: number }) {
  return <span className="grid size-7 place-items-center border border-amber/40 bg-amber/10 font-mono text-[11px] tabular-nums text-amber">{ovr}</span>
}

/** A card's link, so a list can point at the detail page without repeating the path. */
export function cardHref(subjectId: string) {
  return `/front-office/${subjectId}`
}
