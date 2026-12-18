/**
 * Live Block Docs.
 *
 * A page is a list of blocks, and the list is the page. That is the whole model:
 * a block has a type, some text, and — for the live blocks — a small binding that
 * names the record it reads. The editor edits the list; the serializer writes it
 * to the text column the book already carries, so a page stays portable and a
 * page written before this pass still opens.
 *
 * The serialized form is Markdown-ish on purpose. A heading is `#`, a callout is
 * a blockquote with a tone marker, a checklist item is `- [ ]`, and a live block
 * is a fenced block whose info string carries its binding:
 *
 *     ```kpi company=c_northglass
 *     ```
 *
 * Anything the parser does not recognise round-trips as a paragraph, so a page
 * can never be lost to a syntax the reader did not expect.
 */

export type BlockType =
  | "heading"
  | "paragraph"
  | "callout"
  | "checklist"
  | "bullets"
  | "numbers"
  | "divider"
  | "table"
  | "code"
  | "kpi"
  | "board"
  | "metric"

export type CalloutTone = "amber" | "up" | "down"

export interface BlockBase {
  id: string
  type: BlockType
}

export interface TextBlock extends BlockBase {
  type: "heading"
  /** 1, 2 or 3. */
  level: 1 | 2 | 3
  text: string
}

export interface ParagraphBlock extends BlockBase {
  type: "paragraph"
  text: string
}

export interface CalloutBlock extends BlockBase {
  type: "callout"
  tone: CalloutTone
  text: string
}

export interface ChecklistBlock extends BlockBase {
  type: "checklist"
  text: string
  checked: boolean
}

export interface ListBlock extends BlockBase {
  type: "bullets" | "numbers"
  text: string
}

export interface DividerBlock extends BlockBase {
  type: "divider"
}

export interface TableBlock extends BlockBase {
  type: "table"
  header: string[]
  rows: string[][]
}

export interface CodeBlock extends BlockBase {
  type: "code"
  language: string
  text: string
}

export interface KpiBlock extends BlockBase {
  type: "kpi"
  companyId: string | null
}

export interface BoardBlock extends BlockBase {
  type: "board"
  companyId: string | null
  /** Optional tag slice, so a doc can embed one initiative rather than a company. */
  tag: string
}

export interface MetricBlock extends BlockBase {
  type: "metric"
  /** `mrr`, `cash`, `runway`, `net_margin`, `shipped`, `velocity`. */
  metric: string
  companyId: string | null
}

export type DocBlock =
  | TextBlock
  | ParagraphBlock
  | CalloutBlock
  | ChecklistBlock
  | ListBlock
  | DividerBlock
  | TableBlock
  | CodeBlock
  | KpiBlock
  | BoardBlock
  | MetricBlock

export interface Doc {
  blocks: DocBlock[]
}

/** The metrics a `/metric` block may name, with the label it prints. */
export const METRIC_OPTIONS = [
  { id: "mrr", label: "MRR" },
  { id: "cash", label: "Cash" },
  { id: "runway", label: "Runway" },
  { id: "net_margin", label: "Net margin" },
  { id: "shipped", label: "Shipped" },
  { id: "velocity", label: "Velocity" },
] as const

export type MetricId = (typeof METRIC_OPTIONS)[number]["id"]

export const METRIC_IDS: string[] = METRIC_OPTIONS.map((row) => row.id)

let counter = 0

