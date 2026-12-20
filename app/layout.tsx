import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "ChangeWatch — know the moment a page changes",
  description:
    "Change detection and briefing for grant notices, policy pages, hackathon rules, and competitor pricing. Convex + Firecrawl. Built for Build Break Week 1.",
  applicationName: "ChangeWatch",
};

export const viewport: Viewport = {
  themeColor: "#05080f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
