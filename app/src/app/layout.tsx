import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Thessaloniki Bites",
  description: "Street food from across Thessaloniki, delivered in 30 minutes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
