import type { Metadata, Viewport } from "next";
import { Fahkwang, Hanken_Grotesk } from "next/font/google";
import "./globals.css";

// Brand fonts (PRD §8a, D26). next/font self-hosts them, Latin subset only,
// so phones on slow data make no extra trip to Google.
const heading = Fahkwang({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["500", "600"],
  display: "swap",
});

const body = Hanken_Grotesk({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "TheQuestConnect", template: "%s · TheQuestConnect" },
  description: "Your journey with The Quest Center: plan, learn, practise and get placed.",
  applicationName: "TheQuestConnect",
  appleWebApp: { capable: true, title: "TheQuestConnect", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#008594",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
