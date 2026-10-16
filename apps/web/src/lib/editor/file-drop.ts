/**
 * Files dragged in from the computer. The browser hands the editor their bytes (`Files`) and, from many file
 * managers, their `file://` addresses as `text/uri-list` too; the editor would type those in as a link that opens
 * nowhere but on the sender's machine. The bytes are uploaded instead, and a drag that brings only addresses is refused.
 */

/** Whether a `text/uri-list` names only files on the sender's machine. Comment lines (`#`) do not count. */
export function onlyLocalFiles(uriList: string): boolean {
	const uris = uriList
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith("#"));
	return uris.length > 0 && uris.every((uri) => /^file:/i.test(uri));
}

/**
 * What the editor does with a drop before it reads its text: `upload` when it carries files (the page's drop handler
 * uploads them), `refuse` when it carries only local addresses that cannot be read, else `text` (leave it to the editor).
 */
export function fileDrop(data: Pick<DataTransfer, "types" | "getData"> | null): "upload" | "refuse" | "text" {
	if (!data) return "text";
	if ([...data.types].includes("Files")) return "upload";
	if ([...data.types].includes("text/uri-list") && onlyLocalFiles(data.getData("text/uri-list"))) return "refuse";
	return "text";
}
