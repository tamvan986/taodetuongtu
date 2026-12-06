"use client";

import { useState } from "react";
import { MathText } from "./Katex";
import type {
  EssayQuestion,
  ExamParts,
  McqQuestion,
  ShortQuestion,
  TfQuestion,
} from "@/lib/exam-types";
import {
  PART_TITLES,
  stripOptionLabel,
  stripQuestionPrefix,
  stripStatementLabel,
} from "@/lib/exam-types";
import type { SourceFileView } from "@/lib/source-files";

export interface GeneratedExam {
  id: string;
  title: string;
  subject?: string;
  grade?: string;
  parts: ExamParts;
}

export type ResultTabId = "source" | "generated" | "compare";

interface ResultTabsProps {
  sourceText: string;
  /**
   * File gốc đang đính kèm (đã có sẵn blob URL xem trước). Tab Đề Gốc
   * nhúng xem lại file gốc ở trên cùng — thầy xem được đồ thị, bảng biến
   * thiên y như trong đề gốc. Rỗng = chưa tải file / chỉ nhập văn bản /
   * đã xóa hết file: lúc đó không hiện khung xem nào.
   */
  sourceFiles?: SourceFileView[];
  exams: GeneratedExam[];
  selectedExamId: string | null;
  onSelectExam: (id: string) => void;
  onPartsChange: (examId: string, parts: ExamParts) => void;
  onTitleChange: (examId: string, title: string) => void;
  activeTab: ResultTabId;
  onTabChange: (tab: ResultTabId) => void;
  disabled?: boolean;
}

function countQuestions(parts: ExamParts): number {
  return (
    parts.mcq.length + parts.tf.length + parts.short.length + parts.essay.length
  );
}

/** Câu hỏi dạng lỏng như AI trả về (đáp án có thể là số, chữ "A"–"D" hoặc
 *  chuỗi đáp án; trường nào cũng có thể thiếu) — chuẩn hoá trước khi dùng. */
interface LooseQ {
  id?: unknown;
  question?: unknown;
  options?: unknown;
  answer?: unknown;
  points?: unknown;
  statements?: unknown;
  pointsPerStatement?: unknown;
  rubric?: unknown;
}

