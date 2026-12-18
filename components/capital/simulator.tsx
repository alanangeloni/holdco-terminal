"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { TermLine, usePalette } from "@/components/charts/charts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Meter, Num, Panel, Stat, StatStrip } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import { BUCKETS, BUCKET_DEFAULTS, BUCKET_LABEL, BUCKET_NOTE, type BucketId, type Projection } from "@/lib/capital/types"
import { project, verdict } from "@/lib/capital/model"
import { Field, Verdict } from "./kit"

/**
 * The deployment simulator.
 *
 * Model one cheque into any of the six buckets and see the four figures that decide
 * it: projected IRR, ROIC, payback years, and the impact on five-year net asset
 * value. Every number is computed here by `lib/capital/model`, the same module the
 * route uses, so what a reader sees while dragging a slider is exactly what the
 * server would have answered.
 *
 * The simulator is deliberately optimistic-neutral: it does not know whether a deal
 * exists at that price, only what a position with these characteristics returns. The
 * desk says so in one line rather than letting a reader believe it is a pipeline.
 */

export function DeploymentSimulator({
  deployableCash,
  targetIrr,
  targetRoic,
  onCommit,
}: {
  deployableCash: number
  targetIrr: number
  targetRoic: number
  onCommit?: (bucket: BucketId, projection: Projection) => void
}) {
  const palette = usePalette()
  const [bucket, setBucket] = useState<BucketId>("acquire")
  const [amount, setAmount] = useState(() => Math.min(deployableCash, 2_500_000))
  const [cashYield, setCashYield] = useState(BUCKET_DEFAULTS.acquire.cashYield)
  const [growth, setGrowth] = useState(BUCKET_DEFAULTS.acquire.growth)
  const [multiple, setMultiple] = useState(BUCKET_DEFAULTS.acquire.multiple)
  const [holdYears, setHoldYears] = useState(BUCKET_DEFAULTS.acquire.holdYears)

  const applyBucket = (next: BucketId) => {
    const base = BUCKET_DEFAULTS[next]
    setBucket(next)
    setCashYield(base.cashYield)
    setGrowth(base.growth)
    setMultiple(base.multiple)
    setHoldYears(base.holdYears)
  }

  const projection = useMemo(
    () => project({ bucket, amount, cashYield, growth, multiple, holdYears }),
    [amount, bucket, cashYield, growth, holdYears, multiple],
  )
  const reading = useMemo(() => verdict(projection, targetIrr, targetRoic), [projection, targetIrr, targetRoic])

  const chart = useMemo(
    () => projection.cumulative.map((point) => ({ period: point.year, "Net value": point.value })),
    [projection.cumulative],
  )

  return (
    <Panel
      title="Deployment & hurdle-rate simulator"
      sub="Model one cheque. The verdict reads both hurdles: the return on the capital and the cash it pays along the way."
      action={<span className="font-mono text-[10px] text-muted-foreground">{BUCKET_LABEL[bucket]}</span>}
    >
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="grid gap-2">
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {BUCKETS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => applyBucket(id)}
                aria-pressed={bucket === id}
                title={BUCKET_NOTE[id]}
                className={cn(
                  "border px-1.5 py-1 text-left font-mono text-[9.5px] leading-tight tracking-wide uppercase",
                  bucket === id ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {BUCKET_LABEL[id]}
              </button>
            ))}
          </div>
          <p className="font-mono text-[9.5px] text-muted-foreground">{BUCKET_NOTE[bucket]}</p>

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Cheque" hint={`of ${compactMoney(deployableCash)} deployable`}>
              <Input
                type="number"
                min={0}
                step={50_000}
                value={amount}
                onChange={(event) => setAmount(Math.max(0, Number(event.target.value) || 0))}
                className="h-7 font-mono text-xs"
              />
            </Field>
            <Field label="Hold period" hint="years">
              <Input
                type="number"
                min={1}
                max={15}
                value={holdYears}
                onChange={(event) => setHoldYears(Math.max(1, Math.min(15, Number(event.target.value) || 1)))}
                className="h-7 font-mono text-xs"
              />
            </Field>
          </div>

          <Slider label="Expected cash yield" value={cashYield} min={0} max={0.5} step={0.005} onChange={setCashYield} />
          <Slider label="Growth rate" value={growth} min={-0.2} max={1} step={0.005} onChange={setGrowth} />
          <Slider label="Exit multiple" value={multiple} min={0.5} max={8} step={0.1} onChange={setMultiple} asMultiple />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
            <Verdict beats={reading.beats} />
            <Button
              size="sm"
              variant="outline"
              onClick={() => onCommit?.(bucket, projection)}
              title="Record this deployment against the pool"
            >
              Model this
            </Button>
          </div>
          <p className="font-mono text-[9px] text-muted-foreground">
            The simulator answers what a position with these characteristics returns. It does not know whether the asset exists at this price; the
            pipeline is the place that argues the price.
          </p>
        </div>

        <div className="grid gap-2">
          <StatStrip className="grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Projected IRR"
              value={<span className={cn("font-mono tabular-nums", reading.irr === null ? "text-muted-foreground" : reading.irrPass ? "text-up" : "text-down")}>{reading.irr === null ? "—" : pct(reading.irr, 1)}</span>}
              sub={`hurdle ${pct(targetIrr, 0)}`}
            />
            <Stat
              label="ROIC"
              value={<span className={cn("font-mono tabular-nums", reading.roicPass ? "text-up" : "text-down")}>{pct(reading.roic, 1)}</span>}
              sub={`hurdle ${pct(targetRoic, 0)}`}
            />
            <Stat
              label="Payback"
              value={<span className="font-mono tabular-nums">{projection.paybackYears === null ? "—" : `${projection.paybackYears.toFixed(1)}y`}</span>}
              sub="cash back to the pool"
            />
            <Stat
              label="5-yr NAV impact"
              value={<Num value={projection.navImpact} signed />}
              sub={`${projection.multipleOnCapital.toFixed(2)}x on the cheque`}
            />
          </StatStrip>

          <TermLine
            data={chart}
            series={[{ key: "Net value", name: "Cumulative net value", color: palette[0] }]}
            zeroLine
            height="h-40"
            kind="money"
            frame={{
              title: "Cumulative net value",
              sub: "The cheque leaves at year zero; the exit lands in the final year.",
              value: compactMoney(projection.netValueCreated),
              exportName: "deployment-simulation",
            }}
          />

          <div className="grid gap-1 border border-border bg-background/40 p-2 font-mono text-[10px]">
            <Line label="Deployed" value={money(amount)} />
            <Line label="Cash returned over the hold" value={money(projection.totalReturn - projection.terminal)} />
            <Line label="Terminal value" value={money(projection.terminal)} />
            <Line label="Net value created" value={money(projection.netValueCreated)} tone={projection.netValueCreated >= 0 ? "up" : "down"} />
            <div className="mt-1">
              <Meter value={Math.min(100, projection.multipleOnCapital * 25)} tone={reading.beats ? "up" : "warn"} title="Multiple on capital, 4x at full" />
            </div>
          </div>
        </div>
      </div>
    </Panel>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  asMultiple = false,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  asMultiple?: boolean
}) {
  return (
    <label className="grid gap-0.5">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] tracking-wider text-amber uppercase">{label}</span>
        <span className="font-mono text-[11px] tabular-nums">{asMultiple ? `${value.toFixed(2)}x` : pct(value, 1)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="accent-amber h-1 w-full"
        aria-label={label}
      />
    </label>
  )
}

function Line({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", tone === "up" ? "text-up" : tone === "down" ? "text-down" : "")}>{value}</span>
    </div>
  )
}
