// Each plate uses the same 560 × 300 print area. A thumbnail crops the same
// scene as its full-size cover, including the framing and the paper grain.
type Point = [number, number];

export function coverSeed(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

function printTools(c: CanvasRenderingContext2D, seed: number) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function rect(x: number, y: number, width: number, height: number, color: string) {
    c.fillStyle = color;
    c.fillRect(x, y, width, height);
  }

  function dot(x: number, y: number, radius: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, radius, 0, 2 * Math.PI);
    c.fill();
  }

  function path(points: Point[], color: string, width = 0) {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    if (width) {
      c.lineWidth = width;
      c.strokeStyle = color;
      c.stroke();
    } else {
      c.closePath();
      c.fillStyle = color;
      c.fill();
    }
  }

  function ridge(points: Point[], noise: number) {
    const edge: Point[] = [];
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      for (let x = x0; x < x1; x++) {
        const roughness = random() - 0.5 + Math.sin(x * 0.24) * 0.4 + Math.sin(x * 0.7) * 0.18;
        edge.push([x, y0 + (x - x0) * (y1 - y0) / (x1 - x0) + noise * roughness]);
      }
    }
    return edge;
  }

  function bird(x: number, y: number, size: number, color: string) {
    c.strokeStyle = color;
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(x - size, y - 2);
    c.quadraticCurveTo(x - size * 0.3, y - 2, x, y + 3);
    c.quadraticCurveTo(x + size * 0.4, y - 3, x + size, y - 4);
    c.stroke();
  }

  function pine(x: number, y: number, height: number, color: string) {
    rect(x - height * 0.012, y - height, height * 0.024, height, color);
    for (let i = 0; i < 12; i++) {
      const top = y - height + height * i * 0.069;
      const width = height * (0.022 + i * 0.009) * (0.6 + random() * 0.66);
      path([[x, top - height * 0.06], [x - width, top + height * 0.15],
        [x, top + height * 0.12], [x + width * 1.15, top + height * 0.16]], color);
    }
  }

  function glints(y: number, color: string) {
    for (let i = 0; i < 370; i++) {
      rect(random() * 560, y + random() * (300 - y), random() * 32 + 3, 0.4 + random(), color);
    }
  }

  return { c, random, rect, dot, path, ridge, bird, pine, glints };
}
type Tools = ReturnType<typeof printTools>;

