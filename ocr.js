// ============================================================
//  영수증 사진 다듬기 (글자 인식률을 높이기 위한 전처리)
//  [AI 생성] 이 파일 전체는 AI(Claude)가 만든 초안입니다.
//  순서: 영수증 부분 찾기 → 잘라내기·크기 맞추기 → 그림자 지우기 → 기울기 바로잡기
// ============================================================

// [AI 생성] 이미지(또는 캔버스)를 흑백 숫자 배열로 (긴 변을 maxSide 이하로 줄임)
function grayOf(src, maxSide) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * s)), h = Math.max(1, Math.round(sh * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h);
  const a = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < a.length; i += 4, j++) g[j] = a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114;
  return { w, h, g, scale: s };
}

// [AI 생성] 밝기 기준값 자동 계산 (오츠 방법)
function otsu(g) {
  const hist = new Float64Array(256);
  for (let i = 0; i < g.length; i++) hist[Math.max(0, Math.min(255, g[i] | 0))]++;
  let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v];
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let v = 0; v < 256; v++) {
    wB += hist[v]; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sumB += v * hist[v];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; th = v; }
  }
  return th;
}

// [AI 생성] 최댓값 거르개: 각 칸을 주변 r칸 안의 가장 밝은 값으로 (가로·세로 따로)
function maxFilter(g, w, h, r) {
  const t = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < w && g[y * w + xx] > m) m = g[y * w + xx]; }
    t[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < h && t[yy * w + x] > m) m = t[yy * w + x]; }
    out[y * w + x] = m;
  }
  return out;
}

// [AI 생성] 가장 긴 연속 구간 찾기 (값이 기준보다 큰 칸들)
function longestRun(arr, min) {
  let bs = 0, be = -1, s = -1;
  for (let i = 0; i <= arr.length; i++) {
    if (i < arr.length && arr[i] > min) { if (s < 0) s = i; }
    else if (s >= 0) { if (i - 1 - s > be - bs) { bs = s; be = i - 1; } s = -1; }
  }
  return be >= bs ? [bs, be] : null;
}

// [AI 생성] 짧은 끊김은 이어 붙여서 가장 긴 구간 찾기
// 바코드·굵은 글씨 줄처럼 잠깐 어두운 줄 때문에 영수증이 두 동강 나지 않게 함
function longestRunGap(arr, min, maxGap) {
  let bs = 0, be = -1, s = -1, last = -1;
  for (let i = 0; i <= arr.length; i++) {
    const on = i < arr.length && arr[i] > min;
    if (on) { if (s < 0 || i - last - 1 > maxGap) { if (s >= 0 && last - s > be - bs) { bs = s; be = last; } s = i; } last = i; }
  }
  if (s >= 0 && last - s > be - bs) { bs = s; be = last; }
  return be >= bs ? [bs, be] : null;
}

