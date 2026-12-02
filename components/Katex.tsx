"use client";

import katex from "katex";
import { useMemo } from "react";
import { splitTikzSegments } from "@/lib/tikz-plot";
import { TikzFigure } from "./TikzFigure";

export function Katex({
  math,
  block = false,
}: {
  math: string;
  block?: boolean;
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(math, {
        displayMode: block,
        throwOnError: false,
      });
    } catch {
      return math;
    }
  }, [math, block]);
  if (block) {
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Render văn bản có công thức $...$ / $$...$$ lẫn trong chữ và khối mã
 * ```tikz ... ``` (hiển thị thành hình vẽ thật qua TikzFigure).
 * Khối TikZ được tách TRƯỚC khi tách công thức $...$, vì mã TikZ có thể
 * chứa $...$ trong nhãn điểm (vd $(-1;3)$) — không được đưa vào KaTeX.
 */
export function MathText({ text }: { text: string }) {
  const parts = useMemo(() => {
    const out: {
      key: number;
      kind: "text" | "math" | "block" | "tikz";
      value: string;
    }[] = [];
    let i = 0;
    for (const seg of splitTikzSegments(text)) {
      if (seg.kind === "tikz") {
        out.push({ key: i++, kind: "tikz", value: seg.value });
        continue;
      }
      const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(seg.value)) !== null) {
        if (m.index > last) {
          out.push({ key: i++, kind: "text", value: seg.value.slice(last, m.index) });
        }
        if (m[1] !== undefined) {
          out.push({ key: i++, kind: "block", value: m[1] });
        } else {
          out.push({ key: i++, kind: "math", value: m[2] });
        }
        last = m.index + m[0].length;
      }
      if (last < seg.value.length) {
        out.push({ key: i++, kind: "text", value: seg.value.slice(last) });
      }
    }
    return out;
  }, [text]);
  return (
    <>
      {parts.map((p) =>
        p.kind === "tikz" ? (
          <TikzFigure key={p.key} code={p.value} />
        ) : p.kind === "text" ? (
          <span key={p.key}>{p.value}</span>
        ) : (
          <Katex key={p.key} math={p.value} block={p.kind === "block"} />
        )
      )}
    </>
  );
}
