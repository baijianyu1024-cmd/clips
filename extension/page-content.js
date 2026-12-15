// Self-contained: Chrome serializes this function into the current page.
// Read rendered text only. No cookies, private document APIs, or access-control changes.
export function readPageContent(mode = "body") {
  const url = location.href, title = document.title;
  const selection = window.getSelection();
  const video = document.querySelector("video");
  const position = { url, scrollY: Math.max(0, scrollY), ratio: Math.max(0, Math.min(1, scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight))), videoTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null, updatedAt: new Date().toISOString() };
  if (mode === "position") return { url, title, text: "", position };
  if (mode === "selection") {
    const node = selection?.anchorNode;
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    const context = el?.closest("p,li,blockquote,section,[data-block-id]")?.textContent || el?.textContent || "";
    return { url, title, text: String(selection || "").slice(0, 20000), context: context.slice(0, 8000), position };
  }
  const unavailable = reason => ({ url, title, text: "", status: "unavailable", reason, truncated: false });
  if (/(^|\.)(youtube\.com|youtu\.be|bilibili\.com)$/.test(location.hostname)) return unavailable("视频页面不是视频正文。YouTube 可先读取字幕，再用已保存字幕生成摘要；其他视频暂不支持转录。");
  if (document.contentType === "application/pdf" || /\.pdf$/i.test(location.pathname)) return unavailable("浏览器 PDF 暂不支持读取；扫描件、图片中的文字也不会自动识别。");
  const feishu = /(^|\.)(feishu\.cn|larksuite\.com|larksuite\.cn)$/.test(location.hostname);
  if (feishu && (/^(accounts|login|passport)\./.test(location.hostname) || /^\/(login|passport|accounts)(\/|$)/.test(location.pathname))) return unavailable("当前是飞书登录页，请先在原页面完成登录，再重新获取。");
  const wechat = location.hostname === "mp.weixin.qq.com";
  const feishuRoots = ".docx-page-block,.docx-editor,.doc-content,.zone-container,[data-page-id]";
  const excluded = "script,style,noscript,template,nav,header,footer,aside,form,button,input,textarea,select,[hidden],[inert],[aria-hidden=true],[role=navigation],[role=toolbar],[role=menu],[role=dialog],#shiye-youtube-entry";
  const checked = new WeakMap();
  const visible = el => {
    if (el.closest(excluded)) return false;
    // Feishu renders document blocks as editable even in some reading views.
    if (el.closest('[role=textbox],[contenteditable]:not([contenteditable="false"])') && !(feishu && el.closest(feishuRoots))) return false;
    for (let p = el; p; p = p.parentElement) {
      if (!checked.has(p)) {
        const style = getComputedStyle(p);
        checked.set(p, style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse" &&
          style.contentVisibility !== "hidden" && style.opacity !== "0");
      }
      if (!checked.get(p)) return false;
    }
    return !!el.getClientRects().length;
  };
  // Retained materials use validateCapture's limit. Each AI caller bounds its own input separately.
  const limit = mode === "material" ? 180000 : 40000;
  const textOf = (root, budget = limit) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = []; let node, lastBlock, size = 0;
    while ((node = walker.nextNode())) {
      const el = node.parentElement;
      if (!el || !visible(el)) continue;
      const block = el.closest("p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre,section,div,[data-block-id]") || root;
      // Keep inline emphasis and links in their sentence. Stored materials use blank lines for paragraphs.
      const text = el.closest("pre") ? node.textContent : node.textContent.replace(/\s+/g, " ");
      if (!text.trim() && block !== lastBlock) continue;
      if (lastBlock && block !== lastBlock) { parts.push("\n\n"); size += 2; }
      else if (node.previousSibling?.nodeName === "BR") { parts.push("\n"); size++; }
      parts.push(text); size += text.length;
      lastBlock = block;
      if (size > budget) break;
    }
    return parts.join("").trim().slice(0, budget + 1);
  };
  // Try narrower roots first. A hidden or not-yet-mounted article is not a match.
  // Keep WeChat inside its article container, away from login and verification pages.
  const precise = wechat ? ["#js_content", ".rich_media_content"] : feishu ? [feishuRoots] : [
    '[itemprop~="articleBody"],.rich_media_content',
    "article,[role=article],.markdown-body,.theme-doc-markdown",
  ];
  const fallback = wechat || (feishu && document.querySelector(feishuRoots)) ? [] : feishu ? ["main,[role=main]"] : [
    ".entry-content,.post-content,.article-content,.article-body,#article-content,.vp-doc,.prose", "main,[role=main]",
  ];
  let text = "", topLevel = [], generic = false;
  for (const selector of [...precise, ...fallback]) {
    const roots = [...document.querySelectorAll(selector)].filter(el => el !== document.body && el !== document.documentElement);
    if (!roots.length) continue;
    // Virtualized document pages may be siblings. Include each loaded root once.
    const merge = feishu && selector === feishuRoots;
    const selected = merge ? roots.filter(el => !roots.includes(el.parentElement?.closest(selector))) : roots;
    let candidate = "", longest;
    for (const el of selected) {
      const section = textOf(el, merge ? limit - candidate.length : limit);
      if (merge && section) candidate += (candidate ? "\n" : "") + section;
      else if (section.length > candidate.length) { candidate = section; longest = el; }
      if (candidate.length > limit) break;
    }
    if (!topLevel.length || candidate.length > text.length) {
      text = candidate;
      topLevel = merge || !candidate ? selected : [longest];
      generic = fallback.includes(selector);
    }
    if (text.length >= 80) break;
  }
  // Some publishers wrap the story in unnamed divs. Only take neighbouring
  // prose paragraphs with an article signal, never the whole document.
  if (text.length < 80 && !wechat && !feishu &&
      document.querySelector('meta[property="og:type"][content="article"],meta[property="article:published_time"]')) {
    const groups = new Map();
    for (const p of document.querySelectorAll("p")) {
      const parent = p.parentElement;
      if (!parent || parent === document.body || !visible(p) || p.closest('[role=feed],[role=log],a,[id*=comment i],[class*=comment i]')) continue;
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(p);
    }
    for (const paragraphs of groups.values()) {
      if (paragraphs.length < 3) continue;
      let candidate = "", substantial = 0;
      for (const p of paragraphs) {
        const prose = textOf(p, limit - candidate.length);
        if (!prose || p.querySelector("a")?.textContent.trim() === prose) continue;
        if (prose.length >= 40) substantial++;
        candidate += (candidate ? "\n\n" : "") + prose;
        if (candidate.length > limit) break;
      }
      if (substantial >= 3 && candidate.length > text.length) {
        text = candidate;
        topLevel = paragraphs;
        generic = true;
      }
    }
  }
  const visuals = [];
  let visualsOmitted = 0;
  if (mode === "material") {
    const seen = new Set();
    for (const root of topLevel) for (const el of root.querySelectorAll("img,canvas,svg,iframe")) {
      if (!visible(el) || seen.has(el) || el.closest('svg') !== null && el.tagName.toLowerCase() !== 'svg') continue;
      seen.add(el);
      const box = el.getBoundingClientRect();
      if (box.width < 100 || box.height < 60) continue;
      const x = Math.max(0, box.left), y = Math.max(0, box.top), right = Math.min(innerWidth, box.right), bottom = Math.min(innerHeight, box.bottom);
      if (right - x < 60 || bottom - y < 40 || visuals.length >= 8) { visualsOmitted++; continue; }
      const rect = { x, y, width: right - x, height: bottom - y };
      if (visuals.some(v => Math.abs(v.rect.x-x) < 8 && Math.abs(v.rect.y-y) < 8 && Math.abs(v.rect.width-rect.width) < 8 && Math.abs(v.rect.height-rect.height) < 8)) continue;
      const kind = el.tagName.toLowerCase() === "img" ? "图片" : "画板／嵌入图形";
      const caption = el.closest('figure,[data-block-id]') || el.parentElement?.previousElementSibling;
      const nearby = caption && root.contains(caption) ? textOf(caption, 400) : "";
      visuals.push({ rect, label: `${kind}（当前可见区域） ${el.getAttribute('alt') || ''} ${nearby.trim().slice(0, 400)}` });
    }
  }
  const visualData = mode === "material" ? { visuals, visualsOmitted, viewport: { width: innerWidth, height: innerHeight }, position } : {};
  if (text.length < 80 && visuals.length) return { url, title, text, status: "partial", truncated: false, ...visualData, reason: "正文文字不足，将尝试理解当前可见的图片或画板。" };
  if (text.length < 80) return { ...unavailable(feishu
    ? "未找到可读取的飞书正文。可能尚未加载、没有访问权限，或正文由画布渲染；当前不会解析为全文。"
    : "未找到足够的正文文字。页面可能尚未加载、需要登录，或使用图片、画布、内嵌文档；当前不会解析为全文。"), retryable: true };
  const truncated = text.length > limit;
  const loading = document.readyState === "loading" || topLevel.some(el => el.closest('[aria-busy="true"]'));
  const partial = feishu || generic || truncated || loading;
  return { url, title, text: text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, ""), status: partial ? "partial" : "readable", truncated, ...visualData,
    reason: truncated ? `仅获取${feishu ? "飞书当前已加载内容的" : ""}前 ${limit.toLocaleString("en-US")} 字，后续内容未包含在本次材料中。`
      : feishu ? mode === "material" ? "仅获取飞书当前已加载的文字；未加载部分和附件不包含在内。" : "仅获取飞书当前已加载的文字，未加载部分、图片和附件不包含在内。滚动加载后可重新获取。"
      : loading ? "页面仍在加载，仅获取已显示的正文。加载完成后可重新获取。"
      : generic ? "从页面主要区域获取，可能混有界面文字或缺少正文；请先检查预览。"
      : mode === "material" ? "已识别正文区域；未加载内容不包含在内。" : "已识别正文区域；图片和未加载内容不包含在内，请检查预览。" };
}
