import { capturePageCover } from "./cover-capture.js";
import { matches } from "./core.js";

// Only when the open page belongs to the active note. Never re-open old URLs
// or let a failed image interfere with the reader's text or draft.
export async function savePageCover({page, id, notes, current, request, capture = capturePageCover}) {
  function eligible() {
    if (!current()) return;
    const note = notes().find(n => n.id === id);
    if (note && !note.deletedAt && !note.archived && !note.cover?.image &&
        !note.cover?.hash && !note.cover?.useGenerated && note.cover?.seed == null && matches(note, page.url)) return note;
  }
  if (!eligible()) return;
  const jpeg = await capture(page.id, page.url);
  if (!jpeg || !eligible()) return;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(jpeg.base64));
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
  if (!eligible() || notes().some(n => n.cover?.hash === hash)) return;
  const { image } = await request({path:"/api/media", method:"POST", body:jpeg});
  const note = eligible();
  if (!note || !image) return;
  const result = await request({method:"PATCH", body:{id, revision:note.revision, action:"set_cover", cover:{image,hash}}});
  return current() ? result.note : undefined;
}