/** A block id. Deterministic within a process run, which is all an editor needs. */
export function blockId(prefix = "blk") {
  counter += 1
  return `${prefix}_${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function blankBlock(type: BlockType, seed: Partial<DocBlock> = {}): DocBlock {
  const id = blockId(type === "heading" ? "hd" : type === "paragraph" ? "pg" : "blk")
  switch (type) {
    case "heading":
      return { id, type, level: 2, text: "", ...(seed as Partial<TextBlock>) } as TextBlock
    case "callout":
      return { id, type, tone: "amber", text: "", ...(seed as Partial<CalloutBlock>) } as CalloutBlock
    case "checklist":
      return { id, type, text: "", checked: false, ...(seed as Partial<ChecklistBlock>) } as ChecklistBlock
    case "bullets":
    case "numbers":
      return { id, type, text: "", ...(seed as Partial<ListBlock>) } as ListBlock
    case "divider":
      return { id, type } as DividerBlock
    case "table":
      return { id, type, header: ["Column", "Column"], rows: [["", ""]], ...(seed as Partial<TableBlock>) } as TableBlock
    case "code":
      return { id, type, language: "", text: "", ...(seed as Partial<CodeBlock>) } as CodeBlock
    case "kpi":
      return { id, type, companyId: null, ...(seed as Partial<KpiBlock>) } as KpiBlock
    case "board":
      return { id, type, companyId: null, tag: "", ...(seed as Partial<BoardBlock>) } as BoardBlock
    case "metric":
      return { id, type, metric: "mrr", companyId: null, ...(seed as Partial<MetricBlock>) } as MetricBlock
    default:
      return { id, type: "paragraph", text: "", ...(seed as Partial<ParagraphBlock>) } as ParagraphBlock
  }
}

/* ------------------------------------------------------------------ */
/* Parsing                                                            */
/* ------------------------------------------------------------------ */

function parseBinding(info: string) {
  const out: Record<string, string> = {}
  for (const token of info.trim().split(/\s+/).filter(Boolean)) {
    const [key, ...rest] = token.split("=")
    if (!key || rest.length === 0) continue
    out[key] = rest.join("=")
  }
  return out
}

function tableRow(line: string) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim())
}

/**
 * Parse the stored text into blocks.
 *
 * Tolerant by construction: an unknown fence becomes a code block, an unknown
 * prefix becomes a paragraph, and a table with no separator row is just a
 * paragraph. A page is never rejected, only read as best it can be.
 */
export function parseDoc(source: string): Doc {
  const lines = (source ?? "").replace(/\r\n/g, "\n").split("\n")
  const blocks: DocBlock[] = []
  let index = 0

  const push = (block: DocBlock) => {
    blocks.push(block)
  }

  while (index < lines.length) {
    const line = lines[index]

    // Fenced block: code, or a live block whose info string names its binding.
    const fence = /^```(\S*)\s*(.*)$/.exec(line.trim())
    if (fence) {
      const [, info, rest] = fence
      const binding = parseBinding(`${info} ${rest}`)
      const kind = info.toLowerCase()
      const body: string[] = []
      index += 1
      while (index < lines.length && !/^```\s*$/.test(lines[index].trim())) {
        body.push(lines[index])
        index += 1
      }
      index += 1
      if (kind === "kpi") {
        push({ id: blockId("kpi"), type: "kpi", companyId: binding.company ?? null })
      } else if (kind === "board") {
        push({ id: blockId("brd"), type: "board", companyId: binding.company ?? null, tag: binding.tag ?? "" })
      } else if (kind === "metric") {
        push({ id: blockId("mtr"), type: "metric", metric: binding.metric ?? binding.id ?? "mrr", companyId: binding.company ?? null })
      } else {
        push({ id: blockId("cd"), type: "code", language: kind, text: body.join("\n") })
      }
      continue
    }

    // Heading.
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      push({ id: blockId("hd"), type: "heading", level: heading[1].length as 1 | 2 | 3, text: heading[2].trim() })
      index += 1
      continue
    }

    // Divider.
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      push({ id: blockId("dv"), type: "divider" })
      index += 1
      continue
    }

    // Callout: `> [!amber] text`, or a bare blockquote which reads amber.
    const callout = /^\s*>\s*(?:\[!(amber|up|down)\]\s*)?(.*)$/.exec(line)
    if (callout) {
      const tone = (callout[1] as CalloutTone | undefined) ?? "amber"
      const text: string[] = [callout[2]]
      index += 1
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        text.push(lines[index].replace(/^\s*>\s?/, ""))
        index += 1
      }
      push({ id: blockId("cl"), type: "callout", tone, text: text.join("\n").trim() })
      continue
    }

    // Checklist.
    const check = /^\s*-\s*\[( |x|X)\]\s*(.*)$/.exec(line)
    if (check) {
      push({ id: blockId("ck"), type: "checklist", checked: check[1].toLowerCase() === "x", text: check[2].trim() })
      index += 1
      continue
    }

    // Table: a header row, a separator row, then body rows.
    if (/^\s*\|/.test(line) && index + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[index + 1]) && lines[index + 1].includes("-")) {
      const header = tableRow(line)
      index += 2
      const rows: string[][] = []
      while (index < lines.length && /^\s*\|/.test(lines[index])) {
        rows.push(tableRow(lines[index]))
        index += 1
      }
      push({ id: blockId("tb"), type: "table", header, rows })
      continue
    }

    // Bullet list, coalesced line by line into one block per line so an edit is
    // always one block, which keeps the drag and the keyboard simple.
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      push({ id: blockId("ul"), type: "bullets", text: bullet[1].trim() })
      index += 1
      continue
    }

    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (numbered) {
      push({ id: blockId("ol"), type: "numbers", text: numbered[1].trim() })
      index += 1
      continue
    }

    if (!line.trim()) {
      index += 1
      continue
    }

    // A paragraph runs until a blank line or the start of another block.
    const paragraph: string[] = [line.trim()]
    index += 1
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,3}\s|```|\s*>|\s*-\s*\[|\s*[-*]\s|\s*\d+[.)]\s|\s*\||\s*(---|\*\*\*|___)\s*$)/.test(lines[index])
    ) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    push({ id: blockId("pg"), type: "paragraph", text: paragraph.join(" ") })
  }

  return { blocks }
}

