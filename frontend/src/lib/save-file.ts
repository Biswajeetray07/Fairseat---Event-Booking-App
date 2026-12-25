/** Long enough for slow browsers to start the download. */
const KEEP_MS = 60_000;

/** Saves a file that the app has already loaded, like clicking on a download link. */
export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_MS);
}
