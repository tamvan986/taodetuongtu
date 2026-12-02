import { redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, isDbConfigured } from "@/lib/db";
import { teachers } from "@/lib/db/schema";
import AccountsClient, { type PublicTeacher } from "./AccountsClient";

export const dynamic = "force-dynamic";

/** Trang quản lý tài khoản giáo viên — chỉ quản trị viên. */
export default async function AdminAccountsPage() {
  const session = await getSession();
  if (!session || session.role !== "admin") redirect("/login");

  let initialTeachers: PublicTeacher[] = [];
  let dbError: string | null = null;
  if (!isDbConfigured()) {
    dbError =
      "Cơ sở dữ liệu chưa được cấu hình (thiếu DATABASE_URL). Hãy tạo database Neon và khai báo biến môi trường DATABASE_URL.";
  } else {
    try {
      const db = getDb();
      const rows = await db.select().from(teachers).orderBy(asc(teachers.id));
      initialTeachers = rows.map((t) => ({
        id: t.id,
        username: t.username,
        name: t.name,
        role: t.role,
        isActive: t.isActive,
        generationsUsed: t.generationsUsed,
        proExpiresAt: t.proExpiresAt ? t.proExpiresAt.toISOString() : null,
        createdAt: t.createdAt.toISOString(),
      }));
    } catch (err) {
      console.error("[admin/accounts] Lỗi tải danh sách:", err);
      dbError = "Không tải được danh sách tài khoản, vui lòng thử lại sau.";
    }
  }

  return (
    <div>
      <h1>Quản lý tài khoản</h1>
      <p className="muted">
        Tạo tài khoản cho giáo viên, đổi mật khẩu, phân quyền, khóa/mở khóa,
        kích hoạt Pro và xóa tài khoản.
      </p>
      {dbError ? (
        <div className="alert alert-error">{dbError}</div>
      ) : (
        <AccountsClient
          initialTeachers={initialTeachers}
          currentUserId={session.id}
        />
      )}
    </div>
  );
}
