// Các prompt tiếng Việt dùng chung cho Gemini AI trong app Tạo Đề Thi Tương Tự.
// Mọi công thức Toán trong output yêu cầu giữ dạng LaTeX trong $...$.
// Các hàm build prompt nhận GenConfig (lib/exam-types.ts) + đề gốc.

import type { ExamParts, GenConfig } from "./exam-types";
import { DEFAULT_MATRIX } from "./exam-types";

const JSON_SHAPE = `{
  "title": "Tên đề thi ngắn gọn, phù hợp nội dung",
  "parts": {
    "mcq": [
      {"question": "Nội dung câu hỏi", "options": ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"], "answer": 0, "points": 0.25}
    ],
    "tf": [
      {"question": "Nội dung câu hỏi", "statements": [{"text": "Ý a)", "answer": true}, {"text": "Ý b)", "answer": false}, {"text": "Ý c)", "answer": true}, {"text": "Ý d)", "answer": false}], "pointsPerStatement": 0.25}
    ],
    "short": [
      {"question": "Nội dung câu hỏi", "answer": "Đáp số đúng", "points": 0.5}
    ],
    "essay": [
      {"question": "Nội dung câu hỏi", "rubric": "Hướng dẫn chấm chi tiết", "points": 1}
    ]
  }
}`;

function difficultyText(d: GenConfig["difficulty"]): string {
  switch (d) {
    case "easier":
      return "dễ hơn đề gốc một mức (giảm độ phức tạp của số liệu và bước suy luận)";
    case "harder":
      return "khó hơn đề gốc một mức (tăng độ phức tạp của số liệu và bước suy luận)";
    case "advanced":
      return "nâng cao — khó hơn đề gốc rõ rệt, thêm câu vận dụng cao, đòi hỏi suy luận nhiều bước";
    default:
      return "tương đương đề gốc";
  }
}

function similarityText(s: GenConfig["similarity"]): string {
  switch (s) {
    case "numbers":
      return "ĐỔI SỐ LIỆU: giữ nguyên dạng câu, cấu trúc và cách hỏi của đề gốc, chỉ thay số liệu / dữ kiện bằng số khác tương đương.";
    case "same-type":
      return "CÙNG DẠNG: giữ cùng dạng câu và kiến thức với đề gốc, đổi số liệu và đổi ngữ cảnh / tình huống (ví dụ đổi bài toán thực tế khác nhưng cùng dạng).";
    default:
      return "MỚI HOÀN TOÀN: dạng câu mới hoàn toàn (cách hỏi, tình huống khác hẳn đề gốc) nhưng vẫn cùng kiến thức, chủ đề và mức độ của đề gốc.";
  }
}

function tikzText(t: GenConfig["tikz"]): string {
  // Quy tắc chung cho cả "force" và "auto": câu nào nhắc tới hình thì
  // BẮT BUỘC phải kèm mã TikZ vẽ hình đó — không được viết "như hình
  // bên dưới" rồi để trống. Lỗi thực tế: câu Đúng/Sai về hàm bậc ba nhắc
  // "có đồ thị như hình bên dưới" nhưng AI không kèm mã vẽ nào cả.
  const figureRule =
    "QUY TẮC HÌNH VẼ — BẮT BUỘC: Bất cứ câu hỏi nào nhắc tới hình, đồ thị hay bảng (\"như hình bên dưới\", \"có đồ thị\", \"hình vẽ\", \"bảng biến thiên\", \"hình bên\", \"đồ thị (C)\") đều PHẢI kèm mã TikZ vẽ đúng hình đó, chèn ngay trong nội dung câu hỏi dưới dạng khối ```tikz ... ``` (mã TikZ BẮT BUỘC nằm trong hàng rào ```tikz ... ```, TUYỆT ĐỐI KHÔNG viết trần \\begin{tikzpicture}...\\end{tikzpicture} ngoài hàng rào và không bọc khối TikZ trong dấu $). Chỉ dùng lệnh TikZ cơ bản: \\draw, \\node, \\fill; vẽ đồ thị hàm số bằng \\draw[domain=a:b, smooth] plot (\\x, {công thức}) và đánh dấu điểm đặc biệt bằng \\fill (x;y) circle. TUYỆT ĐỐI KHÔNG được viết câu nhắc tới hình mà không kèm mã TikZ. Nếu không vẽ được hình thì viết lại câu hỏi sao cho không cần hình (cho đủ dữ kiện bằng lời hoặc bằng số thay cho \"như hình vẽ\").";
  switch (t) {
    case "force":
      return "Mọi câu hỏi hình học đều phải kèm mã TikZ vẽ hình (chèn trực tiếp mã TikZ dạng text trong nội dung câu hỏi, ví dụ kèm khối ```tikz ... ```, để phía client render thành hình). " + figureRule;
    case "none":
      return "KHÔNG dùng mã TikZ. Mô tả hình bằng lời hoặc bằng dữ kiện cho sẵn trong đề.";
    default:
      return "Chỉ chèn mã TikZ khi câu hỏi thật sự cần hình vẽ (chèn trực tiếp mã TikZ dạng text trong nội dung câu hỏi, ví dụ kèm khối ```tikz ... ```, để phía client render thành hình). Câu không cần hình thì không chèn. " + figureRule;
  }
}