// [AI 생성] 사진에서 영수증(밝은 종이) 부분의 네모 영역 찾기. 못 찾으면 사진 전체
function detectReceiptBox(src) {
  const { w, h, g, scale } = grayOf(src, 500);
  const th = otsu(g);
  const bright = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) bright[i] = g[i] > th ? 1 : 0;
  // 먼저 세로 방향으로 밝은 칸이 많은 줄을 찾고, 그 줄 안에서 가로 범위를 찾음
  const rowFrac = new Float32Array(h);
  for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) n += bright[y * w + x]; rowFrac[y] = n / w; }
  const colFrac = new Float32Array(w);
  for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y < h; y++) n += bright[y * w + x]; colFrac[x] = n / h; }
  const cr = longestRunGap(colFrac, 0.3, Math.round(w * 0.04));
  if (!cr) return null;
  const rowIn = new Float32Array(h);
  const cw = cr[1] - cr[0] + 1;
  for (let y = 0; y < h; y++) { let n = 0; for (let x = cr[0]; x <= cr[1]; x++) n += bright[y * w + x]; rowIn[y] = n / cw; }
  const rr = longestRunGap(rowIn, 0.4, Math.round(h * 0.08));
  if (!rr) return null;
  const padX = Math.round(cw * 0.03), padY = Math.round((rr[1] - rr[0]) * 0.02);
  const box = {
    x: Math.max(0, cr[0] - padX) / scale, y: Math.max(0, rr[0] - padY) / scale,
    x2: Math.min(w - 1, cr[1] + padX) / scale, y2: Math.min(h - 1, rr[1] + padY) / scale
  };
  const W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
  // 영수증이 사진을 꽉 채우고 한쪽에 그림자가 진 경우, 밝은 쪽만 영수증으로 잡힘
  // → 글자 획의 40% 넘게 상자 밖에 있으면 글자가 있는 곳까지 상자를 넓힘
  //   (실제 영수증 21장은 상자 밖 글자 획이 0~20%, 그림자 진 영수증은 72%)
  const m = boxBlur(g, w, h, Math.max(4, Math.round(Math.max(w, h) / 60)));
  const xs = [], ys = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (g[i] < m[i] - 30) { xs.push(x); ys.push(y); } }
  if (xs.length >= 300) {
    const bx0 = box.x * scale, by0 = box.y * scale, bx1 = box.x2 * scale, by1 = box.y2 * scale;
    let out = 0;
    for (let i = 0; i < xs.length; i++) if (xs[i] < bx0 || xs[i] > bx1 || ys[i] < by0 || ys[i] > by1) out++;
    if (out / xs.length > 0.4) {
      const q = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.floor(p * (s.length - 1))]; };
      const pad = Math.round(Math.max(w, h) * 0.02);
      box.x = Math.min(box.x, Math.max(0, q(xs, 0.01) - pad) / scale);
      box.y = Math.min(box.y, Math.max(0, q(ys, 0.01) - pad) / scale);
      box.x2 = Math.max(box.x2, Math.min(w - 1, q(xs, 0.99) + pad) / scale);
      box.y2 = Math.max(box.y2, Math.min(h - 1, q(ys, 0.99) + pad) / scale);
    }
  }
  const area = (box.x2 - box.x) * (box.y2 - box.y) / (W * H);
  if (area < 0.05) return null;          // 너무 작으면 잘못 찾은 것
  return { x: box.x, y: box.y, w: box.x2 - box.x, h: box.y2 - box.y };
}

// [AI 생성] 작은 크기에서 상자 흐림 (적분 영상 사용)
function boxBlur(g, w, h, r) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const s = I[(y1 + 1) * (w + 1) + x1 + 1] - I[y0 * (w + 1) + x1 + 1] - I[(y1 + 1) * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      out[y * w + x] = s / ((x1 - x0 + 1) * (y1 - y0 + 1));
    }
  }
  return out;
}

// [AI 생성] 3×3 범위에서 가장 어두운 값으로 바꾸기 (가로 한 번, 세로 한 번) → 어두운 글자 획이 굵어짐
function thicken(g, w, h) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    tmp[i] = Math.min(g[i], x > 0 ? g[i - 1] : 255, x < w - 1 ? g[i + 1] : 255);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    out[i] = Math.min(tmp[i], y > 0 ? tmp[i - w] : 255, y < h - 1 ? tmp[i + w] : 255);
  }
  return out;
}

// [AI 생성] 기울어진 각도 찾기: 글자 줄이 가로로 반듯할 때 줄 사이 빈칸이 가장 또렷해지는 각도
function estimateSkew(g, w, h) {
  // 글자 획만 고르기: 주변보다 확실히 어두운 점 (탁자 같은 큰 어두운 덩어리는 주변도 어두워서 빠짐)
  const m = boxBlur(g, w, h, Math.max(4, Math.round(w / 60)));
  const pts = [];
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 60000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const i = y * w + x; if (g[i] < m[i] - 30) pts.push(x, y); }
  if (pts.length < 200) return 0;
  // 칸 크기를 표본 간격(step)과 같게 해야 0도에서 줄무늬처럼 점수가 부풀지 않음
  const off = Math.ceil(w * 0.8) + 2, size = Math.ceil((h + off * 2) / step) + 1;
  const score = a => {
    const t = Math.tan((a * Math.PI) / 180);
    const bins = new Float32Array(size);
    for (let i = 0; i < pts.length; i += 2) {
      const yy = Math.round((pts[i + 1] - pts[i] * t + off) / step);
      if (yy >= 0 && yy < size) bins[yy]++;
    }
    let s = 0;
    for (let i = 1; i < size; i++) { const d = bins[i] - bins[i - 1]; s += d * d; }
    return s;
  };
  // 넓게(±35도, 1도 간격) 찾은 뒤 그 근처를 0.25도 간격으로 다시 찾음
  let bestA = 0, bestS = -1;
  for (let a = -35; a <= 35; a += 1) { const s = score(a); if (s > bestS) { bestS = s; bestA = a; } }
  const c = bestA;
  for (let a = c - 1; a <= c + 1.001; a += 0.25) { const s = score(a); if (s > bestS) { bestS = s; bestA = a; } }
  return bestA;
}

