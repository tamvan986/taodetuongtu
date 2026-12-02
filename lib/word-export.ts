// Xuất đề thi ra file .docx (Word) bằng thư viện `docx`.
//
// CÔNG THỨC TOÁN — Equation thật của Word (OMML):
// Mọi đoạn $...$ / $$...$$ trong câu hỏi, đáp án, ý đúng/sai, lời giải
// được chuyển thành công thức Equation thật (<m:oMath>) bằng
// `latexToMath` của docx 9.x (xem lib/latex-to-omml.ts): phân số, căn,
// lũy thừa, tích phân, tổng, giới hạn, sin/cos/log, ma trận, \mathbb,
// \text, chữ Hy Lạp, dấu vectơ... Đoạn công thức nào không parse được
// (lệnh lạ, thiếu dấu }) thì GIỮ NGUYÊN chuỗi LaTeX dưới dạng văn bản
// thường — không bao giờ làm mất nội dung câu hỏi.

import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  TextRun,
} from "docx";
import type { ExamParts } from "./exam-types";
import { richChildren } from "./latex-to-omml";

export interface WordExportExam {
  title: string;
  subject: string;
  grade: string;
  /** Dòng đầu đề, vd "TRƯỜNG THPT ...". Bỏ trống nếu không có. */
  schoolHeader?: string;
  /** Tiêu đề kỳ thi, vd "KIỂM TRA GIỮA KỲ I". Mặc định "ĐỀ THI TƯƠNG TỰ". */
  examTitle?: string;
  /** Thời gian làm bài (phút). */
  durationMinutes?: number;
  /** Mã đề (A/B/C/D) — in trên đầu đề khi xuất theo mã. */
  code?: string;
  parts: ExamParts;
  /** true -> thêm trang ĐÁP ÁN ở cuối file. Mặc định true. */
  includeSolutions?: boolean;
}

const FONT = "Times New Roman";
// docx tính cỡ chữ bằng nửa point: 13pt = 26.
const SIZE = 26;
const LETTERS = ["A", "B", "C", "D"];
const TF_LETTERS = ["a", "b", "c", "d"];

function run(text: string, opts?: { bold?: boolean; italic?: boolean }): TextRun {
  return new TextRun({
    text,
    font: FONT,
    size: SIZE,
    bold: opts?.bold ?? false,
    italics: opts?.italic ?? false,
  });
}

function para(
  text: string,
  opts?: {
    bold?: boolean;
    italic?: boolean;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
    after?: number;
    before?: number;
  }
): Paragraph {
  // richChildren: đoạn chữ thường -> TextRun, đoạn $...$ -> Equation
  // thật của Word, đoạn không parse được -> giữ nguyên chuỗi LaTeX.
  return new Paragraph({
    children: richChildren(text, opts),
    alignment: opts?.alignment ?? AlignmentType.JUSTIFIED,
    spacing: { after: opts?.after ?? 120, before: opts?.before ?? 0 },
  });
}

function blankLine(): Paragraph {
  return new Paragraph({ children: [run(" ")], spacing: { after: 60 } });
}

function partTitle(n: number, title: string): Paragraph {
  const roman = ["I", "II", "III", "IV"][n] ?? String(n + 1);
  return new Paragraph({
    children: [run(`Phần ${roman}. ${title}`, { bold: true })],
    heading: HeadingLevel.HEADING_2,
    alignment: AlignmentType.LEFT,
    spacing: { before: 240, after: 120 },
  });
}

function totalPoints(parts: ExamParts): number {
  let total = 0;
  for (const q of parts.mcq) total += q.points || 0;
  for (const q of parts.tf)
    total += (q.pointsPerStatement || 0.25) * (q.statements?.length ?? 0);
  for (const q of parts.short) total += q.points || 0;
  for (const q of parts.essay) total += q.points || 0;
  return Math.round(total * 100) / 100;
}

/** Đánh số câu liên tục qua cả 4 phần, bắt đầu từ 1. */
function buildQuestionParagraphs(parts: ExamParts): Paragraph[] {
  const out: Paragraph[] = [];
  let n = 0;

  if (parts.mcq.length > 0) {
    out.push(partTitle(0, "Trắc nghiệm nhiều lựa chọn"));
    for (const q of parts.mcq) {
      n++;
      out.push(
        para(`Câu ${n}. ${q.question} (${q.points ?? 0} điểm)`, { after: 60 })
      );
      (q.options ?? []).forEach((opt, i) => {
        out.push(para(`${LETTERS[i] ?? String(i + 1)}. ${opt}`, { after: 40 }));
      });
      out.push(blankLine());
    }
  }

  if (parts.tf.length > 0) {
    out.push(
      partTitle(1, "Trắc nghiệm đúng/sai (mỗi ý đúng được tính điểm riêng)")
    );
    for (const q of parts.tf) {
      n++;
      out.push(
        para(`Câu ${n}. ${q.question} (${q.pointsPerStatement ?? 0.25} điểm/ý)`, {
          after: 60,
        })
      );
      (q.statements ?? []).forEach((st, i) => {
        out.push(para(`${TF_LETTERS[i] ?? String(i + 1)}) ${st.text}`, { after: 40 }));
      });
      out.push(blankLine());
    }
  }

  if (parts.short.length > 0) {
    out.push(partTitle(2, "Trả lời ngắn"));
    for (const q of parts.short) {
      n++;
      out.push(
        para(`Câu ${n}. ${q.question} (${q.points ?? 0} điểm)`, { after: 60 })
      );
      out.push(para("Đáp số: ........................................................", { after: 60 }));
      out.push(blankLine());
    }
  }

  if (parts.essay.length > 0) {
    out.push(partTitle(3, "Tự luận"));
    for (const q of parts.essay) {
      n++;
      out.push(
        para(`Câu ${n}. ${q.question} (${q.points ?? 0} điểm)`, { after: 60 })
      );
      // Dòng trống để học sinh làm bài.
      out.push(blankLine());
      out.push(blankLine());
      out.push(blankLine());
      out.push(blankLine());
    }
  }

  return out;
}

