import { brandedEmail, brandedText, escapeHtml, paragraph } from "@/lib/email/frame";
import { dayTitle, lineHeading, shownLines, SLOT_TIME, WORDS, type LineView } from "./day";

// "Email me my day" (board, screen 7; approved 17 Dec): the day as it's on the screen, to the
// owner's own login address. Everything the owner or the AI wrote is escaped. Pure.

const bubble = (text: string, mine: boolean) =>
  `<div style="margin:0 0 6px;padding:10px 14px;border-radius:14px;font-size:15px;line-height:1.5;color:#17140F;background:${mine ? "#FFF9EA" : "#F4F1E9"};border:1px solid ${mine ? "#F3DFA8" : "#F4F1E9"}">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`;

export function dayEmail(input: {
  weekday: number;
  lines: readonly LineView[];
  businessName: string | null;
  appUrl: string;
}): { subject: string; html: string; text: string } {
  const title = dayTitle(input.weekday);
  const lines = shownLines(input.lines).filter((l) => l.state === "ready");
  const hasPhoto = lines.some((l) => l.channel === "post" && l.photo);
  const parts = lines.map((l) => ({
    when: `${SLOT_TIME[l.slot]} · ${lineHeading(l, hasPhoto)}`,
    question: l.channel === "post" ? null : l.question,
    reply: l.reply,
    open: l.needsOwner && !l.reply,
  }));
  const button = {
    href: `${input.appUrl.replace(/\/$/, "")}/login?next=${encodeURIComponent("/connect/try")}`,
    label: WORDS.go,
  };
  const because = `trying Waggle for ${input.businessName || "your business"}`;
  return {
    subject: title,
    html: brandedEmail({
      eyebrow: { text: WORDS.preview, tone: "honey" },
      title,
      preheader: WORDS.made,
      businessName: input.businessName,
      bodyHtml:
        paragraph(WORDS.made) +
        parts
          .map(
            (p) =>
              `<p style="margin:14px 0 6px;font-size:13px;font-weight:600;color:#6B6458">${escapeHtml(p.when)}</p>` +
              (p.question ? bubble(p.question, false) : "") +
              (p.reply ? bubble(p.reply, true) : "") +
              (p.open ? paragraph(WORDS.wontGuess, { muted: true }) : ""),
          )
          .join("") +
        `<div style="height:14px"></div>`,
      button,
      because,
    }),
    text: brandedText({
      title,
      lines: [
        WORDS.made,
        ...parts.flatMap((p) => [
          "",
          p.when,
          ...(p.question ? [`- ${p.question}`] : []),
          ...(p.reply ? [`- ${p.reply}`] : []),
          ...(p.open ? [`- ${WORDS.wontGuess}`] : []),
        ]),
      ],
      button,
      because,
    }),
  };
}
