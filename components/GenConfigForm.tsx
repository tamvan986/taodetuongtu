"use client";

import {
  DEFAULT_MATRIX,
  GRADES,
  SUBJECTS,
  type GenConfig,
} from "@/lib/exam-types";

interface GenConfigFormProps {
  /** Cấu hình do trang cha giữ — form này chỉ hiển thị và báo thay đổi. */
  value: GenConfig;
  onChange: (next: GenConfig) => void;
  disabled?: boolean;
}

const DIFFICULTY_OPTIONS = [
  { value: "same", label: "Giữ nguyên như đề gốc" },
  { value: "easier", label: "Dễ hơn đề gốc" },
  { value: "harder", label: "Khó hơn đề gốc" },
  { value: "advanced", label: "Nâng cao" },
] as const;

const SIMILARITY_OPTIONS = [
  { value: "numbers", label: "Đổi số liệu", hint: "Giữ nguyên dạng câu, chỉ đổi số" },
  { value: "same-type", label: "Cùng dạng", hint: "Cùng dạng câu, đổi số và bối cảnh" },
  { value: "new", label: "Mới hoàn toàn", hint: "Dạng câu mới, cùng kiến thức" },
] as const;

const TIKZ_OPTIONS = [
  { value: "auto", label: "Tự động", hint: "AI tự quyết có vẽ hình hay không" },
  { value: "force", label: "Bắt buộc", hint: "Luôn vẽ hình TikZ khi có thể" },
  { value: "none", label: "Không", hint: "Không vẽ hình" },
] as const;

const QUESTION_TYPE_OPTIONS = [
  { value: "auto", label: "Tự động (AI chọn)" },
  { value: "mcq", label: "Trắc nghiệm nhiều lựa chọn" },
  { value: "tf", label: "Đúng / Sai" },
  { value: "short", label: "Trả lời ngắn" },
  { value: "essay", label: "Tự luận" },
] as const;

const MATRIX_PRESETS = [
  {
    label: "Đề Giữa kì / Cuối kì (21 câu có Tự luận)",
    matrix: { mcq: 12, tf: 4, short: 4, essay: 1 },
  },
  {
    label: "Đề Tốt nghiệp 2025 (22 câu chuẩn Bộ)",
    matrix: { mcq: 12, tf: 4, short: 6, essay: 0 },
  },
] as const;

