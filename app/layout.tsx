import SignInPreloaderHost from "@/components/SignInPreloaderHost";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import LocationTrackerBoot from "@/components/LocationTrackerBoot";
import ThemeInitScript from "@/components/ThemeInitScript";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: { default: "Trawos", template: "%s | Trawos" },
  description: "Trawos: Track Work Status. Employee check-in, attendance and work hours.",
  applicationName: "Trawos",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Pre-paint admin theme; see components/ThemeInitScript.tsx for why it
            is a client component with a conditional type. */}
        <ThemeInitScript />
      </head>
      <body
        className="antialiased bg-background min-h-screen text-foreground font-sans"
        suppressHydrationWarning
      >
        <LocationTrackerBoot />
        <SignInPreloaderHost />
        {children}
      </body>
    </html>
  );
}
