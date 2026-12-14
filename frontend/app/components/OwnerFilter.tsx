"use client";

export function OwnerFilter({ owners, value, onChange }: {
  owners: Map<string, string>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="form-field">
      Responsable
      <select aria-label="Filtrar por responsable"
        value={value} onChange={event => onChange(event.target.value)}>
        <option value="">Todo el equipo</option>
        {Array.from(owners).sort((a,b) => a[1].localeCompare(b[1])).map(([id,label]) =>
          <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
  );
}
