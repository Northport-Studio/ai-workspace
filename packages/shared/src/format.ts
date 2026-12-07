/** `1 file` / `3 files`: a count with its noun; `many` defaults to the noun plus `s`. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * A file size: `812 B`, `4.2 KB` (one decimal under 10 KB), `37 KB`, `3.4 MB`. Anything that is not a size (not a
 * finite number, or below zero) reads as `empty`.
 */
export function formatBytes(bytes: unknown, empty = ""): string {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return empty;
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
