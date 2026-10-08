/** What the settings tabs print: sizes, shares and limits, in the same words everywhere. */

const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** `0 B`, `820 MB`, `1.2 GB`: binary steps, one decimal below ten. Null (not measured) is "None". */
export function bytes(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) return "None";
	let n = Math.max(0, value);
	let unit = 0;
	while (n >= 1024 && unit < UNITS.length - 1) {
		n /= 1024;
		unit++;
	}
	return `${unit === 0 || n >= 10 ? Math.round(n) : Number(n.toFixed(1))} ${UNITS[unit]}`;
}

/** `38%`, `212%`; under ten with one decimal. */
export function percent(value: number | null | undefined): string {
	if (value === null || value === undefined || !Number.isFinite(value)) return "None";
	return `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)}%`;
}

/** `1 core`, `2.5 cores`. */
export const cores = (value: number): string => `${Number(value.toFixed(2))} ${value === 1 ? "core" : "cores"}`;

/** Megabytes, as the API stores a memory limit, to the gigabytes the field shows; and back. */
export const mbToGb = (mb: number | null): number | null => (mb === null ? null : Number((mb / 1024).toFixed(2)));
export const gbToMb = (gb: number | null): number | null => (gb === null ? null : Math.max(256, Math.round(gb * 1024)));

/** `↓ 1.2 GB  ↑ 340 MB`, or nothing when neither was measured. */
export function network(rx: number | null, tx: number | null): string {
	if (rx === null && tx === null) return "";
	return `↓ ${bytes(rx)}  ↑ ${bytes(tx)}`;
}
