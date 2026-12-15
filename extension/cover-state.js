// The file is part of the note, not a reading record. A selected illustration
// only hides it, so restoring the original never needs to contact the publisher.
export function validateCover(cover) {
  const invalid = () => { throw Object.assign(new Error("封面格式无效。"), { status: 400 }); };
  if (!cover || typeof cover !== "object" || Array.isArray(cover) ||
      Object.keys(cover).some(key => !["image", "hash", "seed"].includes(key))) invalid();
  const { image, hash, seed } = cover;
  if (seed !== undefined && (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)) invalid();
  if (hash !== undefined && (!image || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))) invalid();
  if (image !== undefined && (!image || typeof image.key !== "string" ||
      !/^[a-f0-9]{64}\/[a-f0-9-]{36}\.(png|jpg|webp|gif)$/.test(image.key) ||
      typeof image.name !== "string" || image.name.length > 200 ||
      (image.createdAt !== undefined && (typeof image.createdAt !== "string" || !Number.isFinite(Date.parse(image.createdAt)))) ||
      Object.keys(image).some(key => !["key", "name", "createdAt"].includes(key)))) invalid();
}

export function nextCover(previous, change) {
  validateCover(change);
  if (change.image) {
    if (!change.hash || change.seed !== undefined) throw Object.assign(new Error("请单独保存原始封面和图片指纹。"), { status: 400 });
    if (previous?.image) throw Object.assign(new Error("已有原始封面，请刷新笔记。"), { status: 409 });
    // A late capture must not undo the user's manual choice.
    return { ...previous, image: change.image, hash: change.hash };
  }
  const next = { ...previous };
  if (change.seed === undefined) delete next.seed;
  else next.seed = change.seed;
  return next;
}
