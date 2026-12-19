const FRAME_START = "\uE200";
const VISUALIZE_START = `${FRAME_START}visualize\uE202`;
const VISUALIZE_FRAME = String.raw`${VISUALIZE_START}[^\uE200\uE201]*\uE201`;
const INCOMPLETE_VISUALIZE_FRAME = String.raw`${VISUALIZE_START}[^\r\n\uE200\uE201]*$`;
const VISUALIZE_FRAMES = new RegExp(
  String.raw`^ {0,3}${VISUALIZE_FRAME}[ \t]*(?:\r?\n(?:\r?\n)?|$)|${VISUALIZE_FRAME}|${INCOMPLETE_VISUALIZE_FRAME}`,
  "gmu",
);

/** Hide leaked visualization control frames while keeping the stored transcript intact. */
export function assistantMessageDisplayText(text: string, streaming: boolean): string {
  if (!text.includes(FRAME_START)) return text;

  const visible = text.replace(VISUALIZE_FRAMES, "");
  if (streaming) {
    const start = visible.lastIndexOf(FRAME_START);
    if (start !== -1 && VISUALIZE_START.startsWith(visible.slice(start))) {
      return visible.slice(0, start);
    }
  }
  return visible;
}
