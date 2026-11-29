"use client";

export function OwnerFilter({ owners, value, onChange }: {
  owners: Map<string, string>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="flex min-w-0 items-center gap-2 px-2 text-sm text-slate-600">
      Responsable
      <select aria-label="Filtrar por responsable" className="min-h-11 min-w-0 max-w-56 rounded-lg border border-slate-300 bg-white px-2 text-slate-900"
        value={value} onChange={event => onChange(event.target.value)}>
        <option value="">Todo el equipo</option>
        {Array.from(owners).sort((a,b) => a[1].localeCompare(b[1])).map(([id,label]) =>
          <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
  );
}
