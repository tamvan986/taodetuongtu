// Đọc file đề gốc và bóc/validate JSON đề thi do AI trả về.
// - extractTextFromFile: .docx qua lib/docx-math.ts (giữ công thức
//   MathType/OMML dạng LaTeX, dự phòng mammoth), .pdf qua pdf-parse,
//   .txt/.md/.csv đọc text, ảnh (png/jpg/webp/bmp) trả base64 để gọi vision.
//   Text cắt ở 150.000 ký tự (trả thêm flag truncated).
// - parseExamJson: bóc JSON từ text AI trả, validate tối thiểu rồi chuẩn hoá id.
// pdf-parse không kèm type (xem lib/pdf-parse.d.ts), và file index.js của
// nó chạy code test khi được load làm module chính (lỗi trong Next.js),
// nên import thẳng core lib "pdf-parse/lib/pdf-parse.js" thay vì "pdf-parse".
// mammoth và pdf-parse KHÔNG import ở đầu file: chúng chỉ được tải khi thật
// sự cần đọc .docx/.pdf (dynamic import), để các route khác import lib này
// (sinh đề, tinh chỉnh...) khởi động nhanh hơn trên Vercel gói miễn phí.

import {
  newId,
  stripOptionLabel,
  stripQuestionPrefix,
  stripStatementLabel,
  type EssayQuestion,
  type McqQuestion,
  type ShortQuestion,
  type TfQuestion,
} from "./exam-types";

/** Số ký tự tối đa giữ lại khi trích text từ file. */
export const MAX_TEXT_CHARS = 150_000;

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "bmp"]);
const TEXT_EXTS = new Set(["txt", "csv", "md"]);

/** Đầu vào tối thiểu để đọc file (File của trình duyệt thỏa mãn dạng này). */
export interface FileInput {
  name: string;
  type: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

export type ExtractedFile =
  | { isImage: false; text: string; truncated: boolean }
  | {
      isImage: true;
      mimeType: string;
      base64: string;
      truncated: false;
    };

export function getFileExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

/**
 * Đọc file thành text (PDF/DOCX/TXT/CSV/MD) hoặc base64 (ảnh).
 * Loại file khác ném Error với thông báo rõ ràng.
 * Không lưu file lên server — chỉ đọc nội dung từ bộ nhớ.
 */
export async function extractTextFromFile(
  file: FileInput
): Promise<ExtractedFile> {
  const ext = getFileExt(file.name);
  const buffer = Buffer.from(await file.arrayBuffer());

  if (IMAGE_EXTS.has(ext)) {
    const mimeType =
      file.type || `image/${ext === "jpg" ? "jpeg" : ext}`;
    return {
      isImage: true,
      mimeType,
      base64: buffer.toString("base64"),
      truncated: false,
    };
  }

  let text: string;
  if (ext === "pdf") {
    // Chỉ tải pdf-parse khi thật sự đọc PDF.
    const { default: pdfParse } = await import("pdf-parse/lib/pdf-parse.js");
    const data = (await pdfParse(buffer)) as { text?: string };
    text = (data.text ?? "").trim();
  } else if (ext === "docx") {
    // Đọc Word kèm công thức: MathType (OLE/ảnh WMF) và OMML chuyển
    // thành LaTeX $...$ (lib/docx-math.ts) — mammoth bỏ mất công thức
    // MathType nên chỉ dùng làm dự phòng khi bộ đọc mới lỗi/rỗng,
    // để việc tải file không bao giờ bị chặn.
    text = "";
    try {
      const { extractDocxWithMath } = await import("./docx-math");
      text = (await extractDocxWithMath(buffer)).text.trim();
    } catch {
      text = "";
    }
    if (!text) {
      const { default: mammoth } = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      text = result.value.trim();
    }
  } else if (TEXT_EXTS.has(ext)) {
    text = buffer.toString("utf8");
  } else {
    throw new Error(
      `Định dạng file .${ext || "?"} chưa được hỗ trợ. Hỗ trợ: PDF, DOCX, TXT, CSV, MD và ảnh (JPG, PNG, WebP, BMP).`
    );
  }

  const truncated = text.length > MAX_TEXT_CHARS;
  return {
    isImage: false,
    text: truncated ? text.slice(0, MAX_TEXT_CHARS) : text,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// Bóc + validate JSON đề thi do AI trả về.
// Mọi JSON Gemini trả về đều phải qua parseExamJson trước khi lưu/trả về:
// - Bóc khối ```json ... ``` hoặc đoạn { ... } trong text.
// - Validate tối thiểu: MCQ đúng 4 options, answer 0..3; Đúng/Sai đúng 4 ý;
//   trả lời ngắn có đáp số; câu hỏi không rỗng.
// - Câu không đạt thì bỏ (không bịa thêm); nếu không còn câu hợp lệ nào thì ném lỗi.
// - Chuẩn hoá id bằng newId() khi thiếu; giữ nguyên trường "solution" nếu AI trả.
// ---------------------------------------------------------------------------

/** Một câu hỏi kèm hướng dẫn giải tùy chọn (không đổi type gốc ExamParts). */
export type WithSolution<T> = T & { solution?: string };

export interface ParsedExam {
  title?: string;
  parts: {
    mcq: WithSolution<McqQuestion>[];
    tf: WithSolution<TfQuestion>[];
    short: WithSolution<ShortQuestion>[];
    essay: WithSolution<EssayQuestion>[];
  };
}

/** Bóc chuỗi JSON từ text (chịu được ```json ... ``` và chữ thừa xung quanh).
 *  Không dùng regex hàng rào non-greedy: JSON chứa khối ```tikz trong
 *  chuỗi câu hỏi sẽ bị cắt cụt ở hàng rào đầu tiên. Thay vào đó lấy từ
 *  dấu { đầu tiên tới dấu } cuối cùng (hàng rào bao ngoài nằm ngoài
 *  khoảng đó nên tự bị loại). */
export function extractJsonText(text: string): string {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) return text.slice(first, last + 1);
  return text.trim();
}

function asString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v == null) return "";
  return String(v);
}

