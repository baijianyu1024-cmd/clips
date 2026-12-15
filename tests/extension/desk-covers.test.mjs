import test from "node:test";
import assert from "node:assert/strict";
import {prepareDeskCovers, deskCoverKey, deskSeed, nextDeskSeed} from "../../extension/desk-covers.js";
import {savePageCover} from "../../extension/cover-save.js";

test("the shelf distributes scenes, then palettes and treatments before reusing one", () => {
  const shelf = Array.from({length: 175},(_,i) => ({id:"book-" + String(i).padStart(3, "0")}));
  prepareDeskCovers(shelf);
  const seeds = shelf.map(deskSeed);
  for (const n of [9,27,135]) assert.equal(new Set(seeds.slice(0,n).map(s => s % n)).size,n);
  assert.equal(new Set(seeds).size,175);
  prepareDeskCovers([...shelf].reverse());
  assert.deepEqual(shelf.map(deskSeed),seeds);
});

test("preview, save and reload keep a selected print without reshuffling other books", () => {
  const shelf = Array.from({length: 45},(_,i) => ({id:"note-" + i}));
  prepareDeskCovers(shelf);
  const seen = new Set(), initial = shelf.map(deskSeed);
  let note = shelf[2];
  const choices = new Set();
  for (let i=0; i<18; i++) {
    const next = nextDeskSeed(note,seen);
    assert.notEqual(next % 9,deskSeed(note) % 9);
    assert.ok(!initial.some(seed=>seed % 135 === next % 135));
    choices.add(next % 135);
    note = {...note,cover:{seed:next}};
  }
  assert.equal(choices.size,18);
  shelf[2] = note;
  initial[2] = note.cover.seed;
  prepareDeskCovers(shelf);
  assert.deepEqual(shelf.map(deskSeed),initial);
});

function fixture() {
  const page = {id:12,url:"https://example.org/article"};
  const note = {id:"test",revision:1,sources:[{url:page.url}]};
  const entries = [note], calls = [];
  const ctx = {
    page,id:note.id,current:()=>true,notes:()=>entries,
    capture:async (tab,url) => { assert.equal(tab,page.id); assert.equal(url,page.url); return {base64:"anBlZw=="}; },
    request:async r => {calls.push(r); return r.path ? {image:{key:"image"}} : {note:{...note,cover:r.body.cover}};}
  };
  return {ctx,note,entries,calls};
}
test("the AI selection is independent of the source photo's de-duplication", () => {
  const photo = { image: { key:"original" }, hash:"x", generated:{ key:"generated" } };
  const a = { id:"a", cover:photo }, b = { id:"b", cover:{ ...photo, useGenerated:true } };
  prepareDeskCovers([a,b]);
  assert.equal(deskCoverKey(a), "original");
  assert.equal(deskCoverKey(b), "generated");
  assert.equal(deskCoverKey({ ...b, cover:photo }), undefined);
  assert.equal(deskCoverKey({ ...a, cover:{ ...photo, seed:0 } }), undefined);
});
test("only a matching, current note gets its own image and identical bytes are not uploaded twice",async () => {
  const {ctx, note,entries,calls} = fixture();
  const saved = await savePageCover(ctx);
  assert.match(saved.cover.hash,/^[a-f0-9]{64}$/);
  assert.equal(calls[0].path,"/api/media");
  assert.equal(calls[1].body.action,"set_cover");
  assert.equal(calls[1].body.revision,note.revision);
  entries.push({...saved,id:"duplicate"});
  await savePageCover(ctx);
  assert.equal(calls.length,2);
});
test("switching sources, stale capture and manual art selection never write to another note",async () => {
  const {ctx,note,calls} = fixture();
  await savePageCover({...ctx,page:{...ctx.page,url:"https://example.org/other"},capture:()=>assert.fail()});
  let current = true;
  await savePageCover({...ctx,current:()=>current,capture:async()=>{current=false;return {base64:"anBlZw=="};}});
  note.cover = {seed:0};
  await savePageCover({...ctx,capture:()=>assert.fail()});
  note.cover = {generated:{key:"generated"},useGenerated:true};
  await savePageCover({...ctx,capture:()=>assert.fail()});
  assert.deepEqual(calls,[]);
});
