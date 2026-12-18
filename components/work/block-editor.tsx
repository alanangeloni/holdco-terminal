"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import type { BlockType, Doc, DocBlock, SlashCommand } from "@/lib/ops/doc"
import {
  blankBlock,
  blockForCommand,
  docStats,
  docWordCount,
  insertBlock,
  matchSlash,
  moveBlock,
  removeBlock,
  serializeDoc,
  updateBlock,
} from "@/lib/ops/doc"
import type { WorkspacePayload } from "@/lib/ops/workspace"
import { LiveBoardSlice, LiveKpiStrip, LiveMetricBadge } from "@/components/work/live-blocks"
import type { Task } from "@/lib/ops/types"

/**
 * The block editor.
 *
 * A page is a list of blocks. Every block is one editable line (or one live
 * block), so Return splits a paragraph, Backspace at the start of an empty block
 * removes it, and `/` opens the block menu inline. The drag handle on the left
 * moves a block, and Alt+arrow does the same from the keyboard.
 *
 * The editor never re-serializes on a keystroke: the caller holds the blocks and
 * writes the serialized form when it chooses to save, so typing stays local and
 * fast.
 */

/** The real editable field inside a block's wrapper, so focus lands on the caret. */
function fieldOf(node: HTMLElement | undefined | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (!node) return null
  if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) return node
  return node.querySelector("input, textarea")
}

export interface BlockEditorProps {
  doc: Doc
  onChange: (doc: Doc) => void
  payload: WorkspacePayload | null
  companyId: string | null
  companies: { id: string; name: string; code: string }[]
  onOpenTask?: (task: Task) => void
  readOnly?: boolean
}

