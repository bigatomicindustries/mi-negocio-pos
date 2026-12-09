import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import "./globals.css";
import { themeBootstrap } from "@/lib/pos-theme";
import AppShell from "./components/AppShell";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Mi Negocio | POS",
  description: "Sistema de punto de venta para tu negocio",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${geistMono.variable} h-full antialiased`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head>
<body className="min-h-full flex flex-col">
<AppShell>
  {children}
</AppShell>
</body>
    </html>
  );
}
