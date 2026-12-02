// Trạng thái lượt dùng thử / Pro của giáo viên hiện tại.
// GET -> { remaining, generationsUsed, isPro, proExpiresAt }

import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { teachers } from "@/lib/db/schema";
import { getDb } from "@/lib/db";
import { dbUnavailableResponse, requireTeacher } from "@/lib/teacher-guard";
import { checkTrialAllowed } from "@/lib/trials";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await requireTeacher();
  if (session instanceof Response) return session;
  let db;
  try {
    db = getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
  try {
    const rows = await db
      .select({
        generationsUsed: teachers.generationsUsed,
        proExpiresAt: teachers.proExpiresAt,
      })
      .from(teachers)
      .where(eq(teachers.id, session.id))
      .limit(1);
    const teacher = rows[0];
    if (!teacher) {
      return NextResponse.json(
        { error: "Không tìm thấy tài khoản." },
        { status: 404 }
      );
    }
    const trial = checkTrialAllowed({
      proExpiresAt: teacher.proExpiresAt,
      generationsUsed: teacher.generationsUsed,
    });
    return NextResponse.json({
      remaining: trial.remaining,
      generationsUsed: teacher.generationsUsed ?? 0,
      isPro: trial.isPro,
      proExpiresAt: teacher.proExpiresAt,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Không đọc được lượt dùng thử." },
      { status: 500 }
    );
  }
}