/** Chuẩn hoá parts do AI trả về (thiếu id/trường, đáp án dạng chữ...). */
export function normalizeParts(input: unknown): ExamParts {
  const p = (input ?? {}) as {
    mcq?: unknown;
    tf?: unknown;
    short?: unknown;
    essay?: unknown;
  };
  const asList = (v: unknown): LooseQ[] =>
    Array.isArray(v)
      ? (v.filter(
          (q): q is LooseQ =>
            Boolean(q) && typeof q === "object" && "question" in (q as object)
        ) as LooseQ[])
      : [];
  const str = (v: unknown, fallback = ""): string =>
    typeof v === "string" ? v : v === undefined || v === null ? fallback : String(v);
  const num = (v: unknown, fallback: number): number =>
    typeof v === "number" && v > 0 ? v : fallback;
  const uid = (prefix: string, v: unknown): string =>
    typeof v === "string" && v
      ? v
      : `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

  const mcq: McqQuestion[] = asList(p.mcq)
    .filter((q) => typeof q.question === "string")
    .map((q) => {
      const rawOptions = (Array.isArray(q.options) ? q.options : []).map((o) =>
        stripOptionLabel(typeof o === "string" ? o : String(o ?? ""))
      );
      const options: [string, string, string, string] = [
        rawOptions[0] ?? "",
        rawOptions[1] ?? "",
        rawOptions[2] ?? "",
        rawOptions[3] ?? "",
      ];
      let answer = 0;
      if (typeof q.answer === "number" && q.answer >= 0 && q.answer <= 3) {
        answer = q.answer;
      } else if (typeof q.answer === "string") {
        const letter = q.answer.trim().toUpperCase();
        if (/^[A-D]$/.test(letter)) answer = letter.charCodeAt(0) - 65;
        else {
          const idx = options.findIndex((o) => o === q.answer);
          if (idx >= 0) answer = idx;
        }
      }
      return {
        id: uid("mcq", q.id),
        question: stripQuestionPrefix(q.question as string),
        options,
        answer,
        points: num(q.points, 0.25),
      };
    });
  const tf: TfQuestion[] = asList(p.tf)
    .filter((q) => typeof q.question === "string")
    .map((q) => {
      const statements = (Array.isArray(q.statements) ? q.statements : [])
        .slice(0, 4)
        .map((s) => {
          const st = (s ?? {}) as { text?: unknown; answer?: unknown };
          return {
            text: stripStatementLabel(str(st.text)),
            answer: Boolean(st.answer),
          };
        });
      return {
        id: uid("tf", q.id),
        question: stripQuestionPrefix(q.question as string),
        statements: [0, 1, 2, 3].map(
          (i) => statements[i] ?? { text: "", answer: false }
        ),
        pointsPerStatement: num(q.pointsPerStatement, 0.25),
      };
    });
  const short: ShortQuestion[] = asList(p.short)
    .filter((q) => typeof q.question === "string")
    .map((q) => ({
      id: uid("short", q.id),
      question: stripQuestionPrefix(q.question as string),
      answer: str(q.answer),
      points: num(q.points, 0.5),
    }));
  const essay: EssayQuestion[] = asList(p.essay)
    .filter((q) => typeof q.question === "string")
    .map((q) => ({
      id: uid("essay", q.id),
      question: stripQuestionPrefix(q.question as string),
      rubric: typeof q.rubric === "string" ? q.rubric : undefined,
      points: num(q.points, 1),
    }));
  return { mcq, tf, short, essay };
}

/** Mọi công thức toán trong file này render qua MathText (components/Katex.tsx):
 *  tự tách $...$ / $$...$$, khối ```tikz thì hiển thị thành hình vẽ thật
 *  (components/TikzFigure.tsx); lỗi thì hiện text thô. */

/** Hiển thị đề chỉ-đọc: từng phần I–IV, câu hỏi + đáp án + hướng dẫn giải. */
function PartsView({ parts }: { parts: ExamParts }) {
  return (
    <div>
      {parts.mcq.length > 0 && (
        <section>
          <h3>{PART_TITLES[0]}</h3>
          {parts.mcq.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-line">
                <strong>Câu {i + 1}.</strong> <MathText text={q.question} />{" "}
                <span className="muted">({q.points}đ)</span>
              </div>
              {q.options.map((o, oi) => (
                <p
                  key={oi}
                  style={{
                    marginLeft: "1rem",
                    fontWeight: q.answer === oi ? 700 : 400,
                    color: q.answer === oi ? "#166534" : undefined,
                  }}
                >
                  {String.fromCharCode(65 + oi)}. <MathText text={o} />
                  {q.answer === oi ? " ✓" : ""}
                </p>
              ))}
            </div>
          ))}
        </section>
      )}
      {parts.tf.length > 0 && (
        <section>
          <h3>{PART_TITLES[1]}</h3>
          {parts.tf.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-line">
                <strong>Câu {i + 1}.</strong> <MathText text={q.question} />{" "}
                <span className="muted">({q.pointsPerStatement}đ/ý)</span>
              </div>
              {q.statements.map((s, si) => (
                <p key={si} style={{ marginLeft: "1rem" }}>
                  {String.fromCharCode(97 + si)}) <MathText text={s.text} /> —{" "}
                  <strong>{s.answer ? "Đúng" : "Sai"}</strong>
                </p>
              ))}
            </div>
          ))}
        </section>
      )}
      {parts.short.length > 0 && (
        <section>
          <h3>{PART_TITLES[2]}</h3>
          {parts.short.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-line">
                <strong>Câu {i + 1}.</strong> <MathText text={q.question} />{" "}
                <span className="muted">({q.points}đ)</span>
              </div>
              <p className="muted" style={{ marginLeft: "1rem" }}>
                Đáp số: <MathText text={q.answer} />
              </p>
            </div>
          ))}
        </section>
      )}
      {parts.essay.length > 0 && (
        <section>
          <h3>{PART_TITLES[3]}</h3>
          {parts.essay.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-line">
                <strong>Câu {i + 1}.</strong> <MathText text={q.question} />{" "}
                <span className="muted">({q.points}đ)</span>
              </div>
              {q.rubric && (
                <p className="muted" style={{ marginLeft: "1rem" }}>
                  Hướng dẫn chấm: <MathText text={q.rubric} />
                </p>
              )}
            </div>
          ))}
        </section>
      )}
      {countQuestions(parts) === 0 && (
        <p className="muted">Đề này chưa có câu hỏi nào.</p>
      )}
    </div>
  );
}