// [AI 생성] 네 점(왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래)으로 고른 영역을 반듯한 직사각형으로 펴기
// 비스듬히 찍혀 사다리꼴로 보이는 영수증을 정면에서 본 것처럼 만듦 (원근 변환)
function warpQuad(src, q) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2])));
  let H = Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2])));
  const lim = 2400 / Math.max(W, H);
  const os = lim < 1 ? lim : 1;
  W = Math.max(2, Math.round(W * os)); H = Math.max(2, Math.round(H * os));
  // 결과 좌표 (0,0),(W,0),(W,H),(0,H) → 사진 좌표 q 로 보내는 변환식 구하기
  const dst = [[0, 0], [W, 0], [W, H], [0, H]];
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  const h = solveLinear(A, B);
  const sW = src.naturalWidth || src.width, sH = src.naturalHeight || src.height;
  const sc = document.createElement('canvas'); sc.width = sW; sc.height = sH;
  const sctx = sc.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(src, 0, 0);
  const sd = sctx.getImageData(0, 0, sW, sH).data;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const octx = out.getContext('2d');
  const od = octx.createImageData(W, H), o = od.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const den = h[6] * x + h[7] * y + 1;
      const u = (h[0] * x + h[1] * y + h[2]) / den, v = (h[3] * x + h[4] * y + h[5]) / den;
      const j = (y * W + x) * 4;
      if (u < 0 || v < 0 || u >= sW - 1 || v >= sH - 1) { o[j] = o[j + 1] = o[j + 2] = 255; o[j + 3] = 255; continue; }
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      const i00 = (y0 * sW + x0) * 4, i10 = i00 + 4, i01 = i00 + sW * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        o[j + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
      }
      o[j + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

// [AI 생성] 연립방정식 풀기 (가우스 소거법)
function solveLinear(A, B) {
  const n = B.length, M = A.map((r, i) => [...r, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

// [AI 생성] 인식용 영수증 이미지 만들기: 잘라내기 → 폭 1600px 맞춤 → 그림자 지우기 → 기울기 바로잡기
// opts.scale: 확대 배율을 직접 정할 때 (칸별로 읽을 때 칸마다 글자 크기를 같게 하려고), opts.deskew: false면 기울기 보정 안 함
function prepareReceipt(src, box, opts) {
  opts = opts || {};
  const W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
  box = box || { x: 0, y: 0, w: W, h: H };
  const s = opts.scale || Math.min(3, 1600 / box.w);
  const cw = Math.round(box.w * s), ch = Math.round(box.h * s);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, cw, ch);
  const img = ctx.getImageData(0, 0, cw, ch), a = img.data;
  const g = new Float32Array(cw * ch);
  for (let i = 0, j = 0; i < a.length; i += 4, j++) g[j] = a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114;

  // 그림자 지우기: 종이 밝기(배경)를 구해서 나눠 주면 종이 밝기가 고르게 됨
  // 구겨진 종이는 접힌 자국마다 그림자 경계가 날카로워서, 배경을 작은 칸으로 촘촘하게 구함
  const k = 4, sw = Math.ceil(cw / k), sh = Math.ceil(ch / k);
  const small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    // 글자(어두운 점)를 피하려고 칸 안에서 밝은 쪽 값을 씀
    let mx = 0;
    for (let dy = 0; dy < k; dy++) { const yy = y * k + dy; if (yy >= ch) break; for (let dx = 0; dx < k; dx++) { const xx = x * k + dx; if (xx >= cw) break; const v = g[yy * cw + xx]; if (v > mx) mx = v; } }
    small[y * sw + x] = mx;
  }
  // 주변 칸까지 밝은 값을 넓혀서(굵은 글자 획도 배경으로 안 잡히게) 살짝만 흐림
  const bg = boxBlur(maxFilter(small, sw, sh, 2), sw, sh, 1);
  for (let y = 0; y < ch; y++) {
    // 칸 사이를 부드럽게 이어서(쌍선형 보간) 칸 경계 자국이 안 생기게
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) / k - 0.5)), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < cw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) / k - 0.5)), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const b0 = bg[y0 * sw + x0] * (1 - tx) + bg[y0 * sw + x1] * tx, b1 = bg[y1 * sw + x0] * (1 - tx) + bg[y1 * sw + x1] * tx;
      const b = Math.max(30, b0 * (1 - ty) + b1 * ty);
      g[y * cw + x] = Math.min(255, (g[y * cw + x] / b) * 245);
    }
  }
  // 대비 늘리기 (어두운 1% ~ 밝은 쪽 기준)
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[g[i] | 0]++;
  let lo = 0, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > g.length * 0.01) { lo = v; break; } }
  // 밝은 쪽 기준: 글자와 종이를 가르는 값(오츠)보다 조금 밝은 곳부터는 하얗게.
  // 접힌 자국에 남은 옅은 회색 줄은 지워지고, 진한 글자는 그대로 남음
  const th = otsu(g);
  const hi = Math.max(150, Math.min(235, th + (255 - th) * 0.35)), span = Math.max(1, hi - lo);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    const v = Math.max(0, Math.min(255, ((g[j] - lo) * 255) / span));
    g[j] = v;
  }
  // 글자 획을 한 칸씩 굵게 (점으로 찍힌 감열지 글자가 이어져서 한글 인식이 좋아짐)
  const t = thicken(g, cw, ch);
  for (let i = 0, j = 0; j < t.length; i += 4, j++) { a[i] = a[i + 1] = a[i + 2] = t[j]; a[i + 3] = 255; }
  ctx.putImageData(img, 0, 0);

  if (opts.deskew === false) return c;
  // 기울기 바로잡기
  const sm = grayOf(c, 700);
  const angle = estimateSkew(sm.g, sm.w, sm.h);
  if (Math.abs(angle) < 0.25) return c;
  const rad = (-angle * Math.PI) / 180;
  const rw = Math.round(Math.abs(cw * Math.cos(rad)) + Math.abs(ch * Math.sin(rad)));
  const rh = Math.round(Math.abs(cw * Math.sin(rad)) + Math.abs(ch * Math.cos(rad)));
  const r = document.createElement('canvas');
  r.width = rw; r.height = rh;
  const rc = r.getContext('2d');
  rc.fillStyle = '#ffffff'; rc.fillRect(0, 0, rw, rh);
  rc.translate(rw / 2, rh / 2); rc.rotate(rad); rc.translate(-cw / 2, -ch / 2);
  rc.drawImage(c, 0, 0);
  return r;
}