function asPositiveNumber(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function asBool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["đúng", "dung", "true", "1", "d", "đ"].includes(s)) return true;
    if (["sai", "false", "0", "s"].includes(s)) return false;
  }
  if (typeof v === "number") return v !== 0;
  return false;
}

function asSolution(q: Record<string, unknown>): { solution?: string } {
  const s = asString(q.solution).trim();
  return s ? { solution: s } : {};
}

/** "answer" trắc nghiệm có thể là số 0–3 hoặc chữ "A"–"D". */
function asMcqAnswer(v: unknown): number | null {
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3) {
    return v;
  }
  if (typeof v === "string") {
    const s = v.trim().toUpperCase();
    const idx = ["A", "B", "C", "D"].indexOf(s);
    if (idx >= 0) return idx;
    const n = Number(s);
    if (Number.isInteger(n) && n >= 0 && n <= 3) return n;
  }
  return null;
}

function parseMcq(raw: unknown): WithSolution<McqQuestion> | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  const question = stripQuestionPrefix(asString(q.question).trim());
  if (!question) return null;
  const optsRaw = Array.isArray(q.options)
    ? q.options.map((o) => stripOptionLabel(asString(o).trim()))
    : [];
  if (optsRaw.length < 4 || optsRaw.slice(0, 4).some((o) => !o)) return null;
  const options: [string, string, string, string] = [
    optsRaw[0],
    optsRaw[1],
    optsRaw[2],
    optsRaw[3],
  ];
  const answer = asMcqAnswer(q.answer);
  if (answer === null) return null;
  return {
    id: asString(q.id).trim() || newId(),
    question,
    options,
    answer,
    points: asPositiveNumber(q.points, 0.25),
    ...asSolution(q),
  };
}

function parseTf(raw: unknown): WithSolution<TfQuestion> | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  const question = stripQuestionPrefix(asString(q.question).trim());
  if (!question) return null;
  const stmtsRaw = Array.isArray(q.statements) ? q.statements : [];
  if (stmtsRaw.length < 4) return null;
  const statements = stmtsRaw.slice(0, 4).map((s) => {
    if (!s || typeof s !== "object") return { text: "", answer: false };
    const st = s as Record<string, unknown>;
    return {
      text: stripStatementLabel(asString(st.text).trim()),
      answer: asBool(st.answer),
    };
  });
  if (statements.some((s) => !s.text)) return null;
  return {
    id: asString(q.id).trim() || newId(),
    question,
    statements,
    pointsPerStatement: asPositiveNumber(q.pointsPerStatement, 0.25),
    ...asSolution(q),
  };
}