/** Sửa trực tiếp từng câu: nội dung, đáp án, điểm. Gõ $...$ để viết công thức. */
function EditableParts({
  parts,
  onChange,
  disabled,
}: {
  parts: ExamParts;
  onChange: (parts: ExamParts) => void;
  disabled?: boolean;
}) {
  function updateMcq(id: string, patch: Partial<McqQuestion>) {
    onChange({
      ...parts,
      mcq: parts.mcq.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  }
  function updateTf(id: string, patch: Partial<TfQuestion>) {
    onChange({
      ...parts,
      tf: parts.tf.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  }
  function updateShort(id: string, patch: Partial<ShortQuestion>) {
    onChange({
      ...parts,
      short: parts.short.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  }
  function updateEssay(id: string, patch: Partial<EssayQuestion>) {
    onChange({
      ...parts,
      essay: parts.essay.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  }
  function removeQuestion(kind: keyof ExamParts, id: string) {
    onChange({ ...parts, [kind]: parts[kind].filter((q) => q.id !== id) });
  }

  return (
    <div>
      {parts.mcq.length > 0 && (
        <section>
          <h3>{PART_TITLES[0]}</h3>
          {parts.mcq.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-head">
                <strong>Câu {i + 1}</strong>
                <span>
                  <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>
                    Điểm
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={q.points}
                    onChange={(e) =>
                      updateMcq(q.id, { points: Number(e.target.value) || 0 })
                    }
                    style={{ width: "5rem" }}
                    className="input"
                    disabled={disabled}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    style={{ marginLeft: "0.5rem" }}
                    onClick={() => removeQuestion("mcq", q.id)}
                    disabled={disabled}
                  >
                    Xóa
                  </button>
                </span>
              </div>
              <label className="label">Nội dung câu hỏi (gõ $...$ để viết công thức)</label>
              <textarea
                className="textarea"
                value={q.question}
                onChange={(e) => updateMcq(q.id, { question: e.target.value })}
                disabled={disabled}
              />
              {q.options.map((opt, oi) => (
                <div key={oi} className="opt-row">
                  <input
                    type="radio"
                    name={`mcq-answer-${q.id}`}
                    checked={q.answer === oi}
                    onChange={() => updateMcq(q.id, { answer: oi })}
                    title="Chọn làm đáp án đúng"
                    disabled={disabled}
                  />
                  <span style={{ width: "1.2rem", fontWeight: 600 }}>
                    {String.fromCharCode(65 + oi)}.
                  </span>
                  <input
                    className="input"
                    value={opt}
                    onChange={(e) => {
                      const options = [...q.options] as [
                        string,
                        string,
                        string,
                        string,
                      ];
                      options[oi] = e.target.value;
                      updateMcq(q.id, { options });
                    }}
                    placeholder={`Đáp án ${String.fromCharCode(65 + oi)}`}
                    disabled={disabled}
                  />
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {parts.tf.length > 0 && (
        <section>
          <h3>{PART_TITLES[1]}</h3>
          {parts.tf.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-head">
                <strong>Câu {i + 1}</strong>
                <span>
                  <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>
                    Điểm/ý
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={q.pointsPerStatement}
                    onChange={(e) =>
                      updateTf(q.id, {
                        pointsPerStatement: Number(e.target.value) || 0,
                      })
                    }
                    style={{ width: "5rem" }}
                    className="input"
                    disabled={disabled}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    style={{ marginLeft: "0.5rem" }}
                    onClick={() => removeQuestion("tf", q.id)}
                    disabled={disabled}
                  >
                    Xóa
                  </button>
                </span>
              </div>
              <label className="label">Nội dung câu hỏi</label>
              <textarea
                className="textarea"
                value={q.question}
                onChange={(e) => updateTf(q.id, { question: e.target.value })}
                disabled={disabled}
              />
              {q.statements.map((s, si) => (
                <div key={si} className="opt-row">
                  <span style={{ width: "1.2rem", fontWeight: 600 }}>
                    {String.fromCharCode(97 + si)})
                  </span>
                  <input
                    className="input"
                    value={s.text}
                    onChange={(e) => {
                      const statements = q.statements.map((st, j) =>
                        j === si ? { ...st, text: e.target.value } : st
                      );
                      updateTf(q.id, { statements });
                    }}
                    placeholder={`Ý ${String.fromCharCode(97 + si)}`}
                    disabled={disabled}
                  />
                  <select
                    className="select"
                    style={{ width: "8rem" }}
                    value={s.answer ? "true" : "false"}
                    onChange={(e) => {
                      const statements = q.statements.map((st, j) =>
                        j === si
                          ? { ...st, answer: e.target.value === "true" }
                          : st
                      );
                      updateTf(q.id, { statements });
                    }}
                    disabled={disabled}
                  >
                    <option value="true">Đúng</option>
                    <option value="false">Sai</option>
                  </select>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {parts.short.length > 0 && (
        <section>
          <h3>{PART_TITLES[2]}</h3>
          {parts.short.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-head">
                <strong>Câu {i + 1}</strong>
                <span>
                  <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>
                    Điểm
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={q.points}
                    onChange={(e) =>
                      updateShort(q.id, { points: Number(e.target.value) || 0 })
                    }
                    style={{ width: "5rem" }}
                    className="input"
                    disabled={disabled}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    style={{ marginLeft: "0.5rem" }}
                    onClick={() => removeQuestion("short", q.id)}
                    disabled={disabled}
                  >
                    Xóa
                  </button>
                </span>
              </div>
              <label className="label">Nội dung câu hỏi</label>
              <textarea
                className="textarea"
                value={q.question}
                onChange={(e) => updateShort(q.id, { question: e.target.value })}
                disabled={disabled}
              />
              <label className="label">Đáp số đúng</label>
              <input
                className="input"
                value={q.answer}
                onChange={(e) => updateShort(q.id, { answer: e.target.value })}
                disabled={disabled}
              />
            </div>
          ))}
        </section>
      )}

      {parts.essay.length > 0 && (
        <section>
          <h3>{PART_TITLES[3]}</h3>
          {parts.essay.map((q, i) => (
            <div key={q.id} className="q-block">
              <div className="q-head">
                <strong>Câu {i + 1}</strong>
                <span>
                  <label style={{ fontSize: "0.85rem", marginRight: "0.4rem" }}>
                    Điểm
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    value={q.points}
                    onChange={(e) =>
                      updateEssay(q.id, { points: Number(e.target.value) || 0 })
                    }
                    style={{ width: "5rem" }}
                    className="input"
                    disabled={disabled}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    style={{ marginLeft: "0.5rem" }}
                    onClick={() => removeQuestion("essay", q.id)}
                    disabled={disabled}
                  >
                    Xóa
                  </button>
                </span>
              </div>
              <label className="label">Nội dung câu hỏi</label>
              <textarea
                className="textarea"
                value={q.question}
                onChange={(e) => updateEssay(q.id, { question: e.target.value })}
                disabled={disabled}
              />
              <label className="label">Hướng dẫn chấm / Rubric</label>
              <textarea
                className="textarea"
                value={q.rubric ?? ""}
                onChange={(e) => updateEssay(q.id, { rubric: e.target.value })}
                disabled={disabled}
              />
            </div>
          ))}
        </section>
      )}

      {countQuestions(parts) === 0 && (
        <p className="muted">Đề này chưa có câu hỏi nào.</p>
      )}
    </div>
  );
}

/** Xem lại file gốc đã tải lên (PDF/ảnh) ngay trong tab Đề Gốc — thầy thấy
 *  được đồ thị, bảng biến thiên y như trong đề gốc, không cần mở file
 *  ngoài. Khung PDF cao cố định, cuộn bên trong nên file nhiều trang cũng
 *  không làm vỡ tab. File .docx không xem trước được ngay trong trình
 *  duyệt nên chỉ hiện tên + ghi chú. */
function SourceFilePreview({ files }: { files: SourceFileView[] }) {
  if (files.length === 0) return null;
  return (
    <div style={{ marginBottom: "1rem" }}>
      <p className="muted" style={{ fontSize: "0.9rem", marginBottom: "0.5rem" }}>
        File gốc đã tải lên — xem lại đề gốc tại đây (kéo xuống để xem từng
        trang):
      </p>
      {files.map((f, i) => (
        <div key={`${f.name}-${i}`} style={{ marginBottom: "0.75rem" }}>
          <p
            style={{
              fontSize: "0.9rem",
              fontWeight: 600,
              margin: "0 0 0.25rem",
            }}
          >
            {f.name}
          </p>
          {f.kind === "pdf" ? (
            <iframe
              title={`Đề gốc: ${f.name}`}
              src={f.url}
              style={{
                width: "100%",
                height: "70vh",
                border: "1px solid #d1d5db",
                borderRadius: "0.5rem",
                background: "#fff",
              }}
            />
          ) : f.kind === "image" ? (
            <img
              src={f.url}
              alt={`Đề gốc: ${f.name}`}
              style={{
                maxWidth: "100%",
                border: "1px solid #d1d5db",
                borderRadius: "0.5rem",
              }}
            />
          ) : f.images && f.images.length > 0 ? (
            <div>
              <p className="muted" style={{ fontSize: "0.9rem", margin: "0 0 0.5rem" }}>
                Hình vẽ lấy ra từ file Word ({f.images.length} hình, theo thứ
                tự trong đề):
              </p>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "0.75rem",
                  alignItems: "flex-start",
                }}
              >
                {f.images.map((img) => (
                  <figure key={img.name} style={{ margin: 0, maxWidth: "100%" }}>
                    <img
                      src={img.url}
                      alt={`Hình trong đề gốc: ${img.name}`}
                      style={{
                        maxWidth: "100%",
                        border: "1px solid #d1d5db",
                        borderRadius: "0.5rem",
                        background: "#fff",
                      }}
                    />
                    <figcaption
                      className="muted"
                      style={{ fontSize: "0.8rem", textAlign: "center" }}
                    >
                      {img.name}
                    </figcaption>
                  </figure>
                ))}
              </div>
              {f.wmfCount ? (
                <p className="muted" style={{ fontSize: "0.9rem" }}>
                  Ngoài ra còn {f.wmfCount} hình/công thức dạng WMF không xem
                  trước được trong trình duyệt (công thức MathType đã được bóc
                  thành LaTeX trong văn bản đề gốc bên dưới).
                </p>
              ) : null}
            </div>
          ) : f.wmfCount ? (
            <p className="muted" style={{ fontSize: "0.9rem" }}>
              File Word {f.name} có {f.wmfCount} hình/công thức dạng WMF
              không xem trước được trong trình duyệt (công thức MathType đã
              được bóc thành LaTeX trong văn bản đề gốc bên dưới). Muốn xem
              hình vẽ, thầy lưu file thành PDF rồi tải lên lại.
            </p>
          ) : (
            <p className="muted" style={{ fontSize: "0.9rem" }}>
              Không xem trước được file {f.name} — chỉ xem trước được file PDF,
              ảnh và hình nhúng trong file Word.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

export default function ResultTabs({
  sourceText,
  sourceFiles,
  exams,
  selectedExamId,
  onSelectExam,
  onPartsChange,
  onTitleChange,
  activeTab,
  onTabChange,
  disabled,
}: ResultTabsProps) {
  const [compareExamId, setCompareExamId] = useState<string | null>(null);
  const selectedExam =
    exams.find((e) => e.id === selectedExamId) ?? exams[0] ?? null;
  const compareExam =
    exams.find((e) => e.id === (compareExamId ?? selectedExamId)) ??
    exams[0] ??
    null;

  const tabs: { id: ResultTabId; label: string }[] = [
    { id: "source", label: "1. Đề Gốc Nguồn" },
    { id: "generated", label: "2. Đề Thi Tương Tự" },
    { id: "compare", label: "3. So Sánh Đối Chiếu" },
  ];

  return (
    <div>
      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab ${activeTab === t.id ? "active" : ""}`}
            onClick={() => onTabChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === "source" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Đề gốc nguồn</h3>
          <SourceFilePreview files={sourceFiles ?? []} />
          {sourceText.trim() ? (
            <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}>
              <MathText text={sourceText} />
            </div>
          ) : (
            <p className="muted">
              Chưa có đề gốc. Hãy tải file hoặc nhập văn bản ở mục “Nạp Đề Gốc
              &amp; Bài Tập Mẫu” phía trên.
            </p>
          )}
        </div>
      )}

      {activeTab === "generated" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Đề thi tương tự đã sinh</h3>
          {exams.length === 0 ? (
            <p className="muted">
              Chưa có đề nào được sinh. Nạp đề gốc, chọn cấu hình rồi bấm “Bắt
              đầu tạo đề tương tự”.
            </p>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginBottom: "0.75rem",
                }}
              >
                {exams.map((e, i) => (
                  <button
                    key={e.id}
                    type="button"
                    className={`tab ${selectedExam?.id === e.id ? "active" : ""}`}
                    onClick={() => onSelectExam(e.id)}
                  >
                    Đề {i + 1}
                    {e.subject ? ` — ${e.subject}` : ""}
                  </button>
                ))}
              </div>
              {selectedExam && (
                <>
                  <label className="label">Tên đề</label>
                  <input
                    className="input"
                    value={selectedExam.title}
                    onChange={(e) =>
                      onTitleChange(selectedExam.id, e.target.value)
                    }
                    disabled={disabled}
                  />
                  <p className="muted" style={{ fontSize: "0.9rem" }}>
                    {countQuestions(selectedExam.parts)} câu hỏi — sửa trực
                    tiếp từng câu bên dưới, rồi bấm “Lưu” để ghi lại.
                  </p>
                  <EditableParts
                    parts={selectedExam.parts}
                    onChange={(parts) => onPartsChange(selectedExam.id, parts)}
                    disabled={disabled}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === "compare" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "0.75rem",
          }}
        >
          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0 }}>Đề gốc</h3>
            <div
              style={{
                maxHeight: "70vh",
                overflowY: "auto",
                whiteSpace: "pre-wrap",
                lineHeight: 1.7,
              }}
            >
              {sourceText.trim() ? (
                <MathText text={sourceText} />
              ) : (
                <p className="muted">Chưa có đề gốc.</p>
              )}
            </div>
          </div>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3 style={{ marginTop: 0 }}>Đề tương tự</h3>
            {exams.length === 0 ? (
              <p className="muted">Chưa có đề tương tự để so sánh.</p>
            ) : (
              <>
                <select
                  className="select"
                  value={compareExam?.id ?? ""}
                  onChange={(e) => setCompareExamId(e.target.value)}
                  style={{ marginBottom: "0.75rem" }}
                >
                  {exams.map((e, i) => (
                    <option key={e.id} value={e.id}>
                      Đề {i + 1} — {e.title}
                    </option>
                  ))}
                </select>
                <div style={{ maxHeight: "70vh", overflowY: "auto" }}>
                  {compareExam && <PartsView parts={compareExam.parts} />}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
