import { localCoverAPI, request } from "./client-runtime";
import { imageSchema, type Note } from "./model";

type CoverAction = "status" | "settings" | "generate";
export type CoverModel = "flash" | "4.0";
type Input = { model?: CoverModel; noteId: string; revision: number; style: string };
type Picture = { type:"image/jpeg" | "image/png"; base64:string };

function call(action: CoverAction, input: Input): Promise<unknown> {
  const local = localCoverAPI();
  if (local) return local(action, input);
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    function clean() {
      window.removeEventListener("message", handle);
      clearTimeout(timer);
    }
    function handle(event: MessageEvent) {
      const reply = event.data;
      if (event.source !== window || event.origin !== location.origin ||
          reply?.type !== "CLIPS_COVER_RESULT" || reply.id !== id) return;
      clean();
      if (reply.ok) resolve(reply.data);
      else reject(new Error(reply.error || "请重新连接 Clips 插件。"));
    }
    const timer = setTimeout(() => {
      clean();
      reject(new Error(action === "generate" ? "没有收到结果，再次生成前请核对火山方舟用量。" :
        "请更新并重新加载 Clips 插件，再刷新笔记库。"));
    }, action === "generate" ? 135000 : 4000);
    window.addEventListener("message", handle);
    window.postMessage({ type: "CLIPS_COVER", id, action, input }, location.origin);
  });
}

export async function coverAction(action: CoverAction, note: Note, style = "auto", model?: CoverModel) {
  return call(action, {noteId:note.id, revision:note.revision, style, model});
}

export async function generatePreview(note: Note, style: string, model: CoverModel) {
  const data = await coverAction("generate", note, style, model) as Picture;
  if (!["image/jpeg","image/png"].includes(data?.type) || typeof data.base64 !== "string" ||
      !data.base64 || data.base64.length > 11184812) throw new Error("没有收到有效的封面图片。");
  const src = "data:" + data.type + ";base64," + data.base64;
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => { throw new Error("封面图片无法显示，请检查生成结果。"); });
  return { src, data };
}

// No file or note changes until the user explicitly saves this preview.
export async function uploadCover(data: Picture) {
  const bin = atob(data.base64);
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  const form = new FormData();
  form.append("file", new Blob([bytes], {type:data.type}), data.type==="image/png"?"seedream-cover.png":"seedream-cover.jpg");
  const response = await request("/api/media", {method:"POST",body:form});
  const result = await response.json() as { image?: unknown; error?: string };
  if (!response.ok) throw new Error(result.error || "无法保存这张封面，请重试。");
  return imageSchema.parse(result.image);
}