// [AI 생성] 사진을 90도 돌린 캔버스 만들기 (dir: 1 시계, -1 반시계)
function rotate90(src, dir) {
  const W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
  const c = document.createElement('canvas'); c.width = H; c.height = W;
  const ctx = c.getContext('2d');
  ctx.translate(H / 2, W / 2); ctx.rotate(dir * Math.PI / 2); ctx.drawImage(src, -W / 2, -H / 2);
  return c;
}

// [AI 생성] 인식 결과가 얼마나 그럴듯한지 점수
// 메뉴 합계가 영수증 합계와 맞으면 크게 더하고, 사전에 있는 메뉴 낱말이 많을수록 조금 더함
function parseScore(p) {
  const sum = p.items.reduce((s, x) => s + x.price, 0);
  let sc = p.items.length;
  if (p.total) sc += 2;
  if (p.total && sum === p.total) sc += 10;
  p.items.forEach(x => {
    if (!/[가-힣]{2,}|[A-Za-z]{3,}/.test(x.name)) sc -= 0.7;
    if ((x.name.match(/[가-힣]{2,}/g) || []).some(w => MENU_WORDS.has(w))) sc += 0.4;
  });
  return sc;
}

// [AI 생성] 폭을 바꾼 캔버스 사본
function scaleCanvas(c, W) {
  const o = document.createElement('canvas');
  o.width = W; o.height = Math.round(c.height * W / c.width);
  const x = o.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, o.width, o.height);
  return o;
}

