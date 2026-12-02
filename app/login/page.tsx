import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isDbConfigured } from "@/lib/db";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "Tên đăng nhập hoặc mật khẩu không đúng.",
  db: "Cơ sở dữ liệu chưa được cấu hình. Vui lòng liên hệ quản trị viên.",
  required: "Vui lòng nhập tên đăng nhập và mật khẩu.",
};

/** Trang đăng nhập giáo viên. Đã đăng nhập thì chuyển về trang chủ. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; registered?: string }>;
}) {
  const session = await getSession();
  if (session) redirect("/");

  const params = await searchParams;
  const errorMsg = params.error
    ? (ERROR_MESSAGES[params.error] ?? "Đã xảy ra lỗi, vui lòng thử lại.")
    : null;

  const dbError = !isDbConfigured();

  return (
    <div style={{ maxWidth: 480, margin: "0 auto" }}>
      <h1>Đăng nhập — Tạo Đề Thi Tương Tự</h1>
      <p className="muted">
        Dành cho giáo viên tạo đề thi tương tự bằng AI, xuất Word và quản lý
        lịch sử đề đã sinh.
      </p>

      {params.registered === "1" && (
        <div className="alert alert-ok">
          Tạo tài khoản thành công. Hãy đăng nhập bằng tài khoản vừa tạo.
        </div>
      )}
      {dbError && (
        <div className="alert alert-error">
          Cơ sở dữ liệu chưa được cấu hình (thiếu DATABASE_URL). Hãy tạo
          database Neon và khai báo biến môi trường DATABASE_URL trước khi đăng
          nhập.
        </div>
      )}

      <div className="card">
        <LoginForm initialError={errorMsg} />
      </div>

      <p>
        <Link href="/">← Quay lại Trang chủ</Link>
      </p>
      <p className="alert alert-info">
        Chưa có tài khoản? <Link href="/register">Đăng ký tài khoản mới</Link>{" "}
        — tài khoản đầu tiên trong hệ thống sẽ là quản trị viên.
      </p>
    </div>
  );
}