/* ------------------------------------------------------------------ */
/* Serialization                                                      */
/* ------------------------------------------------------------------ */

function fenceFor(block: KpiBlock | BoardBlock | MetricBlock) {
  if (block.type === "kpi") return `kpi${block.companyId ? ` company=${block.companyId}` : ""}`
  if (block.type === "board") {
    const parts = ["board"]
    if (block.companyId) parts.push(`company=${block.companyId}`)
    if (block.tag) parts.push(`tag=${block.tag}`)
    return parts.join(" ")
  }
  const parts = ["metric", `metric=${block.metric}`]
  if (block.companyId) parts.push(`company=${block.companyId}`)
  return parts.join(" ")
}

export function serializeBlock(block: DocBlock): string {
  switch (block.type) {
    case "heading":
      return `${"#".repeat(block.level)} ${block.text}`.trimEnd()
    case "paragraph":
      return block.text
    case "callout":
      return `> [!${block.tone}] ${block.text}`.trimEnd()
    case "checklist":
      return `- [${block.checked ? "x" : " "}] ${block.text}`.trimEnd()
    case "bullets":
      return `- ${block.text}`.trimEnd()
    case "numbers":
      return `1. ${block.text}`.trimEnd()
    case "divider":
      return "---"
    case "table": {
      const header = `| ${block.header.join(" | ")} |`
      const rule = `| ${block.header.map(() => "---").join(" | ")} |`
      const rows = block.rows.map((row) => `| ${row.join(" | ")} |`)
      return [header, rule, ...rows].join("\n")
    }
    case "code":
      return ["```" + block.language, block.text, "```"].join("\n")
    case "kpi":
    case "board":
    case "metric":
      return ["```" + fenceFor(block), "```"].join("\n")
    default:
      return ""
  }
}

export function serializeDoc(doc: Doc): string {
  return doc.blocks.map(serializeBlock).join("\n\n").replace(/\n{3,}/g, "\n\n").trim()
}

/* ------------------------------------------------------------------ */
/* Editing                                                            */
/* ------------------------------------------------------------------ */

export function insertBlock(doc: Doc, index: number, block: DocBlock): Doc {
  const at = Math.max(0, Math.min(doc.blocks.length, index))
  return { blocks: [...doc.blocks.slice(0, at), block, ...doc.blocks.slice(at)] }
}

export function removeBlock(doc: Doc, id: string): Doc {
  return { blocks: doc.blocks.filter((block) => block.id !== id) }
}

export function updateBlock(doc: Doc, id: string, patch: Partial<DocBlock>): Doc {
  return { blocks: doc.blocks.map((block) => (block.id === id ? ({ ...block, ...patch } as DocBlock) : block)) }
}

/** Move a block, for drag-and-drop and for the up/down controls. */
export function moveBlock(doc: Doc, id: string, toIndex: number): Doc {
  const from = doc.blocks.findIndex((block) => block.id === id)
  if (from === -1) return doc
  const block = doc.blocks[from]
  const rest = doc.blocks.filter((candidate) => candidate.id !== id)
  const at = Math.max(0, Math.min(rest.length, Math.round(toIndex)))
  return { blocks: [...rest.slice(0, at), block, ...rest.slice(at)] }
}

/** Split a text block at a caret offset, the way Return should behave. */
export function splitBlock(doc: Doc, id: string, offset: number): Doc {
  const block = doc.blocks.find((candidate) => candidate.id === id)
  if (!block || !("text" in block)) return doc
  const text = (block as { text: string }).text
  const at = Math.max(0, Math.min(text.length, offset))
  const head = text.slice(0, at)
  const tail = text.slice(at)
  const updated = updateBlock(doc, id, { text: head } as Partial<DocBlock>)
  const index = updated.blocks.findIndex((candidate) => candidate.id === id)
  return insertBlock(updated, index + 1, blankBlock("paragraph", { text: tail } as Partial<DocBlock>))
}

/* ------------------------------------------------------------------ */
/* The slash menu                                                     */
/* ------------------------------------------------------------------ */