function commonRules(config: GenConfig): string {
  const solutionRule = config.includeSolutions
    ? "- Mỗi câu hỏi kèm thêm trường \"solution\" chứa hướng dẫn giải ngắn gọn, rõ bước làm (đáp án đúng vẫn ghi ở trường \"answer\" như thường)."
    : "- Không cần trường hướng dẫn giải.";
  return `Quy tắc chung:
- Mọi công thức Toán viết dạng LaTeX trong $...$ (ví dụ $x^2+1$, $\\frac{a}{b}$).
- Vectơ viết bằng $\\overrightarrow{AB}$ (vectơ một chữ dùng $\\vec{a}$), TUYỆT ĐỐI không dùng $\\overline{AB}$ cho vectơ (gạch ngang trên đầu chỉ dùng cho đoạn thẳng/số liên hợp).
- Phân bố đáp án đúng của trắc nghiệm đều giữa A, B, C, D (mỗi đáp án xuất hiện số lần gần bằng nhau), không dồn vào một đáp án.
- Câu hỏi bám sát chương trình phổ thông Việt Nam, ngôn ngữ chuẩn xác, không gây hiểu lầm.
- Điểm mặc định: trắc nghiệm 0.25/câu, Đúng/Sai 0.25/ý, trả lời ngắn 0.5/câu, tự luận 1/câu (tự luận kèm rubric chấm).
${solutionRule}
- Nội dung câu hỏi KHÔNG bắt đầu bằng "Câu 1.", "Câu 2."... và mỗi đáp án trắc nghiệm KHÔNG bắt đầu bằng nhãn "A.", "B.", "C.", "D." (hệ thống tự thêm nhãn) — chỉ viết nội dung thuần, ví dụ options: ["$x = 3$", "$x = 1$", "$y = 0$", "$y = 4$"].
- JSON phải hợp lệ tuyệt đối: trong chuỗi JSON, mọi dấu gạch chéo ngược của LaTeX/TikZ phải escape gấp đôi (viết \\\\frac{a}{b}, \\\\begin{tikzpicture}, \\\\draw, \\\\node trong JSON), không xuống dòng thật bên trong chuỗi (dùng \\n), không dấu phẩy thừa cuối mảng/đối tượng.
- Chỉ trả về JSON hợp lệ, không thêm giải thích ngoài JSON.`;
}

function structureText(config: GenConfig): string {
  if (config.structure === "matrix") {
    const m = config.matrix ?? DEFAULT_MATRIX;
    return `Số lượng bắt buộc theo ma trận giáo viên đã chọn:
- Phần I — Trắc nghiệm nhiều lựa chọn: đúng ${m.mcq} câu, mỗi câu đúng 4 đáp án.
- Phần II — Đúng/Sai: đúng ${m.tf} câu, mỗi câu đúng 4 ý.
- Phần III — Trả lời ngắn: đúng ${m.short} câu, đáp số nên là số (hoặc phân số, căn thức) khi có thể.
- Phần IV — Tự luận: đúng ${m.essay} câu, mỗi câu kèm rubric chấm chi tiết.
- Không thêm câu nào ngoài số lượng yêu cầu; phần nào có số lượng 0 thì để mảng rỗng [].`;
  }
  return `Số lượng bắt buộc: giữ nguyên số câu mỗi phần như đề gốc (đếm số câu từng phần trong đề gốc dưới đây và sinh đúng số đó). Phần nào đề gốc không có thì để mảng rỗng []. Không thêm câu ngoài số lượng của đề gốc.`;
}

function headerText(config: GenConfig): string {
  const lines: string[] = [];
  if (config.schoolHeader?.trim()) lines.push(`Đầu đề (trường/lớp): ${config.schoolHeader.trim()}`);
  if (config.examTitle?.trim()) lines.push(`Tên đề: ${config.examTitle.trim()}`);
  lines.push(`Thời gian làm bài: ${config.durationMinutes} phút.`);
  return lines.join("\n");
}

