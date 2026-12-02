-- Migration viết tay cho app "Tạo Đề Thi Tương Tự".
-- Chạy trong Neon SQL Editor, hoặc bằng `npm run db:push` (cần drizzle.config.ts).
-- Tạo đủ 3 bảng: teachers, exams, generations.
-- KHÔNG dùng model đã ngừng hỗ trợ: model mặc định là gemini-3.8-flash.

CREATE TABLE IF NOT EXISTS "teachers" (
  "id" serial PRIMARY KEY NOT NULL,
  "username" varchar(64) NOT NULL,
  "password_hash" text NOT NULL,
  "name" varchar(128) NOT NULL,
  "role" varchar(16) DEFAULT 'teacher' NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "pro_expires_at" timestamp,
  "generations_used" integer DEFAULT 0 NOT NULL,
  "gemini_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "gemini_key_index" integer DEFAULT 0 NOT NULL,
  "gemini_model" varchar(32) DEFAULT 'gemini-3.8-flash' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "teachers_username_unique" UNIQUE("username")
);

CREATE TABLE IF NOT EXISTS "exams" (
  "id" serial PRIMARY KEY NOT NULL,
  "teacher_id" integer NOT NULL,
  "title" varchar(256) NOT NULL,
  "subject" varchar(32) DEFAULT 'Toán' NOT NULL,
  "grade" varchar(16) DEFAULT '12' NOT NULL,
  "topic" varchar(256) DEFAULT '' NOT NULL,
  "mode" varchar(16) DEFAULT 'full' NOT NULL,
  "source_type" varchar(16) DEFAULT 'text' NOT NULL,
  "source_text" text DEFAULT '' NOT NULL,
  "config" jsonb NOT NULL,
  "parts" jsonb DEFAULT '{"mcq":[],"tf":[],"short":[],"essay":[]}'::jsonb NOT NULL,
  "variants" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "exams_teacher_id_teachers_id_fk"
    FOREIGN KEY ("teacher_id") REFERENCES "teachers"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "exams_teacher_id_idx" ON "exams" ("teacher_id");

CREATE TABLE IF NOT EXISTS "generations" (
  "id" serial PRIMARY KEY NOT NULL,
  "teacher_id" integer NOT NULL,
  "exam_id" integer,
  "success" boolean DEFAULT false NOT NULL,
  "model" varchar(32) DEFAULT 'gemini-3.8-flash' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "generations_teacher_id_teachers_id_fk"
    FOREIGN KEY ("teacher_id") REFERENCES "teachers"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "generations_exam_id_exams_id_fk"
    FOREIGN KEY ("exam_id") REFERENCES "exams"("id")
    ON DELETE SET NULL ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "generations_teacher_id_idx" ON "generations" ("teacher_id");
