/*===== Download =====*/
// Browser-only: call it from an event handler, never during render.

/** Saves `text` as a file through a temporary link: the browser's own download, no server round trip. */
export function downloadText({ text, filename, type }: { text: string; filename: string; type: string }): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