/**
 * (1) Sinh đề tương tự — chế độ nguyên đề: nhận toàn bộ đề gốc + config,
 * trả JSON {title, parts} đúng ma trận / đúng số câu đề gốc, đúng độ khó,
 * đúng mức tương tự, đúng quy tắc TikZ, LaTeX $...$, đáp án A/B/C/D đều.
 */
export function buildSimilarFullPrompt(
  sourceText: string,
  config: GenConfig
): string {
  return `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Hãy soạn một đề thi TƯƠNG TỰ đề gốc dưới đây, môn ${config.subject}, khối lớp ${config.grade}${config.topic?.trim() ? `, chủ đề: ${config.topic.trim()}` : ""}.

${headerText(config)}

Độ khó yêu cầu: ${difficultyText(config.difficulty)}.
Mức tương tự yêu cầu: ${similarityText(config.similarity)}.
Hình vẽ (TikZ): ${tikzText(config.tikz)}.
${config.extraRequirements?.trim() ? `Yêu cầu thêm của giáo viên: ${config.extraRequirements.trim()}\n` : ""}
Yêu cầu về cấu trúc — trả về CHỈ JSON hợp lệ theo đúng hình dạng sau, không thêm giải thích ngoài JSON:

${JSON_SHAPE}

${structureText(config)}

${commonRules(config)}

---
ĐỀ GỐC:
${sourceText}`;
}

/** Tên dạng câu lẻ để chèn vào prompt chế độ câu lẻ. */
function questionTypeText(
  t: NonNullable<GenConfig["questionType"]>
): string {
  switch (t) {
    case "mcq":
      return "trắc nghiệm nhiều lựa chọn (mỗi câu 4 đáp án A/B/C/D)";
    case "tf":
      return "Đúng/Sai (mỗi câu đúng 4 ý)";
    case "short":
      return "trả lời ngắn (đáp số là số, phân số hoặc căn thức khi có thể)";
    case "essay":
      return "tự luận (kèm rubric chấm chi tiết)";
    default:
      return "tự chọn dạng phù hợp (trắc nghiệm, Đúng/Sai, trả lời ngắn hoặc tự luận) sao cho bao quát kiến thức của bài gốc";
  }
}

/**
 * (2) Sinh đề tương tự — chế độ câu lẻ: nhận bài/câu gốc + config,
 * sinh đúng singleCount bài tương tự, dạng questionType (hoặc 'auto' để AI
 * tự chọn dạng). Trả JSON {title, parts} với chỉ phần tương ứng có câu hỏi.
 */
export function buildSimilarSinglePrompt(
  sourceText: string,
  config: GenConfig
): string {
  const count = config.singleCount ?? 3;
  const qtype = config.questionType ?? "auto";
  return `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Dưới đây là một bài / một số câu hỏi gốc. Hãy soạn ${count} bài tương tự, môn ${config.subject}, khối lớp ${config.grade}${config.topic?.trim() ? `, chủ đề: ${config.topic.trim()}` : ""}.

Dạng câu yêu cầu: ${questionTypeText(qtype)}.
Độ khó yêu cầu: ${difficultyText(config.difficulty)}.
Mức tương tự yêu cầu: ${similarityText(config.similarity)}.
Hình vẽ (TikZ): ${tikzText(config.tikz)}.
${config.extraRequirements?.trim() ? `Yêu cầu thêm của giáo viên: ${config.extraRequirements.trim()}\n` : ""}
Yêu cầu về cấu trúc — trả về CHỈ JSON hợp lệ theo đúng hình dạng sau, không thêm giải thích ngoài JSON:

${JSON_SHAPE}

Số lượng bắt buộc: đúng ${count} câu thuộc dạng đã yêu cầu${qtype === "auto" ? " (tự phân bố hợp lý giữa các dạng)" : ""}; các phần khác để mảng rỗng [].

${commonRules(config)}

---
BÀI / CÂU GỐC:
${sourceText}`;
}

/**
 * (3) Bóc tách đề từ ảnh (prompt vision): trích nguyên văn toàn bộ đề trong
 * ảnh thành văn bản thuần, giữ công thức LaTeX dạng $...$, giữ cấu trúc
 * 4 phần và số câu. Chỉ trả văn bản đề, không thêm giải thích, không bịa thêm.
 * (Ảnh được gửi kèm khi gọi callGemini.)
 */
