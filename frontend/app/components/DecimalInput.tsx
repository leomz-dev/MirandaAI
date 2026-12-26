"use client";
import { useState, type InputHTMLAttributes } from "react";
import { canonicalDecimal, shownDecimal } from "../lib/decimal";

/** Campo de cantidad o medida: acepta coma y punto, muestra coma y entrega el número con punto. */
export function DecimalInput({ value, onChange, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: string;
  onChange: (value: string) => void;
}) {
  // Lo escrito a medias («12,») se conserva mientras valga lo mismo que el dato guardado.
  const [text, setText] = useState(() => shownDecimal(value));
  return <input type="text" inputMode="decimal" autoComplete="off" {...props}
    value={canonicalDecimal(text) === value ? text : shownDecimal(value)}
    onChange={e => {
      const typed = e.target.value.replace(/\s/g, "");
      // Solo cifras y una coma o un punto: lo demás no se escribe.
      if (!/^(\d*|\d{1,3}(\.\d{3})+)([.,]\d*)?$/.test(typed)) return;
      const next = shownDecimal(typed);
      setText(next);
      onChange(canonicalDecimal(next));
    }} />;
}
