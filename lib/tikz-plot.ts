// Vẽ hình TikZ trong kết quả đề thi — các hàm thuần (không dùng DOM),
// để test được bằng Node.
//
// Bối cảnh: AI sinh đề kèm mã TikZ trong khối ```tikz ... ``` chèn ngay
// trong nội dung câu hỏi. App phải hiển thị hình thật, không để câu hỏi
// nhắc "như hình bên dưới" mà không có hình.
//
// Hai tầng render (xem components/TikzFigure.tsx):
//  1. Đồ thị hàm số (trường hợp phổ biến nhất ở Toán 12): vẽ trực tiếp
//     thành SVG bằng hàm tikzPlotToSvg() dưới đây — offline, tức thì,
//     không cần mạng, không cần dịch vụ ngoài.
//  2. Hình TikZ khác (bảng biến thiên, hình học...): dùng TikZJax qua
//     iframe (buildTikzJaxSrcDoc) — render bằng TeX thật trong trình duyệt.
//     Nếu tải TikZJax thất bại thì hiển thị mã TikZ dạng text, không bao
//     giờ để trống hay crash.

export interface TikzSegment {
  kind: "text" | "tikz";
  value: string;
}

const FENCE_RE = /```[ \t]*tikz[ \t]*\n?([\s\S]*?)```/gi;
const ENV_RE = /\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g;

/**
 * Tách văn bản thành đoạn chữ thường và khối mã TikZ.
 * Nhận cả khối có hàng rào ```tikz ... ``` lẫn môi trường
 * \begin{tikzpicture}...\end{tikzpicture} viết trần.
 * Không tìm thấy khối nào thì trả về một đoạn text duy nhất.
 */
export function splitTikzSegments(text: string): TikzSegment[] {
  const out: TikzSegment[] = [];
  let last = 0;
  FENCE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FENCE_RE.exec(text)) !== null) {
    if (m.index > last) {
      pushBareEnvSegments(out, text.slice(last, m.index));
    }
    out.push({ kind: "tikz", value: m[1].trim() });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    pushBareEnvSegments(out, text.slice(last));
  }
  return out.length > 0 ? out : [{ kind: "text", value: text }];
}

/** Tách tiếp môi trường tikzpicture viết trần trong một đoạn chữ thường. */
function pushBareEnvSegments(out: TikzSegment[], chunk: string): void {
  if (!chunk) return;
  ENV_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = ENV_RE.exec(chunk)) !== null) {
    if (m.index > last) {
      out.push({ kind: "text", value: chunk.slice(last, m.index) });
    }
    out.push({ kind: "tikz", value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < chunk.length) {
    out.push({ kind: "text", value: chunk.slice(last) });
  }
}

/** Bỏ comment % (không tính \% đã escape) trong mã TikZ. */
function stripComments(code: string): string {
  return code
    .split("\n")
    .map((line) => {
      let cut = -1;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "%" && (i === 0 || line[i - 1] !== "\\")) {
          cut = i;
          break;
        }
      }
      return cut >= 0 ? line.slice(0, cut) : line;
    })
    .join("\n");
}

/** Bỏ wrapper \begin{tikzpicture}[...] ... \end{tikzpicture} nếu có. */
function stripTikzWrapper(code: string): string {
  return code
    .replace(/\\begin\{tikzpicture\}(?:\[[^\]]*\])?/g, "")
    .replace(/\\end\{tikzpicture\}/g, "");
}

function skipWs(s: string, i: number): number {
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

/** Đọc {...} cân bằng tại s[i] === '{'. Trả về nội dung + vị trí sau '}'. */
function readBraced(
  s: string,
  i: number
): { content: string; next: number } | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}") {
      depth--;
      if (depth === 0) {
        return { content: s.slice(i + 1, j), next: j + 1 };
      }
    }
  }
  return null;
}

/** Đọc [...] cân bằng tại s[i] === '['. */
function readBracketed(
  s: string,
  i: number
): { content: string; next: number } | null {
  if (s[i] !== "[") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "[") depth++;
    else if (s[j] === "]") {
      depth--;
      if (depth === 0) {
        return { content: s.slice(i + 1, j), next: j + 1 };
      }
    }
  }
  return null;
}

