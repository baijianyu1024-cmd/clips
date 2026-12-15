import { draftStorage } from "./client-runtime";
import type { Note } from "./model";

const key = (id: string) => "clips-library-passage:" + id;
export function rememberPassage(noteId: string, clipId: string) {
  try { draftStorage.setItem(key(noteId), clipId); } catch { /* Reading without persistent storage. */ }
}

export function lastPassage(note: Note) {
  try {
    const id = draftStorage.getItem(key(note.id));
    const saved = note.clips.find(c => c.id === id);
    if (saved) return saved;
  } catch { /* Use the most recent saved clip. */ }
  return note.clips.reduce<Note["clips"][number] | undefined>((latest, c) =>
    !latest || (!c.undated && (latest.undated || c.createdAt >= latest.createdAt)) ? c : latest, undefined);
}
