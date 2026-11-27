import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "InstantQuote — Quotes that move work forward",
  description: "Build and publish an interactive service estimate. An InstantQuote local prototype.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