export const PROMPT_EXTRACT_IMAGE = `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Nhiệm vụ: đọc kỹ ảnh đề thi đính kèm và chép lại TOÀN BỘ nội dung đề thành văn bản thuần (text), theo đúng thứ tự trong ảnh.

Quy tắc:
- Chép nguyên văn từng câu hỏi, giữ nguyên số thứ tự câu, giữ cấu trúc các phần (Phần I — Trắc nghiệm, Phần II — Đúng/Sai, Phần III — Trả lời ngắn, Phần IV — Tự luận) nếu ảnh có ghi.
- Mọi công thức Toán viết dạng LaTeX trong $...$ (ví dụ $x^2+1$, $\\frac{a}{b}$).
- Giữ nguyên các đáp án A/B/C/D của câu trắc nghiệm và các ý a)/b)/c)/d) của câu Đúng/Sai.
- Quy tắc về HÌNH VẼ — BẮT BUỘC, không được bỏ sót hình: bạn ĐANG NHÌN THẤY các hình trong ảnh (đồ thị hàm số, bảng biến thiên, hình hình học, sơ đồ). Với MỖI hình, ngay tại chỗ câu hỏi nhắc tới hình đó, phải (1) mô tả hình bằng lời đủ dữ kiện để học sinh làm được bài mà không cần nhìn hình gốc (đồ thị đi qua các điểm nào, cực trị ở đâu; bảng biến thiên có những giá trị nào), và (2) chèn thêm khối mã TikZ vẽ lại đúng hình đó, dạng \`\`\`tikz ... \`\`\` (mã TikZ bắt buộc nằm trong hàng rào này, không viết trần \\begin{tikzpicture} ngoài hàng rào) (chỉ dùng lệnh TikZ cơ bản: \\draw, \\node, \\fill; vẽ đồ thị bằng \\draw[domain=a:b, smooth] plot (\\x, {công thức})). TUYỆT ĐỐI KHÔNG được để câu hỏi nhắc "như hình bên", "có đồ thị", "bảng biến thiên" mà không có mô tả và mã TikZ đi kèm; hình nào mờ không đọc được thì ghi rõ "[hình ... không đọc được]" tại đúng chỗ đó.
- Bỏ qua phần hướng dẫn chung, tiêu đề trường/lớp, họ tên học sinh... chỉ chép câu hỏi và đáp án.
- Chỉ trả về văn bản đề đã chép, không thêm giải thích, không thêm câu hỏi không có trong ảnh. Nếu chỗ nào trong ảnh mờ không đọc được thì ghi "[không đọc được]" tại đúng chỗ đó thay vì đoán.`;

/**
 * (3b) Bóc tách đề từ file PDF: gửi thẳng file PDF cho Gemini đọc (Gemini
 * đọc được công thức Toán trong PDF, kể cả phân số, căn, mũ, tích phân).
 * Dùng khi giáo viên đã nhập Gemini key; không có key thì route sẽ dùng
 * pdf-parse (chỉ đọc được chữ thường, công thức sẽ bị mất).
 */
export const PROMPT_EXTRACT_PDF = `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Nhiệm vụ: đọc kỹ file PDF đề thi đính kèm (đọc hết từng trang, theo đúng thứ tự, đọc chậm và kỹ từng dòng) và chép lại TOÀN BỘ nội dung đề thành văn bản thuần (text).

Quy tắc BẮT BUỘC — không được bỏ sót công thức:
- Mọi công thức Toán, tọa độ điểm, vectơ, hệ thức, phương trình, số liệu đều phải chép ĐẦY ĐỦ, viết dạng LaTeX trong $...$ (ví dụ $\\overrightarrow{a}=(1; 2; 3)$, $x^2+1$, $\\frac{a}{b}$). Đây là phần quan trọng nhất của đề Toán.
- Tuyệt đối KHÔNG được để trống, không được thay công thức bằng dấu chấm "." hay bỏ qua. Một câu hỏi mà thiếu công thức thì coi như chưa chép xong.
- Nếu một công thức mờ, không đọc chắc được thì chép theo dạng gần đúng nhất có thể rồi ghi [không chắc] ngay sau nó.
Quy tắc về HÌNH VẼ — BẮT BUỘC, không được bỏ sót hình:
- Bạn ĐANG NHÌN THẤY các hình trong file PDF (đồ thị hàm số, bảng biến thiên, hình hình học, sơ đồ, hình vẽ minh họa). Hình là một phần của đề — phải giữ lại, không được bỏ qua.
- Với MỖI hình/đồ thị/bảng trong đề, ngay tại chỗ câu hỏi nhắc tới hình đó, phải làm cả hai việc:
  (1) Mô tả hình bằng lời, đủ dữ kiện để học sinh làm được bài mà không cần nhìn hình gốc (ví dụ: đồ thị hàm bậc ba đi qua các điểm (-1;3), (0;1), (1;-1), cực đại tại (-1;3), cực tiểu tại (1;-1); bảng biến thiên: x chạy từ -∞ đến +∞, y' đổi dấu tại x = ...).
  (2) Chèn thêm khối mã TikZ vẽ lại đúng hình đó, ngay sau phần mô tả, dạng \`\`\`tikz ... \`\`\` (chỉ dùng lệnh TikZ cơ bản: \\draw, \\node, \\fill; vẽ đồ thị hàm số bằng \\draw[domain=a:b, smooth] plot (\\x, {công thức}) và đánh dấu điểm đặc biệt bằng \\fill (x;y) circle).
- TUYỆT ĐỐI KHÔNG được để câu hỏi nhắc "như hình bên", "có đồ thị", "cho trong hình bên", "bảng biến thiên", "hình vẽ" mà không có mô tả và mã TikZ đi kèm.
- Nếu một hình mờ, không đọc được thì ghi rõ "[hình ... không đọc được]" tại đúng chỗ đó thay vì bỏ qua.
- Chép nguyên văn từng câu hỏi, giữ nguyên số thứ tự câu, giữ cấu trúc các phần (Phần I — Trắc nghiệm, Phần II — Đúng/Sai, Phần III — Trả lời ngắn, Phần IV — Tự luận) nếu đề có ghi.
- Giữ nguyên các đáp án A/B/C/D của câu trắc nghiệm và các ý a)/b)/c)/d) của câu Đúng/Sai.
- Bỏ qua phần hướng dẫn chung, tiêu đề trường/lớp, họ tên học sinh... chỉ chép câu hỏi và đáp án.
- Chỉ trả về văn bản đề đã chép, không thêm giải thích, không thêm câu hỏi không có trong đề. Nếu chỗ nào mờ không đọc được thì ghi "[không đọc được]" tại đúng chỗ đó thay vì đoán.`;

