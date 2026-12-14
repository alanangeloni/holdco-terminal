import type { Metadata } from "next"
import { Barlow_Condensed, IBM_Plex_Mono, IBM_Plex_Sans, Inter, Newsreader, Patrick_Hand, Silkscreen } from "next/font/google"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Shell } from "@/components/shell/shell"
import { BootSequence } from "@/components/warroom/boot"
import { BOOT_SCRIPT } from "@/lib/boot"
import { STYLE_BOOT } from "@/lib/style"
import { ScopeProvider, type ScopeValue } from "@/lib/scope"
import { currentPrincipal } from "@/lib/db/session"
import { ensureSeed } from "@/lib/ops/seed"
import "./globals.css"

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
})

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
})

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
})

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
})

const silkscreen = Silkscreen({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-silkscreen",
})

const barlow = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-barlow",
})

const patrick = Patrick_Hand({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-patrick",
})

export const metadata: Metadata = {
  title: "Holdco War Room · Holdco Terminal",
  description: "Terminal-style operating picture for a holding company: books, cash, audience, people, and the corporate record.",
}

async function scopeValue(): Promise<ScopeValue> {
  try {
    await ensureSeed()
    const principal = await currentPrincipal()
    if (!principal) {
      return { actorId: null, name: "Demo viewer", role: "owner", kind: "human", companyIds: null, signedIn: false }
    }
    const holdcoWide = principal.role === "owner" || principal.role === "admin"
    return {
      actorId: principal.actorId,
      name: principal.name,
      role: principal.role,
      kind: principal.kind,
      companyIds: holdcoWide ? null : principal.companyIds,
      signedIn: true,
    }
  } catch {
    return { actorId: null, name: "Demo viewer", role: "owner", kind: "human", companyIds: null, signedIn: false }
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const scope = await scopeValue()
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${inter.variable} ${newsreader.variable} ${silkscreen.variable} ${barlow.variable} ${patrick.variable} dark h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full bg-background text-foreground">
        <script dangerouslySetInnerHTML={{ __html: STYLE_BOOT }} />
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        <ScopeProvider value={scope}>
          <TooltipProvider>
            {/* Mounted once for the whole session so the sequence never restarts mid-play. */}
            <BootSequence />
            <Shell scope={scope}>{children}</Shell>
          </TooltipProvider>
        </ScopeProvider>
      </body>
    </html>
  )
}
