import { NextResponse } from "next/server";
import { getDb, isDbConfigured } from "./db";
import { dbUnavailableResponse } from "./teacher-guard";

/** Trả JSON thành công: { ok: true, ...data }. */
export function jsonOk(
  data: Record<string, unknown> = {},
  status = 200
): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status });
}

/** Trả JSON lỗi: { error: message }. */
export function jsonError(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/** Lấy DB hoặc trả về NextResponse 503 (để route return luôn). */
export function requireDb(): ReturnType<typeof getDb> | NextResponse {
  if (!isDbConfigured()) return dbUnavailableResponse(null);
  try {
    return getDb();
  } catch (e) {
    return dbUnavailableResponse(e);
  }
}

/** Kiểm tra một giá trị có phải NextResponse (lỗi) hay không. */
export function isErrorResponse(v: unknown): v is NextResponse {
  return v instanceof NextResponse;
}
