import type { Principal } from "@/lib/ops/access"
import { isBiWallError } from "./access"
import { buildContext, type BiContext } from "./context"
import { answerFallback, fallbackEvents } from "./fallback"
import { callModel, ModelError, readModelConfig, redact, systemPrompt, type ChatMessage } from "./model"
import { appendMessage, ensureConversation } from "./store"
import { listTools, runTool } from "./tools"
import type { BiEvent, BiMode, ChartSpec, Citation, ResultTable, ToolResult } from "./types"
import { chartTable } from "./chart-spec"

/**
 * The analyst's loop.
 *
 * One question in, a stream of events out: the mode it answered in, the prose, any
 * charts and tables the tools produced, and the citations behind every figure.
 *
 * With a model key the loop runs tool calls until the model stops asking for them.
 * Without one, the deterministic parser does the same job. Either way the tool
 * layer decides what is readable, and every figure is copied from a tool result.
 */

export interface AskInput {
  principal: Principal
  question: string
  conversationId?: string | null
  context?: { path?: string; companyId?: string | null; page?: string } | null
}

export interface AskResult {
  mode: BiMode
  model: string | null
  conversationId: string
  events: BiEvent[]
  text: string
  charts: ChartSpec[]
  tables: ResultTable[]
  citations: Citation[]
}

/**
 * An answer resolved before the conversation exists. The wall must be able to refuse
 * a request without creating a conversation, so the id is attached only once the
 * answer stands.
 */
type PendingAnswer = Omit<AskResult, "conversationId"> & { conversationId: string | null }

const MAX_ROUNDS = 5

export function availableMode() {
  return readModelConfig() ? "model" : "fallback"
}

/**
 * Prepend the page the operator was on, so "how is this company doing" resolves
 * without the caller having to retype it. The context is a hint only: the tool
 * layer still resolves the company through the wall.
 */
export function contextualQuestion(input: AskInput) {
  const question = input.question.trim()
  const companyId = input.context?.companyId
  if (!companyId) return question
  // Only add the hint when the question does not already name a company.
  return `[page: /companies/${companyId}] ${question}`
}

function contextHint(input: AskInput, context: BiContext) {
  const companyId = input.context?.companyId
  if (!companyId) return ""
  const company = context.companies.find((row) => row.id === companyId)
  if (!company) return ""
  return `The operator is currently on ${company.name}'s page (/companies/${company.id}). If they say "this company" or "here", they mean ${company.name}.`
}

/**
 * The analyst's single entry point. It resolves an answer — with the model when a key
 * is configured, from the deterministic parser otherwise — records the turn once, and
 * returns it.
 *
 * A `BiWallError` propagates to the caller, which answers `403`. Nothing is recorded
 * in that case: a refused request leaves no half conversation behind, and nothing
 * about the company reaches the transcript. The conversation is created only after the
 * request has been answered, so a refusal creates none.
 */
export async function ask(input: AskInput): Promise<AskResult> {
  const question = input.question.trim()
  const context = buildContext(input.principal)
  const config = readModelConfig()

  const result = config
    ? await answerWithFallback(input, context, config, null, question)
    : basicAnswer(input, context, null, question)

  const { id: conversationId } = await ensureConversation(input.principal, input.conversationId, question)
  const events: BiEvent[] = result.events.map((event) =>
    event.type === "meta" ? { ...event, conversationId } : event,
  )
  await appendMessage(input.principal, { conversationId, role: "user", body: question })
  await appendMessage(input.principal, { conversationId, role: "assistant", body: result.text, events, mode: result.mode })
  return { ...result, conversationId, events }
}

/** The no-key path: the parser over the same tools. */
function basicAnswer(input: AskInput, context: BiContext, conversationId: string | null, question: string): PendingAnswer {
  const answer = answerFallback(question, context)
  return {
    mode: "fallback",
    model: null,
    conversationId,
    events: [{ type: "meta", mode: "fallback", model: null, conversationId }, ...fallbackEvents(answer), { type: "done" }],
    text: answer.text,
    charts: answer.charts,
    tables: answer.tables.filter((table): table is ResultTable => Boolean(table)),
    citations: answer.citations ?? [],
  }
}

/**
 * The model path, with the parser behind it. A dead gateway must never leave the
 * desk empty, so a failure answers in basic mode and says why.
 *
 * A wall is the exception: it is rethrown rather than retried in basic mode, because
 * retrying would look at another set of names for the same refused request.
 */
async function answerWithFallback(
  input: AskInput,
  context: BiContext,
  config: NonNullable<ReturnType<typeof readModelConfig>>,
  conversationId: string | null,
  question: string,
): Promise<PendingAnswer> {
  try {
    return await askWithModel(input, context, config.model, conversationId, question)
  } catch (error) {
    if (isBiWallError(error)) throw error
    const message = error instanceof ModelError ? error.message : error instanceof Error ? error.message : "The model call failed."
    const answer = answerFallback(question, context)
    return {
      mode: "fallback",
      model: null,
      conversationId,
      events: [
        { type: "meta", mode: "fallback", model: null, conversationId },
        { type: "notice", message: `The model is unavailable right now, so this answer comes from basic mode. ${redact(message)}` },
        ...fallbackEvents(answer),
        { type: "done" },
      ],
      text: answer.text,
      charts: answer.charts,
      tables: answer.tables.filter((table): table is ResultTable => Boolean(table)),
      citations: answer.citations ?? [],
    }
  }
}

