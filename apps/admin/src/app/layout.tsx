import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Baglu | Painel administrativo",
    template: "%s | Baglu",
  },
  description: "Gerencie sua loja online com a Baglu.",
  applicationName: "Baglu",
};

type RootLayoutProps = Readonly<{
  children: ReactNode;
}>;

export default function RootLayout({
  children,
}: RootLayoutProps) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-admin">
        {children}
      </body>
    </html>
  );
}
