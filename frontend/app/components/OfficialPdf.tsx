"use client";
import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { errorText, integrationRequest } from "../lib/integration";
import { Button } from "./Button";
import { Icon } from "./Icon";

/** Los enlaces al PDF vencen a los pocos minutos: se pide uno nuevo en cada toque. `path` es el documento emitido. */
export function OfficialPdf({ client, path, variant }: { client: SupabaseClient; path: string; variant?: "primary" | "outline" }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  async function open() {
    setBusy(true); setMessage(""); setLink("");
    // La pestaña se abre en el mismo toque: después de esperar, el navegador la bloquearía.
    const tab = window.open("", "_blank");
    if (tab) {
      tab.opener = null;
      try { tab.document.title = "Cotización"; tab.document.body.textContent = "Abriendo el PDF…"; } catch { /* Sin acceso, la pestaña queda en blanco un instante. */ }
    }
    try {
      const record = await integrationRequest<{ pdf_url?: string | null }>(client, path, undefined, AbortSignal.timeout(40000));
      if (!record.pdf_url) throw new Error("El PDF todavía se está preparando. Inténtalo de nuevo en un minuto.");
      if (tab && !tab.closed) tab.location.replace(record.pdf_url);
      else setLink(record.pdf_url);
    } catch (e) {
      tab?.close();
      setMessage(errorText(e, "No se pudo abrir el PDF. Inténtalo de nuevo."));
    } finally {
      setBusy(false);
    }
  }
  return <span className="official-pdf no-print">
    <Button variant={variant} disabled={busy} onClick={() => void open()}>
      <Icon name="pdf" size={18} />{busy ? "Abriendo el PDF…" : "Abrir PDF oficial"}
    </Button>
    {link && <a className="quote-link" href={link} target="_blank" rel="noopener noreferrer">El PDF está listo: ábrelo aquí</a>}
    {message && <span role="alert">{message}</span>}
  </span>;
}
