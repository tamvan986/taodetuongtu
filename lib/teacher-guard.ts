import { NextResponse } from "next/server";
import { getSession, type SessionTeacher } from "./auth";

/**
 * Kết quả của requireTeacher / requireAdmin:
 * - thành công: { session, error: null }
 * - thất bại: { session: null, error: Response } — route chỉ việc `return error`.
 */
export type GuardResult =
  | { session: SessionTeacher; error: null }
  | { session: null; error: NextResponse };

/**
 * Yêu cầu đã đăng nhập, nếu chưa thì trả Response 401.
 * Cách dùng trong route:
 *   const r = await requireTeacher();
 *   if (r instanceof NextResponse) return r; // chưa đăng nhập (401)
 *   const session = r; // SessionTeacher
 */
export async function requireTeacher(): Promise<
  SessionTeacher | NextResponse
> {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Bạn chưa đăng nhập. Vui lòng đăng nhập lại." },
      { status: 401 }
    );
  }
  return session;
}

/** Yêu cầu quyền quản trị viên, nếu không đủ quyền thì trả Response 401/403. */
export async function requireAdmin(): Promise<GuardResult> {
  const session = await getSession();
  if (!session) {
    return {
      session: null,
      error: NextResponse.json(
        { error: "Bạn chưa đăng nhập. Vui lòng đăng nhập lại." },
        { status: 401 }
      ),
    };
  }
  if (session.role !== "admin") {
    return {
      session: null,
      error: NextResponse.json(
        { error: "Chỉ quản trị viên mới được thực hiện thao tác này." },
        { status: 403 }
      ),
    };
  }
  return { session, error: null };
}

/**
 * Response 503 khi DATABASE_URL chưa được cấu hình (getDb() ném lỗi).
 * Nhận lỗi từ getDb() và trả kèm thông báo rõ ràng cho người dùng.
 */
export function dbUnavailableResponse(err: unknown): NextResponse {
  return NextResponse.json(
    {
      error:
        err instanceof Error
          ? err.message
          : "Cơ sở dữ liệu chưa được cấu hình (thiếu DATABASE_URL).",
    },
    { status: 503 }
  );
}