function parseShort(raw: unknown): WithSolution<ShortQuestion> | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  const question = stripQuestionPrefix(asString(q.question).trim());
  const answer = asString(q.answer).trim();
  if (!question || !answer) return null;
  return {
    id: asString(q.id).trim() || newId(),
    question,
    answer,
    points: asPositiveNumber(q.points, 0.5),
    ...asSolution(q),
  };
}

function parseEssay(raw: unknown): WithSolution<EssayQuestion> | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;
  const question = stripQuestionPrefix(asString(q.question).trim());
  if (!question) return null;
  const rubric = asString(q.rubric).trim();
  return {
    id: asString(q.id).trim() || newId(),
    question,
    ...(rubric ? { rubric } : {}),
    points: asPositiveNumber(q.points, 1),
    ...asSolution(q),
  };
}


/**
 * Sửa JSON do AI trả về khi chứa LaTeX/TikZ chưa escape đúng — lỗi thực
 * tế trên live: đề gốc nhiều công thức nên Gemini viết "\frac", "\vec",
 * "\begin{tikzpicture}" với MỘT dấu gạch chéo trong chuỗi JSON, hoặc
 * xuống dòng thật trong khối TikZ, khiến JSON.parse ném lỗi (hoặc tệ
 * hơn: "\frac" parse "thành công" thành ký tự form-feed + "rac").
 *
 * Quét chuỗi theo trạng thái trong/ngoài string và sửa:
 * - Trong string: ký tự điều khiển thô (xuống dòng thật...) -> escape.
 * - "\x" với x là chữ cái không phải escape JSON hợp lệ (\v, \i, \s...)
 *   -> đây là lệnh LaTeX, escape thành "\\x".
 * - "\b \f \n \r \t" + chữ thường ngay sau (\begin, \frac, \nu, \text,
 *   \rightarrow...) -> lệnh LaTeX, escape dấu gạch chéo. "\n" + chữ hoa/
 *   số/khoảng trắng/dấu ngoặc -> giữ nguyên là xuống dòng thật.
 * - "\u" không đủ 4 số hex (\cup, \underline) -> lệnh LaTeX, escape.
 * - "\(", "\[", "\{", "\$", "\%", "\,"... -> escape dấu gạch chéo.
 * - Ngoài string: bỏ dấu phẩy thừa trước ] hoặc }.
 * JSON vốn đã đúng (\\frac đã escape, \n xuống dòng) đi qua không đổi.
 * (Export để test trực tiếp.)
 */
export function repairJsonText(input: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (!inString) {
      if (ch === '"') {
        inString = true;
        out += ch;
      } else if (ch === ",") {
        // Bỏ dấu phẩy thừa: "," rồi tới "]" hoặc "}" (bỏ qua khoảng trắng).
        let j = i + 1;
        while (j < input.length && /\s/.test(input[j])) j++;
        if (input[j] === "]" || input[j] === "}") {
          continue;
        }
        out += ch;
      } else if (ch < " " && ch !== "\n" && ch !== "\r" && ch !== "\t") {
        out += " ";
      } else {
        out += ch;
      }
      continue;
    }
    // Đang trong string.
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (ch === "\n") { out += "\\n"; continue; }
    if (ch === "\r") { out += "\\r"; continue; }
    if (ch === "\t") { out += "\\t"; continue; }
    if (ch < " ") { out += " "; continue; }
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    // Dấu gạch chéo ngược trong string: quyết định theo ký tự sau.
    const next = input[i + 1] ?? "";
    if (next === '"' || next === "\\" || next === "/") {
      // Escape JSON hợp lệ (kể cả \\frac đã escape đúng) — giữ nguyên.
      out += ch + next;
      i++;
      continue;
    }
    if (next === "u") {
      const hex = input.slice(i + 2, i + 6);
      const after = input[i + 6] ?? "";
      if (/^[0-9a-fA-F]{4}$/.test(hex) && !/[a-zA-Z]/.test(after)) {
        out += input.slice(i, i + 6);
        i += 5;
      } else {
        // \cup, \underline... — lệnh LaTeX.
        out += "\\\\u";
        i++;
      }
      continue;
    }
    if ("bfnrt".includes(next)) {
      const after = input[i + 2] ?? "";
      if (/[a-z]/.test(after)) {
        // \begin, \frac, \nu, \node, \text, \times, \rightarrow...
        out += "\\\\" + next;
        i++;
      } else {
        // Xuống dòng/tab thật do AI chủ ý viết.
        out += ch + next;
        i++;
      }
      continue;
    }
    // Mọi trường hợp còn lại (\vec, \infty, \sqrt, \(, \[, \{, \$, \%,
    // dấu gạch chéo cuối string...) đều là LaTeX/chữ thường: escape nó.
    out += "\\\\";
    // Không tăng i: ký tự sau được xử lý bình thường ở vòng kế.
  }
  return out;
}