export interface SlashCommand {
  id: string
  type: BlockType
  label: string
  hint: string
  /** Extra words the fuzzy matcher should match on. */
  keywords: string[]
  /** True for a block that reads live data rather than text. */
  live?: boolean
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { id: "h1", type: "heading", label: "Heading 1", hint: "A page title or a major section", keywords: ["h1", "title", "heading"] },
  { id: "h2", type: "heading", label: "Heading 2", hint: "A section break", keywords: ["h2", "section", "heading"] },
  { id: "h3", type: "heading", label: "Heading 3", hint: "A sub-section", keywords: ["h3", "sub", "heading"] },
  { id: "p", type: "paragraph", label: "Paragraph", hint: "Plain prose", keywords: ["text", "p", "para"] },
  { id: "callout", type: "callout", label: "Callout", hint: "A toned note: amber, green or red", keywords: ["note", "callout", "warning"] },
  { id: "check", type: "checklist", label: "Checklist", hint: "A tickable item", keywords: ["todo", "check", "task"] },
  { id: "bullets", type: "bullets", label: "Bulleted list", hint: "An unordered line", keywords: ["ul", "bullet", "list"] },
  { id: "numbers", type: "numbers", label: "Numbered list", hint: "An ordered line", keywords: ["ol", "number", "list"] },
  { id: "divider", type: "divider", label: "Divider", hint: "A hairline break", keywords: ["hr", "rule", "divider"] },
  { id: "table", type: "table", label: "Table", hint: "A grid of cells", keywords: ["grid", "table", "data"] },
  { id: "code", type: "code", label: "Code block", hint: "Monospaced text", keywords: ["code", "pre", "snippet"] },
  { id: "kpi", type: "kpi", label: "Company KPI strip", hint: "Live MRR, cash, runway, margin", keywords: ["kpi", "live", "strip"], live: true },
  { id: "board", type: "board", label: "Live board slice", hint: "A mini Kanban filtered to a company", keywords: ["board", "kanban", "live"], live: true },
  { id: "metric", type: "metric", label: "Live metric badge", hint: "One figure, always current", keywords: ["metric", "badge", "live"], live: true },
]

/** Match the slash menu against what has been typed after the `/`. */
export function matchSlash(query: string) {
  const needle = query.trim().toLowerCase()
  if (!needle) return SLASH_COMMANDS
  return SLASH_COMMANDS.filter((command) => {
    if (command.label.toLowerCase().includes(needle)) return true
    if (command.id.includes(needle)) return true
    return command.keywords.some((word) => word.includes(needle))
  })
}

/** The block a slash choice inserts, with the heading level and live binding applied. */
export function blockForCommand(command: SlashCommand, context: { companyId?: string | null } = {}): DocBlock {
  if (command.id === "h1") return blankBlock("heading", { level: 1 } as Partial<DocBlock>)
  if (command.id === "h2") return blankBlock("heading", { level: 2 } as Partial<DocBlock>)
  if (command.id === "h3") return blankBlock("heading", { level: 3 } as Partial<DocBlock>)
  return blankBlock(command.type, { companyId: context.companyId ?? null } as Partial<DocBlock>)
}

/* ------------------------------------------------------------------ */
/* Templates                                                          */
/* ------------------------------------------------------------------ */

export interface Template {
  id: string
  name: string
  hint: string
  /** The kind the page is filed under, so the tree still groups sensibly. */
  kind: "brief" | "meeting" | "decision" | "sop"
  build: (context: { companyId: string | null; title?: string }) => Doc
}

