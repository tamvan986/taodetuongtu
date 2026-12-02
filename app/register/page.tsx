import Link from "next/link";
import { redirect } from "next/navigation";
import { count } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import RegisterForm from "./RegisterForm";

export const dynamic = "force-dynamic";

/**
 * Trang đăng ký tài khoản.
 * Tài khoản đầu tiên trong hệ thống thành quản trị viên,
 * các tài khoản sau là giáo viên. Đã đăng nhập thì về trang chủ.
 */
export default async function RegisterPage() {
  const session = await getSession();
  if (session) redirect("/");

  let dbError = false;
  let isFirstAccount = false;
  if (!isDbConfigured()) {
    dbError = true;
  } else {
    try {
      const db = getDb();
      const [{ n }] = await db.select({ n: count() }).from(teachers);
      isFirstAccount = n === 0;
    } catch {
      dbError = true;
    }
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto" }}>
      <h1>Đăng ký tài khoản — Tạo Đề Thi Tương Tự</h1>
      <p className="muted">
        {isFirstAccount
          ? "Hệ thống chưa có tài khoản nào — tài khoản này sẽ là quản trị viên, có quyền tạo tài khoản cho giáo viên khác và kích hoạt Pro."
          : "Mỗi giáo viên được 5 lượt sinh đề miễn phí. Muốn dùng không giới hạn, liên hệ quản trị viên để kích hoạt Pro."}
      </p>

      {dbError && (
        <div className="alert alert-error">
          Cơ sở dữ liệu chưa được cấu hình (thiếu DATABASE_URL). Hãy tạo
          database Neon và khai báo biến môi trường DATABASE_URL trước khi tạo
          tài khoản.
        </div>
      )}

      <div className="card">
        <RegisterForm isFirstAccount={isFirstAccount} />
      </div>

      <p>
        <Link href="/login">← Quay lại Đăng nhập</Link>
      </p>
    </div>
  );
}