export function BlockEditor({ doc, onChange, payload, companyId, companies, onOpenTask, readOnly }: BlockEditorProps) {
  const [menuFor, setMenuFor] = useState<{ id: string; query: string } | null>(null)
  const [menuTick, setMenuTick] = useState(0)
  const menuIndex = useRef(0)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const refs = useRef(new Map<string, HTMLElement>())
  // The block a split just created. The id is stamped with a counter so the
  // effect can tell a fresh request from a repeat, and it is consumed by a ref so
  // the focus happens after the paint without a second state write.
  const [pendingFocus, setPendingFocus] = useState<{ id: string; nonce: number } | null>(null)
  const consumedFocus = useRef(0)

  useEffect(() => {
    if (!pendingFocus || pendingFocus.nonce === consumedFocus.current) return
    consumedFocus.current = pendingFocus.nonce
    const field = fieldOf(refs.current.get(pendingFocus.id))
    if (!field) return
    field.focus()
    field.setSelectionRange(0, 0)
  }, [pendingFocus])

  const focusBlock = useCallback((id: string, at: "end" | "start" = "end") => {
    window.setTimeout(() => {
      const field = fieldOf(refs.current.get(id))
      if (!field) return
      field.focus()
      const position = at === "end" ? field.value.length : 0
      field.setSelectionRange(position, position)
    }, 10)
  }, [])

  const setText = useCallback(
    (id: string, text: string) => {
      onChange(updateBlock(doc, id, { text } as Partial<DocBlock>))
    },
    [doc, onChange],
  )

  const backspaceAtStart = useCallback(
    (id: string) => {
      const index = doc.blocks.findIndex((candidate) => candidate.id === id)
      if (index <= 0) return
      const previous = doc.blocks[index - 1]
      const block = doc.blocks[index]
      // Merge into the previous text block when both carry text.
      if ("text" in previous && "text" in block) {
        const before = (previous as { text: string }).text
        const after = (block as { text: string }).text
        const merged = updateBlock(removeBlock(doc, id), previous.id, { text: `${before}${after}` } as Partial<DocBlock>)
        onChange(merged)
        focusBlock(previous.id)
        return
      }
      onChange(removeBlock(doc, id))
      focusBlock(previous.id)
    },
    [doc, focusBlock, onChange],
  )

  const choose = useCallback(
    (command: SlashCommand) => {
      if (!menuFor) return
      const index = doc.blocks.findIndex((entry) => entry.id === menuFor.id)
      if (index === -1) return
      const block = blockForCommand(command, { companyId })
      const current = doc.blocks[index]
      // A live block has no text field, so a fresh paragraph is opened under it
      // and the caret lands there. Without that, inserting a KPI strip would
      // leave the operator with nowhere to type.
      const live = block.type === "kpi" || block.type === "board" || block.type === "metric"
      const trailing = live ? blankBlock("paragraph") : null
      const replacing = current.type === "paragraph" && !(current as { text: string }).text.replace(/^\/.*$/, "").trim()

      let next = replacing ? updateBlock(doc, current.id, block as unknown as Partial<DocBlock>) : insertBlock(doc, index + 1, block)
      // The inserted block carries its own id, so that is the anchor to place the
      // trailing paragraph under — never the paragraph's old id, which is gone.
      const anchor = block.id
      if (trailing) {
        const at = next.blocks.findIndex((entry) => entry.id === anchor)
        next = insertBlock(next, at === -1 ? index + 1 : at + 1, trailing)
      }
      onChange(next)
      setMenuFor(null)
      const target = trailing?.id ?? (replacing ? current.id : block.id)
      window.setTimeout(() => {
        const field = fieldOf(refs.current.get(target))
        if (field) {
          field.focus()
          if (trailing) field.setSelectionRange(0, 0)
        }
      }, 20)
    },
    [companyId, doc, menuFor, onChange],
  )

  /**
   * The block menu owns the keyboard while it is open.
   *
   * The caret never leaves the field — the menu is a popover, not a focus trap —
   * so the keys are captured on the wrapper before the field's own handler sees
   * them. Otherwise Enter would split the paragraph instead of inserting the
   * block the operator picked, which is exactly the wrong thing to do to a page.
   */
  const onMenuKey = useCallback(
    (event: React.KeyboardEvent) => {
      if (!menuFor) return
      const matches = matchSlash(menuFor.query)
      const key = event.key
      if (key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        setMenuFor(null)
        menuIndex.current = 0
        fieldOf(refs.current.get(menuFor.id))?.focus()
        return
      }
      if (!matches.length) return
      if (key === "ArrowDown") {
        event.preventDefault()
        event.stopPropagation()
        menuIndex.current = Math.min(matches.length - 1, menuIndex.current + 1)
        setMenuTick((value) => value + 1)
      } else if (key === "ArrowUp") {
        event.preventDefault()
        event.stopPropagation()
        menuIndex.current = Math.max(0, menuIndex.current - 1)
        setMenuTick((value) => value + 1)
      } else if (key === "Enter" || key === "Tab") {
        event.preventDefault()
        event.stopPropagation()
        const command = matches[Math.min(menuIndex.current, matches.length - 1)]
        menuIndex.current = 0
        choose(command)
      }
    },
    [choose, menuFor],
  )

  const split = useCallback(
    (id: string, offset: number) => {
      const block = doc.blocks.find((candidate) => candidate.id === id)
      if (!block) return
      const index = doc.blocks.findIndex((candidate) => candidate.id === id)
      // A heading or a live block has nothing to split, so Return after it opens a
      // fresh paragraph below rather than appending to the heading's own text.
      if (block.type === "heading" || !("text" in block)) {
        const paragraph = blankBlock("paragraph")
        onChange(insertBlock(doc, index + 1, paragraph))
        setPendingFocus({ id: paragraph.id, nonce: Date.now() })
        return
      }
      const text = (block as { text: string }).text
      const at = Math.max(0, Math.min(text.length, offset))
      const head = text.slice(0, at)
      const tail = text.slice(at)
      const next = insertBlock(updateBlock(doc, id, { text: head } as Partial<DocBlock>), index + 1, blankBlock("paragraph", { text: tail } as Partial<DocBlock>))
      onChange(next)
      setPendingFocus({ id: next.blocks[index + 1].id, nonce: Date.now() })
    },
    [doc, onChange],
  )


  return (
    <div className="grid gap-1" onKeyDownCapture={onMenuKey}>
      {doc.blocks.map((block, index) => {
        const isDropTarget = dropAt === index && dragId && dragId !== block.id
        return (
          <div key={block.id}>
            {isDropTarget ? <div className="h-0.5 bg-amber" aria-hidden /> : null}
            <BlockRow
              block={block}
              index={index}
              total={doc.blocks.length}
              payload={payload}
              companies={companies}
              menu={menuFor?.id === block.id ? menuFor.query : null}
              menuIndex={menuIndex}
              menuTick={menuTick}
              readOnly={readOnly}
              registerRef={(node) => {
                if (node) refs.current.set(block.id, node)
                else refs.current.delete(block.id)
              }}
              onText={(text) => setText(block.id, text)}
              onSlash={(query) => setMenuFor({ id: block.id, query })}
              onChoose={choose}
              onSplit={(offset) => split(block.id, offset)}
              onBackspace={() => backspaceAtStart(block.id)}
              onRemove={() => onChange(removeBlock(doc, block.id))}
              onMove={(to) => onChange(moveBlock(doc, block.id, to))}
              onPatch={(patch) => onChange(updateBlock(doc, block.id, patch))}
              onOpenTask={onOpenTask}
              onDragStart={() => setDragId(block.id)}
              onDragEnd={() => {
                setDragId(null)
                setDropAt(null)
              }}
              onDragOver={() => setDropAt(index)}
              onDrop={() => {
                if (dragId && dragId !== block.id) onChange(moveBlock(doc, dragId, index))
                setDragId(null)
                setDropAt(null)
              }}
            />
          </div>
        )
      })}
      {dropAt === doc.blocks.length && dragId ? <div className="h-0.5 bg-amber" aria-hidden /> : null}
      {!readOnly ? (
        <button
          type="button"
          onClick={() => {
            const block = blankBlock("paragraph")
            onChange({ blocks: [...doc.blocks, block] })
            focusBlock(block.id, "start")
          }}
          className="mt-1 border border-dashed border-border px-2 py-1 text-left font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase hover:border-amber/60 hover:text-amber"
        >
          + Add a block
        </button>
      ) : null}
    </div>
  )
}

