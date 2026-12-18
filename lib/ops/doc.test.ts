import { describe, expect, it } from "vitest"
import {
  SLASH_COMMANDS,
  TEMPLATES,
  blankBlock,
  blockForCommand,
  docOutline,
  docStats,
  docText,
  docWordCount,
  insertBlock,
  matchSlash,
  moveBlock,
  parseDoc,
  removeBlock,
  serializeBlock,
  serializeDoc,
  splitBlock,
  templateFor,
  updateBlock,
  type CalloutBlock,
  type ChecklistBlock,
  type ParagraphBlock,
  type TextBlock,
} from "./doc"

/**
 * The block model.
 *
 * The contract is a round trip: a page written as text parses to blocks, the
 * blocks serialize back to the same text, and a page written before this pass
 * still opens. These tests also pin the live-block syntax, because a page that
 * embeds a KPI is a page whose body carries a binding.
 */

describe("parsing", () => {
  it("reads headings at three levels", () => {
    const doc = parseDoc("# One\n\n## Two\n\n### Three")
    const headings = doc.blocks.filter((block) => block.type === "heading") as TextBlock[]
    expect(headings.map((block) => block.level)).toEqual([1, 2, 3])
    expect(headings.map((block) => block.text)).toEqual(["One", "Two", "Three"])
  })

  it("coalesces a wrapped paragraph into one block", () => {
    const doc = parseDoc("This is a line\nand this continues it.\n\nA second paragraph.")
    const paragraphs = doc.blocks.filter((block) => block.type === "paragraph") as ParagraphBlock[]
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0].text).toBe("This is a line and this continues it.")
  })

  it("reads a callout's tone, and defaults a bare quote to amber", () => {
    const doc = parseDoc("> [!down] The downside case.\n> It runs two lines.\n\n> A plain quote.")
    const callouts = doc.blocks.filter((block) => block.type === "callout") as CalloutBlock[]
    expect(callouts[0].tone).toBe("down")
    expect(callouts[0].text).toBe("The downside case.\nIt runs two lines.")
    expect(callouts[1].tone).toBe("amber")
  })

  it("reads a checklist and its ticks", () => {
    const doc = parseDoc("- [x] Done\n- [ ] Open\n- [X] Also done")
    const items = doc.blocks.filter((block) => block.type === "checklist") as ChecklistBlock[]
    expect(items.map((item) => item.checked)).toEqual([true, false, true])
  })

  it("reads bullets, numbers and a divider", () => {
    const doc = parseDoc("- one\n1. first\n\n---")
    expect(doc.blocks.map((block) => block.type)).toEqual(["bullets", "numbers", "divider"])
  })

  it("reads a table with a separator row", () => {
    const doc = parseDoc("| Ask | Owner |\n| --- | --- |\n| Collar | Priya |\n| Mesa | Marcus |")
    const table = doc.blocks.find((block) => block.type === "table")
    expect(table && "header" in table ? table.header : []).toEqual(["Ask", "Owner"])
    expect(table && "rows" in table ? table.rows : []).toEqual([
      ["Collar", "Priya"],
      ["Mesa", "Marcus"],
    ])
  })

  it("does not mistake a pipe paragraph for a table", () => {
    const doc = parseDoc("| not a table |\njust prose")
    expect(doc.blocks.every((block) => block.type !== "table")).toBe(true)
  })

  it("reads a code block with its language", () => {
    const doc = parseDoc("```ts\nconst a = 1\n```")
    const code = doc.blocks.find((block) => block.type === "code")
    expect(code && "language" in code ? code.language : "").toBe("ts")
    expect(code && "text" in code ? code.text : "").toBe("const a = 1")
  })

  it("reads the three live blocks and their bindings", () => {
    const doc = parseDoc(["```kpi company=c_northglass", "```", "", "```board company=c_helio tag=cash", "```", "", "```metric metric=runway company=c_vesper", "```"].join("\n"))
    expect(doc.blocks.map((block) => block.type)).toEqual(["kpi", "board", "metric"])
    const kpi = doc.blocks[0]
    const board = doc.blocks[1]
    const metric = doc.blocks[2]
    expect(kpi && "companyId" in kpi ? kpi.companyId : null).toBe("c_northglass")
    expect(board && "tag" in board ? board.tag : "").toBe("cash")
    expect(metric && "metric" in metric ? metric.metric : "").toBe("runway")
  })

  it("reads a live block with no binding as the whole scope", () => {
    const doc = parseDoc("```kpi\n```")
    const kpi = doc.blocks[0]
    expect(kpi && "companyId" in kpi ? kpi.companyId : "unset").toBeNull()
  })

  it("never rejects a page, only reads it as best it can", () => {
    const doc = parseDoc("```unknownthing\nbody\n```\n\n%%% not a block %%%")
    expect(doc.blocks.length).toBeGreaterThan(0)
    expect(doc.blocks[0].type).toBe("code")
  })

  it("handles an empty page and CRLF line endings", () => {
    expect(parseDoc("").blocks).toEqual([])
    const doc = parseDoc("# Title\r\n\r\nBody")
    expect(doc.blocks.map((block) => block.type)).toEqual(["heading", "paragraph"])
  })
})

