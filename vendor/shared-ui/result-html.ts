/** Result text is user-editable (vault files, extras), so escape it before adding the bold and line breaks. */
export function toHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*\*([^*]*)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
}
