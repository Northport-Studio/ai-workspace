/** The shared helpers over the edge-case corpus: none of them may lose data or produce something unusable. */
import { describe, expect, test } from "bun:test";
import { BlockPath } from "./canvas/model.ts";
import { criterionKey, tickCriterion } from "./criteria.ts";
import { mimeFor, safeFileName } from "./files.ts";
import { slugify, titleFromInstructions } from "./slug.ts";
import { EDGE_FILE_NAMES, EDGE_IMAGES, EDGE_LONG_WORDS, EDGE_TEXT, EDGE_TITLES } from "./testing/edge-cases.ts";

describe("the corpus", () => {
	test("every case has a unique id and says why it is there", () => {
		for (const group of [EDGE_TEXT, EDGE_FILE_NAMES, EDGE_IMAGES]) {
			const ids = group.map((c) => c.id);
			expect(new Set(ids).size).toBe(ids.length);
			for (const c of group) expect(c.why.length).toBeGreaterThan(3);
		}
	});
});

describe("safeFileName", () => {
	for (const c of EDGE_FILE_NAMES) {
		test(`${c.id}: keeps its extension, is never empty, has no separators or leading dot`, () => {
			const name = safeFileName(c.value);
			expect(name.length).toBeGreaterThan(0);
			expect(name.length).toBeLessThanOrEqual(120);
			expect(name).not.toMatch(/[/\\]/);
			expect(name).not.toMatch(/^[.-]/);
			if (c.ext) expect(name.toLowerCase().endsWith(`.${c.ext}`)).toBe(true);
			// As the API stores an upload: a path a block may hold.
			expect(BlockPath.safeParse(`uploads/abcd1234-${name}`).success).toBe(true);
		});
	}

	test("a stem that cleans away becomes file, the extension stays", () => {
		expect(safeFileName("🎉🎉.png")).toBe("file.png");
		expect(safeFileName("..png")).toBe("file.png");
		expect(mimeFor(safeFileName("🎉🎉.png"))).toBe("image/png");
	});

	test("a long name loses the end of its stem, not its extension", () => {
		const name = safeFileName(`${"x".repeat(300)}.png`);
		expect(name).toBe(`${"x".repeat(116)}.png`);
	});

	test("ordinary names are left as they were", () => {
		expect(safeFileName("sketch.png")).toBe("sketch.png");
		expect(safeFileName("file.tar.gz")).toBe("file.tar.gz");
		expect(safeFileName("name with   spaces.PNG")).toBe("name-with-spaces.PNG");
		expect(safeFileName("日本語.png")).toBe("日本語.png");
		expect(safeFileName("README")).toBe("README");
		expect(safeFileName(".env")).toBe("env");
		expect(safeFileName("")).toBe("file");
	});

	test("every image fixture keeps an image type", () => {
		for (const img of EDGE_IMAGES.filter((i) => i.renders)) expect(mimeFor(safeFileName(img.file))).toMatch(/^image\//);
	});
});

describe("titles and slugs", () => {
	test("a dot inside a version does not end the title", () => {
		expect(titleFromInstructions("Release v2.0 of the app")).toBe("Release v2.0 of the app");
		expect(titleFromInstructions("Rewrite the banner. Keep it calm.")).toBe("Rewrite the banner");
		expect(titleFromInstructions("Fix it.")).toBe("Fix it");
	});

	test("accents become their plain letters", () => {
		expect(slugify("Ünïcödé façade")).toBe("unicode-facade");
	});

	for (const c of EDGE_TITLES) {
		test(`${c.id}: a title and a slug that hold up`, () => {
			const title = titleFromInstructions(c.value);
			expect(title.length).toBeGreaterThan(0);
			expect(title.length).toBeLessThanOrEqual(42);
			const slug = slugify(c.value, 24);
			// Empty is allowed: callers fall back to a fixed word (`task`, `workspace`).
			expect(slug).toMatch(/^([a-z0-9][a-z0-9-]*[a-z0-9]|[a-z0-9])?$/);
			expect(slug.length).toBeLessThanOrEqual(24);
		});
	}
});

describe("criteria", () => {
	for (const c of [...EDGE_TEXT.filter((t) => t.value.trim() && t.value.length < 1000)]) {
		test(`${c.id}: a criterion of it can be keyed and ticked`, () => {
			const line = c.value.replace(/\n/g, " ");
			const key = criterionKey(line);
			expect(key.length).toBeLessThanOrEqual(150);
			if (!key) return;
			const ticked = tickCriterion(`## Acceptance criteria\n\n- [ ] ${line} (must)\n`, key);
			expect(ticked).toContain("- [x]");
		});
	}

	test("a 200-character unbroken criterion ticks from its clipped key", () => {
		const long = EDGE_LONG_WORDS.find((w) => w.id === "long-word")!.value;
		expect(tickCriterion(`- [ ] ${long}\n`, criterionKey(long))).toBe(`- [x] ${long}\n`);
	});
});