describe("serialization", () => {
  it("round-trips a page with every block kind", () => {
    const source = [
      "# Title",
      "",
      "A paragraph.",
      "",
      "> [!up] A good note",
      "",
      "- [x] done",
      "- [ ] open",
      "",
      "- a bullet",
      "",
      "1. a number",
      "",
      "---",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "```ts",
      "const a = 1",
      "```",
      "",
      "```kpi company=c_northglass",
      "```",
      "",
      "```board company=c_helio tag=cash",
      "```",
      "",
      "```metric metric=runway company=c_vesper",
      "```",
    ].join("\n")
    const once = serializeDoc(parseDoc(source))
    const twice = serializeDoc(parseDoc(once))
    expect(twice).toBe(once)
    expect(once).toContain("```kpi company=c_northglass")
    expect(once).toContain("```board company=c_helio tag=cash")
    expect(once).toContain("```metric metric=runway company=c_vesper")
  })

  it("writes each block back to its own line", () => {
    expect(serializeBlock({ id: "a", type: "heading", level: 2, text: "Section" })).toBe("## Section")
    expect(serializeBlock({ id: "b", type: "checklist", text: "Item", checked: true })).toBe("- [x] Item")
    expect(serializeBlock({ id: "c", type: "divider" })).toBe("---")
    expect(serializeBlock({ id: "d", type: "callout", tone: "down", text: "Careful" })).toBe("> [!down] Careful")
  })

  it("keeps a live block binding when it serializes", () => {
    expect(serializeBlock({ id: "k", type: "kpi", companyId: "c_atlas" })).toBe("```kpi company=c_atlas\n```")
    expect(serializeBlock({ id: "b", type: "board", companyId: null, tag: "" })).toBe("```board\n```")
    expect(serializeBlock({ id: "m", type: "metric", metric: "cash", companyId: null })).toBe("```metric metric=cash\n```")
  })
})

describe("editing", () => {
  const base = () => parseDoc("# Title\n\nFirst.\n\nSecond.")

  it("inserts, updates, moves and removes a block", () => {
    const doc = base()
    const inserted = insertBlock(doc, 1, blankBlock("paragraph", { text: "Inserted" }))
    expect(inserted.blocks).toHaveLength(4)
    expect((inserted.blocks[1] as ParagraphBlock).text).toBe("Inserted")

    const updated = updateBlock(inserted, inserted.blocks[1].id, { text: "Changed" })
    expect((updated.blocks[1] as ParagraphBlock).text).toBe("Changed")

    const moved = moveBlock(updated, updated.blocks[1].id, 3)
    expect(moved.blocks.map((block) => (block as ParagraphBlock).text)).toEqual(["Title", "First.", "Second.", "Changed"])

    const removed = removeBlock(moved, moved.blocks[0].id)
    expect(removed.blocks).toHaveLength(3)
  })

  it("clamps an insert or a move to the page", () => {
    const doc = base()
    expect(insertBlock(doc, -5, blankBlock("paragraph")).blocks[0].type).toBe("paragraph")
    expect(insertBlock(doc, 99, blankBlock("paragraph")).blocks).toHaveLength(4)
    expect(moveBlock(doc, doc.blocks[0].id, 99).blocks.at(-1)?.id).toBe(doc.blocks[0].id)
    expect(moveBlock(doc, "missing", 0)).toBe(doc)
  })

  it("splits a paragraph at the caret, which is what Return does", () => {
    const doc = parseDoc("Hello world")
    const split = splitBlock(doc, doc.blocks[0].id, 5)
    expect(split.blocks).toHaveLength(2)
    expect((split.blocks[0] as ParagraphBlock).text).toBe("Hello")
    expect((split.blocks[1] as ParagraphBlock).text).toBe(" world")
  })
})

