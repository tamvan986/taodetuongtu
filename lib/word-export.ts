// Xuất đề thi ra file .docx (Word) bằng thư viện `docx`.
//
// CÔNG THỨC TOÁN — Equation thật của Word (OMML):
// Mọi đoạn $...$ / $$...$$ trong câu hỏi, đáp án, ý đúng/sai, lời giải
// HÌNH VẼ — khối mã TikZ trong câu hỏi KHÔNG được đổ mã thô vào file
// Word (lỗi thực tế: bảng biến thiên hiện nguyên mã \begin{tikzpicture}):
// bảng biến thiên/xét dấu thành bảng Word thật, đồ thị/hình đơn giản
// thành ảnh PNG vẽ từ SVG (sharp), hình phức tạp còn lại thành dòng
// ghi chú "[Hình vẽ — xem hình trong bản đề trên web]".
//
// Mọi đoạn $...$ / $$...$$ trong câu hỏi, đáp án, ý đúng/sai, lời giải
// được chuyển thành công thức Equation thật (<m:oMath>) bằng
// `latexToMath` của docx 9.x (xem lib/latex-to-omml.ts): phân số, căn,
// lũy thừa, tích phân, tổng, giới hạn, sin/cos/log, ma trận, \mathbb,
// \text, chữ Hy Lạp, dấu vectơ... Đoạn công thức nào không parse được
// (lệnh lạ, thiếu dấu }) thì GIỮ NGUYÊN chuỗi LaTeX dưới dạng văn bản
// thường — không bao giờ làm mất nội dung câu hỏi.

import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  LineRuleType,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { ExamParts } from "./exam-types";
import {
  stripOptionLabel,
  stripQuestionPrefix,
  stripStatementLabel,
} from "./exam-types";
import { richChildren } from "./latex-to-omml";
import { ensureFigureFont } from "./figure-font";
import {
  parseTikzTable,
  splitTikzSegments,
  tikzPlotToSvg,
  tikzSimpleToSvg,
} from "./tikz-plot";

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

type Block = Paragraph | Table;

/** Bảng biến thiên/xét dấu -> bảng Word thật (sửa được, có kẻ khung). */
function tikzTableBlock(code: string): Table | null {
  const parsed = parseTikzTable(code);
  if (!parsed) return null;
  const border = { style: BorderStyle.SINGLE, size: 6, color: "404040" };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: border,
      insideVertical: border,
    },
    rows: parsed.rows.map(
      (row) =>
        new TableRow({
          children: row.map(
            (cell) =>
              new TableCell({
                children: [
                  new Paragraph({
                    // Mũi tên ↗/↘/→: Times New Roman không có glyph này
                    // (hiện ô vuông trong Word) nên đưa qua Equation
                    // (Cambria Math) — Word nào cũng vẽ được.
                    children: richChildren(
                      cell === "↗"
                        ? "$\\nearrow$"
                        : cell === "↘"
                          ? "$\\searrow$"
                          : cell === "→"
                            ? "$\\rightarrow$"
                            : cell
                    ),
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 40, before: 40 },
                  }),
                ],
              })
          ),
        })
    ),
  });
}

/** SVG (đồ thị/hình đơn giản) -> ảnh PNG nhúng trong Word bằng sharp.
 *  Sharp lỗi/thiếu thì trả null để phía gọi dùng ghi chú thay thế. */
async function svgImageBlock(svg: string): Promise<Paragraph | null> {
  try {
    // Đăng ký font hình vẽ với fontconfig TRƯỚC khi nạp sharp: máy chủ
    // Vercel không có font hệ thống, thiếu bước này nhãn số trên đồ thị
    // thành ô vuông rỗng trong file Word (xem lib/figure-font.ts).
    ensureFigureFont();
    const { default: sharp } = await import("sharp");
    const png = await sharp(Buffer.from(svg), { density: 200 })
      .png()
      .toBuffer();
    const wm = /width="(\d+)"/.exec(svg);
    const hm = /height="(\d+)"/.exec(svg);
    const w = wm ? Number(wm[1]) : 600;
    const h = hm ? Number(hm[1]) : 380;
    const width = Math.min(440, Math.max(240, w));
    const height = Math.round((width * h) / Math.max(1, w));
    return new Paragraph({
      children: [
        new ImageRun({
          type: "png",
          data: png,
          transformation: { width, height },
        }),
      ],
      alignment: AlignmentType.CENTER,
      spacing: { after: 120, before: 60 },
    });
  } catch {
    return null;
  }
}

