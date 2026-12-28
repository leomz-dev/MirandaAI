"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** Native modal supplies inert background, focus containment, Escape and focus restoration. */
export function Dialog({
  titleId,
  onClose,
  children,
  wide = false,
  className = "",
  initialFocus = "field",
}: {
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
  initialFocus?: "field" | "button";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const field = dialog.querySelector<HTMLElement>("input:not([type=hidden], :disabled),select:enabled,textarea:enabled");
    const button = dialog.querySelector<HTMLElement>("button:enabled");
    (initialFocus === "button" ? button ?? field : field ?? button)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [initialFocus]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const nodes = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            'button,input,select,textarea,a[href],[tabindex="0"]',
          ),
        ).filter(
          (el) =>
            !el.matches(":disabled,[hidden]") && el.getClientRects().length > 0,
        );
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => {
        // El navegador no deja frenar un segundo Escape seguido. Si quien la abrió la mantiene, se vuelve a mostrar.
        const dialog = e.currentTarget;
        if (e.target !== dialog || dialog.open || !dialog.isConnected) return;
        dialog.showModal();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
      className={`miranda-dialog ${wide ? "miranda-dialog-wide" : ""} ${className}`}
    >
      {children}
    </dialog>
  );
}
