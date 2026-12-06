// File gốc đã tải lên — chỉ dùng để XEM LẠI đề gốc (đồ thị, bảng biến
// thiên, hình vẽ trong PDF/ảnh), vì chữ bóc tách ra không bao giờ mang
// theo hình. File chỉ nằm ở trình duyệt, không tải lên máy chủ để lưu trữ:
// mỗi File được cấp một blob URL tạm để nhúng xem trước, và phải thu hồi
// khi file bị xóa (Xóa) hoặc không còn hiển thị nữa.

export interface SourceFileView {
  /** Tên file hiển thị, ví dụ "123.pdf". */
  name: string;
  kind: "pdf" | "image" | "other";
  /** Blob URL tạm (URL.createObjectURL) — phải revoke khi file bị xóa. */
  url: string;
}

/**
 * Phân loại file theo MIME + đuôi tên (MIME của file tải lên đôi khi
 * trống, nên kiểm tra cả hai). Chỉ PDF và ảnh mới xem trước được ngay
 * trong trình duyệt; .docx thì không.
 */
export function classifySourceFile(file: {
  name: string;
  type: string;
}): SourceFileView["kind"] {
  const type = (file.type || "").toLowerCase();
  const name = file.name.toLowerCase();
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp|gif)$/.test(name))
    return "image";
  return "other";
}

/** Cấp blob URL xem trước cho mỗi file (chỉ gọi trong trình duyệt). */
export function createSourceFileViews(
  files: { name: string; type: string }[]
): SourceFileView[] {
  return files.map((f) => ({
    name: f.name,
    kind: classifySourceFile(f),
    url: URL.createObjectURL(f as unknown as Blob),
  }));
}

/** Thu hồi blob URL khi file bị xóa / không còn hiển thị nữa. */
export function revokeSourceFileViews(views: SourceFileView[]): void {
  for (const v of views) {
    try {
      URL.revokeObjectURL(v.url);
    } catch {
      // URL đã thu hồi hoặc không hợp lệ — bỏ qua.
    }
  }
}
