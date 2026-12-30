/**
 * EXIF by `exiftool` in the box (plan A38). The paths go in on stdin as an argument file (`-@ -`), one per line and
 * each `./`-prefixed, so no file name is ever read as an option; `-json -n` prints one object per file with numbers
 * as numbers. Only the tags below are asked for, and only the fields of `PhotoEntry.exif` are kept from them.
 */
import type { PhotoEntry } from "@yard/shared/protocol";

/** What is asked for: dates, camera, exposure, size, GPS (composite, signed with `-n`), duration and the artist. */
export const EXIF_TAGS = [
	"DateTimeOriginal",
	"CreateDate",
	"OffsetTimeOriginal",
	"Make",
	"Model",
	"LensModel",
	"ISO",
	"ExposureTime",
	"FNumber",
	"FocalLength",
	"Orientation",
	"GPSLatitude",
	"GPSLongitude",
	"ImageWidth",
	"ImageHeight",
	"Duration",
	"Artist",
] as const;

/** The command; its stdin is `exiftoolStdin(paths)`. `-m` keeps minor warnings quiet, `-q -q` the rest. */
export const exiftoolArgv = (): string[] => ["exiftool", "-json", "-n", "-q", "-q", "-m", "-charset", "filename=utf8", ...EXIF_TAGS.map((t) => `-${t}`), "-@", "-"];

/** A name with a line break cannot go in an argument file: such files get no EXIF. */
export const exifSafe = (path: string): boolean => !/[\r\n]/.test(path);

export const exiftoolStdin = (paths: string[]): string => paths.map((p) => `./${p}\n`).join("");

export interface ExifRead {
	takenAt: string | null;
	width: number | null;
	height: number | null;
	durationMs: number | null;
	shotBy: string | null;
	exif: PhotoEntry["exif"];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : typeof v === "number" ? String(v) : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const int = (v: unknown): number | null => {
	const n = num(v);
	return n !== undefined && n > 0 && n < 1e9 ? Math.round(n) : null;
};

/**
 * `2026:05:01 10:12:33` (with `.123` and `+02:00` when there) as ISO 8601. Without an offset in the date or in
 * `OffsetTimeOriginal` the camera's local time is taken as UTC. Zero dates (`0000:00:00 …`) are none.
 */
export function exifDate(value: unknown, offset?: unknown): string | null {
	if (typeof value !== "string") return null;
	const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(value.trim());
	if (!m) return null;
	const [, y, mo, d, h, mi, s, frac, tz] = m;
	if (y === "0000" || mo === "00" || d === "00") return null;
	const zone = tz ?? (typeof offset === "string" && /^[+-]\d{2}:\d{2}$/.test(offset.trim()) ? offset.trim() : "Z");
	const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${frac ? frac.slice(0, 4) : ""}${zone === "Z" ? "Z" : zone.includes(":") ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`}`;
	return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** `0.004` → `1/250`, `2` → `2`. */
export function exposureText(seconds: number): string {
	if (seconds >= 1 || seconds <= 0) return String(Math.round(seconds * 10) / 10);
	return `1/${Math.round(1 / seconds)}`;
}

/** One file's object from `exiftool -json -n`. */
export function readExif(tags: Record<string, unknown>): ExifRead {
	const exif: NonNullable<PhotoEntry["exif"]> = {};
	const set = <K extends keyof typeof exif>(key: K, value: (typeof exif)[K] | undefined) => {
		if (value !== undefined) exif[key] = value;
	};
	set("make", str(tags.Make));
	set("model", str(tags.Model));
	set("lens", str(tags.LensModel));
	set("iso", num(tags.ISO));
	const exposure = num(tags.ExposureTime);
	set("exposure", exposure !== undefined ? exposureText(exposure) : undefined);
	set("aperture", num(tags.FNumber));
	set("focalLength", num(tags.FocalLength));
	set("orientation", num(tags.Orientation));
	const lat = num(tags.GPSLatitude);
	const lon = num(tags.GPSLongitude);
	if (lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) exif.gps = { lat, lon };
	const duration = num(tags.Duration);
	return {
		takenAt: exifDate(tags.DateTimeOriginal, tags.OffsetTimeOriginal) ?? exifDate(tags.CreateDate, tags.OffsetTimeOriginal),
		width: int(tags.ImageWidth),
		height: int(tags.ImageHeight),
		durationMs: duration !== undefined && duration > 0 ? Math.round(duration * 1000) : null,
		shotBy: str(tags.Artist) ?? null,
		exif: Object.keys(exif).length ? exif : null,
	};
}

/** `exiftool -json` output by path (the `./` taken off). Anything that is not its JSON is no EXIF at all. */
export function parseExiftool(stdout: string): Map<string, ExifRead> {
	const out = new Map<string, ExifRead>();
	let rows: unknown;
	try {
		rows = JSON.parse(stdout);
	} catch {
		return out;
	}
	if (!Array.isArray(rows)) return out;
	for (const row of rows) {
		if (!row || typeof row !== "object") continue;
		const source = (row as Record<string, unknown>).SourceFile;
		if (typeof source !== "string") continue;
		out.set(source.replace(/^\.\//, ""), readExif(row as Record<string, unknown>));
	}
	return out;
}
