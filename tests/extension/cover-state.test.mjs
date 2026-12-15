import test from "node:test";
import assert from "node:assert/strict";
import { nextCover } from "../../extension/cover-state.js";
import { createFolderRepository, openFolder } from "../../extension/folder-store.js";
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
  await assert.rejects(backup({ seed: -1 }), /封面/);
  assert.equal(await read("clips.json"), initial);
  const cover = { image, hash, seed: 17 };
  assert.equal((await backup(cover)).added, 1);
  assert.deepEqual((await request()).notes.find(n => n.id !== note.id).cover, cover);
});

test("malformed inputs never clear an existing selection", () => {
  const image = { name: "cover.jpg", key: hash + "/" + crypto.randomUUID() + ".jpg" };
  for (const change of [undefined, null, [], { hash }, { image }, { image, hash, seed: 0 }, { image, hash: hash.toUpperCase() },
    { image: { ...image, key: "../other" }, hash }, { seed: -1 }, { seed: 1.2 }, { seed: 2 ** 32 }, { seed: "0" }, { other: true }]) {
    assert.throws(() => nextCover({ seed: 4 }, change), { status: 400 });
  }
  assert.deepEqual(nextCover({ seed: 2 }, {}), {});
});
