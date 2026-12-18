"use client"

import { useState, type DragEvent, type ReactNode } from "react"
import { cn } from "cn"

/**
 * The drag-and-drop board.
 *
 * A small, dependency-free column board: every card is draggable, every column
 * accepts a drop, and the board tells the caller which card moved where. The rules
 * about *which* moves are legal live in `lib/deals/model`, not here, so the board and
 * the server validate a move with the same function.
 *
 * It degrades honestly: a column that will not accept the card being dragged is drawn
 * with a dashed border and a muted header, so the reader can see the rule before the
 * drop. Keyboard and touch users get the same rule through the drawer's stage control,
 * which is why the card is a button as well as a drag source.
 */

export interface BoardColumn<T> {
  id: string
  label: string
  note?: string
  tone?: "neutral" | "amber" | "down" | "up"
  cards: T[]
}

export function DragBoard<T>({
  columns,
  getKey,
  renderCard,
  canDrop,
  onDrop,
  onOpen,
  columnHint,
}: {
  columns: BoardColumn<T>[]
  getKey: (card: T) => string
  renderCard: (card: T, dragging: boolean) => ReactNode
  canDrop: (cardKey: string, columnId: string) => boolean
  onDrop: (cardKey: string, columnId: string) => void
  onOpen?: (card: T) => void
  columnHint?: (column: BoardColumn<T>) => ReactNode
}) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const handleDragStart = (event: DragEvent<HTMLDivElement>, key: string) => {
    setDragging(key)
    event.dataTransfer.setData("text/plain", key)
    event.dataTransfer.effectAllowed = "move"
  }

  const handleDragEnd = () => {
    setDragging(null)
    setOver(null)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>, columnId: string) => {
    if (!dragging) return
    if (!canDrop(dragging, columnId)) {
      event.dataTransfer.dropEffect = "none"
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    setOver(columnId)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>, columnId: string) => {
    event.preventDefault()
    const key = event.dataTransfer.getData("text/plain") || dragging
    setDragging(null)
    setOver(null)
    if (key && canDrop(key, columnId)) onDrop(key, columnId)
  }

  return (
    <div className="grid gap-2 overflow-x-auto pb-1" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(190px, 1fr))` }}>
      {columns.map((column) => {
        const accepts = dragging ? canDrop(dragging, column.id) : null
        return (
          <div
            key={column.id}
            onDragOver={(event) => handleDragOver(event, column.id)}
            onDragLeave={() => setOver((current) => (current === column.id ? null : current))}
            onDrop={(event) => handleDrop(event, column.id)}
            data-accepts={accepts === null ? "unknown" : accepts ? "yes" : "no"}
            className={cn(
              "flex min-h-[120px] flex-col border bg-card/40 transition-colors",
              over === column.id && accepts ? "border-amber bg-amber/[0.07]" : "border-border",
              accepts === false ? "opacity-60" : "",
            )}
          >
            <header
              className={cn(
                "flex items-center justify-between gap-2 border-b px-2 py-1",
                column.tone === "amber"
                  ? "border-amber/40 text-amber"
                  : column.tone === "down"
                    ? "border-down/40 text-down"
                    : column.tone === "up"
                      ? "border-up/40 text-up"
                      : "border-border text-muted-foreground",
              )}
            >
              <span className="truncate font-mono text-[9.5px] tracking-[0.14em] uppercase">{column.label}</span>
              <span className="font-mono text-[9.5px] tabular-nums">{column.cards.length}</span>
            </header>
            <div className="flex flex-1 flex-col gap-1 p-1">
              {column.cards.length === 0 ? (
                <div className="grid flex-1 place-items-center px-1 py-3 text-center font-mono text-[9px] text-muted-foreground/70 uppercase">
                  {accepts ? "Drop here" : "Empty"}
                </div>
              ) : (
                column.cards.map((card) => {
                  const key = getKey(card)
                  const isDragging = dragging === key
                  return (
                    <div
                      key={key}
                      draggable
                      onDragStart={(event) => handleDragStart(event, key)}
                      onDragEnd={handleDragEnd}
                      onClick={() => onOpen?.(card)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault()
                          onOpen?.(card)
                        }
                      }}
                      role={onOpen ? "button" : undefined}
                      tabIndex={onOpen ? 0 : undefined}
                      className={cn(
                        "cursor-grab border border-border bg-card px-1.5 py-1 text-left text-[11px] transition-opacity hover:border-amber/50 active:cursor-grabbing",
                        isDragging ? "opacity-40" : "",
                      )}
                    >
                      {renderCard(card, isDragging)}
                    </div>
                  )
                })
              )}
              {columnHint ? columnHint(column) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
