import test from "node:test";
import assert from "node:assert/strict";
import { nextCover } from "../../extension/cover-state.js";
import { copyLibrary, createFolderRepository, openFolder } from "../../extension/folder-store.js";
import { createFields } from "../../extension/core.js";
import { diskFolder } from "./folder-fixture.mjs";

const hash = "a".repeat(64);
async function setup(t) {
  const disk = await diskFolder(t);
  const { id } = await openFolder(disk.root);
  const { request } = createFolderRepository(disk.root, id);
  const fields = createFields({ url: "https://example.com/story", title: "带封面的文章" });
  const { note } = await request({ method: "POST", body: { id: crypto.randomUUID(), fields: { ...fields, status: "inbox" } } });
  const { image } = await request({ path: "/api/media", method: "POST", body: { name: "cover.jpg", base64: "/9j/2Q==" } });
  async function change(revision, cover) {
    return (await request({ method: "PATCH", body: { id: note.id, revision, action: "set_cover", cover } })).note;
  }
  return { ...disk, id, note, image, change, request };
}

test("choosing an illustration and restoring the cover changes only cover and revision", async t => {
  const { id, root, note, image, change, request } = await setup(t);
  const uploaded = await change(1, { image, hash });
  assert.deepEqual(uploaded, { ...note, revision: 2, cover: { image, hash } });
  const illustration = await change(2, { seed: 0 });
  assert.deepEqual(illustration, { ...note, revision: 3, cover: { image, hash, seed: 0 } });
  const restored = await change(3, {});
  assert.deepEqual(restored, { ...uploaded, revision: 4 });
  assert.deepEqual((await createFolderRepository(root, id).request()).notes, [restored]);
  const { note: renamed } = await request({ method: "PATCH", body: { id: note.id, revision: 4, action: "edit_metadata", metadata: { title: "新标题" } } });
  assert.deepEqual(renamed.cover, uploaded.cover);
});

test("first capture preserves a prior seed and later requests cannot overwrite the image", async t => {
  const { note, image, change, request } = await setup(t);
  const seed = 0xffffffff;
  await change(1, { seed });
  await assert.rejects(change(1, { image, hash }), { status: 409 });
  const saved = await change(2, { image, hash });
  assert.deepEqual(saved.cover, { image, hash, seed });
  await assert.rejects(change(3, { image, hash }), { status: 409 });
  await request({ method: "PATCH", body: { id: note.id, revision: 3, action: "trash" } });
  await assert.rejects(change(4, {}), /恢复/);
  assert.deepEqual((await request()).notes[0].cover, saved.cover);
});

test("a generated cover survives switching to an illustration or original, and a full backup", async t => {
  const { id, root, note, image, change, request } = await setup(t);
  const { image: generated } = await request({ path: "/api/media", method: "POST", body: { name: "generated.jpg", base64: "/9j/AA==" } });
  await change(1, { image, hash });
  await change(2, { seed: 0 });
  const selected = await change(3, { generated, useGenerated: true });
  assert.deepEqual(selected, { ...note, revision: 4, cover: { image, hash, generated, useGenerated: true } });
  assert.deepEqual((await change(4, { seed: 1 })).cover, { image, hash, generated, seed: 1 });
  const original = await change(5, {});
  assert.deepEqual(original.cover, { image, hash, generated });
  await assert.rejects(change(5, { useGenerated: true }), { status: 409 });

  const backup = await diskFolder(t);
  await copyLibrary(root, backup.root);
  assert.equal((await openFolder(backup.root)).id, id);
  const copy = createFolderRepository(backup.root, id);
  const { note: restored } = await copy.request({ method: "PATCH", body: {
    id: note.id, revision: 6, action: "set_cover", cover: { useGenerated: true },
  } });
  assert.deepEqual(restored, { ...selected, revision: 7 });
  const { dataUrl } = await copy.request({ path: "/api/media?key=" + encodeURIComponent(generated.key) });
  assert.equal(dataUrl, "data:image/jpeg;base64,/9j/AA==");
  assert.deepEqual((await request()).notes[0], original);
});

test("a delayed original capture never replaces a selected AI cover", () => {
  const file = () => ({ name: "cover.jpg", key: hash + "/" + crypto.randomUUID() + ".jpg" });
  const generated = file(), image = file(), replacement = file();
  const chosen = nextCover(undefined, { generated, useGenerated: true });
  const merged = nextCover(chosen, { image, hash });
  assert.deepEqual(merged, { image, hash, generated, useGenerated: true });
  assert.deepEqual(nextCover(merged, { generated: replacement, useGenerated: true }),
    { image, hash, generated: replacement, useGenerated: true });
  assert.deepEqual(nextCover(chosen, {}), { generated });
});

test("backup import validates even the hidden image and preserves valid covers", async t => {
  const { note, image, change, request, read } = await setup(t);
  const foreign = { ...image, key: "0".repeat(64) + "/" + crypto.randomUUID() + ".jpg" };
  const missing = { ...image, key: image.key.slice(0, 65) + crypto.randomUUID() + ".jpg" };
  const backup = cover => request({ method: "POST", body: { action: "import", backup: {
    version: 1, notes: [{ ...note, id: crypto.randomUUID(), cover }]
  } } });
  const initial = await read("clips.json");
  await assert.rejects(change(1, { image: foreign, hash }), /不属于/);
  await assert.rejects(change(1, { image: missing, hash }), { name: "NotFoundError" });
  await assert.rejects(backup({ image: foreign, hash, seed: 17 }), /不属于/);
  await assert.rejects(change(1, { generated: foreign, useGenerated: true }), /不属于/);
  await assert.rejects(backup({ image, hash, generated: foreign }), /不属于/);
  await assert.rejects(backup({ generated: missing, seed: 17 }), { name: "NotFoundError" });
  await assert.rejects(backup({ useGenerated: true }), /封面/);
  await assert.rejects(backup({ seed: -1 }), /封面/);
  assert.equal(await read("clips.json"), initial);
  const covers = [{ image, hash, seed: 17 }, { generated: image, seed: 17 }, { generated: image, useGenerated: true }];
  for (const cover of covers) assert.equal((await backup(cover)).added, 1);
  assert.deepEqual((await request()).notes.filter(n => n.id !== note.id).map(n => n.cover), covers);
});

test("malformed inputs never clear an existing selection", () => {
  const image = { name: "cover.jpg", key: hash + "/" + crypto.randomUUID() + ".jpg" };
  for (const change of [undefined, null, [], { hash }, { image }, { image, hash, seed: 0 }, { image, hash: hash.toUpperCase() },
    { useGenerated: true }, { generated: image }, { generated: image, useGenerated: "true" },
    { generated: image, useGenerated: true, seed: 0 }, { generated: image, useGenerated: true, image, hash },
    { generated: { ...image, url: "https://example.com" }, useGenerated: true }, { generated: null, useGenerated: true },
    { image: { ...image, key: "../other" }, hash }, { seed: -1 }, { seed: 1.2 }, { seed: 2 ** 32 }, { seed: "0" }, { other: true }]) {
    assert.throws(() => nextCover({ seed: 4 }, change), { status: 400 });
  }
  assert.deepEqual(nextCover({ seed: 2 }, {}), {});
});