/** Đọc cặp tọa độ (...) tại s[i] === '(', tách ở dấu phẩy ngoài cùng. */
function readParenPair(
  s: string,
  i: number
): { first: string; second: string; next: number } | null {
  if (s[i] !== "(") return null;
  let dp = 0;
  let db = 0;
  let comma = -1;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "{") db++;
    else if (c === "}") db--;
    else if (c === "(") dp++;
    else if (c === ")") {
      dp--;
      if (dp === 0) {
        if (comma === -1) return null;
        return {
          first: s.slice(i + 1, comma),
          second: s.slice(comma + 1, j),
          next: j + 1,
        };
      }
    } else if (c === "," && dp === 1 && db === 0 && comma === -1) {
      comma = j;
    }
  }
  return null;
}

/** Bỏ một lớp ngoặc { } ngoài cùng nếu nó bao trọn chuỗi. */
function stripOuterBraces(s: string): string {
  const t = s.trim();
  if (!t.startsWith("{")) return t;
  const r = readBraced(t, 0);
  if (r && r.next === t.length) return stripOuterBraces(r.content);
  return t;
}

function parseDomain(
  opts: string
): [number, number] | null {
  const m = /domain\s*=\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)/.exec(opts);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : null;
}

function parseAxisOptions(
  body: string
): { xmin?: number; xmax?: number; ymin?: number; ymax?: number; domain?: [number, number] } {
  const out: {
    xmin?: number;
    xmax?: number;
    ymin?: number;
    ymax?: number;
    domain?: [number, number];
  } = {};
  const m = /\\begin\{axis\}\s*\[/.exec(body);
  if (!m) return out;
  const r = readBracketed(body, m.index + m[0].length - 1);
  if (!r) return out;
  const opts = r.content;
  for (const key of ["xmin", "xmax", "ymin", "ymax"] as const) {
    const km = new RegExp(key + "\\s*=\\s*(-?[\\d.]+)").exec(opts);
    if (km) {
      const v = Number(km[1]);
      if (Number.isFinite(v)) out[key] = v;
    }
  }
  const d = parseDomain(opts);
  if (d) out.domain = d;
  return out;
}

interface RawPlot {
  expr: string;
  domain: [number, number] | null;
}

/** Tìm các lệnh vẽ đồ thị: \draw ... plot (\x, {expr}) và \addplot {expr}. */
function extractPlots(body: string): RawPlot[] {
  const out: RawPlot[] = [];
  const cmdRe = /\\(draw|addplot)\b/g;
  let m: RegExpExecArray | null;
  while ((m = cmdRe.exec(body)) !== null) {
    let i = skipWs(body, m.index + m[0].length);
    let opts = "";
    if (body[i] === "[") {
      const r = readBracketed(body, i);
      if (!r) continue;
      opts = r.content;
      i = skipWs(body, r.next);
    }
    if (m[1] === "addplot") {
      if (body[i] !== "{") continue;
      const r = readBraced(body, i);
      if (!r) continue;
      const domain =
        parseDomain(opts) ??
        parseAxisOptions(body).domain ??
        (() => {
          const ax = parseAxisOptions(body);
          return ax.xmin !== undefined && ax.xmax !== undefined
            ? ([ax.xmin, ax.xmax] as [number, number])
            : null;
        })();
      out.push({ expr: r.content, domain });
      continue;
    }
    // \draw ... plot ...
    if (body.slice(i, i + 4) !== "plot") continue;
    i = skipWs(body, i + 4);
    if (body[i] === "[") {
      const r = readBracketed(body, i);
      if (!r) continue;
      opts += " " + r.content;
      i = skipWs(body, r.next);
    }
    if (body[i] !== "(") continue;
    const pair = readParenPair(body, i);
    if (!pair) continue;
    const first = pair.first.trim();
    // Chỉ vẽ đồ thị hàm y = f(x): tọa độ đầu phải là \x (hoặc x).
    // Các plot tham số (sin, cos) hay điểm rời không thuộc dạng này.
    if (first !== "\\x" && first !== "x") continue;
    const domain =
      parseDomain(opts) ??
      parseAxisOptions(body).domain ??
      null;
    out.push({ expr: stripOuterBraces(pair.second), domain });
  }
  return out;
}

/** Thay \frac{A}{B} đầu tiên tìm được bằng ((A)/(B)). */
function replaceOneFrac(s: string): string | null {
  const idx = s.indexOf("\\frac");
  if (idx === -1) return s;
  let i = skipWs(s, idx + 5);
  const a = readBraced(s, i);
  if (!a) return null;
  i = skipWs(s, a.next);
  const b = readBraced(s, i);
  if (!b) return null;
  return s.slice(0, idx) + "((" + a.content + ")/(" + b.content + "))" + s.slice(b.next);
}

/** Thay \sqrt[n]{A} hoặc \sqrt{A} đầu tiên tìm được. */
function replaceOneSqrt(s: string): string | null {
  const idx = s.indexOf("\\sqrt");
  if (idx === -1) return s;
  let i = skipWs(s, idx + 5);
  let root: string | null = null;
  if (s[i] === "[") {
    const r = readBracketed(s, i);
    if (!r) return null;
    root = r.content;
    i = skipWs(s, r.next);
  }
  const a = readBraced(s, i);
  if (!a) return null;
  const repl = root
    ? "Math.pow((" + a.content + "),1/(" + root + "))"
    : "Math.sqrt((" + a.content + "))";
  return s.slice(0, idx) + repl + s.slice(a.next);
}

type Tok = { t: "num" | "id" | "op" | "lp" | "rp" | "comma"; v: string };

const ALLOWED_IDS = new Set([
  "x",
  "Math.sin",
  "Math.cos",
  "Math.tan",
  "Math.arcsin",
  "Math.arccos",
  "Math.arctan",
  "Math.log",
  "Math.log10",
  "Math.exp",
  "Math.sqrt",
  "Math.pow",
  "Math.abs",
  "Math.PI",
  "Math.E",
]);

const FN_IDS = new Set([
  "Math.sin",
  "Math.cos",
  "Math.tan",
  "Math.arcsin",
  "Math.arccos",
  "Math.arctan",
  "Math.log",
  "Math.log10",
  "Math.exp",
  "Math.sqrt",
  "Math.pow",
  "Math.abs",
]);

function tokenize(s: string): Tok[] | null {
  const toks: Tok[] = [];
  const re = /\s*(\d+\.?\d*|\.\d+|[A-Za-z_][A-Za-z0-9_.]*|\*\*|[+\-*/(),])/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m || m.index !== i) {
      // Khoảng trắng thừa ở cuối hoặc ký tự lạ -> thất bại.
      if (/^\s+$/.test(s.slice(i))) break;
      return null;
    }
    const v = m[1];
    if (/^\d/.test(v) || v.startsWith(".")) toks.push({ t: "num", v });
    else if (/^[A-Za-z_]/.test(v)) toks.push({ t: "id", v });
    else if (v === "(") toks.push({ t: "lp", v });
    else if (v === ")") toks.push({ t: "rp", v });
    else if (v === ",") toks.push({ t: "comma", v });
    else toks.push({ t: "op", v });
    i = re.lastIndex;
  }
  return toks;
}

