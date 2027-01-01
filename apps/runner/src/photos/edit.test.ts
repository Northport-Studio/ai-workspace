import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion } from "../fs/layout.ts";
import type { Owner } from "../fs/ops.ts";
import { copyPathFor, editPhoto, keepRect, ORIGINALS_DIR, straightenScale } from "./edit.ts";

const owner: Owner = { uid: 0, gid: 0, chown: false };
let home: string;

const put = (rel: string, data: string) => {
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
	home = mkdtempSync(join(tmpdir(), "yard-photo-edit-"));
	put(".yard/layout.json", JSON.stringify({ v: 2 }));
	forgetLayoutVersion(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(home, { recursive: true, force: true });
});

/** A fake vips: an image is "W×H" text; rot swaps, rotate grows the canvas, crop writes the rectangle's size. */
const fakeVips = () => {
	const calls: string[][] = [];
	const local = (box: string) => box.replace(/^\/box\//, "").replace(/\[.*$/, "");
	const read = (box: string) => readFileSync(join(home, local(box)), "utf8").split("x").map(Number) as [number, number];
	return {
		calls,
		deps: {
			boxPath: (rel: string) => `/box/${rel}`,
			run: async (argv: string[]) => {
				calls.push(argv);
				if (argv[0] === "vipsheader") {
					const [w, h] = read(argv[3]!);
					return { code: 0, stdout: `${argv[2] === "width" ? w : h}\n` };
				}
				const [w, h] = read(argv[2]!);
				const out = local(argv[3]!);
				if (argv[1] === "rot") put(out, argv[4] === "d180" ? `${w}x${h}` : `${h}x${w}`);
				else if (argv[1] === "rotate") {
					const t = (Math.abs(Number(argv[4])) * Math.PI) / 180;
					put(out, `${Math.round(w * Math.cos(t) + h * Math.sin(t))}x${Math.round(w * Math.sin(t) + h * Math.cos(t))}`);
				} else if (argv[1] === "crop") put(out, `${argv[6]}x${argv[7]}`);
				return { code: 0, stdout: "" };
			},
		},
	};
};

describe("maths", () => {
	test("straighten scale", () => {
		expect(straightenScale(100, 100, 0)).toBe(1);
		expect(straightenScale(100, 100, 45)).toBeCloseTo(1 / Math.SQRT2, 6);
		expect(straightenScale(400, 300, -10)).toBeCloseTo(straightenScale(400, 300, 10), 9);
	});
	test("keep rect: the whole image, a crop, and a straightened centre", () => {
		expect(keepRect(400, 300, 400, 300, 0, null)).toEqual({ left: 0, top: 0, width: 400, height: 300 });
		expect(keepRect(400, 300, 400, 300, 0, { x: 0.5, y: 0, w: 0.5, h: 1 })).toEqual({ left: 200, top: 0, width: 200, height: 300 });
		const r = keepRect(100, 100, 141, 141, 45, null);
		expect(r.width).toBe(71);
		expect(r.left).toBe(35);
	});
	test("copy names", () => {
		expect(copyPathFor("photos/a.jpg", () => false)).toBe("photos/a-edited.jpg");
		expect(copyPathFor("a.jpg", (p) => p === "a-edited.jpg")).toBe("a-edited-2.jpg");
	});
});

describe("editPhoto", () => {
	test("copy: turns and crops, writes <name>-edited beside it, cleans up", async () => {
		put("photos/site.jpg", "400x300");
		const v = fakeVips();
		const out = await editPhoto(home, owner, { path: "photos/site.jpg", rotate: 90, straighten: 0, crop: { x: 0, y: 0, w: 1, h: 0.5 }, saveAs: "copy" }, v.deps);
		expect(out.path).toBe("photos/site-edited.jpg");
		expect(out.original).toBeNull();
		expect([out.width, out.height]).toEqual([300, 200]);
		expect(readFileSync(join(home, "photos/site.jpg"), "utf8")).toBe("400x300");
		expect(readFileSync(join(home, "photos/site-edited.jpg"), "utf8")).toBe("300x200");
		expect(v.calls.find((c) => c[1] === "crop")?.[3]).toMatch(/\[Q=92\]$/);
		const work = readdirSync(join(home, ".yard"), { recursive: true }).map(String);
		expect(work.some((p) => p.includes(".yard-tmp-"))).toBe(false);
	});
	test("replace keeps the original first", async () => {
		put("a.png", "200x100");
		const out = await editPhoto(home, owner, { path: "a.png", rotate: 0, straighten: 5, crop: null, saveAs: "replace" }, fakeVips().deps);
		expect(out.path).toBe("a.png");
		expect(out.original?.startsWith(`${ORIGINALS_DIR}/`)).toBe(true);
		expect(readFileSync(join(home, out.original!), "utf8")).toBe("200x100");
		expect(readFileSync(join(home, "a.png"), "utf8")).not.toBe("200x100");
	});
	test("refuses .yard, videos, unknown files and a missing vips", async () => {
		put(".yard/x.jpg", "1x1");
		put("b.jpg", "10x10");
		const base = { rotate: 0, straighten: 0, crop: null, saveAs: "copy" } as const;
		const v = fakeVips().deps;
		expect(await codeOf(() => editPhoto(home, owner, { ...base, path: ".yard/x.jpg" }, v))).toBe("not_found");
		expect(await codeOf(() => editPhoto(home, owner, { ...base, path: "clip.mp4" }, v))).toBe("not_supported");
		expect(await codeOf(() => editPhoto(home, owner, { ...base, path: "nope.jpg" }, v))).toBe("not_found");
		expect(await codeOf(() => editPhoto(home, owner, { ...base, path: "b.jpg" }, { ...v, run: async () => null }))).toBe("tool_missing");
		expect(existsSync(join(home, "b-edited.jpg"))).toBe(false);
	});
});
