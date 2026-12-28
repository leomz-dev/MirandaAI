"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { Button } from "./Button";
import { errorText, integrationRequest } from "../lib/integration";
import type { CatalogReference } from "../lib/catalog-reference";
import styles from "./CatalogEditor.module.css";

const usage = (rooms: number) => rooms === 0 ? "Ningún ambiente la tiene elegida."
  : rooms === 1 ? "1 ambiente la tiene elegida: la conserva y se cotiza igual."
    : `${rooms} ambientes la tienen elegida: la conservan y se cotizan igual.`;

/** Antes de eliminar dice en cuántos ambientes se usa. */
export function DeleteReference({ id, name, client, disabled, onDeleted }: {
  id: string;
  name: string;
  client: SupabaseClient;
  disabled?: boolean;
  onDeleted: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [rooms, setRooms] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const focus = (target: string) => requestAnimationFrame(() => {
    const node = document.getElementById(target);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "nearest" });
  });

  async function ask() {
    setAsking(true);
    setRooms(null);
    setError("");
    focus("catalog-delete-question");
    try {
      const found = await integrationRequest<CatalogReference>(client, `admin/catalog/references?id=${encodeURIComponent(id)}`);
      setRooms(found.rooms);
      focus("catalog-delete-question");
    } catch (e) {
      setError(errorText(e, "No se pudo consultar en cuántos ambientes se usa."));
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await integrationRequest(client, "admin/catalog/references/archive", { id, archived: true });
      onDeleted();
    } catch (e) {
      setError(errorText(e, "No se pudo confirmar. Vuelve a pulsar «Eliminar»."));
      setBusy(false);
    }
  }

  return (
    <div className={styles.delete}>
      {!asking ? (
        <button id="catalog-delete" type="button" disabled={disabled} onClick={() => void ask()}>
          <TrashIcon aria-hidden size={18} /> Eliminar referencia
        </button>
      ) : (
        <div id="catalog-delete-question" tabIndex={-1} role="group" aria-labelledby="catalog-delete-title">
          <strong id="catalog-delete-title">¿Eliminar «{name.trim()}» del catálogo?</strong>
          <p>Deja de aparecer para todo el equipo. Puedes recuperarla en «Eliminadas».</p>
          <p role="status">{rooms !== null ? usage(rooms) : error ? "" : "Consultando en cuántos ambientes se usa…"}</p>
          {error && <p role="alert" className="form-error">{error}</p>}
          <div>
            <Button type="button" disabled={busy} onClick={() => { setAsking(false); focus("catalog-delete"); }}>Cancelar</Button>
            {rooms === null && error
              ? <Button type="button" onClick={() => void ask()}>Reintentar</Button>
              : <Button type="button" className={styles.danger} disabled={busy || disabled || rooms === null} onClick={() => void remove()}>
                {busy ? "Eliminando…" : "Eliminar"}</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