/**
 * Chuyển biểu thức TikZ (vd \x^3 - 3*\x + 1, \frac{1}{x-1}, \sqrt{x+2})
 * thành biểu thức JavaScript an toàn, hoặc null nếu không chuyển được.
 * Chỉ cho phép số, x, toán tử và hàm Math.* trong danh sách cho phép.
 * (Export để test trực tiếp; TikzFigure chỉ dùng qua parseTikzPlot.)
 */
export function tikzExprToJs(raw: string): string | null {
  return convertExpr(raw);
}

function convertExpr(raw: string): string | null {
  let s = stripOuterBraces(raw.trim());
  // Hàm trần kiểu TikZ (pgf chấp nhận sqrt(x), abs(x) không cần gạch
  // chéo). Chuyển TRƯỚC vòng \frac/\sqrt — và chặn đứng trước bằng
  // (?<![\w.\\]) để không chạm vào Math.sqrt( đã tạo ra ở vòng sau
  // (lỗi cũ: Math.sqrt( bị biến thành Math.Math.sqrt().
  s = s.replace(/(?<![\w.\\])abs\s*\(/g, "Math.abs(");
  s = s.replace(/(?<![\w.\\])sqrt\s*\(/g, "Math.sqrt(");
  for (let iter = 0; iter < 12; iter++) {
    const fi = s.indexOf("\\frac");
    const si = s.indexOf("\\sqrt");
    if (fi === -1 && si === -1) break;
    let next: string | null;
    if (fi !== -1 && (si === -1 || fi < si)) next = replaceOneFrac(s);
    else next = replaceOneSqrt(s);
    if (next === null) return null;
    s = next;
  }
  if (s.includes("\\frac") || s.includes("\\sqrt")) return null;

  s = s.replace(/\\ln\b/g, "Math.log");
  s = s.replace(/\\log\b/g, "Math.log10");
  s = s.replace(/\\(arcsin|arccos|arctan|sin|cos|tan|exp)\b/g, "Math.$1");
  s = s.replace(/\\pi\b/g, "(Math.PI)");
  s = s.replace(/\\left\s*\(/g, "(").replace(/\\right\s*\)/g, ")");
  s = s.replace(/\\left\s*\|/g, "(").replace(/\\right\s*\|/g, ")");
  s = s.replace(/\\cdot/g, "*").replace(/\\div/g, "/");
  s = s.replace(/\\x\b/g, "x");
  s = s.replace(/\be\b/g, "(Math.E)");
  s = s.replace(/\^/g, "**");
  s = s.replace(/\{/g, "(").replace(/\}/g, ")");
  s = s.replace(/\\[,;!]/g, "");
  s = s.replace(/\\%/g, "%");
  // Lệnh lạ còn sót (vd \unknowncmd) -> không chuyển được.
  if (/\\[a-zA-Z]/.test(s)) return null;

  const toks = tokenize(s);
  if (!toks || toks.length === 0) return null;
  for (const tk of toks) {
    if (tk.t === "id" && !ALLOWED_IDS.has(tk.v)) return null;
  }
  // Chèn nhân ẩn: 2x -> 2*x, (x+1)(x-1) -> (x+1)*(x-1), 3\sin(x) -> 3*Math.sin(x).
  // Không chèn sau tên hàm (Math.sin( không thành Math.sin*( ).
  const parts: string[] = [];
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k];
    if (k > 0) {
      const prev = toks[k - 1];
      const needStar =
        (prev.t === "num" || prev.t === "rp" || prev.t === "id") &&
        (tk.t === "num" || tk.t === "id" || tk.t === "lp") &&
        !(prev.t === "id" && FN_IDS.has(prev.v) && tk.t === "lp");
      if (needStar) parts.push("*");
    }
    parts.push(tk.v);
  }
  return parts.join("");
}

