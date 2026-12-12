import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#081827",
};

export const metadata: Metadata = {
  title: "Miranda Innovación | Cotizador",
  icons: { icon: "/studio/logo.svg" },
  description: "Visitas, ambientes y propuestas comerciales Miranda.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body>{children}</body></html>;
}
