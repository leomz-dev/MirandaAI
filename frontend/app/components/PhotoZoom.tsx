"use client";

import { useId } from "react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

export type Picture = { src: string; caption: string };

export function PhotoZoom({ picture, onClose }: { picture: Picture; onClose: () => void }) {
  const titleId = useId();
  return <Dialog titleId={titleId} onClose={onClose} className="proposal-zoom">
    <Button type="button" className="proposal-zoom-close" onClick={onClose}>
      <Icon name="close" size={18} />Cerrar la foto
    </Button>
    {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de la foto original. */}
    <img src={picture.src} alt="" onClick={onClose} />
    <h2 id={titleId}>{picture.caption}</h2>
  </Dialog>;
}