async function askWithModel(
  input: AskInput,
  context: BiContext,
  model: string,
  conversationId: string | null,
  question: string,
): Promise<PendingAnswer> {
  const config = readModelConfig()
  if (!config) throw new ModelError("No model key is configured.")

  const hint = contextHint(input, context)
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt({
      holdcoName: context.holdcoName,
      companies: context.companies.map((company) => company.name),
      asOf: context.asOf,
      holdcoWide: context.holdcoWide,
    }) + (hint ? `\n\n${hint}` : "") },
    { role: "user", content: question },
  ]

  const charts: ChartSpec[] = []
  const tables: ResultTable[] = []
  const citationList: Citation[] = []
  const toolNamesCalled: string[] = []

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const reply = await callModel(config, messages, listToolDefinitions())
    if (reply.toolCalls.length === 0) {
      const text = reply.content
      const events: BiEvent[] = [{ type: "meta", mode: "model", model, conversationId }]
      for (const name of toolNamesCalled) events.push({ type: "tool", name, ok: true })
      if (text) events.push({ type: "text", text })
      for (const chart of charts) events.push({ type: "chart", chart })
      for (const table of tables) events.push({ type: "table", table })
      if (citationList.length) events.push({ type: "citations", citations: dedupeCitations(citationList) })
      events.push({ type: "done" })
      return {
        mode: "model",
        model,
        conversationId,
        events,
        text,
        charts,
        tables,
        citations: dedupeCitations(citationList),
      }
    }

    messages.push({ role: "assistant", content: reply.content || null, tool_calls: reply.toolCalls })
    for (const call of reply.toolCalls) {
      const raw = safeJson(call.function.arguments)
      const result = runTool(call.function.name, context, raw)
      toolNamesCalled.push(call.function.name)
      collect(result, charts, tables, citationList)
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        name: call.function.name,
        // Only the model needs the compact form; the desk renders the full chart.
        content: JSON.stringify(compactToolPayload(result)),
      })
    }
  }

  // The loop ran out of rounds. Say what was found rather than trailing off.
  const text = [
    "I stopped after several tool calls without a final summary.",
    charts.length ? `The chart below covers ${charts[0].periods[0]} onward.` : "",
    citationList.length ? "The figures behind it are cited under the answer." : "",
  ]
    .filter(Boolean)
    .join(" ")
  const events: BiEvent[] = [{ type: "meta", mode: "model", model, conversationId }]
  for (const name of toolNamesCalled) events.push({ type: "tool", name, ok: true })
  if (text) events.push({ type: "text", text })
  for (const chart of charts) events.push({ type: "chart", chart })
  for (const table of tables) events.push({ type: "table", table })
  if (citationList.length) events.push({ type: "citations", citations: dedupeCitations(citationList) })
  events.push({ type: "done" })
  return { mode: "model", model, conversationId, events, text, charts, tables, citations: dedupeCitations(citationList) }
}

function listToolDefinitions() {
  return listTools() as unknown as Parameters<typeof callModel>[2]
}

function collect(result: ToolResult & { name: string }, charts: ChartSpec[], tables: ResultTable[], citations: Citation[]) {
  if (result.chart) charts.push(result.chart)
  if (result.table) tables.push(result.table)
  if (result.citations) citations.push(...result.citations)
  // A chart without an accompanying table is still tabular, so give the reader one.
  if (result.chart && !result.table && !tables.some((table) => table.title === result.chart?.title)) {
    tables.push(chartTable(result.chart))
  }
}

/** Strip anything the model does not need, so a tool payload stays small. */
function compactToolPayload(result: ToolResult & { name: string }) {
  return {
    tool: result.name,
    ok: result.ok,
    summary: result.summary,
    missing: result.missing,
    data: result.data,
    chart: result.chart
      ? {
          title: result.chart.title,
          kind: result.chart.kind,
          unit: result.chart.unit,
          periods: result.chart.periods,
          series: result.chart.series.map((row) => ({ name: row.name, values: row.values })),
        }
      : undefined,
    figures: result.citations?.map((citation) => ({
      company: citation.companyName,
      metric: citation.metricLabel,
      period: citation.period,
      value: citation.display,
      page: citation.href,
    })),
  }
}

function safeJson(value: string) {
  try {
    return JSON.parse(value || "{}")
  } catch {
    return {}
  }
}

function dedupeCitations(citations: Citation[]) {
  const seen = new Set<string>()
  return citations.filter((citation) => {
    const key = `${citation.companyId}:${citation.metric}:${citation.period}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

