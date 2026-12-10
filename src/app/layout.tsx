import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { ServiceWorkerCleanup } from "@/components/layout/ServiceWorkerCleanup";
import { ToastProvider } from "@/components/ui/ToastProvider";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AURVON LEAD ENGINE | B2B Sales Intelligence",
  description:
    "AI-powered international outbound prospecting, website intelligence, scoring, and compliant outreach automation for AURVON TECH.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body>
        <ServiceWorkerCleanup />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
