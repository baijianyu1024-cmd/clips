"use client";
import { useEffect, useRef } from "react";
import { deskSeed, mountDeskCover } from "@/extension/desk-covers.js";
import { resolveCoverMedia } from "./client-runtime";
import type { Note } from "./model";

export default function NoteCover({ note, mini = false }: { note: Note; mini?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { id, cover } = note;
  const seed = deskSeed(note);
  useEffect(() => {
    if (ref.current) return mountDeskCover(ref.current, { id, cover }, { mini, lazy: true, resolveMedia: resolveCoverMedia });
  }, [id, cover, seed, mini]);

  return <canvas ref={ref} width={1} height={1} aria-hidden="true"
    style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", background: "linear-gradient(150deg,#e8eadc,#afcaba)" }} />;
}