/**
 * Đóng JSON bị cắt cụt (AI hết token giữa chừng): đóng string đang mở
 * (bỏ escape dở dang ở cuối), bỏ dấu phẩy thừa cuối, rồi đóng các
 * ngoặc { [ còn mở theo thứ tự ngược. Câu hỏi bị cắt dở sẽ bị
 * parseExamJson loại ở bước validate, các câu hoàn chỉnh vẫn giữ được.
 */
export function closeTruncatedJson(input: string): string {
  const stack: string[] = [];
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (ch === "\\") i++; // bỏ qua ký tự được escape
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = input;
  if (inString) {
    // Bỏ escape dở dang ở cuối string trước khi đóng ngoặc kép.
    out = out.replace(/\\+$/, (m) =>
      m.length % 2 === 1 ? m.slice(0, -1) : m
    );
    out += '"';
  }
  out = out.replace(/,\s*$/, "");
  for (let i = stack.length - 1; i >= 0; i--) {
    out += stack[i] === "{" ? "}" : "]";
  }
  return out;
}

/**
 * Bóc JSON đề thi từ text AI trả về, validate tối thiểu và chuẩn hoá id.
 * Trả { title?, parts } (parts giữ nguyên hình dạng ExamParts, mỗi câu có
 * thêm trường solution? khi AI trả hướng dẫn giải).
 * Ném Error khi text không chứa JSON hợp lệ hoặc không còn câu hỏi hợp lệ nào.
 */
export function parseExamJson(text: string): ParsedExam {
  let parsed: unknown;
  const extracted = extractJsonText(text);
  try {
    // Luôn qua lớp sửa trước: JSON đúng đi qua không đổi, JSON chứa
    // LaTeX/TikZ chưa escape (\frac, xuống dòng thật trong khối TikZ)
    // được sửa thành JSON hợp lệ thay vì ném lỗi.
    parsed = JSON.parse(repairJsonText(extracted));
  } catch {
    try {
      // Lần cuối: JSON bị cắt cụt giữa chừng (hết token) — đóng ngoặc
      // còn thiếu, giữ các câu đã hoàn chỉnh.
      parsed = JSON.parse(closeTruncatedJson(repairJsonText(extracted)));
    } catch {
      throw new Error(
        "AI trả về không phải JSON hợp lệ. Thử tạo lại đề."
      );
    }
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("AI trả về không phải JSON hợp lệ. Thử tạo lại đề.");
  }
  const obj = parsed as Record<string, unknown>;
  // AI có thể trả {title, parts} hoặc trực tiếp {mcq, tf, short, essay}.
  const partsRaw =
    obj.parts && typeof obj.parts === "object"
      ? (obj.parts as Record<string, unknown>)
      : obj;

  const parts: ParsedExam["parts"] = { mcq: [], tf: [], short: [], essay: [] };
  if (Array.isArray(partsRaw.mcq)) {
    for (const item of partsRaw.mcq) {
      const q = parseMcq(item);
      if (q) parts.mcq.push(q);
    }
  }
  if (Array.isArray(partsRaw.tf)) {
    for (const item of partsRaw.tf) {
      const q = parseTf(item);
      if (q) parts.tf.push(q);
    }
  }
  if (Array.isArray(partsRaw.short)) {
    for (const item of partsRaw.short) {
      const q = parseShort(item);
      if (q) parts.short.push(q);
    }
  }
  if (Array.isArray(partsRaw.essay)) {
    for (const item of partsRaw.essay) {
      const q = parseEssay(item);
      if (q) parts.essay.push(q);
    }
  }

  const total =
    parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length;
  if (total === 0) {
    throw new Error(
      "AI trả về đề thi không có câu hỏi hợp lệ nào. Thử tạo lại đề."
    );
  }

  const title =
    typeof obj.title === "string" && obj.title.trim()
      ? obj.title.trim()
      : undefined;
  return { ...(title ? { title } : {}), parts };
}