function buildAnswerParagraphs(parts: ExamParts): Paragraph[] {
  const out: Paragraph[] = [];
  let n = 0;

  if (parts.mcq.length > 0) {
    out.push(partTitle(0, "Trắc nghiệm nhiều lựa chọn"));
    for (const q of parts.mcq) {
      n++;
      const letter = LETTERS[q.answer] ?? "?";
      const content = q.options?.[q.answer] ?? "";
      out.push(para(`Câu ${n}: ${letter} — ${content}`, { after: 60 }));
    }
  }

  if (parts.tf.length > 0) {
    out.push(partTitle(1, "Trắc nghiệm đúng/sai"));
    for (const q of parts.tf) {
      n++;
      const marks = (q.statements ?? [])
        .map((st, i) => `${TF_LETTERS[i] ?? String(i + 1)}) ${st.answer ? "Đúng" : "Sai"}`)
        .join("  ;  ");
      out.push(para(`Câu ${n}: ${marks}`, { after: 60 }));
    }
  }

  if (parts.short.length > 0) {
    out.push(partTitle(2, "Trả lời ngắn"));
    for (const q of parts.short) {
      n++;
      out.push(para(`Câu ${n}: ${q.answer}`, { after: 60 }));
    }
  }

  if (parts.essay.length > 0) {
    out.push(partTitle(3, "Tự luận (gợi ý chấm)"));
    for (const q of parts.essay) {
      n++;
      out.push(
        para(`Câu ${n}: ${q.rubric ? q.rubric : `(${q.points ?? 0} điểm — chấm theo thang điểm của giáo viên.)`}`, {
          after: 60,
        })
      );
    }
  }

  return out;
}

/**
 * Tạo file .docx cho một đề thi.
 * Font Times New Roman, cỡ 13 cho toàn bộ văn bản.
 * Công thức LaTeX $...$ được render thành Equation thật của Word (OMML);
 * đoạn công thức không parse được thì giữ nguyên chuỗi LaTeX trong văn bản
 * (xem ghi chú ở đầu file và lib/latex-to-omml.ts).
 */
export async function buildExamDocx(exam: WordExportExam): Promise<Buffer> {
  const parts = exam.parts;
  const includeSolutions = exam.includeSolutions ?? true;
  const children: Paragraph[] = [];

  if (exam.schoolHeader?.trim()) {
    children.push(
      para(exam.schoolHeader.trim(), {
        bold: true,
        alignment: AlignmentType.CENTER,
        after: 60,
      })
    );
  }
  children.push(
    para(exam.examTitle?.trim() || "ĐỀ THI TƯƠNG TỰ", {
      bold: true,
      alignment: AlignmentType.CENTER,
      after: 60,
    })
  );
  children.push(
    para(exam.title, {
      bold: true,
      alignment: AlignmentType.CENTER,
      after: 120,
    })
  );
  const meta: string[] = [`Môn: ${exam.subject}`, `Lớp: ${exam.grade}`];
  if (exam.durationMinutes) meta.push(`Thời gian: ${exam.durationMinutes} phút (không kể thời gian phát đề)`);
  if (exam.code) meta.push(`Mã đề: ${exam.code}`);
  children.push(
    para(meta.join("  —  "), { alignment: AlignmentType.CENTER, after: 60 })
  );
  children.push(
    para(`Tổng điểm: ${totalPoints(parts)} điểm`, {
      italic: true,
      alignment: AlignmentType.CENTER,
      after: 240,
    })
  );

  children.push(...buildQuestionParagraphs(parts));

  // Trang đáp án riêng ở cuối.
  if (includeSolutions) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      new Paragraph({
        children: [run("ĐÁP ÁN", { bold: true })],
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
      })
    );
    children.push(...buildAnswerParagraphs(parts));
  }

  children.push(blankLine());
  children.push(
    para("----- HẾT -----", { alignment: AlignmentType.CENTER, before: 240 })
  );

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: SIZE },
          paragraph: { spacing: { line: 276 } },
        },
        heading1: {
          run: { font: FONT, size: 32, bold: true },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
        heading2: {
          run: { font: FONT, size: SIZE, bold: true },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
      },
    },
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
