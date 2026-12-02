// Tạo các mã đề (A/B/C/D...) từ một đề gốc bằng cách xáo trộn.
//
// Quy tắc xáo (theo cấu trúc Bộ GD&ĐT, 4 phần):
// - Xáo thứ tự câu hỏi trong từng phần (I, II, III, IV).
// - Trắc nghiệm: hoán vị 4 đáp án và cập nhật `answer` để đáp án đúng đi
//   theo ĐÚNG NỘI DUNG đáp án sau hoán vị (không phải giữ nguyên chỉ số).
// - Đúng/Sai: chỉ xáo thứ tự câu, KHÔNG đảo thứ tự 4 ý trong câu.
// - Trả lời ngắn / Tự luận: chỉ xáo thứ tự câu.
// - Mỗi mã dùng một seed ngẫu nhiên khác nhau nên các mã xáo khác nhau.
// - Không sửa đề gốc: làm việc trên bản deep-copy. Id câu giữ nguyên để
//   đáp án vẫn đối chiếu được với đề gốc.

import type { ExamParts } from "./exam-types";

/** PRNG mulberry32: seed số -> hàm random() trả về [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Xáo Fisher–Yates: trả về mảng mới, không sửa mảng gốc. */
function shuffle<T>(arr: readonly T[], rand: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Hoán vị của [0..n-1] theo rand. */
function permutation(n: number, rand: () => number): number[] {
  return shuffle(
    Array.from({ length: n }, (_, i) => i),
    rand
  );
}

/**
 * Xáo một bản sao của `parts` theo seed cho trước.
 * Trắc nghiệm: đáp án đúng đi theo nội dung — nếu đáp án gốc là
 * options[oldAnswer] thì sau hoán vị nó nằm ở vị trí mới
 * perm.indexOf(oldAnswer) vì optionsMoi[i] = optionsCu[perm[i]].
 */
function shuffleParts(parts: ExamParts, seed: number): ExamParts {
  // Deep-copy để không sửa đề gốc (parts là JSON thuần).
  const out: ExamParts = JSON.parse(JSON.stringify(parts));
  const rand = mulberry32(seed);

  out.mcq = shuffle(out.mcq, rand);
  out.tf = shuffle(out.tf, rand);
  out.short = shuffle(out.short, rand);
  out.essay = shuffle(out.essay, rand);

  for (const q of out.mcq) {
    if (!Array.isArray(q.options)) continue;
    const perm = permutation(q.options.length, rand);
    const oldOptions = [...q.options];
    const oldAnswer = q.answer;
    q.options = perm.map((idx) => oldOptions[idx]) as [
      string,
      string,
      string,
      string,
    ];
    // Đáp án đúng đi theo nội dung: vị trí mới = nơi perm trỏ về oldAnswer.
    q.answer =
      typeof oldAnswer === "number" &&
      oldAnswer >= 0 &&
      oldAnswer < oldOptions.length
        ? perm.indexOf(oldAnswer)
        : oldAnswer;
  }

  return out;
}

export interface ExamVariant {
  code: string;
  parts: ExamParts;
}

/**
 * Tạo các mã đề từ đề gốc.
 * Mặc định codes ["A", "B", "C", "D"]. Mỗi mã có seed ngẫu nhiên riêng
 * (crypto-grade) nên thứ tự câu/đáp án khác nhau giữa các mã.
 */
export function makeVariants(
  parts: ExamParts,
  codes: string[] = ["A", "B", "C", "D"]
): ExamVariant[] {
  const seen = new Set<string>();
  const cleanCodes = codes
    .map((c) => String(c ?? "").trim().toUpperCase())
    .filter((c) => c && !seen.has(c) && (seen.add(c), true));
  const finalCodes = cleanCodes.length > 0 ? cleanCodes : ["A", "B", "C", "D"];
  return finalCodes.map((code) => {
    // Seed ngẫu nhiên khác nhau mỗi mã (dùng crypto khi có, fallback Math.random).
    let seed: number;
    try {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      seed = buf[0];
    } catch {
      seed = Math.floor(Math.random() * 0x7fffffff);
    }
    return { code, parts: shuffleParts(parts, seed) };
  });
}
