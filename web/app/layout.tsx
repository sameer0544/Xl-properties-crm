import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "XL Properties CRM",
  description: "Lead management for XL Properties",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