function lake({ rect, dot, path, random, ridge, bird, pine, glints }: Tools, palette: number) {
  const [sky, sun, mist, hill, woods, bank, ink, water] = [
    ["#e7e4c9", "#fcf5db", "#b2c7af", "#7ca494", "#457f72", "#235b52", "#103d39", "#85b4a7"],
    ["#e5dfd0", "#ffffe4", "#b6b9c0", "#8b9aaf", "#6a7997", "#394c70", "#263354", "#a3b6d1"],
    ["#f8dcb1", "#fff4cd", "#d6ae84", "#c58263", "#925845", "#793e34", "#422734", "#c79774"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  dot(320 + random() * 54, 70, 38 + random() * 13, sun);
  const layers: Point[][] = [
    [[-2,75],[32,62],[68,79],[128,50],[183,95],[236,80],[305,121],[418,77],[455,89],[531,54],[564,69]],
    [[-2,70],[52,93],[72,90],[154,114],[218,98],[303,139],[352,132],[455,101],[476,113],[538,90],[564,100]],
    [[-2,100],[70,117],[110,139],[168,126],[239,152],[311,166],[391,145],[460,132],[515,105],[564,113]],
  ];
  layers.forEach((edge, i) => path([...ridge(edge, 5.5), [564,218], [-2,218]], [mist, hill, woods][i]));
  rect(0, 175, 560, 128, water);
  glints(176, sun + "45");
  for (let i = 0; i < 75; i++) rect(277 + random() * 68, 176 + random() * 96, 1 + random() * 25, 1, sun + "80");

  function shore(edge: Point[], bottom: Point[], color: string) {
    const line = ridge(edge, 2);
    path([...line, ...bottom], color);
    for (const [x, y] of line) {
      if (random() >= 0.38) continue;
      const height = (3 + random() ** 2 * (color === ink ? 62 : 28)) * (0.17 + Math.min(Math.abs(280 - x) / 210, 1));
      pine(x, y + 3, height, color);
    }
  }
  shore([[-1,126],[68,132],[149,157],[226,182],[270,188]], [[-1,191]], bank);
  shore([[267,203],[351,189],[417,162],[471,159],[564,135]], [[564,213]], bank);
  shore([[-1,175],[81,199],[163,227],[216,234],[259,250]], [[-1,263]], ink);
  shore([[316,270],[423,246],[466,226],[564,204]], [[564,300],[316,300]], ink);

  path([[298,231],[330,231],[323,236],[304,236]], ink);
  rect(314, 194, 1.5, 37, ink);
  path([[313,195],[298,228],[313,228]], sun);
  path([[317,204],[328,228],[317,228]], sun);
  for (let i = 0; i < 24; i++) rect(300 + random() * 22, 237 + random() * 14, random() * 12, 0.7, ink + "77");
  path([[0,259],[102,257],[228,285],[369,279],[560,245],[560,302],[0,302]], ink);
  for (let i = 0; i < 65; i++) {
    const x = random() * 580;
    pine(x, 309, 7 + random() * 24 + Math.pow(Math.abs(320 - x) / 320, 3) * 90, ink);
  }
  bird(210, 49, 8, bank);
  bird(230, 37, 6, bank);
  bird(237, 56, 5, bank);
}

function arcade({ c, rect, dot, path, random, bird }: Tools, palette: number) {
  const [sky, wall, water, shadow, deep, ink, sun] = [
    ["#c0d7ef","#fff3d1","#4a7fbb","#244e95","#14377b","#0d275c","#ed7d4b"],
    ["#e4d5ed","#fcf2d3","#9996bc","#73588e","#433665","#292046","#e8965e"],
    ["#c4d7c2","#fff4d9","#679681","#386655","#1a483b","#103b32","#ffbb63"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  dot(367 + random() * 46, 84, 39 + random() * 14, sun);
  path([[0,190],[560,143],[560,300],[0,300]], water);
  for (let i = 0; i < 30; i++) rect(random() * 560, 170 + random() * 90, random() * 110, 0.9, sky);
  function arch(x: number, y: number, w: number, h: number, opening: string) {
    rect(x, y, w, h, wall);
    const radius = w * 0.32, centerY = y + w * 0.5;
    c.fillStyle = opening;
    c.beginPath();
    c.arc(x + w / 2, centerY, radius, Math.PI, 0);
    c.lineTo(x + w * 0.82, y + h);
    c.lineTo(x + w * 0.18, y + h);
    c.fill();
    c.fillStyle = deep;
    c.beginPath();
    c.arc(x + w / 2, centerY, radius, Math.PI, Math.PI * 1.5);
    c.bezierCurveTo(x + w * 0.42, y + w * 0.2, x + w * 0.33, centerY, x + w * 0.33, centerY + w * 0.1);
    c.lineTo(x + w * 0.33, y + h);
    c.lineTo(x + w * 0.18, y + h);
    c.fill();
  }
  path([[0,120],[195,90],[217,111],[217,300],[0,300]], shadow);
  for (let i = 0; i < 3; i++) arch(247 + i * 77, 149, 77, 121, i === 0 ? shadow : water);
  path([[478,149],[560,128],[560,300],[478,300]], deep);
  path([[0,66],[169,22],[169,276],[0,299]], shadow);
  arch(169, 22, 107, 255, ink);
  path([[169,22],[276,22],[199,6],[91,6]], wall + "99");
  for (let i = 0; i < 15; i++) {
    const x = 195 - i * 16, y = 112 + i * 12;
    path([[x,y],[x+69,y],[x+52,y+12],[x-16,y+12]], wall);
    rect(x - 16, y + 12, 69, 12, shadow);
    path([[x+53,y+12],[x+69,y],[x+69,300],[x+53,300]], deep);
  }
  path([[0,262],[171,229],[251,252],[251,300],[0,300]], ink);
  for (let i = 0; i < 12; i++) {
    const x = 472 - i * 24, y = 209 + i * 8;
    path([[x,y],[x+197,y],[x+197,y+9],[x-24,y+9]], wall);
    rect(x - 24, y + 9, 260, 7, shadow);
  }
  for (let i = 0; i < 4; i++) bird(304 + i * 15, [66,58,69,53][i], 4 + i % 3, deep);
}

function dunes({ rect, dot, path, random, bird }: Tools, palette: number) {
  const [sky, sun, sand, ink, paper] = [
    ["#f4dac0","#e76945","#a8392f","#622d35","#fff0cb"],
    ["#e6dfae","#bd9d45","#667043","#2c4f44","#fff4cb"],
    ["#e2daec","#948ace","#5a57a0","#343460","#f7eaff"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  const center = 268 + random() * 56;
  dot(center, 139, 111, sun);
  for (let i = 0; i < 15; i++) rect(center - 114, 126 + i * 7, 228, 1 + i * 0.18, sky);
  const phase = random() * 0.65;
  for (let i = 0; i < 4; i++) {
    const start = 109 + i * 48;
    const wave = (x: number) => start + Math.sin(x * 0.011 + i * 2.1 + phase) * 34 + Math.cos(x * 0.0068 + i * 1.4) * 23;
    const points: Point[] = [];
    for (let x = 0; x <= 564; x += 3) points.push([x, wave(x)]);
    path([...points, [564,315], [0,315]], [sand,paper,sun,ink][i]);
    const hatch = [paper,sand,ink,paper][i] + (i === 3 ? "ab" : "c2");
    for (let j = 1; j < 28; j++) {
      path(points.map(([x,y]) => [x, y + (2.45 + Math.cos(x * 0.013 + i) * 0.7) * j + j * j * 0.065]), hatch, i === 1 ? 1.3 : 0.85);
    }
  }
  bird(110, 48, 8, ink);
  bird(145, 54, 5, ink);
  bird(131, 36, 6, ink);
}

function lighthouse({ rect, dot, path, random, bird, glints, ridge }: Tools, palette: number) {
  const [sky, paper, sun, sea, shadow, stripe, ink] = [
    ["#aacccf","#fff0cc","#e48751","#4d929c","#2e5c66","#c84b38","#1f3e48"],
    ["#f7caa8","#fff7da","#fdf6cf","#7299aa","#4a697d","#bb4536","#263855"],
    ["#e0d8ba","#fffad5","#efab4d","#6c9d92","#335f57","#d25937","#153c3a"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  dot(160 + random() * 58, 104, 62, sun);
  rect(0, 167, 560, 134, sea);
  glints(169, paper + "80");
  for (let i = 0; i < 44; i++) {
    const y = 170 + random() * 106;
    rect(147 + random() * 72, y, random() * 34 + 2, random() + 0.5, paper);
  }
  path([[0,156],[96,171],[130,181],[0,184]], shadow);
  path([[0,232],[92,218],[122,221],[141,229],[185,235],[0,259]], shadow);
  // White masonry and three exposed red courses catch the evening light.
  path([[318,183],[333,78],[355,78],[371,183]], paper);
  for (let i = 0; i < 3; i++) {
    const x = 330 - i * 4.8, y = 97 + i * 32;
    path([[x,y],[688-x,y],[690-x,y+15],[x-2,y+15]], stripe);
  }
  path([[350,78],[355,78],[371,183],[356,183]], ink + "48");
  rect(324, 74, 40, 6, ink);
  rect(331, 51, 26, 23, ink);
  rect(335, 54, 18, 16, paper);
  rect(343, 52, 2, 24, ink);
  path([[327,51],[344,36],[361,51]], stripe);
  rect(343, 28, 2, 10, ink);
  rect(380, 150, 51, 33, paper);
  path([[374,152],[389,135],[423,135],[436,152]], stripe);
  rect(388, 161, 7, 23, shadow);
  rect(407, 157, 12, 12, ink);
  path([...ridge([[223,249],[265,223],[288,187],[321,176],[395,177],[445,166],[564,155]],4), [564,301],[176,301]], shadow);
  path([[202,283],[285,239],[322,202],[388,218],[456,185],[560,180],[560,300],[139,300]], ink);
  for (let i = 0; i < 42; i++) {
    const x = 310 + random() * 255, y = 240 + random() * 60;
    path([[x,y],[x+7,y-9],[x+25,y-11]], shadow, 1.2);
  }
  bird(260, 74, 10, ink);
  bird(230, 55, 8, ink);
  bird(216, 85, 6, ink);
}

function orbit({ c, rect, dot, path, random, ridge }: Tools, palette: number) {
  const [sky, gold, ring, sea, shadow, night] = [
    ["#1e3150","#e5a565","#fff1c7","#6eb3b4","#375374","#12203b"],
    ["#393451","#dea4a1","#ffebb9","#7f99b2","#6e5d85","#211e36"],
    ["#154651","#e69e5c","#fff2d2","#8ebfa7","#397377","#0a2f39"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  for (let i = 0; i < 236; i++) dot(random() * 560, random() * 265, 0.3 + random(), ring + "b5");
  for (let i = 0; i < 6; i++) {
    const x = 12 + random() * 525, y = 12 + random() * 160;
    path([[x-5,y],[x-1,y-1],[x,y-7],[x+1,y-1],[x+5,y],[x+1,y+1],[x,y+7],[x-1,y+1]], ring);
  }
  const cx = 251 + random() * 60, cy = 133;
  c.save();
  c.translate(cx, cy);
  c.rotate(-0.38 + random() * 0.16);
  function rings(from: number, to: number) {
    for (let n = 0; n < 9; n++) {
      c.strokeStyle = n % 2 ? sea : ring;
      c.lineWidth = n === 2 ? 5 : 1.2;
      c.beginPath();
      c.ellipse(0, 0, 139 + n * 8, 21 + n * 2, 0, from, to);
      c.stroke();
    }
  }
  rings(Math.PI, 2 * Math.PI);
  dot(0, 0, 85, gold);
  c.save();
  c.clip();
  for (let y = -87; y < 90; y += 4) rect(-86, y, 172, 1 + 0.011 * y, sky + "70");
  dot(39, 44, 76, sky + "61");
  c.restore();
  rings(0, Math.PI);
  dot(-164, 7, 11, ring);
  dot(203, -21, 20, sea);
  c.restore();
  path([...ridge([[-2,223],[64,187],[100,194],[238,245],[310,220],[352,236],[446,203],[491,194],[564,218]],6),[564,301],[-1,301]], shadow);
  path([...ridge([[-2,242],[65,223],[208,275],[291,286],[360,260],[430,248],[523,213],[564,206]],5),[564,301],[-1,301]], night);
}

function orchard({ c, rect, dot, path, random }: Tools, palette: number) {
  const [sky, light, far, grass, hill, grove, ink, roof] = [
    ["#f4d89d","#fff2cc","#d7b36a","#e9b257","#94a16b","#687e52","#314d42","#bd573a"],
    ["#e5e1c2","#fdf0c7","#a9b99a","#d4c476","#86aa83","#50775e","#1d4f47","#be5d41"],
    ["#f7cdb3","#fff1d6","#d8ab8e","#d58869","#bf7764","#6d846a","#354842","#994733"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  dot(140 + random() * 45, 88, 54, light);
  for (let i = 0; i < 12; i++) rect(59 + random() * 400, 85 + random() * 32, random() * 100, 1, light + "aa");
  function rolling(y: number, depth: number, offset: number, color: string) {
    const line: Point[] = [];
    for (let x = -4; x <= 564; x += 4) line.push([x, y + Math.sin(x / 96 + offset) * depth]);
    path([...line, [564,302],[-4,302]], color);
  }
  rolling(125, 18, 1, far);
  rolling(158, 21, 4, hill);
  rolling(181, 26, 1.55, grass);
  c.save();
  c.clip();
  for (let i = 0; i < 86; i++) {
    c.strokeStyle = light + "ba";
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(225 + i * 1.6, 130);
    c.quadraticCurveTo(-220 + i * 15, 205, -260 + i * 16, 315);
    c.stroke();
  }
  c.restore();
  function cypress(x: number, y: number, h: number) {
    rect(x - 1, y - h / 2, 2, h / 2, ink);
    c.beginPath();
    c.ellipse(x, y - h * 0.55, h / 9, h / 2, 0, 0, Math.PI * 2);
    c.fillStyle = ink;
    c.fill();
  }
  rect(257, 133, 60, 27, light);
  path([[249,135],[265,121],[306,121],[321,135]], roof);
  rect(265, 140, 7, 7, ink);
  rect(289, 140, 9, 21, roof);
  rect(303, 110, 18, 48, light);
  path([[300,112],[312,96],[324,112]], roof);
  rect(309, 119, 5, 8, ink);
  for (const [x, h] of [[228,42],[244,63],[331,56],[348,39],[371,74]]) cypress(x, 162, h);
  rolling(228, 32, 3.9, grove);
  rolling(271, 38, 1, ink);
  c.beginPath();
  c.moveTo(285,158);
  c.bezierCurveTo(430,190,135,217,401,305);
  c.lineTo(301,305);
  c.bezierCurveTo(110,196,433,196,280,158);
  c.fillStyle = light;
  c.fill();
  for (let i = 0; i < 5; i++) cypress(62 + i * 28, 216 + i * 6, 51 + random() * 47);
}

function citrus({ c, rect, dot, path, random }: Tools, palette: number) {
  const [paper, fruit, skin, leaf, shade, light] = [
    ["#f4e6c6","#ec842c","#c9491a","#4b977c","#175e51","#fff6d8"],
    ["#c4d7d5","#ffc93f","#e88628","#367565","#175246","#ffecbf"],
    ["#eddcc1","#e5674b","#b03932","#698c58","#294f43","#fff8d9"],
  ][palette];
  rect(0, 0, 560, 300, paper);
  function blade(x: number, y: number, angle: number, length: number, color: string) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(length / 140, length / 140);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(35, -46, 106, -37, 140, 0);
    c.bezierCurveTo(114, 4, 54, 59, 0, 0);
    c.fillStyle = color;
    c.fill();
    c.clip();
    path([[0,0],[140,0]], paper, 1.35);
    for (let i = 10; i < 120; i += 11) {
      path([[i+27,-36],[i,0],[i+32,41]], paper + "87", 0.9);
    }
    c.restore();
  }
  for (const [x,y,angle,len] of [[-5,260,-1.15,250],[22,280,-0.45,208],[48,111,-0.8,167],[37,110,0.94,167],[163,9,0.58,182],[550,288,-2.93,240],[476,212,-1.17,205],[305,230,1.59,145],[250,201,-1.97,145]]) {
    blade(x,y,angle + random() * 0.13,len,leaf);
  }
  path([[0,37],[109,72],[215,79],[298,123],[428,151],[560,279]], shade, 6);
  path([[288,117],[373,76],[419,27],[453,-3]], shade, 4);
  for (const [x,y,angle,len] of [[116,73,-1.4,130],[94,69,1.16,118],[333,97,-1.9,130],[425,24,0.36,151],[431,149,-0.15,175],[185,245,2.38,165],[214,226,0.95,175],[419,280,-2.08,160],[501,246,-1.77,145],[514,257,2.6,177]]) {
    blade(x,y,angle + random() * 0.08,len,shade);
  }
  for (const [x, y, radius] of [[202,153,75],[397,113,53],[328,224,55]]) {
    dot(x,y,radius,fruit);
    c.save();
    c.clip();
    dot(x+radius*0.8,y+radius*0.6,radius*0.79,skin+"90");
    for (let i=0; i<150; i++) dot(x+(random()*2-1)*radius,y+(random()*2-1)*radius,1.2,skin+"8f");
    c.restore();
    for (let j=0; j<4; j++) dot(x-radius*0.55+5*j,y-radius*0.46-j*3,2,light);
  }
  blade(200,86,-0.15,109,shade);
  blade(312,179,-0.32,94,leaf);
  for (const [x,y] of [[93,220],[240,51],[462,186]]) {
    for (let i = 0; i < 5; i++) dot(x + Math.cos(i * 1.257) * 10, y + Math.sin(i * 1.257) * 10, 7, light);
    dot(x, y, 5, fruit);
  }
}

function alpine({ rect, dot, path, ridge, pine, random }: Tools, palette: number) {
  const [sky, snow, sun, icy, blue, ink, cabin] = [
    ["#99b2cd","#fff7db","#ffc870","#84a0c1","#47688b","#1b3754","#d74435"],
    ["#edd2ba","#fff5de","#ed8d50","#b2bbc0","#557586","#234460","#a23d2d"],
    ["#d0d7d2","#fcf2dc","#ef9d62","#80a8ab","#3e7980","#103f4d","#ce5034"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  dot(367 + random() * 53, 79, 43, sun);
  const peaks: Point[] = [[-1,141],[66,110],[98,124],[181,32],[268,137],[296,109],[368,190],[451,114],[473,131],[525,82],[564,103]];
  path([...ridge(peaks, 7), [564,301],[-1,301]], snow);
  path([[181,32],[206,114],[219,108],[251,168],[296,109],[371,193],[313,282],[244,247],[126,224],[170,113],[195,145]], icy);
  path([[181,32],[144,122],[97,157],[151,114],[105,199],[6,202],[0,189],[83,147],[110,149]], blue);
  path([[181,32],[203,94],[234,131],[205,110],[253,178],[277,157]], blue);
  path([[525,82],[507,127],[490,137],[456,200],[508,147],[560,128],[560,181],[373,266],[435,161]], icy);
  path([...ridge([[-2,172],[96,206],[122,227],[266,273],[350,197],[397,176],[437,198],[564,163]], 4),[564,302],[-2,302]],blue);
  path([[0,204],[268,286],[421,246],[560,207],[560,300],[0,300]], ink);
  for (let i = 0; i < 112; i++) {
    const x = random() * 560;
    pine(x, 295 - Math.abs(x - 280) * 0.3 + 12, 25 + random() * 60, ink);
  }
  const x = 287 + Math.floor(random() * 50), y = 145 - x * 0.25;
  path([[0,145],[560,5]], ink, 2.2);
  path([[x-8,y+2],[x+5,y+21],[x+5,y+36]], ink, 4);
  rect(x-28, y+35, 65, 47, cabin);
  rect(x-23, y+41, 55, 22, ink);
  rect(x-9, y+41, 3, 22, cabin);
  rect(x+16, y+41, 3, 22, cabin);
  rect(x-32, y+32, 73, 5, ink);
  rect(x-24, y+80, 58, 5, ink);
  rect(x-26, y+67, 61, 3, snow);
}

function balloons({ c, rect, dot, path, ridge, random }: Tools, palette: number) {
  const [sky, cloud, sunset, hill, dark, silk, stripe] = [
    ["#97bdcf","#fff0d3","#f7c27c","#739b9e","#2e616c","#d2563a","#a3392a"],
    ["#f1c6b4","#ffeed6","#e5a087","#b87e72","#645765","#417989","#285367"],
    ["#b4c8ce","#fff5de","#eab78d","#8f9eb2","#534d71","#dc9352","#c05845"],
  ][palette];
  rect(0, 0, 560, 300, sky);
  dot(124, 99, 61, sunset);
  for (const [x,y] of [[-13,98],[74,143],[414,96],[365,186],[-28,215],[223,251]]) {
    for (let i = 0; i < 9; i++) {
      const radius = random() * 23 + 8;
      dot(x + i * 20, y - radius * 0.35, radius, cloud);
    }
    rect(x - 32, y + 2, 229, 20, sky);
  }
  path([...ridge([[-1,182],[113,213],[153,199],[206,218],[262,211],[383,226],[408,198],[487,183],[565,195]],3),[565,302],[-1,302]],hill);
  path([...ridge([[-1,206],[118,237],[170,252],[278,266],[390,246],[494,228],[564,213]],3),[565,302],[-1,302]],dark);
  function balloon(x: number, y: number, size: number, bag: string, panel: string) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    for (const [width, color] of [[63,bag],[48,cloud],[35,panel],[15,cloud]] as const) {
      c.beginPath();
      c.moveTo(0, -66);
      c.bezierCurveTo(width*1.25,-66,width*1.5,1,width*0.23,79);
      c.lineTo(-width*0.23,79);
      c.bezierCurveTo(-width*1.5,1,-width*1.25,-66,0,-66);
      c.fillStyle = color;
      c.fill();
    }
    rect(-14, 75, 28, 7, dark);
    path([[-11,82],[-8,97],[8,97],[11,82]], dark, 2);
    rect(-10, 96, 20, 14, dark);
    c.restore();
  }
  balloon(146, 164, 0.34, dark, hill);
  balloon(409, 118, 0.55, dark, hill);
  balloon(248 + random() * 49, 99, 1.06, silk, stripe);
}

// The order is part of the persistent mapping. No note title or note contents
// cross this boundary; edits and library order never change a cover.
const scenes = [lake, arcade, dunes, lighthouse, orbit, orchard, citrus, alpine, balloons];

function grain({ c, random }: Tools) {
  const paper = document.createElement("canvas");
  paper.width = paper.height = 144;
  const tile = paper.getContext("2d");
  if (!tile) return;
  const pixels = tile.createImageData(144, 144);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const light = random() > 0.5 ? 255 : 0;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = light;
    pixels.data[i + 3] = random() * 27;
  }
  tile.putImageData(pixels, 0, 0);
  const pattern = c.createPattern(paper, "repeat");
  if (!pattern) return;
  c.fillStyle = pattern;
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
}

export function drawCover(c: CanvasRenderingContext2D, seed: number) {
  const tools = printTools(c, seed);
  const scene = scenes[seed % scenes.length];
  const palette = Math.floor(seed / scenes.length) % 3;
  const mirror = tools.random() < 0.5;
  const zoom = 1 + tools.random() * 0.09;
  c.save();
  c.scale(c.canvas.width / 560, c.canvas.height / 300);
  c.translate(mirror ? 560 : 0, 0);
  c.scale(mirror ? -zoom : zoom, zoom);
  c.translate((1 - zoom) * 280, (1 - zoom) * 150);
  scene(tools, palette);
  c.restore();
  grain(tools);
}

// The Chrome side panel is a standalone ES module, outside the React tree.
// A note can be rendered many times as the panel receives playback updates.
const thumbnails = new Map<string, HTMLCanvasElement>();
export function paintNoteCover(canvas: HTMLCanvasElement, id: string) {
  if (!id || !canvas || typeof CanvasRenderingContext2D === "undefined") return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  let thumb = thumbnails.get(id);
  if (!thumb) {
    thumb = document.createElement("canvas");
    thumb.width = 112;
    thumb.height = 60;
    const brush = thumb.getContext("2d");
    if (!brush) return;
    drawCover(brush, coverSeed(id));
    const first = thumbnails.keys().next();
    if (thumbnails.size >= 48 && !first.done) thumbnails.delete(first.value);
    thumbnails.set(id, thumb);
  }
  canvas.width = thumb.width;
  canvas.height = thumb.height;
  ctx.drawImage(thumb, 0, 0);
}