function RadioPills<T extends string>({
  name,
  options,
  value,
  onPick,
  disabled,
}: {
  name: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onPick: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
      {options.map((o) => (
        <label
          key={o.value}
          title={o.hint}
          style={{
            border: `1px solid ${value === o.value ? "#2563eb" : "#d1d5db"}`,
            background: value === o.value ? "#eff6ff" : "#fff",
            color: value === o.value ? "#1e40af" : "#111827",
            borderRadius: "0.5rem",
            padding: "0.45rem 0.8rem",
            cursor: disabled ? "not-allowed" : "pointer",
            fontSize: "0.95rem",
            opacity: disabled ? 0.6 : 1,
          }}
        >
          <input
            type="radio"
            name={name}
            checked={value === o.value}
            onChange={() => onPick(o.value)}
            disabled={disabled}
            style={{ marginRight: "0.35rem" }}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export default function GenConfigForm({
  value,
  onChange,
  disabled,
}: GenConfigFormProps) {
  function patch(p: Partial<GenConfig>) {
    onChange({ ...value, ...p });
  }
  function patchMatrix(p: Partial<{ mcq: number; tf: number; short: number; essay: number }>) {
    onChange({
      ...value,
      matrix: { ...(value.matrix ?? DEFAULT_MATRIX), ...p },
    });
  }

  const isSingle = value.mode === "single";
  /** GenConfig.matrix là optional trong lib/exam-types — mặc định khi thiếu. */
  const matrix = value.matrix ?? DEFAULT_MATRIX;

  return (
    <div>
      <div className="form-row">
        <div>
          <label className="label">Môn học</label>
          <select
            className="select"
            value={value.subject}
            onChange={(e) => patch({ subject: e.target.value })}
            disabled={disabled}
          >
            <option value="">Tự nhận diện (AI tự nhận diện)</option>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Lớp</label>
          <select
            className="select"
            value={value.grade}
            onChange={(e) => patch({ grade: e.target.value })}
            disabled={disabled}
          >
            <option value="">Tự nhận diện</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                Khối {g}
              </option>
            ))}
          </select>
        </div>
        <div style={{ flex: 2 }}>
          <label className="label">Chủ đề / Chương</label>
          <input
            className="input"
            value={value.topic}
            onChange={(e) => patch({ topic: e.target.value })}
            placeholder='Ví dụ: Chương 2: Lượng giác'
            disabled={disabled}
          />
        </div>
      </div>

      <label className="label">Chế độ sinh</label>
      <RadioPills
        name="gen-mode"
        value={value.mode}
        onPick={(mode) => patch({ mode })}
        disabled={disabled}
        options={[
          { value: "full", label: "Nguyên đề thi" },
          { value: "single", label: "Câu lẻ / 1-2 bài" },
        ]}
      />

      {isSingle && (
        <div className="form-row" style={{ marginTop: "0.5rem" }}>
          <div>
            <label className="label">Dạng câu hỏi mục tiêu</label>
            <select
              className="select"
              value={value.questionType ?? "auto"}
              onChange={(e) =>
                patch({
                  questionType: e.target.value as GenConfig["questionType"],
                })
              }
              disabled={disabled}
            >
              {QUESTION_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Số bài cần sinh</label>
            <input
              className="input"
              type="number"
              min={1}
              max={20}
              value={value.singleCount ?? 3}
              onChange={(e) =>
                patch({
                  singleCount: Math.min(
                    20,
                    Math.max(1, Number(e.target.value) || 3)
                  ),
                })
              }
              disabled={disabled}
            />
          </div>
        </div>
      )}

      {!isSingle && (
        <>
          <label className="label">Cấu trúc đề</label>
          <RadioPills
            name="gen-structure"
            value={value.structure}
            onPick={(structure) => patch({ structure })}
            disabled={disabled}
            options={[
              { value: "same", label: "Tạo y hệt cấu trúc đề gốc" },
              { value: "matrix", label: "Tùy chỉnh số câu theo ma trận" },
            ]}
          />

          {value.structure === "matrix" && (
            <div style={{ marginTop: "0.75rem" }}>
              <div className="form-row">
                <div>
                  <label className="label">Trắc nghiệm (Phần I)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={50}
                    value={matrix.mcq}
                    onChange={(e) =>
                      patchMatrix({ mcq: Math.max(0, Number(e.target.value) || 0) })
                    }
                    disabled={disabled}
                  />
                </div>
                <div>
                  <label className="label">Đúng/Sai (Phần II)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={20}
                    value={matrix.tf}
                    onChange={(e) =>
                      patchMatrix({ tf: Math.max(0, Number(e.target.value) || 0) })
                    }
                    disabled={disabled}
                  />
                </div>
                <div>
                  <label className="label">Trả lời ngắn (Phần III)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={20}
                    value={matrix.short}
                    onChange={(e) =>
                      patchMatrix({ short: Math.max(0, Number(e.target.value) || 0) })
                    }
                    disabled={disabled}
                  />
                </div>
                <div>
                  <label className="label">Tự luận (Phần IV)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={10}
                    value={matrix.essay}
                    onChange={(e) =>
                      patchMatrix({ essay: Math.max(0, Number(e.target.value) || 0) })
                    }
                    disabled={disabled}
                  />
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginTop: "0.5rem",
                }}
              >
                {MATRIX_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      patch({ structure: "matrix", matrix: { ...p.matrix } })
                    }
                    disabled={disabled}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    patch({ structure: "matrix", matrix: { ...DEFAULT_MATRIX } })
                  }
                  disabled={disabled}
                >
                  Về ma trận mặc định ({DEFAULT_MATRIX.mcq}/{DEFAULT_MATRIX.tf}/
                  {DEFAULT_MATRIX.short}/{DEFAULT_MATRIX.essay})
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <label className="label">Độ khó</label>
      <RadioPills
        name="gen-difficulty"
        value={value.difficulty}
        onPick={(difficulty) => patch({ difficulty })}
        disabled={disabled}
        options={DIFFICULTY_OPTIONS}
      />

      <label className="label">Mức tương tự</label>
      <RadioPills
        name="gen-similarity"
        value={value.similarity}
        onPick={(similarity) => patch({ similarity })}
        disabled={disabled}
        options={SIMILARITY_OPTIONS}
      />

      <label className="label">Vẽ hình TikZ</label>
      <RadioPills
        name="gen-tikz"
        value={value.tikz}
        onPick={(tikz) => patch({ tikz })}
        disabled={disabled}
        options={TIKZ_OPTIONS}
      />

      {!isSingle && (
        <div className="form-row">
          <div>
            <label className="label">Số đề tương tự (1–5)</label>
            <input
              className="input"
              type="number"
              min={1}
              max={5}
              value={value.count}
              onChange={(e) =>
                patch({
                  count: Math.min(5, Math.max(1, Number(e.target.value) || 1)),
                })
              }
              disabled={disabled}
            />
          </div>
          <div>
            <label className="label">Thời gian làm bài (phút)</label>
            <input
              className="input"
              type="number"
              min={5}
              max={300}
              value={value.durationMinutes}
              onChange={(e) =>
                patch({ durationMinutes: Number(e.target.value) || 90 })
              }
              disabled={disabled}
            />
          </div>
        </div>
      )}

      <div className="form-row">
        <div>
          <label className="label">Đầu đề trường / kỳ thi</label>
          <input
            className="input"
            value={value.schoolHeader}
            onChange={(e) => patch({ schoolHeader: e.target.value })}
            disabled={disabled}
          />
        </div>
        <div>
          <label className="label">Tên đề thi</label>
          <input
            className="input"
            value={value.examTitle}
            onChange={(e) => patch({ examTitle: e.target.value })}
            disabled={disabled}
          />
        </div>
      </div>

      <label className="label">Yêu cầu thêm</label>
      <textarea
        className="textarea"
        value={value.extraRequirements}
        onChange={(e) => patch({ extraRequirements: e.target.value })}
        placeholder="Ví dụ: chỉ dùng kiến thức trong chương 2; câu khó không quá 20%; ưu tiên bài toán thực tế..."
        disabled={disabled}
      />

      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={value.includeSolutions}
          onChange={(e) => patch({ includeSolutions: e.target.checked })}
          disabled={disabled}
        />
        Kèm hướng dẫn giải chi tiết &amp; đáp án
      </label>
    </div>
  );
}
