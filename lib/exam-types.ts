// Cấu trúc đề thi: 4 phần cố định theo cấu trúc Bộ GD&ĐT, lưu trong cột parts JSONB.
// KHÔNG thay đổi hình dạng các type này khi chưa thống nhất với cả nhóm:
// các route sinh đề, xuất Word và trang lịch sử đều dùng chung.

export interface McqQuestion {
  id: string;
  question: string;
  /** Đúng 4 đáp án, đáp án đúng là options[answer]. */
  options: [string, string, string, string];
  answer: number;
  /** Điểm khi trả lời đúng. Mặc định 0.25. */
  points: number;
}

export interface TfStatement {
  text: string;
  answer: boolean;
}

export interface TfQuestion {
  id: string;
  question: string;
  /** Đúng 4 ý. Mỗi ý đúng được 0.25đ (pointsPerStatement). */
  statements: TfStatement[];
  pointsPerStatement: number;
}

export interface ShortQuestion {
  id: string;
  question: string;
  /** Đáp số đúng (dạng số hoặc chuỗi sau chuẩn hoá). */
  answer: string;
  points: number;
}

export interface EssayQuestion {
  id: string;
  question: string;
  /** Hướng dẫn chấm / rubric cho AI và giáo viên. */
  rubric?: string;
  /** Điểm tối đa của câu. Mặc định 1. */
  points: number;
}

export interface ExamParts {
  mcq: McqQuestion[];
  tf: TfQuestion[];
  short: ShortQuestion[];
  essay: EssayQuestion[];
}

export function emptyParts(): ExamParts {
  return { mcq: [], tf: [], short: [], essay: [] };
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** Điểm tối đa thô (chưa quy về thang 10) của toàn bộ đề. */
export function rawTotalPoints(parts: ExamParts): number {
  let total = 0;
  for (const q of parts.mcq) total += q.points || 0;
  for (const q of parts.tf)
    total += (q.pointsPerStatement || 0.25) * q.statements.length;
  for (const q of parts.short) total += q.points || 0;
  for (const q of parts.essay) total += q.points || 0;
  return total;
}

export const SUBJECTS = [
  "Toán",
  "Lý",
  "Hóa",
  "Sinh",
  "KHTN",
  "Tin",
  "Văn",
  "Anh",
  "Sử",
  "Địa",
  "GDCD",
  "KHXH",
] as const;

export const GRADES = ["6", "7", "8", "9", "10", "11", "12"] as const;

export const PART_TITLES = [
  "Phần I — Trắc nghiệm nhiều lựa chọn",
  "Phần II — Đúng/Sai",
  "Phần III — Trả lời ngắn",
  "Phần IV — Tự luận",
] as const;

/** Cấu hình một lần sinh đề tương tự, lưu trong cột exams.config JSONB. */
export interface GenConfig {
  subject: string;
  grade: string;
  topic: string;
  mode: "full" | "single";
  structure: "same" | "matrix";
  matrix?: { mcq: number; tf: number; short: number; essay: number };
  difficulty: "same" | "easier" | "harder" | "advanced";
  similarity: "numbers" | "same-type" | "new";
  tikz: "auto" | "force" | "none";
  count: number;
  durationMinutes: number;
  schoolHeader: string;
  examTitle: string;
  extraRequirements: string;
  includeSolutions: boolean;
  questionType?: "auto" | "mcq" | "tf" | "short" | "essay";
  singleCount?: number;
}

/** Ma trận mặc định khi structure = "matrix" (đề 4 phần chuẩn). */
export const DEFAULT_MATRIX = { mcq: 12, tf: 4, short: 6, essay: 0 };

/**
 * Ma trận riêng cho môn Tiếng Anh (ghi chú — không type chặt):
 * Phonetics 4, Use of English 18, Reading 10, Writing 8.
 */
export const ENGLISH_MATRIX = {
  phonetics: 4,
  useOfEnglish: 18,
  reading: 10,
  writing: 8,
};

/** Các model Gemini được phép chọn (mỗi giáo viên chọn trong Cài đặt). */
export const GEMINI_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash",
] as const;

/** Số lượt sinh đề miễn phí cho mỗi giáo viên (chưa có Pro).
 *  Đồng bộ với FREE_TRIAL_LIMIT trong lib/trials.ts — đó là nguồn chính
 *  cho logic server; hằng này chỉ để client component (AccountsClient)
 *  hiển thị, không dùng để chặn lượt (việc chặn do route generate làm). */
export const FREE_GENERATIONS = 5;

/** Tài khoản còn Pro không (proExpiresAt trong tương lai).
 *  Bản client-safe của isPro() trong lib/trials.ts (bản đó import drizzle,
 *  không dùng được trong client component). */
export function isProActive(
  proExpiresAt: Date | string | null | undefined
): boolean {
  if (!proExpiresAt) return false;
  const d =
    proExpiresAt instanceof Date ? proExpiresAt : new Date(proExpiresAt);
  return !Number.isNaN(d.getTime()) && d.getTime() > Date.now();
}

/** Số lượt miễn phí còn lại của giáo viên (Pro → null = không giới hạn). */
export function remainingFreeGenerations(
  generationsUsed: number,
  proExpiresAt: Date | string | null | undefined
): number | null {
  if (isProActive(proExpiresAt)) return null;
  return Math.max(0, FREE_GENERATIONS - generationsUsed);
}

/**
 * Làm sạch nhãn trùng lặp do AI tự chèn vào nội dung (giao diện và file
 * Word đều tự thêm nhãn "Câu N." / "A." / "a)" nên nội dung không được
 * chứa sẵn các nhãn đó — lỗi thực tế: đáp án hiện "A. B. x = 3").
 * Chỉ bỏ nhãn ở đầu chuỗi khi đúng mẫu nhãn ngắn; không đụng nội dung
 * thật (vd đáp án bắt đầu bằng "A là điểm..." không bị cắt vì sau chữ A
 * không có dấu ./)/:).
 */
export function stripOptionLabel(text: string): string {
  if (typeof text !== "string") return text;
  let out = text;
  // "A. ", "B) ", "C: ", "D - " ở đầu (chữ hoa/thường A–D). Lặp tối đa
  // 3 lần để gỡ cả nhãn chồng nhãn ("A. B. x = 3" trong đề đã lưu).
  for (let i = 0; i < 3; i++) {
    const m = /^\s*[A-Da-d]\s*[.):\-]\s+/.exec(out);
    if (!m) break;
    const rest = out.slice(m[0].length);
    // Chỉ cắt khi phần còn lại vẫn có nội dung.
    if (!rest.trim()) break;
    out = rest;
  }
  return out;
}

/** Bỏ tiền tố "Câu 9." / "Câu 9:" / "Question 9." ở đầu câu hỏi. */
export function stripQuestionPrefix(text: string): string {
  if (typeof text !== "string") return text;
  const m = /^\s*(?:Câu|Cau|Question)\s+\d+\s*[.:)]\s*/i.exec(text);
  if (!m) return text;
  const rest = text.slice(m[0].length);
  return rest.trim() ? rest : text;
}

/** Bỏ nhãn ý "a) " / "b. " ở đầu ý Đúng/Sai (giao diện tự thêm a) b) c) d)). */
export function stripStatementLabel(text: string): string {
  if (typeof text !== "string") return text;
  const m = /^\s*[a-dA-D]\s*[.)]\s+/.exec(text);
  if (!m) return text;
  const rest = text.slice(m[0].length);
  return rest.trim() ? rest : text;
}