function makeFn(js: string): ((x: number) => number) | null {
  try {
    const f = new Function("x", '"use strict"; return (' + js + ");") as (
      x: number
    ) => number;
    for (const t of [0, 0.5, 1, -1, 2]) {
      const v = f(t);
      if (typeof v !== "number") return null;
    }
    return f;
  } catch {
    return null;
  }
}

export interface TikzPlotPoint {
  x: number;
  y: number;
  label?: string;
  pos?: "above" | "below" | "left" | "right";
}

export interface TikzPlotSpec {
  plots: { fn: (x: number) => number; domain: [number, number] }[];
  view: { xmin: number; xmax: number; ymin: number; ymax: number };
  points: TikzPlotPoint[];
}

function cleanLabel(raw: string): string {
  let s = raw.replace(/\$/g, "").trim();
  s = s.replace(/\\left\s*\(/g, "(").replace(/\\right\s*\)/g, ")");
  s = s.replace(/\\text\{([^}]*)\}/g, "$1");
  s = s.replace(/\\[a-zA-Z]+/g, "");
  return s.trim();
}

function posFromOpts(opts: string | undefined): TikzPlotPoint["pos"] {
  if (!opts) return undefined;
  if (/\babove\b/.test(opts)) return "above";
  if (/\bbelow\b/.test(opts)) return "below";
  if (/\bleft\b/.test(opts)) return "left";
  if (/\bright\b/.test(opts)) return "right";
  return undefined;
}

