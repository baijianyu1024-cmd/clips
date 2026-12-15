// Both files belong to the note even while a different cover is on display.
export function coverImages(cover) {
  return [cover?.image, cover?.generated].filter(Boolean);
}

export function validateCover(cover, savedGenerated = undefined) {
  const invalid = () => { throw Object.assign(new Error("封面格式无效。"), { status: 400 }); };
  if (!cover || typeof cover !== "object" || Array.isArray(cover) ||
      Object.keys(cover).some(key => !["image", "hash", "seed", "generated", "useGenerated"].includes(key))) invalid();
  const { image, hash, seed, generated, useGenerated } = cover;
  if (seed !== undefined && (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)) invalid();
  if (hash !== undefined && (!image || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))) invalid();
  if (useGenerated !== undefined && (useGenerated !== true || seed !== undefined || !(generated || savedGenerated))) invalid();
  for (const file of [image, generated]) {
    if (file === undefined) continue;
    if (!file || typeof file.key !== "string" ||
        !/^[a-f0-9]{64}\/[a-f0-9-]{36}\.(png|jpg|webp|gif)$/.test(file.key) ||
        typeof file.name !== "string" || file.name.length > 200 ||
        (file.createdAt !== undefined && (typeof file.createdAt !== "string" || !Number.isFinite(Date.parse(file.createdAt)))) ||
        Object.keys(file).some(key => !["key", "name", "createdAt"].includes(key))) invalid();
  }
}

export function nextCover(previous, change) {
  validateCover(change, previous?.generated);
  if (change.image) {
    if (!change.hash || change.seed !== undefined || change.generated || change.useGenerated)
      throw Object.assign(new Error("请单独保存原始封面和图片指纹。"), { status: 400 });
    if (previous?.image) throw Object.assign(new Error("已有原始封面，请刷新笔记。"), { status: 409 });
    // A late capture must not undo the user's manual choice.
    return { ...previous, image: change.image, hash: change.hash };
  }
  const next = { ...previous };
  if (change.generated && !change.useGenerated) throw Object.assign(new Error("请选择这张 AI 封面再保存。"), { status: 400 });
  if (change.generated) next.generated = change.generated;
  if (change.useGenerated) next.useGenerated = true;
  else delete next.useGenerated;
  if (change.seed === undefined) delete next.seed;
  else next.seed = change.seed;
  return next;
}
