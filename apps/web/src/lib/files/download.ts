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

/** A folder holds too much to zip in the browser: more files or bytes than this. */
export const FOLDER_MAX_FILES = 2000;
export const FOLDER_MAX_BYTES = 200 * 1024 * 1024;

/**
 * Saves a folder as `<name>.zip`: `paths` are its files (relative to the root `urlOf` reads), each fetched with the
 * person's cookies. For a project folder with no git (plan 11). Throws with a readable message.
 */
export async function saveFolder(paths: readonly string[], urlOf: (path: string) => string, name: string, prefix = ""): Promise<number> {
	const files = paths.filter((p) => !prefix || p.startsWith(`${prefix}/`));
	if (files.length === 0) throw new Error("The folder is empty.");
	if (files.length > FOLDER_MAX_FILES) throw new Error(`The folder has more than ${FOLDER_MAX_FILES} files: download it from a terminal instead.`);
	const { zipStore } = await import("./zip.ts");
	const entries: { name: string; data: Uint8Array }[] = [];
	let bytes = 0;
	for (const path of files) {
		const res = await fetch(urlOf(path), { credentials: "include" });
		if (!res.ok) throw new Error(`${path} could not be read (${res.status}).`);
		const data = new Uint8Array(await res.arrayBuffer());
		bytes += data.length;
		if (bytes > FOLDER_MAX_BYTES) throw new Error("The folder is over 200 MB: download it from a terminal instead.");
		entries.push({ name: `${name}/${prefix ? path.slice(prefix.length + 1) : path}`, data });
	}
	const url = URL.createObjectURL(new Blob([zipStore(entries)], { type: "application/zip" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `${name}.zip`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
	return entries.length;
}