/** Lấy các điểm đánh dấu: \fill (x,y) circle ... node[..]{label}, \node at (x,y){label}. */
function extractPoints(body: string): TikzPlotPoint[] {
  const out: TikzPlotPoint[] = [];
  const seen = new Set<string>();
  const num = "(-?[\\d.]+)";
  const coord = "\\(\\s*" + num + "\\s*[,;]\\s*" + num + "\\s*\\)";
  const push = (x: number, y: number, label?: string, pos?: TikzPlotPoint["pos"]) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const key = x + "," + y + "," + (label ?? "");
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, y, label, pos });
  };
  let m: RegExpExecArray | null;
  // Phần "node[..]{nhãn}" sau lệnh vẽ: tùy chọn [..] có thể vắng.
  const NODE_PART = "node\\s*(?:\\[([^\\]]*)\\])?\\s*\\{([^}]*)\\}";
  // Lưu ý: nhóm node(...) là TÙY CHỌN nên không được đặt sau một
  // lượng từ * (lazy hay tham lam đều khiến regex bỏ qua luôn phần
  // nhãn). Dùng lựa chọn: thử khớp có-nhãn trước, không có thì thôi.
  const fillRe = new RegExp(
    "\\\\fill(?:draw)?\\s*(?:\\[[^\\]]*\\])?\\s*" +
      coord +
      "\\s*circle(?:[^;]*?" +
      NODE_PART +
      "|[^;]*)",
    "g"
  );
  while ((m = fillRe.exec(body)) !== null) {
    push(Number(m[1]), Number(m[2]), m[4] ? cleanLabel(m[4]) : undefined, posFromOpts(m[3]));
  }
  const nodeRe = new RegExp(
    "\\\\node\\s*(?:\\[([^\\]]*)\\])?\\s*at\\s*" + coord + "\\s*\\{([^}]*)\\}",
    "g"
  );
  while ((m = nodeRe.exec(body)) !== null) {
    push(Number(m[2]), Number(m[3]), m[4] ? cleanLabel(m[4]) : undefined, posFromOpts(m[1]));
  }
  const drawNodeRe = new RegExp(
    "\\\\draw\\s*(?:\\[[^\\]]*\\])?\\s*" + coord + "\\s*" + NODE_PART,
    "g"
  );
  while ((m = drawNodeRe.exec(body)) !== null) {
    push(Number(m[1]), Number(m[2]), m[4] ? cleanLabel(m[4]) : undefined, posFromOpts(m[3]));
  }
  return out;
}

/**
 * Phân tích mã TikZ thành đặc tả đồ thị hàm số, hoặc null nếu mã không
 * phải đồ thị hàm y = f(x) vẽ bằng plot/addplot (vd bảng biến thiên,
 * hình học, mã lỗi). Null nghĩa là tầng TikZJax/code-text sẽ xử lý.
 */
export function parseTikzPlot(code: string): TikzPlotSpec | null {
  const body = stripTikzWrapper(stripComments(code));
  const rawPlots = extractPlots(body);
  if (rawPlots.length === 0) return null;

  const plots: TikzPlotSpec["plots"] = [];
  for (const p of rawPlots) {
    const js = convertExpr(p.expr);
    if (js === null) return null;
    const fn = makeFn(js);
    if (!fn) return null;
    plots.push({ fn, domain: p.domain ?? [-5, 5] });
  }

  const ax = parseAxisOptions(body);
  let xmin = ax.xmin;
  let xmax = ax.xmax;
  let ymin = ax.ymin;
  let ymax = ax.ymax;

  if (xmin === undefined || xmax === undefined) {
    const mx = /\\draw\[[^\]]*(?:->|<->|<-)[^\]]*\]\s*\(\s*(-?[\d.]+)\s*,\s*0\s*\)\s*--\s*\(\s*(-?[\d.]+)\s*,\s*0\s*\)/.exec(body);
    if (mx) {
      xmin = xmin ?? Number(mx[1]);
      xmax = xmax ?? Number(mx[2]);
    }
  }
  if (ymin === undefined || ymax === undefined) {
    const my = /\\draw\[[^\]]*(?:->|<->|<-)[^\]]*\]\s*\(\s*0\s*,\s*(-?[\d.]+)\s*\)\s*--\s*\(\s*0\s*,\s*(-?[\d.]+)\s*\)/.exec(body);
    if (my) {
      ymin = ymin ?? Number(my[1]);
      ymax = ymax ?? Number(my[2]);
    }
  }
  if (xmin === undefined || xmax === undefined) {
    xmin = Math.min(...plots.map((p) => p.domain[0]));
    xmax = Math.max(...plots.map((p) => p.domain[1]));
  }
  if (!(xmax > xmin)) return null;

  if (ymin === undefined || ymax === undefined) {
    const ys: number[] = [];
    for (const p of plots) {
      for (let k = 0; k <= 200; k++) {
        const x = p.domain[0] + ((p.domain[1] - p.domain[0]) * k) / 200;
        const y = p.fn(x);
        if (Number.isFinite(y)) ys.push(y);
      }
    }
    if (ys.length === 0) return null;
    ys.sort((a, b) => a - b);
    const lo = ys[Math.floor(ys.length * 0.02)];
    const hi = ys[Math.max(0, Math.ceil(ys.length * 0.98) - 1)];
    const pad = (hi - lo) * 0.15 || 1;
    if (ymin === undefined) ymin = lo - pad;
    if (ymax === undefined) ymax = hi + pad;
  }
  if (!(ymax > ymin)) return null;

  return {
    plots,
    view: { xmin, xmax, ymin, ymax },
    points: extractPoints(body),
  };
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function niceStep(range: number): number {
  const raw = range / 10;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow;
}