function BlockRow({
  block,
  index,
  total,
  payload,
  companies,
  menu,
  menuIndex,
  menuTick,
  readOnly,
  registerRef,
  onText,
  onSlash,
  onChoose,
  onSplit,
  onBackspace,
  onRemove,
  onMove,
  onPatch,
  onOpenTask,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  block: DocBlock
  index: number
  total: number
  payload: WorkspacePayload | null
  companies: { id: string; name: string; code: string }[]
  menu: string | null
  menuIndex: React.RefObject<number>
  menuTick: number
  readOnly?: boolean
  registerRef: (node: HTMLElement | null) => void
  onText: (text: string) => void
  onSlash: (query: string) => void
  onChoose: (command: SlashCommand) => void
  onSplit: (offset: number) => void
  onBackspace: () => void
  onRemove: () => void
  onMove: (to: number) => void
  onPatch: (patch: Partial<DocBlock>) => void
  onOpenTask?: (task: Task) => void
  onDragStart: () => void
  onDragEnd: () => void
  onDragOver: () => void
  onDrop: () => void
}) {
  const common = {
    ref: registerRef as unknown as React.Ref<never>,
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault()
      onDragOver()
    },
  }

  return (
    <div className="group flex items-start gap-1" onDrop={(event) => { event.preventDefault(); onDrop() }}>
      <div className="flex shrink-0 flex-col items-center pt-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <span draggable onDragStart={onDragStart} onDragEnd={onDragEnd} className="cursor-grab font-mono text-[10px] text-muted-foreground/50 select-none" title="Drag to reorder" aria-hidden>
          ⋮⋮
        </span>
        {!readOnly ? (
          <>
            <button type="button" onClick={() => onMove(index - 1)} disabled={index === 0} className="font-mono text-[8px] text-muted-foreground/50 hover:text-amber disabled:opacity-20" aria-label="Move block up">
              ▲
            </button>
            <button type="button" onClick={() => onMove(index + 1)} disabled={index === total - 1} className="font-mono text-[8px] text-muted-foreground/50 hover:text-amber disabled:opacity-20" aria-label="Move block down">
              ▼
            </button>
          </>
        ) : null}
      </div>
      <div className="relative min-w-0 flex-1" {...common}>
        <BlockBody
          block={block}
          menu={menu}
          readOnly={readOnly}
          companies={companies}
          payload={payload}
          onText={onText}
          onSlash={onSlash}
          onSplit={onSplit}
          onBackspace={onBackspace}
          onRemove={onRemove}
          onPatch={onPatch}
          onNudge={(delta) => onMove(index + delta)}
          onOpenTask={onOpenTask}
        />
        {menu !== null ? <SlashMenu query={menu} activeIndex={menuIndex} tick={menuTick} onChoose={onChoose} /> : null}
      </div>
    </div>
  )
}