// [AI 생성] 접힌 자국에 남은 회색 줄 지우기
// 글자는 가운데가 진하고(검정) 가장자리만 회색인데, 접힌 자국은 진한 곳 없이 회색만 이어짐.
// 그래서 진한 점 근처가 아닌 회색 점은 하얗게 지움
function dropFaintLines(src) {
  const W = src.width, H = src.height;
  const d = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
  const a = d.data, n = W * H;
  const core = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) core[j] = a[i] < 80 ? 1 : 0;
  // 진한 점을 가로·세로로 3칸씩 넓힌 범위
  const r = 3, t = new Uint8Array(n), near = new Uint8Array(n);
  for (let y = 0; y < H; y++) { let last = -99; for (let x = 0; x < W; x++) { if (core[y * W + x]) last = x; if (x - last <= r) t[y * W + x] = 1; } last = 99999; for (let x = W - 1; x >= 0; x--) { if (core[y * W + x]) last = x; if (last - x <= r) t[y * W + x] = 1; } }
  for (let x = 0; x < W; x++) { let last = -99; for (let y = 0; y < H; y++) { if (t[y * W + x]) last = y; if (y - last <= r) near[y * W + x] = 1; } last = 99999; for (let y = H - 1; y >= 0; y--) { if (t[y * W + x]) last = y; if (last - y <= r) near[y * W + x] = 1; } }
  for (let i = 0, j = 0; j < n; i += 4, j++) if (!near[j] && a[i] < 255) a[i] = a[i + 1] = a[i + 2] = 255;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  out.getContext('2d').putImageData(d, 0, 0);
  return out;
}

