import type { ButtonHTMLAttributes, ReactNode } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "outline" | "quiet";
  children: ReactNode;
};
const variants = {
  primary: "bg-slate-900 text-white hover:bg-slate-700",
  outline:
    "border border-slate-300 bg-white text-slate-800 hover:border-amber-700 hover:bg-amber-50",
  quiet: "bg-slate-100 text-slate-800 hover:bg-slate-200",
};

export function Button({
  variant = "outline",
  className = "",
  children,
  ...props
}: Props) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