function fmtNum(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
}

/**
 * Vẽ đồ thị hàm số từ mã TikZ thành chuỗi SVG, hoặc null nếu mã không
 * phải đồ thị hàm số vẽ được (khi đó caller dùng TikZJax hoặc hiện mã).
 */
export function tikzPlotToSvg(code: string): string | null {
  const spec = parseTikzPlot(code);
  if (!spec) return null;
  const { view } = spec;
  const W = 600;
  const H = 380;
  const ML = 48;
  const MR = 18;
  const MT = 18;
  const MB = 38;
  const pw = W - ML - MR;
  const ph = H - MT - MB;
  const X = (x: number) => ML + ((x - view.xmin) / (view.xmax - view.xmin)) * pw;
  const Y = (y: number) => MT + ((view.ymax - y) / (view.ymax - view.ymin)) * ph;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="600" height="380" role="img" aria-label="Đồ thị hàm số">`
  );
  parts.push(`<defs><clipPath id="plotclip"><rect x="${ML}" y="${MT}" width="${pw}" height="${ph}"/></clipPath>`);
  parts.push(`<marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#374151"/></marker></defs>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);

  // Lưới + vạch chia độ.
  const stepX = niceStep(view.xmax - view.xmin);
  const stepY = niceStep(view.ymax - view.ymin);
  for (let gx = Math.ceil(view.xmin / stepX) * stepX; gx <= view.xmax + 1e-9; gx += stepX) {
    const px = X(gx);
    parts.push(`<line x1="${px.toFixed(1)}" y1="${MT}" x2="${px.toFixed(1)}" y2="${MT + ph}" stroke="#e5e7eb" stroke-width="1"/>`);
    parts.push(`<text x="${px.toFixed(1)}" y="${MT + ph + 18}" font-size="11" fill="#6b7280" text-anchor="middle">${fmtNum(gx)}</text>`);
  }
  for (let gy = Math.ceil(view.ymin / stepY) * stepY; gy <= view.ymax + 1e-9; gy += stepY) {
    const py = Y(gy);
    parts.push(`<line x1="${ML}" y1="${py.toFixed(1)}" x2="${ML + pw}" y2="${py.toFixed(1)}" stroke="#e5e7eb" stroke-width="1"/>`);
    if (Math.abs(gy) > 1e-9) {
      parts.push(`<text x="${ML - 6}" y="${(py + 4).toFixed(1)}" font-size="11" fill="#6b7280" text-anchor="end">${fmtNum(gy)}</text>`);
    }
  }

  // Trục tọa độ (chỉ vẽ phần trong khung hình).
  const y0 = Math.min(Math.max(Y(0), MT), MT + ph);
  const x0 = Math.min(Math.max(X(0), ML), ML + pw);
  parts.push(`<line x1="${ML}" y1="${y0.toFixed(1)}" x2="${ML + pw}" y2="${y0.toFixed(1)}" stroke="#374151" stroke-width="1.5" marker-end="url(#arr)"/>`);
  parts.push(`<line x1="${x0.toFixed(1)}" y1="${MT + ph}" x2="${x0.toFixed(1)}" y2="${MT}" stroke="#374151" stroke-width="1.5" marker-end="url(#arr)"/>`);
  parts.push(`<text x="${ML + pw - 2}" y="${(y0 - 6).toFixed(1)}" font-size="14" font-style="italic" fill="#374151" text-anchor="end">x</text>`);
  parts.push(`<text x="${(x0 + 8).toFixed(1)}" y="${MT + 12}" font-size="14" font-style="italic" fill="#374151">y</text>`);

  // Đường cong: lấy mẫu dày; ngắt đường khi gặp điểm gián đoạn
  // (không hữu hạn hoặc nhảy vọt — tiệm cận đứng của hàm phân thức).
  const colors = ["#2563eb", "#dc2626", "#059669", "#d97706"];
  spec.plots.forEach((p, pi) => {
    const color = colors[pi % colors.length];
    let d = "";
    let pen = false;
    let prevPy = 0;
    const N = 260;
    for (let k = 0; k <= N; k++) {
      const x = p.domain[0] + ((p.domain[1] - p.domain[0]) * k) / N;
      const y = p.fn(x);
      if (!Number.isFinite(y)) {
        pen = false;
        continue;
      }
      const px = X(x);
      const py = Y(y);
      if (pen && Math.abs(py - prevPy) > 0.45 * ph) {
        pen = false;
      }
      if (!pen) {
        d += `M${px.toFixed(1)},${py.toFixed(1)}`;
        pen = true;
      } else {
        d += ` L${px.toFixed(1)},${py.toFixed(1)}`;
      }
      prevPy = py;
    }
    if (d) {
      parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" clip-path="url(#plotclip)"/>`);
    }
  });

  // Điểm đánh dấu + nhãn.
  for (const pt of spec.points) {
    if (
      pt.x < view.xmin - 0.02 * (view.xmax - view.xmin) ||
      pt.x > view.xmax + 0.02 * (view.xmax - view.xmin) ||
      pt.y < view.ymin - 0.02 * (view.ymax - view.ymin) ||
      pt.y > view.ymax + 0.02 * (view.ymax - view.ymin)
    ) {
      continue;
    }
    const px = X(pt.x);
    const py = Y(pt.y);
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="#dc2626" stroke="#ffffff" stroke-width="1.5"/>`);
    if (pt.label) {
      const label = escapeXml(pt.label);
      let lx = px;
      let ly = py;
      let anchor = "middle";
      if (pt.pos === "above") ly = py - 10;
      else if (pt.pos === "below") ly = py + 20;
      else if (pt.pos === "left") {
        lx = px - 9;
        anchor = "end";
        ly = py + 4;
      } else if (pt.pos === "right") {
        lx = px + 9;
        anchor = "start";
        ly = py + 4;
      } else {
        ly = py - 10;
      }
      parts.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="13" fill="#1f2937" text-anchor="${anchor}">${label}</text>`);
    }
  }

  parts.push("</svg>");
  return parts.join("");
}

