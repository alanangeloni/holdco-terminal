"use client"

/**
 * Print to PDF.
 *
 * The browser's own print dialog is the PDF export, paired with the print
 * stylesheet on the invoice: the toolbar is `no-print`, so what lands on the page is
 * the document and nothing of the terminal around it. There is no second renderer
 * and no hosted document service.
 */
export function PrintButton({ label = "Print / PDF" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="border border-amber bg-amber px-2 py-1 font-mono text-[10px] tracking-wider text-primary-foreground uppercase"
    >
      {label}
    </button>
  )
}
