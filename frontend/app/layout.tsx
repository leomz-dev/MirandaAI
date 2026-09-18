import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Miranda AI | Cotizador",
  description: "Visitas, ambientes y propuestas comerciales Miranda.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body>{children}</body></html>;
}
