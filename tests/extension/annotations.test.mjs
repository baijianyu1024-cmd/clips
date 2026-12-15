import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["ui/app/source-annotations.ts"], alias: { "@/lib": "./ui/lib" },
  bundle: true, write: false, platform: "node", format: "esm"
});
const { indexAnnotations } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

const sourceUrl = "https://example.org/read?article=15";
const unique = "这段摘录只在正文里出现一次。";
const repeated = "这是一段重复的文字。";
const snapshot = {
  id: "snapshot-a", sourceUrl,
  blocks: [
    { id: "b-0", type: "heading", text: "原文标题" },
    { id: "b-1", type: "paragraph", text: "甲甲甲甲甲甲甲。" + unique + repeated },
    { id: "b-2", type: "paragraph", text: repeated + "😀弹跳。" },
    { id: "b-3", type: "image", text: unique },
  ],
};
const clip = (text, extra = {}) => ({ sourceUrl, text, ...extra });
function anchored(blockId, text, extra = {}) {
  const start = snapshot.blocks.find(b => b.id === blockId).text.indexOf(text);
  assert(start >= 0);
  const anchor = { snapshotId: snapshot.id, blockId, start, end: start + text.length, ...extra };
  return clip(text, { anchor });
}

test("exact anchors distinguish repeated passages and retain UTF-16 offsets", () => {
  const first = anchored("b-1", repeated), second = anchored("b-2", repeated);
  const emoji = anchored("b-2", "😀弹跳。");
  const { placed, byBlock } = indexAnnotations(snapshot, [emoji, second, first]);
  assert.deepEqual(placed.map(entry => entry.clip), [first, second, emoji]);
  assert.equal(byBlock.get("b-2")[1].end, repeated.length + 5);
  assert.equal(byBlock.get("b-1")[0].clip, first);
});

test("overlapping and identical quotes keep all thoughts in reading order", () => {
  const whole = anchored("b-1", unique), nested = anchored("b-1", "只在正文里");
  const another = { ...nested, thought: "第二个想法" };
  const { placed, byBlock } = indexAnnotations(snapshot, [nested, another, whole]);
  assert.deepEqual(placed.map(entry => entry.clip), [whole, nested, another]);
  assert.deepEqual(byBlock.get("b-1"), placed);
  assert.notEqual(placed[0].color, placed[1].color);
});

test("missing, stale and out-of-bounds anchors never silently relocate to other text", () => {
  const stale = [
    anchored("b-1", unique, { blockId: "b-99" }),
    anchored("b-1", unique, { start: 1 }),
    anchored("b-2", "😀弹跳。", { end: snapshot.blocks[2].text.length + 1 }),
    anchored("b-3", unique),
  ];
  const anotherVersion = anchored("b-1", unique, { snapshotId: "snapshot-b" });
  const { placed, unplaced } = indexAnnotations(snapshot, [...stale, anotherVersion]);
  assert.deepEqual(placed, []);
  assert.deepEqual(unplaced, stale);
});

test("older excerpts require a unique passage in the same canonical source", () => {
  const tracked = clip(unique, { sourceUrl: sourceUrl + "&utm_source=feed#selected" });
  const ignored = [
    { sourceUrl: "" }, { sourceUrl: "invalid" }, { sourceUrl: "https://example.org/read?article=16" },
    { videoTime: 0 }, { transcriptAnchor: { snapshotId: snapshot.id } },
  ].map(extra => clip(unique, extra));
  const { placed, unplaced } = indexAnnotations(snapshot, [tracked, ...ignored]);
  assert.deepEqual(placed.map(entry => entry.clip), [tracked]);
  assert.equal(placed[0].blockId, "b-1");
  assert.equal(placed[0].start, snapshot.blocks[1].text.indexOf(unique));
  assert.deepEqual(unplaced, []);
});

test("ambiguous passages stay unplaced, including overlapping occurrences in one block", () => {
  const ambiguous = [clip(repeated), clip("甲甲甲甲甲甲"), clip("只在正文"), clip(""), clip("无法定位的旧摘录")];
  const shortHeading = clip("原文标题");
  const { placed, unplaced } = indexAnnotations(snapshot, [...ambiguous, shortHeading]);
  assert.deepEqual(placed.map(entry => entry.clip), [shortHeading]);
  assert.deepEqual(unplaced, ambiguous);
});

test("previews without a saved snapshot do not display existing marginalia", () => {
  const { placed, unplaced, byBlock } = indexAnnotations(null, [clip(unique), anchored("b-1", repeated)]);
  assert.deepEqual([placed.length, unplaced.length, byBlock.size], [0, 0, 0]);
});