/**
 * (4) Tinh chỉnh đề: nhận parts hiện tại + yêu cầu của giáo viên, trả parts
 * mới dạng JSON {parts}. Giữ nguyên số câu và cấu trúc, trừ khi yêu cầu
 * nói rõ thay đổi số câu / thêm / bớt câu.
 */
export function buildRefinePrompt(
  parts: ExamParts,
  instruction: string
): string {
  return `Bạn là trợ lý soạn đề thi cho giáo viên Việt Nam. Dưới đây là một đề thi (dạng JSON) và yêu cầu chỉnh sửa của giáo viên. Hãy áp dụng yêu cầu và trả về CHỈ JSON hợp lệ dạng {"parts": {...}} với đúng hình dạng các phần như đề gốc (mcq: mỗi câu đúng 4 đáp án, answer 0–3; tf: mỗi câu đúng 4 ý; short: có đáp số; essay: kèm rubric nếu có).

Quy tắc:
- Giữ nguyên số câu và cấu trúc các phần, trừ khi yêu cầu nói rõ thêm/bớt/đổi số câu.
- Giữ nguyên những câu không liên quan đến yêu cầu; chỉ sửa những gì yêu cầu đề cập.
- Giữ nguyên các khối mã TikZ trong câu hỏi (không xóa hình vẽ, giữ nguyên hàng rào \`\`\`tikz ... \`\`\` bao quanh mã, không viết trần \\begin{tikzpicture} ngoài hàng rào); câu hỏi nào nhắc tới hình thì phải có mã TikZ đi kèm.
- Nội dung câu hỏi không bắt đầu bằng "Câu 1."... và đáp án trắc nghiệm không bắt đầu bằng nhãn "A.", "B.", "C.", "D." (hệ thống tự thêm nhãn).
- JSON phải hợp lệ tuyệt đối: dấu gạch chéo ngược trong LaTeX/TikZ escape gấp đôi trong chuỗi JSON (\\\\frac, \\\\begin{tikzpicture}), không xuống dòng thật bên trong chuỗi (dùng \\n), không dấu phẩy thừa.
- Mọi công thức Toán viết dạng LaTeX trong $...$. Vectơ viết bằng $\\overrightarrow{AB}$ (hoặc $\\vec{a}$), không dùng $\\overline{AB}$ cho vectơ.
- Đáp án đúng của trắc nghiệm phân bố đều giữa A, B, C, D.
- Nếu câu nào đã có trường "solution" thì cập nhật lại cho khớp với nội dung mới; không bịa hướng dẫn giải cho câu không cần.
- Chỉ trả về JSON hợp lệ, không thêm giải thích ngoài JSON.

Yêu cầu chỉnh sửa:
${instruction}

---
ĐỀ HIỆN TẠI:
${JSON.stringify(parts)}`;
}
