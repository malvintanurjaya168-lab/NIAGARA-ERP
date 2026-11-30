import type { Metadata, Viewport } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";
import { WelcomeIntro } from "@/components/motion/welcome-intro";
import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "NIAGARA ERP — Smarter Business Management",
    template: "%s · NIAGARA ERP",
  },
  description:
    "NIAGARA ERP membantu UMKM mengelola inventaris, penjualan, dan keuangan dalam satu platform yang aman dan terintegrasi.",
  applicationName: "NIAGARA ERP",
  keywords: ["ERP", "inventaris", "POS", "laporan keuangan", "UMKM"],
  authors: [{ name: "NIAGARA" }],
};

export const viewport: Viewport = {
  themeColor: "#0E3132",
  width: "device-width",
  initialScale: 1,
};

/**
 * Runs synchronously during HTML parsing (beforeInteractive → injected
 * into the initial document head), BEFORE first paint and before React
 * hydration. It only READS sessionStorage — never writes — so the write
 * stays inside WelcomeIntro's effect where it belongs.
 *
 * data-intro="pending" → CSS shows the static splash and hides the page.
 * data-intro="done"    → page visible immediately (returning tab session).
 * attribute unset      → fail-open (no JS): page visible, splash hidden.
 */
const INTRO_GATE_SCRIPT = `(function(){try{var s=window.sessionStorage.getItem("niagara:intro-seen")==="1";document.documentElement.setAttribute("data-intro",s?"done":"pending")}catch(e){document.documentElement.setAttribute("data-intro","pending")}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={cn(plusJakarta.variable, geistMono.variable)}
    >
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        {/* Raw inline <script> — NOT next/script: next/script's
            beforeInteractive serializes inline code into the RSC payload
            and only runs at hydration (after first paint), which caused
            the page-flash. A plain script element is emitted into the
            document itself and executes during parsing, before the body
            content below it is painted. React hoists/renders it in the
            head/early body — either way it precedes #niagara-page. */}
        <script dangerouslySetInnerHTML={{ __html: INTRO_GATE_SCRIPT }} />
        {/* Static first-paint splash — visible only while data-intro is
            "pending". WelcomeIntro's animated overlay (z-200) takes over
            seamlessly on hydration, then flips data-intro to "done". */}
        <div
          id="niagara-splash"
          aria-hidden="true"
          className="fixed inset-0 z-[150] flex-col items-center justify-center overflow-hidden bg-[#0B2929] text-white"
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(60% 55% at 20% 15%, rgb(101 201 174 / 0.22) 0%, transparent 60%)," +
                "radial-gradient(55% 50% at 85% 80%, rgb(22 143 130 / 0.20) 0%, transparent 62%)," +
                "linear-gradient(180deg, #0B2929 0%, #0E3132 100%)",
            }}
          />
          <div className="relative flex flex-col items-center px-6 text-center">
            <LogoMark size={72} />
            <p className="mt-6 text-2xl font-semibold tracking-[0.32em] text-white">
              NIAGARA
            </p>
            <p className="mt-2 text-[10px] font-medium uppercase tracking-[0.34em] text-brand-mint">
              Enterprise Resource Planning
            </p>
            <div className="mt-10 h-[3px] w-44 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-1/3 rounded-full bg-brand-mint/80" />
            </div>
          </div>
        </div>
        <Providers>
          {/* #niagara-page is hidden by CSS only while the intro gate is
              pending — the wrapper is layout-neutral (plain block). */}
          <div id="niagara-page">{children}</div>
          <WelcomeIntro />
        </Providers>
      </body>
    </html>
  );
}