/** Một khối mã TikZ -> khối hiển thị trong Word (bảng / ảnh / ghi chú).
 *  Không bao giờ đổ mã TikZ thô vào file Word. */
async function tikzBlock(code: string): Promise<Block> {
  const table = tikzTableBlock(code);
  if (table) return table;
  const svg = tikzPlotToSvg(code) ?? tikzSimpleToSvg(code);
  if (svg) {
    const img = await svgImageBlock(svg);
    if (img) return img;
  }
  return para("[Hình vẽ — xem hình trong bản đề trên web]", {
    italic: true,
    alignment: AlignmentType.CENTER,
  });
}

/**
 * Văn bản câu hỏi/đáp án (có thể chứa khối TikZ) -> danh sách khối Word:
 * đoạn chữ thành Paragraph (công thức $...$ thành Equation thật), khối
 * TikZ thành bảng/ảnh/ghi chú. Đây là đường duy nhất nội dung câu hỏi
 * đi vào file Word, để mã TikZ không bao giờ lọt ra dạng text thô.
 */
async function contentBlocks(
  text: string,
  opts?: { bold?: boolean; italic?: boolean; after?: number }
): Promise<Block[]> {
  const out: Block[] = [];
  for (const seg of splitTikzSegments(text ?? "")) {
    if (seg.kind === "tikz") {
      out.push(await tikzBlock(seg.value));
    } else if (seg.value.trim()) {
      out.push(para(seg.value.trim(), opts));
    }
  }
  if (out.length === 0) out.push(para("", opts));
  return out;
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
async function buildQuestionParagraphs(parts: ExamParts): Promise<Block[]> {
  const out: Block[] = [];
  let n = 0;

  if (parts.mcq.length > 0) {
    out.push(partTitle(0, "Trắc nghiệm nhiều lựa chọn"));
    for (const q of parts.mcq) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.points ?? 0} điểm)`,
          { after: 60 }
        ))
      );
      for (let i = 0; i < (q.options ?? []).length; i++) {
        out.push(
          ...(await contentBlocks(
            `${LETTERS[i] ?? String(i + 1)}. ${stripOptionLabel(q.options[i])}`,
            { after: 40 }
          ))
        );
      }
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
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.pointsPerStatement ?? 0.25} điểm/ý)`,
          { after: 60 }
        ))
      );
      for (let i = 0; i < (q.statements ?? []).length; i++) {
        out.push(
          ...(await contentBlocks(
            `${TF_LETTERS[i] ?? String(i + 1)}) ${stripStatementLabel(q.statements[i].text)}`,
            { after: 40 }
          ))
        );
      }
      out.push(blankLine());
    }
  }

  if (parts.short.length > 0) {
    out.push(partTitle(2, "Trả lời ngắn"));
    for (const q of parts.short) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.points ?? 0} điểm)`,
          { after: 60 }
        ))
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
        ...(await contentBlocks(
          `Câu ${n}. ${stripQuestionPrefix(q.question)} (${q.points ?? 0} điểm)`,
          { after: 60 }
        ))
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

async function buildAnswerParagraphs(parts: ExamParts): Promise<Block[]> {
  const out: Block[] = [];
  let n = 0;

  if (parts.mcq.length > 0) {
    out.push(partTitle(0, "Trắc nghiệm nhiều lựa chọn"));
    for (const q of parts.mcq) {
      n++;
      const letter = LETTERS[q.answer] ?? "?";
      const content = stripOptionLabel(q.options?.[q.answer] ?? "");
      out.push(...(await contentBlocks(`Câu ${n}: ${letter} — ${content}`, { after: 60 })));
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
      out.push(...(await contentBlocks(`Câu ${n}: ${q.answer}`, { after: 60 })));
    }
  }

  if (parts.essay.length > 0) {
    out.push(partTitle(3, "Tự luận (gợi ý chấm)"));
    for (const q of parts.essay) {
      n++;
      out.push(
        ...(await contentBlocks(
          `Câu ${n}: ${q.rubric ? q.rubric : `(${q.points ?? 0} điểm — chấm theo thang điểm của giáo viên.)`}`,
          { after: 60 }
        ))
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
  const children: Block[] = [];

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

  children.push(...(await buildQuestionParagraphs(parts)));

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
    children.push(...(await buildAnswerParagraphs(parts)));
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
          // lineRule AUTO bắt buộc: thiếu nó, LibreOffice hiểu giãn
          // dòng là cố định và cắt cụt ảnh hình vẽ nhúng trong đoạn.
          paragraph: { spacing: { line: 276, lineRule: LineRuleType.AUTO } },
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
