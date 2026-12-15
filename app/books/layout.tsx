import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Books · Holdco Terminal",
  description: "Double-entry books for every company in the portfolio, with a consolidated rollup.",
}

export default function BooksLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-full">{children}</div>
}