export const TEMPLATES: Template[] = [
  {
    id: "sop",
    name: "SOP",
    hint: "A repeatable procedure with a checklist",
    kind: "sop",
    build: () => ({
      blocks: [
        blankBlock("heading", { level: 1, text: "Standard operating procedure" } as Partial<DocBlock>),
        blankBlock("callout", { tone: "amber", text: "Owner, cadence, and the one figure this procedure protects." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "When to run it" } as Partial<DocBlock>),
        blankBlock("paragraph", { text: "Name the trigger: a date, a threshold, or an event." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Steps" } as Partial<DocBlock>),
        blankBlock("checklist", { text: "First step" } as Partial<DocBlock>),
        blankBlock("checklist", { text: "Second step" } as Partial<DocBlock>),
        blankBlock("checklist", { text: "Third step" } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Proof it ran" } as Partial<DocBlock>),
        blankBlock("metric", { metric: "shipped" } as Partial<DocBlock>),
      ],
    }),
  },
  {
    id: "spec",
    name: "Product Spec",
    hint: "Problem, bet, kill criterion",
    kind: "brief",
    build: ({ companyId }) => ({
      blocks: [
        blankBlock("heading", { level: 1, text: "Product spec" } as Partial<DocBlock>),
        blankBlock("kpi", { companyId } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Problem" } as Partial<DocBlock>),
        blankBlock("paragraph", { text: "What the customer cannot do today, in one sentence." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "The bet" } as Partial<DocBlock>),
        blankBlock("paragraph", { text: "What we are putting behind it, and what has to be true." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Kill criterion" } as Partial<DocBlock>),
        blankBlock("callout", { tone: "down", text: "If this is false by the review date, the bet is closed." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Work behind it" } as Partial<DocBlock>),
        blankBlock("board", { companyId, tag: "" } as Partial<DocBlock>),
      ],
    }),
  },
  {
    id: "weekly",
    name: "Weekly Executive Review",
    hint: "The week's ships, the reading, the asks",
    kind: "meeting",
    build: ({ companyId }) => ({
      blocks: [
        blankBlock("heading", { level: 1, text: "Weekly executive review" } as Partial<DocBlock>),
        blankBlock("kpi", { companyId } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "What shipped" } as Partial<DocBlock>),
        blankBlock("board", { companyId, tag: "" } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "What is in the way" } as Partial<DocBlock>),
        blankBlock("checklist", { text: "Blocker: name it and its owner" } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "The asks" } as Partial<DocBlock>),
        blankBlock("table", { header: ["Ask", "Owner", "Decision"], rows: [["", "", ""]] } as Partial<DocBlock>),
        blankBlock("divider"),
      ],
    }),
  },
  {
    id: "deal",
    name: "Deal Memo",
    hint: "The case, the price, the downside",
    kind: "decision",
    build: ({ companyId }) => ({
      blocks: [
        blankBlock("heading", { level: 1, text: "Deal memo" } as Partial<DocBlock>),
        blankBlock("callout", { tone: "amber", text: "One line: what is being bought or sold, and at what price." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "The business" } as Partial<DocBlock>),
        blankBlock("paragraph", { text: "What it does, who pays, and why it holds." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "The numbers" } as Partial<DocBlock>),
        blankBlock("metric", { metric: "net_margin", companyId } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Downside" } as Partial<DocBlock>),
        blankBlock("callout", { tone: "down", text: "The scenario that loses the capital, and how likely it is." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Decision" } as Partial<DocBlock>),
        blankBlock("paragraph", { text: "Approve, decline, or park until a named date." } as Partial<DocBlock>),
      ],
    }),
  },
  {
    id: "notes",
    name: "Meeting Notes",
    hint: "Attendees, decisions, follow-ups",
    kind: "meeting",
    build: () => ({
      blocks: [
        blankBlock("heading", { level: 1, text: "Meeting notes" } as Partial<DocBlock>),
        blankBlock("paragraph", { text: "Attendees, and what each one came to decide." } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Decisions" } as Partial<DocBlock>),
        blankBlock("bullets", { text: "Decision, owner, and the date it is reviewed" } as Partial<DocBlock>),
        blankBlock("heading", { level: 2, text: "Follow-ups" } as Partial<DocBlock>),
        blankBlock("checklist", { text: "Owner — action — due date" } as Partial<DocBlock>),
      ],
    }),
  },
]

export function templateFor(id: string) {
  return TEMPLATES.find((template) => template.id === id) ?? null
}

/** A plain-text reading of a doc, for search, counts, and the page preview. */
export function docText(doc: Doc) {
  return doc.blocks
    .map((block) => {
      if (block.type === "kpi") return "Company KPI strip"
      if (block.type === "board") return "Live board slice"
      if (block.type === "metric") return `Metric ${block.metric}`
      if (block.type === "table") return [...block.header, ...block.rows.flat()].join(" ")
      if ("text" in block) return block.text
      return ""
    })
    .join("\n")
}

export function docWordCount(doc: Doc) {
  return docText(doc)
    .split(/\s+/)
    .filter(Boolean).length
}

/** The outline a page's own tree prints: its headings, in order. */
export function docOutline(doc: Doc) {
  return doc.blocks
    .filter((block): block is TextBlock => block.type === "heading" && Boolean(block.text.trim()))
    .map((block) => ({ id: block.id, level: block.level, text: block.text }))
}

/** Block counts by type, so the editor can show what a page is made of. */
export function docStats(doc: Doc) {
  const counts: Partial<Record<BlockType, number>> = {}
  for (const block of doc.blocks) counts[block.type] = (counts[block.type] ?? 0) + 1
  const live = (counts.kpi ?? 0) + (counts.board ?? 0) + (counts.metric ?? 0)
  return { total: doc.blocks.length, live, counts }
}
