import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion } from "../fs/layout.ts";
import type { Owner } from "../fs/ops.ts";
import { exifDate, exiftoolArgv, exiftoolStdin, parseExiftool } from "./exif.ts";
import { photoIndexFile, photoKindOf, scanPhotos } from "./index.ts";
import { thumbnail, thumbPath, vipsArgv } from "./thumbs.ts";

const owner: Owner = { uid: 0, gid: 0, chown: false };
let home: string;
let outside: string;

const put = (rel: string, data: string | Buffer) => {
	mkdirSync(join(home, rel, ".."), { recursive: true });
	writeFileSync(join(home, rel), data);
};
const codeOf = async (fn: () => Promise<unknown>): Promise<string | null> => {
	try {
		await fn();
		return null;
	} catch (err) {
		return (err as { code?: string }).code ?? String(err);
	}
};

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "yard-photos-"));
	outside = mkdtempSync(join(tmpdir(), "yard-photos-out-"));
	put(".yard/layout.json", JSON.stringify({ v: 2 }));
	forgetLayoutVersion(home);
	writeFileSync(join(outside, "secret.jpg"), "not yours");
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(home, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

/*
 * NOT real exiftool output: exiftool is not installed where these tests were written. The shape follows the
 * documented `exiftool -json -n` output (an array of objects keyed by tag name, `SourceFile` first, numbers as
 * numbers with -n). Replace with a captured fixture when a box with exiftool is available.
 */
const SAMPLE = JSON.stringify([
	{ SourceFile: "./photos/site-1.jpg", DateTimeOriginal: "2026:05:01 10:12:33", OffsetTimeOriginal: "+02:00", Make: "Canon", Model: "EOS R6", ISO: 400, ExposureTime: 0.004, FNumber: 5.6, FocalLength: 35, Orientation: 1, GPSLatitude: 51.5, GPSLongitude: -0.12, ImageWidth: 6000, ImageHeight: 4000, Artist: "Sam" },
	{ SourceFile: "./clips/walk.mp4", CreateDate: "0000:00:00 00:00:00", Duration: 12.5, ImageWidth: 1920, ImageHeight: 1080 },
]);

describe("exif", () => {
	test("argv never takes a path; stdin paths are ./-prefixed", () => {
		expect(exiftoolArgv().slice(-2)).toEqual(["-@", "-"]);
		expect(exiftoolStdin(["-rf.jpg", "a b.png"])).toBe("./-rf.jpg\n./a b.png\n");
	});
	test("dates", () => {
		expect(exifDate("2026:05:01 10:12:33", "+02:00")).toBe("2026-05-01T10:12:33+02:00");
		expect(exifDate("2026:05:01 10:12:33")).toBe("2026-05-01T10:12:33Z");
		expect(exifDate("0000:00:00 00:00:00")).toBeNull();
		expect(exifDate("garbage")).toBeNull();
	});
	test("parses the json by path", () => {
		const read = parseExiftool(SAMPLE);
		const site = read.get("photos/site-1.jpg");
		expect(site?.takenAt).toBe("2026-05-01T10:12:33+02:00");
		expect(site?.width).toBe(6000);
		expect(site?.shotBy).toBe("Sam");
		expect(site?.exif).toMatchObject({ make: "Canon", exposure: "1/250", aperture: 5.6, gps: { lat: 51.5, lon: -0.12 } });
		const walk = read.get("clips/walk.mp4");
		expect(walk?.takenAt).toBeNull();
		expect(walk?.durationMs).toBe(12500);
		expect(parseExiftool("Error: nope").size).toBe(0);
	});
});

describe("scanPhotos", () => {
	test("finds photos and videos, skips .yard and links, caches by size and time", async () => {
		put("photos/site-1.jpg", "jpeg bytes");
		put("clips/walk.mp4", "mp4 bytes");
		put("notes.txt", "not a photo");
		put(".yard/thumbs/abc-256.jpg", "a thumbnail");
		symlinkSync(join(outside, "secret.jpg"), join(home, "photos/escape.jpg"));
		let asked: string[] = [];
		const exif = async (paths: string[]) => {
			asked = paths;
			return parseExiftool(SAMPLE);
		};
		const first = await scanPhotos(home, owner, { exif });
		expect(first.photos.map((p) => p.path).sort()).toEqual(["clips/walk.mp4", "photos/site-1.jpg"]);
		expect(first.tools.exiftool).toBe(true);
		expect(asked.sort()).toEqual(["clips/walk.mp4", "photos/site-1.jpg"]);
		const site = first.photos.find((p) => p.path === "photos/site-1.jpg");
		expect(site?.sha256).toBe(new Bun.CryptoHasher("sha256").update("jpeg bytes").digest("hex"));
		expect(site?.takenAt).toBe("2026-05-01T10:12:33+02:00");
		// No date in the clip: its file time.
		expect(first.photos.find((p) => p.path === "clips/walk.mp4")?.takenAt).not.toBeNull();
		expect(JSON.parse(readFileSync(join(home, photoIndexFile(home)), "utf8")).v).toBe(1);

		asked = [];
		const second = await scanPhotos(home, owner, { exif });
		expect(asked).toEqual([]);
		expect(second.photos.length).toBe(2);
	});
	test("without exiftool nothing is cached, so the next scan reads again", async () => {
		put("photos/site-1.jpg", "jpeg bytes");
		const none = await scanPhotos(home, owner, { exif: async () => null });
		expect(none.tools.exiftool).toBe(false);
		expect(none.photos[0]?.exif).toBeNull();
		let asked = 0;
		await scanPhotos(home, owner, {
			exif: async (p) => {
				asked += p.length;
				return new Map();
			},
		});
		expect(asked).toBe(1);
	});
	test("kinds", () => {
		expect(photoKindOf("a/B.JPG")).toBe("photo");
		expect(photoKindOf("a.mov")).toBe("video");
		expect(photoKindOf("a.txt")).toBeNull();
	});
});

describe("thumbnail", () => {
	const fake = (write: boolean, code: number | null = 0) => {
		const calls: string[][] = [];
		return {
			calls,
			deps: {
				boxPath: (rel: string) => `/box/${rel}`,
				run: async (argv: string[]) => {
					calls.push(argv);
					if (write && code === 0) put(argv[5]!.replace(/^\/box\//, "").replace(/\[.*$/, ""), "thumb jpeg");
					return code;
				},
			},
		};
	};
	test("makes, then serves from the cache", async () => {
		put("photos/site-1.jpg", "jpeg bytes");
		const { calls, deps } = fake(true);
		const made = await thumbnail(home, owner, "photos/site-1.jpg", 256, deps);
		expect(made.cached).toBe(false);
		expect(Buffer.from(made.content, "base64").toString()).toBe("thumb jpeg");
		expect(calls[0]?.slice(0, 2)).toEqual(["vipsthumbnail", "/box/photos/site-1.jpg"]);
		const sha = new Bun.CryptoHasher("sha256").update("jpeg bytes").digest("hex");
		expect(readFileSync(join(home, thumbPath(home, sha, 256)), "utf8")).toBe("thumb jpeg");
		const again = await thumbnail(home, owner, "photos/site-1.jpg", 256, deps);
		expect(again.cached).toBe(true);
		expect(calls.length).toBe(1);
	});
	test("refuses links out of the jail, .yard, videos, and reports tool errors", async () => {
		symlinkSync(join(outside, "secret.jpg"), join(home, "escape.jpg"));
		put(".yard/thumbs/x-256.jpg", "cached");
		put("clip.mp4", "mp4");
		put("bad.jpg", "broken");
		const { calls, deps } = fake(true);
		expect(await codeOf(() => thumbnail(home, owner, "escape.jpg", 256, deps))).not.toBeNull();
		expect(await codeOf(() => thumbnail(home, owner, "../" + outside.split("/").pop() + "/secret.jpg", 256, deps))).not.toBeNull();
		expect(await codeOf(() => thumbnail(home, owner, ".yard/thumbs/x-256.jpg", 256, deps))).toBe("not_found");
		expect(await codeOf(() => thumbnail(home, owner, "clip.mp4", 256, deps))).toBe("not_supported");
		expect(await codeOf(() => thumbnail(home, owner, "missing.jpg", 256, deps))).toBe("not_found");
		expect(calls.length).toBe(0);
		expect(await codeOf(() => thumbnail(home, owner, "bad.jpg", 256, fake(false, null).deps))).toBe("tool_missing");
		expect(await codeOf(() => thumbnail(home, owner, "bad.jpg", 256, fake(false, 1).deps))).toBe("thumb_failed");
	});
	test("vips argv strips metadata", () => {
		expect(vipsArgv("/in.jpg", "/out.jpg", 1024)).toEqual(["vipsthumbnail", "/in.jpg", "--size", "1024x1024", "-o", "/out.jpg[Q=82,strip]"]);
	});
});