describe("the slash menu", () => {
  it("offers every block kind the editor supports", () => {
    const types = new Set(SLASH_COMMANDS.map((command) => command.type))
    for (const type of ["heading", "paragraph", "callout", "checklist", "bullets", "numbers", "divider", "table", "code", "kpi", "board", "metric"]) {
      expect(types.has(type as never), type).toBe(true)
    }
  })

  it("matches on the label, the id and a keyword", () => {
    expect(matchSlash("head").map((command) => command.id)).toEqual(["h1", "h2", "h3"])
    expect(matchSlash("kpi").map((command) => command.type)).toEqual(["kpi"])
    expect(matchSlash("kanban").map((command) => command.type)).toEqual(["board"])
    expect(matchSlash("").length).toBe(SLASH_COMMANDS.length)
    expect(matchSlash("nothingmatches")).toEqual([])
  })

  it("marks the live blocks so the menu can say so", () => {
    const live = SLASH_COMMANDS.filter((command) => command.live).map((command) => command.type)
    expect(new Set(live)).toEqual(new Set(["kpi", "board", "metric"]))
  })

  it("builds the block a choice inserts, with the heading level applied", () => {
    const h1 = blockForCommand(SLASH_COMMANDS.find((command) => command.id === "h1")!)
    expect(h1.type === "heading" ? h1.level : 0).toBe(1)
    const kpi = blockForCommand(SLASH_COMMANDS.find((command) => command.id === "kpi")!, { companyId: "c_helio" })
    expect(kpi.type === "kpi" ? kpi.companyId : null).toBe("c_helio")
  })
})

describe("templates", () => {
  it("offers the five starters the desk promises", () => {
    expect(TEMPLATES.map((template) => template.id)).toEqual(["sop", "spec", "weekly", "deal", "notes"])
    expect(TEMPLATES.map((template) => template.name)).toEqual(["SOP", "Product Spec", "Weekly Executive Review", "Deal Memo", "Meeting Notes"])
    expect(templateFor("sop")?.kind).toBe("sop")
    expect(templateFor("nope")).toBeNull()
  })

  it("builds a page that round-trips and carries its live blocks", () => {
    for (const template of TEMPLATES) {
      const doc = template.build({ companyId: "c_northglass" })
      expect(doc.blocks.length).toBeGreaterThan(2)
      const text = serializeDoc(doc)
      const again = serializeDoc(parseDoc(text))
      expect(again).toBe(text)
    }
    const weekly = TEMPLATES.find((template) => template.id === "weekly")!
    const body = serializeDoc(weekly.build({ companyId: null }))
    expect(body).toContain("```kpi")
    expect(body).toContain("```board")
  })
})

describe("readings", () => {
  it("counts words and blocks", () => {
    const doc = parseDoc("# Title\n\nOne two three.\n\n```kpi\n```")
    expect(docWordCount(doc)).toBeGreaterThan(3)
    const stats = docStats(doc)
    expect(stats.total).toBe(3)
    expect(stats.live).toBe(1)
  })

  it("builds an outline from the headings only", () => {
    const doc = parseDoc("# One\n\nBody\n\n## Two\n\n### Three")
    expect(docOutline(doc).map((entry) => entry.text)).toEqual(["One", "Two", "Three"])
  })

  it("reads a doc to plain text for search", () => {
    const doc = parseDoc("# Title\n\nA sentence about the collar.\n\n```board company=c_helio\n```")
    const text = docText(doc)
    expect(text).toContain("Title")
    expect(text).toContain("collar")
    expect(text).toContain("Live board slice")
  })
})