// [AI 생성] 구겨진 종이 때문에 물결치는 글자 줄을 반듯하게 펴기
// 사진을 세로 띠 여러 개로 나누고, 띠마다 글자 줄의 높이가 옆 띠보다 얼마나 위·아래로 어긋났는지 찾아서
// 그만큼 띠를 위·아래로 밀어 줄을 맞춤. 위쪽·아래쪽 부분마다 따로 구해서 사진 안에서 휘는 정도가 달라도 맞춤.
// 펼 것이 거의 없으면 null
function dewarpLines(src) {
  const W = src.width, H = src.height;
  const d = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const ink = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < ink.length; i += 4, j++) ink[j] = d[i] < 128 ? 1 : 0;
  const S = 16, sw = W / S;                          // 세로 띠 개수
  const bandH = Math.round(W * 0.3), step = Math.round(bandH / 2);   // 가로 구간 (반씩 겹침)
  const M = Math.round(W * 0.022);                   // 띠 하나가 어긋날 수 있는 최대 높이
  const centers = [], field = [];
  for (let y0 = 0; y0 < H; y0 += step) {
    const ya = Math.max(0, y0 - M), yb = Math.min(H, y0 + bandH + M), n = yb - ya;
    const prof = [], mass = [];
    for (let s = 0; s < S; s++) {
      const pr = new Float32Array(n), xa = Math.round(s * sw), xb = Math.round((s + 1) * sw);
      let m = 0;
      for (let y = ya; y < yb; y++) { let c = 0; for (let x = xa; x < xb; x++) c += ink[y * W + x]; pr[y - ya] = c; m += c; }
      prof.push(pr); mass.push(m);
    }
    const minMass = sw * bandH * 0.004;
    const shift = new Float32Array(S);
    const ok = mass.map(m => m > minMass);
    // 가운데에서 가장 글자가 많은 띠를 기준(0)으로, 양옆으로 하나씩 이어 가며 어긋난 정도를 구함
    let ref = -1, best = 0;
    for (let s = Math.floor(S * 0.25); s < Math.ceil(S * 0.75); s++) if (ok[s] && mass[s] > best) { best = mass[s]; ref = s; }
    if (ref < 0) for (let s = 0; s < S; s++) if (ok[s] && mass[s] > best) { best = mass[s]; ref = s; }
    if (ref < 0) { centers.push(y0 + bandH / 2); field.push(shift); continue; }
    const R = Math.round(M / 2);
    const match = (a, b) => {                     // b 띠가 a 띠보다 몇 칸 아래로 어긋났는지 (줄 모양이 가장 잘 겹치는 값)
      let bd = 0, bv = -1;
      for (let dd = -R; dd <= R; dd++) {
        let v = 0;
        for (let y = M; y < n - M; y++) v += prof[a][y] * prof[b][y + dd];
        if (v > bv) { bv = v; bd = dd; }
      }
      return bd;
    };
    for (const dir of [1, -1]) {
      let last = ref;
      for (let s = ref + dir; s >= 0 && s < S; s += dir) {
        if (!ok[s]) { shift[s] = shift[last]; continue; }
        shift[s] = Math.max(-M, Math.min(M, shift[last] + match(last, s)));
        last = s;
      }
    }
    // 띠 사이 부드럽게
    const sm = new Float32Array(S);
    for (let s = 0; s < S; s++) sm[s] = (shift[Math.max(0, s - 1)] + 2 * shift[s] + shift[Math.min(S - 1, s + 1)]) / 4;
    centers.push(y0 + bandH / 2); field.push(sm);
    if (y0 + bandH >= H) break;
  }
  let lo = Infinity, hi = -Infinity;
  field.forEach(f => f.forEach(v => { lo = Math.min(lo, v); hi = Math.max(hi, v); }));
  if (!(hi - lo >= 3)) return null;
  // 픽셀마다 어긋남을 띠·구간 사이로 부드럽게 이어서 옮김
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const octx = out.getContext('2d'); const od = octx.createImageData(W, H), o = od.data;
  const sxc = s => (s + 0.5) * sw;
  for (let y = 0; y < H; y++) {
    let bi = 0; while (bi < centers.length - 1 && centers[bi + 1] < y) bi++;
    const b0 = bi, b1 = Math.min(centers.length - 1, bi + 1);
    const ty = b1 === b0 ? 0 : Math.min(1, Math.max(0, (y - centers[b0]) / (centers[b1] - centers[b0])));
    for (let x = 0; x < W; x++) {
      const fs = Math.min(S - 1, Math.max(0, x / sw - 0.5)), s0 = fs | 0, s1 = Math.min(S - 1, s0 + 1), tx = fs - s0;
      const v0 = field[b0][s0] * (1 - tx) + field[b0][s1] * tx, v1 = field[b1][s0] * (1 - tx) + field[b1][s1] * tx;
      const sy = y + v0 * (1 - ty) + v1 * ty;
      const yA = Math.floor(sy), f = sy - yA;
      const a = yA >= 0 && yA < H ? d[(yA * W + x) * 4] : 255, b = yA + 1 >= 0 && yA + 1 < H ? d[((yA + 1) * W + x) * 4] : 255;
      const v = a * (1 - f) + b * f, k = (y * W + x) * 4;
      o[k] = o[k + 1] = o[k + 2] = v; o[k + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

// [AI 생성] 읽은 결과를 믿을 만한지: 메뉴 금액 합이 영수증 합계와 딱 맞고, 메뉴 이름도 멀쩡함
function isConfident(parsed) {
  const sum = parsed.items.reduce((s, x) => s + x.price, 0);
  const clean = parsed.items.every(x => /[가-힣]{2,}|[A-Za-z]{3,}/.test(x.name));
  return !!(parsed.total && sum === parsed.total && parsed.items.length >= 1 && clean);
}

// ---------------- PaddleOCR (먼저 읽는 정밀 인식) ----------------

// [AI 생성] 원래 색 사진의 기울기만 바로잡기
// PaddleOCR은 글자 덩어리를 찾아서 읽는 방식이라, 영수증이 기울면 메뉴와 가격이 다른 줄로 엇갈림
function deskewColor(c) {
  const small = scaleCanvas(c, Math.min(c.width, 900));
  const pc = prepareReceipt(small, null, { scale: 1, deskew: false });
  const sm = grayOf(pc, 700);
  const ang = estimateSkew(sm.g, sm.w, sm.h);
  if (Math.abs(ang) < 0.25) return c;
  const rad = (-ang * Math.PI) / 180, W = c.width, H = c.height;
  const rw = Math.round(Math.abs(W * Math.cos(rad)) + Math.abs(H * Math.sin(rad)));
  const rh = Math.round(Math.abs(W * Math.sin(rad)) + Math.abs(H * Math.cos(rad)));
  const r = document.createElement('canvas'); r.width = rw; r.height = rh;
  const x = r.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, rw, rh);
  x.translate(rw / 2, rh / 2); x.rotate(rad); x.translate(-W / 2, -H / 2);
  x.drawImage(c, 0, 0);
  return r;
}

// [AI 생성] PaddleOCR이 찾은 글자 덩어리들을 같은 줄끼리 묶기
// 높이 가운데가 글자 높이의 절반 안쪽으로 가깝고, 가로로 겹치지 않으면 같은 줄로 봄
// 줄마다 글, 위·아래 위치, 확신 점수(그 줄에서 가장 낮은 값)를 돌려줌
function paddleRows(results) {
  const it = results.filter(r => r.text && r.text.trim()).map(r => ({
    t: r.text.trim(), x: r.box.x, w: r.box.width, y: r.box.y, cy: r.box.y + r.box.height / 2, h: r.box.height,
    c: typeof r.confidence === 'number' ? r.confidence : 1
  }));
  if (!it.length) return [];
  const hs = it.map(a => a.h).sort((a, b) => a - b), mh = hs[hs.length >> 1];
  it.sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const a of it) {
    let best = null, bd = Infinity;
    for (const r of rows) {
      const d = Math.abs(a.cy - r.cy);
      if (d < 0.5 * mh && d < bd && !r.items.some(b => a.x < b.x + b.w - 2 && b.x < a.x + a.w - 2)) { best = r; bd = d; }
    }
    if (best) { best.items.push(a); best.cy = best.items.reduce((s, b) => s + b.cy, 0) / best.items.length; }
    else rows.push({ cy: a.cy, items: [a] });
  }
  rows.sort((a, b) => a.cy - b.cy);
  return rows.map(r => {
    r.items.sort((a, b) => a.x - b.x);
    return { text: r.items.map(a => a.t).join(' '), top: Math.min(...r.items.map(a => a.y)),
      bottom: Math.max(...r.items.map(a => a.y + a.h)), conf: Math.min(...r.items.map(a => a.c)) };
  });
}
function rowsFromBoxes(results) { return paddleRows(results).map(r => r.text).join('\n'); }

// [AI 생성] 1차로 읽은 줄들에서 메뉴 부분(머리줄 '상품명·메뉴' ~ '합계' 줄)의 위·아래 위치 찾기
// 영수증 전체를 한 번에 읽으면 긴 영수증은 글씨가 작아지므로, 이 부분만 잘라 크게 다시 읽음
function menuRegion(rows, H) {
  if (!rows.length) return null;
  const mh = rows.map(r => r.bottom - r.top).sort((a, b) => a - b)[rows.length >> 1];
  const hi = rows.findIndex(r => /(상\s*품|품\s*명|메\s*뉴|품\s*목|menu)/i.test(r.text));
  let ti = -1;
  for (let i = Math.max(0, hi + 1); i < rows.length; i++) if (TOTAL.test(rows[i].text)) { ti = i; break; }
  if (hi < 0 && ti < 0) return null;
  const y0 = hi >= 0 ? Math.max(0, rows[hi].top - mh * 1.5) : 0;
  const y1 = ti >= 0 ? Math.min(H, rows[ti].bottom + mh * 1.5) : H;
  if (y1 - y0 > H * 0.8 || y1 - y0 < mh * 3) return null;      // 거의 전체거나 너무 좁으면 다시 읽을 필요 없음
  return { y0: Math.round(y0), y1: Math.round(y1) };
}

// [AI 생성] 확신이 낮은 메뉴 표시 (2단계에서 노란색으로 보여 줌)
// PaddleOCR은 0.85 미만 (실제 영수증 21장: 틀린 메뉴 13개 중 9개를 짚고, 맞은 37개 중 4개만 괜히 짚음)
// Tesseract는 0.7 미만 (시험 영수증: 틀린 22개 중 11개를 짚고, 맞은 110개 중 5개만 괜히 짚음)
const CHECK_BELOW = 0.85, TESS_CHECK_BELOW = 0.7;
// 메뉴 이름 사전 고치기(된장피개 → 된장찌개)를 확신 점수에 맞춰 씀
// - 확신이 낮은 줄: 두 글자 낱말까지 고침 (클라 → 콜라)
// - 확신이 아주 높은 줄(keepAbove 이상, PaddleOCR만): 읽은 그대로 둠 (잘 읽은 '메이플 페스타'를 '파스타'로 바꾸던 문제)
//   실제 영수증에서 맞게 고친 줄은 0.82·0.87, 잘못 고친 줄은 0.91이었음
// - 그 사이: 전처럼 세 글자 이상 낱말만 고침
function markChecks(parsed, rows, below = CHECK_BELOW, keepAbove = null) {
  parsed.items.forEach(it => {
    const c = [it.line, it.nameLine].filter(i => i != null && rows[i] && rows[i].conf != null).map(i => rows[i].conf);
    const minC = c.length ? Math.min(...c) : null;
    const low = minC != null && minC < below;
    if (it.raw != null && minC != null) {
      const nm = low ? fixMenuName(it.raw, 2) : (keepAbove != null && minC >= keepAbove ? it.raw : fixMenuName(it.raw));
      it.name = it.qty > 1 ? `${nm} ×${it.qty}` : nm;
      it.drink = DRINK.test(nm);
    }
    it.check = low || !/[가-힣]{2,}|[A-Za-z]{3,}/.test(it.name);
  });
  return parsed;
}

// [AI 생성] PaddleOCR로 한 번 읽기
async function readPaddle(pocr, canvas) {
  const out = await pocr.recognize(canvas, { flatten: true });
  const rows = paddleRows(out.results || []);
  const text = rows.map(r => r.text).join('\n');
  const parsed = markChecks(parseReceipt(text), rows, CHECK_BELOW, 0.9);
  return { parsed, score: parseScore(parsed), text, psm: 'paddle', rows };
}

// [AI 생성] 두 결과 중 나은 쪽: 메뉴 합과 합계가 맞는 쪽 먼저, 둘 다 같으면 점수가 높은 쪽 (같으면 b)
function betterResult(a, b) {
  if (!a) return b; if (!b) return a;
  const ca = isConfident(a.parsed), cb = isConfident(b.parsed);
  if (ca !== cb) return cb ? b : a;
  return b.score >= a.score ? b : a;
}

// [AI 생성] PaddleOCR로 읽기 (flat: 고른 부분을 반듯하게 편 원래 색 사진)
// 1) 전체를 읽고 → 미심쩍으면 2) 메뉴 부분만 잘라 크게 다시 읽어서 나은 쪽
async function recognizePaddle(pocr, flat) {
  const ds = deskewColor(flat);
  const first = await readPaddle(pocr, ds);
  if (isConfident(first.parsed)) return first;
  const reg = menuRegion(first.rows, ds.height);
  if (!reg) return first;
  const crop = document.createElement('canvas');
  crop.width = ds.width; crop.height = reg.y1 - reg.y0;
  crop.getContext('2d').drawImage(ds, 0, -reg.y0);
  const second = await readPaddle(pocr, crop);
  return betterResult(first, second);
}

// [AI 생성] 여러 방식으로 읽어 보고 가장 그럴듯한 결과 고르기
// 1) 기본 크기·줄 단위(PSM 6) → 2) 크게 키워서 다시 → 3) 단 나눔 방식(PSM 4)
// 메뉴 합계가 영수증 합계와 맞고 이름도 멀쩡하면 거기서 멈춤
// [AI 생성] Tesseract가 읽은 글의 줄마다 확신 점수(0~1)를 붙임 (빈 줄이나 짝을 못 찾은 줄은 null)
function tessRows(data) {
  const lines = (data.lines || []).map(l => ({ t: l.text.replace(/\s+/g, ' ').trim(), c: (l.confidence || 0) / 100 }));
  let k = 0;
  return data.text.split('\n').map(t => {
    const key = t.replace(/\s+/g, ' ').trim();
    if (!key) return { text: t, conf: null };
    for (let j = k; j < lines.length; j++) if (lines[j].t === key) { k = j + 1; return { text: t, conf: lines[j].c }; }
    return { text: t, conf: null };   // 점수를 못 찾은 줄은 판단하지 않음
  });
}

async function recognizeBest(worker, canvas, onStep) {
  const tries = [
    { make: () => canvas, psm: '6' },
    { make: () => scaleCanvas(canvas, 2200), psm: '6' },
    { make: () => canvas, psm: '4' },
    // 앞에서 확신이 없을 때만: 접힌 자국을 지우고 물결치는 줄을 펴서 다시 (구겨진 종이)
    { make: () => { const c = dropFaintLines(canvas); return dewarpLines(c) || c; }, psm: '6' }
  ];
  let best = null;
  for (let i = 0; i < tries.length; i++) {
    if (onStep) onStep(i, tries.length);
    const img = tries[i].make();
    if (!img) continue;                               // 펼 것이 없으면 건너뜀
    await worker.setParameters({ tessedit_pageseg_mode: tries[i].psm, preserve_interword_spaces: '1', user_defined_dpi: '300' });
    const out = await worker.recognize(img);
    const parsed = markChecks(parseReceipt(out.data.text), tessRows(out.data), TESS_CHECK_BELOW);
    const score = parseScore(parsed);
    if (!best || score > best.score) best = { parsed, score, text: out.data.text, psm: tries[i].psm + '#' + i };
    if (isConfident(parsed)) break;
  }
  return best;
}