/**
 * Tạo tài liệu HTML cho iframe render TikZ bằng TikZJax (TeX thật chạy
 * bằng WebAssembly trong trình duyệt). Trả về null nếu mã chứa chuỗi
 * `</script` (không nhúng an toàn được) — khi đó caller hiện mã text.
 *
 * TikZJax chỉ xử lý các thẻ <script type="text/tikz"> có mặt lúc trang
 * tải (window.onload, không có MutationObserver), nên mỗi hình dùng một
 * iframe riêng với tài liệu tĩnh của nó. Iframe tự báo chiều cao thật
 * của SVG về component cha bằng postMessage, quá 25 giây không xong
 * thì báo failed để cha hiện mã TikZ dạng text.
 */
export function buildTikzJaxSrcDoc(code: string, figureId: string): string | null {
  if (/<\/script/i.test(code)) return null;
  const safeId = figureId.replace(/[^a-zA-Z0-9]/g, "");
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<link rel="stylesheet" type="text/css" href="https://tikzjax.com/v1/fonts.css">` +
    `<style>body{margin:0;padding:8px;font-family:sans-serif}svg{max-width:100%;height:auto;display:block;margin:0 auto}.loading{color:#6b7280;font-size:14px;text-align:center;padding:24px 0}</style>` +
    `</head><body>` +
    `<div id="loading" class="loading">Đang vẽ hình…</div>` +
    `<script type="text/tikz">\n${code}\n</script>` +
    `<script src="https://tikzjax.com/v1/tikzjax.js"></script>` +
    `<script>(function(){var id="${safeId}";var start=Date.now();` +
    `function done(){var svg=document.querySelector('svg');if(!svg)return false;` +
    `var l=document.getElementById('loading');if(l)l.remove();` +
    `var h=Math.ceil(svg.getBoundingClientRect().height)+16;` +
    `parent.postMessage({type:'tikzjax',id:id,status:'done',height:h},'*');return true;}` +
    `var t=setInterval(function(){if(done()){clearInterval(t);return;}` +
    `if(Date.now()-start>25000){clearInterval(t);parent.postMessage({type:'tikzjax',id:id,status:'failed'},'*');}},500);})();</script>` +
    `</body></html>`;
}
