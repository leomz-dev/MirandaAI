"use client";

import { Dialog } from "./Dialog";
import { localDate } from "../lib/drafts";
import { cities } from "../lib/types";
import type { FormEvent } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";

export function CreateProjectModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Dialog titleId="create-title" onClose={onClose}>
      <div className="mb-5 flex items-start justify-between">
        <div>
          <h2 id="create-title" className="mt-1 text-2xl font-bold">
            Crear proyecto
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Al crear el proyecto podrás tomar las medidas del primer ambiente.
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Cerrar"
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
        >
          <Icon name="close" />
        </button>
      </div>
      <form onSubmit={onSubmit} className="grid gap-4">
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
          Nombre del proyecto
          <input
            required
            pattern=".*\S.*"
            name="name"
            placeholder="Ej. Renovación apartamento"
            className="rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-amber-600"
          />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
          Cliente
          <input
            required
            pattern=".*\S.*"
            name="client"
            placeholder="Nombre del cliente"
            className="rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-amber-600"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
            Ciudad
            <select
              required
              name="city"
              defaultValue=""
              className="rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-amber-600"
            >
              <option value="" disabled>
                Selecciona una ciudad
              </option>
              {cities.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
            Fecha de visita
            <input
              required
              name="date"
              type="date"
              defaultValue={localDate()}
              className="rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-amber-600"
            />
          </label>
        </div>
        <label className="grid gap-1.5 text-sm font-semibold">
          Fecha prevista de ejecución (opcional)
          <input
            name="executionDate"
            type="date"
            className="rounded-lg border border-slate-200 px-3 py-2.5"
          />
          <small className="font-normal text-slate-500">
            Puedes añadirla antes de calcular la propuesta.
          </small>
        </label>
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Icon name="clock" size={16} /> Se creará un borrador en este
          navegador. Después guarda los datos en el servidor.
        </p>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary">
            Crear proyecto <Icon name="arrow" size={16} />
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