const INPUT = "w-full border-0 bg-transparent px-0 py-0.5 outline-none placeholder:text-muted-foreground/40 focus:ring-0"

function BlockBody({
  block,
  menu,
  readOnly,
  companies,
  payload,
  onText,
  onSlash,
  onSplit,
  onBackspace,
  onRemove,
  onPatch,
  onNudge,
  onOpenTask,
}: {
  block: DocBlock
  menu: string | null
  readOnly?: boolean
  companies: { id: string; name: string; code: string }[]
  payload: WorkspacePayload | null
  onText: (text: string) => void
  onSlash: (query: string) => void
  onSplit: (offset: number) => void
  onBackspace: () => void
  onRemove: () => void
  onPatch: (patch: Partial<DocBlock>) => void
  onNudge: (delta: number) => void
  onOpenTask?: (task: Task) => void
}) {
  const keyHandler = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, text: string) => {
    const target = event.currentTarget
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      onSplit(target.selectionStart ?? text.length)
    } else if (event.key === "Backspace" && target.selectionStart === 0 && target.selectionEnd === 0 && !text) {
      event.preventDefault()
      onBackspace()
    } else if (event.altKey && event.key === "ArrowUp") {
      event.preventDefault()
      onNudge(-1)
    } else if (event.altKey && event.key === "ArrowDown") {
      event.preventDefault()
      onNudge(1)
    }
  }

  if (block.type === "heading") {
    const size = block.level === 1 ? "text-lg" : block.level === 2 ? "text-[15px]" : "text-[13px]"
    return (
      <input
        value={block.text}
        readOnly={readOnly}
        onChange={(event) => {
          onText(event.target.value)
          if (event.target.value.startsWith("/")) onSlash(event.target.value.slice(1))
        }}
        onKeyDown={(event) => keyHandler(event, block.text)}
        placeholder={block.level === 1 ? "Page title" : "Section heading"}
        aria-label={`Heading ${block.level}`}
        className={cn(INPUT, size, "font-medium tracking-tight", block.level === 1 ? "text-foreground" : "text-foreground/90")}
      />
    )
  }

  if (block.type === "paragraph") {
    return (
      <textarea
        value={block.text}
        readOnly={readOnly}
        rows={Math.max(1, Math.ceil(block.text.length / 92))}
        onChange={(event) => {
          onText(event.target.value)
          if (event.target.value.startsWith("/")) onSlash(event.target.value.slice(1))
          else if (menu !== null) onSlash("")
        }}
        onKeyDown={(event) => keyHandler(event, block.text)}
        placeholder="Write, or type / for a block"
        aria-label="Paragraph"
        className={cn(INPUT, "resize-none text-[12px] leading-relaxed")}
      />
    )
  }

  if (block.type === "callout") {
    const tone = block.tone === "up" ? "border-up/50 bg-up/[0.07]" : block.tone === "down" ? "border-down/50 bg-down/[0.07]" : "border-amber/50 bg-amber/[0.07]"
    const text = block.tone === "up" ? "text-up" : block.tone === "down" ? "text-down" : "text-amber"
    return (
      <div className={cn("flex items-start gap-2 border-l-2 px-2 py-1", tone)}>
        <div className="flex shrink-0 flex-col gap-0.5 pt-1">
          {(["amber", "up", "down"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={block.tone === option}
              onClick={() => onPatch({ tone: option } as Partial<DocBlock>)}
              className={cn(
                "size-2 border",
                option === "amber" ? "border-amber bg-amber" : option === "up" ? "border-up bg-up" : "border-down bg-down",
                block.tone === option ? "opacity-100" : "opacity-30 hover:opacity-70",
              )}
              title={`${option} callout`}
              aria-label={`${option} callout`}
            />
          ))}
        </div>
        <textarea
          value={block.text}
          readOnly={readOnly}
          rows={Math.max(1, Math.ceil(block.text.length / 88))}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => keyHandler(event, block.text)}
          aria-label="Callout"
          className={cn(INPUT, "resize-none text-[12px] leading-relaxed", text)}
        />
      </div>
    )
  }

  if (block.type === "checklist") {
    return (
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-pressed={block.checked}
          onClick={() => onPatch({ checked: !block.checked } as Partial<DocBlock>)}
          className={cn("mt-0.5 grid size-4 shrink-0 place-items-center border text-[9px]", block.checked ? "border-up/60 bg-up/15 text-up" : "border-border text-transparent hover:border-amber hover:text-amber")}
          aria-label={block.checked ? "Mark unchecked" : "Mark checked"}
        >
          ✓
        </button>
        <input
          value={block.text}
          readOnly={readOnly}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => keyHandler(event, block.text)}
          placeholder="Checklist item"
          aria-label="Checklist item"
          className={cn(INPUT, "text-[12px]", block.checked ? "text-muted-foreground line-through" : "")}
        />
      </div>
    )
  }

  if (block.type === "bullets" || block.type === "numbers") {
    return (
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 font-mono text-[11px] text-amber/70">{block.type === "bullets" ? "•" : "1."}</span>
        <input
          value={block.text}
          readOnly={readOnly}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => keyHandler(event, block.text)}
          placeholder="List item"
          aria-label="List item"
          className={cn(INPUT, "text-[12px]")}
        />
      </div>
    )
  }

  if (block.type === "divider") {
    return (
      <div className="flex items-center gap-2 py-1">
        <hr className="flex-1 border-border" />
        {!readOnly ? (
          <button type="button" onClick={onRemove} className="font-mono text-[9px] text-muted-foreground/50 hover:text-down" aria-label="Remove divider">
            ×
          </button>
        ) : null}
      </div>
    )
  }

  if (block.type === "code") {
    return (
      <div className="border border-border bg-background">
        <div className="flex items-center justify-between border-b border-border px-2 py-0.5">
          <input
            value={block.language}
            readOnly={readOnly}
            onChange={(event) => onPatch({ language: event.target.value } as Partial<DocBlock>)}
            placeholder="language"
            aria-label="Code language"
            className="w-24 border-0 bg-transparent font-mono text-[9px] text-muted-foreground outline-none"
          />
          {!readOnly ? (
            <button type="button" onClick={onRemove} className="font-mono text-[9px] text-muted-foreground/60 hover:text-down">
              remove
            </button>
          ) : null}
        </div>
        <textarea
          value={block.text}
          readOnly={readOnly}
          rows={Math.max(2, block.text.split("\n").length)}
          onChange={(event) => onText(event.target.value)}
          placeholder="Paste a snippet"
          aria-label="Code"
          className={cn(INPUT, "resize-none px-2 py-1 font-mono text-[11px] leading-relaxed")}
        />
      </div>
    )
  }

  if (block.type === "table") {
    return (
      <div className="overflow-x-auto border border-border">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>
              {block.header.map((cell, columnIndex) => (
                <th key={columnIndex} className="border-b border-border bg-card px-1.5 py-1">
                  <input
                    value={cell}
                    readOnly={readOnly}
                    onChange={(event) => {
                      const header = [...block.header]
                      header[columnIndex] = event.target.value
                      onPatch({ header } as Partial<DocBlock>)
                    }}
                    aria-label={`Column ${columnIndex + 1} header`}
                    className="w-full border-0 bg-transparent text-left text-[9.5px] tracking-[0.1em] text-amber uppercase outline-none"
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-border/50">
                {row.map((cell, columnIndex) => (
                  <td key={columnIndex} className="px-1.5 py-0.5">
                    <input
                      value={cell}
                      readOnly={readOnly}
                      onChange={(event) => {
                        const rows = block.rows.map((entry, index) => (index === rowIndex ? entry.map((value, position) => (position === columnIndex ? event.target.value : value)) : entry))
                        onPatch({ rows } as Partial<DocBlock>)
                      }}
                      aria-label={`Row ${rowIndex + 1} column ${columnIndex + 1}`}
                      className="w-full border-0 bg-transparent text-[11px] outline-none"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!readOnly ? (
          <div className="flex gap-2 border-t border-border px-1.5 py-0.5">
            <button type="button" onClick={() => onPatch({ rows: [...block.rows, block.header.map(() => "")] } as Partial<DocBlock>)} className="font-mono text-[9px] text-muted-foreground hover:text-amber">
              + row
            </button>
            <button type="button" onClick={() => onPatch({ header: [...block.header, "Column"], rows: block.rows.map((row) => [...row, ""]) } as Partial<DocBlock>)} className="font-mono text-[9px] text-muted-foreground hover:text-amber">
              + column
            </button>
            <button type="button" onClick={onRemove} className="ml-auto font-mono text-[9px] text-muted-foreground/60 hover:text-down">
              remove
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  if (block.type === "kpi") {
    return (
      <div className="grid gap-1">
        <LiveKpiStrip block={block} payload={payload} />
        {!readOnly ? <BindingPicker companies={companies} value={block.companyId} onChange={(companyId) => onPatch({ companyId } as Partial<DocBlock>)} onRemove={onRemove} /> : null}
      </div>
    )
  }

  if (block.type === "board") {
    return (
      <div className="grid gap-1">
        <LiveBoardSlice block={block} payload={payload} onOpenTask={onOpenTask} />
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-1">
            <BindingPicker companies={companies} value={block.companyId} onChange={(companyId) => onPatch({ companyId } as Partial<DocBlock>)} onRemove={onRemove} />
            <label className="flex items-center gap-1 font-mono text-[9px] text-muted-foreground">
              tag
              <input
                value={block.tag}
                onChange={(event) => onPatch({ tag: event.target.value } as Partial<DocBlock>)}
                placeholder="any"
                aria-label="Board tag"
                className="h-5 w-24 border border-border bg-background px-1 font-mono text-[9px] outline-none focus:border-amber"
              />
            </label>
          </div>
        ) : null}
      </div>
    )
  }

  if (block.type === "metric") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <LiveMetricBadge block={block} payload={payload} />
        {!readOnly ? (
          <>
            <select
              value={block.metric}
              onChange={(event) => onPatch({ metric: event.target.value } as Partial<DocBlock>)}
              aria-label="Metric"
              className="h-6 border border-border bg-background px-1 font-mono text-[9px] text-muted-foreground outline-none focus:border-amber"
            >
              {["mrr", "cash", "runway", "net_margin", "shipped", "velocity"].map((id) => (
                <option key={id} value={id}>
                  {id.replace("_", " ")}
                </option>
              ))}
            </select>
            <BindingPicker companies={companies} value={block.companyId} onChange={(companyId) => onPatch({ companyId } as Partial<DocBlock>)} onRemove={onRemove} />
          </>
        ) : null}
      </div>
    )
  }

  return null
}

function BindingPicker({ companies, value, onChange, onRemove }: { companies: { id: string; name: string; code: string }[]; value: string | null; onChange: (id: string | null) => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <select
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        aria-label="Live block company"
        className="h-5 border border-border bg-background px-1 font-mono text-[9px] text-muted-foreground outline-none focus:border-amber"
      >
        <option value="">every company</option>
        {companies.map((company) => (
          <option key={company.id} value={company.id}>
            {company.code} · {company.name}
          </option>
        ))}
      </select>
      <button type="button" onClick={onRemove} className="font-mono text-[9px] text-muted-foreground/60 hover:text-down">
        remove
      </button>
    </div>
  )
}

function SlashMenu({
  query,
  activeIndex,
  tick,
  onChoose,
}: {
  query: string
  /** The highlighted row, owned by the editor so the caret's keys can move it. */
  activeIndex: React.RefObject<number>
  /** A counter the editor bumps when the highlight moves, so the list re-renders. */
  tick: number
  onChoose: (command: SlashCommand) => void
}) {
  // The menu shows every match: the three live blocks sit at the bottom of the
  // list, and a cap would hide exactly the blocks this editor exists to offer.
  const matches = useMemo(() => matchSlash(query), [query])
  void tick
  const active = Math.min(activeIndex.current, Math.max(0, matches.length - 1))
  if (matches.length === 0) return null
  return (
    <div
      className="absolute top-full left-0 z-20 mt-1 w-72 border border-amber/40 bg-popover shadow-lg"
      role="listbox"
      aria-label="Insert a block"
      // The caret stays in the field, so the wrapper captures the keys; the
      // highlight follows the editor's own index rather than local state.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="border-b border-border px-2 py-1 font-mono text-[9px] tracking-[0.14em] text-amber uppercase">Blocks{query ? ` · ${query}` : ""}</div>
      {matches.map((command, index) => (
        <button
          key={command.id}
          type="button"
          role="option"
          aria-selected={index === active}
          onMouseEnter={() => {
            activeIndex.current = index
          }}
          onClick={() => onChoose(command)}
          className={cn("flex w-full items-start gap-2 px-2 py-1 text-left", index === active ? "bg-amber/10" : "hover:bg-muted")}
        >
          <span className="w-24 shrink-0 truncate font-mono text-[10px] text-amber">{command.label}</span>
          <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground">{command.hint}</span>
          {command.live ? <span className="shrink-0 border border-up/50 px-1 font-mono text-[8px] text-up uppercase">live</span> : null}
        </button>
      ))}
    </div>
  )
}

/** A read-only render of a doc, for the page preview and for search. */
export function StaticDoc({ doc, payload, onOpenTask }: { doc: Doc; payload: WorkspacePayload | null; onOpenTask?: (task: Task) => void }) {
  return <BlockEditor doc={doc} onChange={() => {}} payload={payload} companyId={null} companies={[]} readOnly onOpenTask={onOpenTask} />
}

export function docSummary(doc: Doc) {
  const stats = docStats(doc)
  return `${stats.total} blocks · ${stats.live} live · ${docWordCount(doc)} words`
}

export function blockTypeLabel(type: BlockType) {
  return type
}

export function emptyDoc(): Doc {
  return { blocks: [blankBlock("heading", { level: 1 } as Partial<DocBlock>), blankBlock("paragraph")] }
}

export function serialize(doc: Doc) {
  return serializeDoc(doc)
}
