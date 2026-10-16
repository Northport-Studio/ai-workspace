/**
 * Saving a workspace file to this computer. The file route shows pictures,
 * video, audio and PDFs in the page; `download=1` makes it send them as an
 * attachment too. The API is another origin, so the `download` attribute of a
 * link alone is not enough: the browser ignores it there.
 */

/** The address that saves the file `url` (the API's `/file` route) instead of showing it. */
export function downloadUrl(url: string): string {
	try {
		const parsed = new URL(url, globalThis.location?.href);
		parsed.searchParams.set("download", "1");
		return parsed.href;
	} catch {
		return url;
	}
}

/** Saves the file at `url` under `name`. */
export function saveFile(url: string, name: string): void {
	const link = document.createElement("a");
	link.href = downloadUrl(url);
	link.download = name;
	link.rel = "noopener";
	link.click();
}
