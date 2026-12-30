import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUNDLE_KINDS, BundleFilePath, bundlePathOf, bundleStemFromTitle, kindOfBundleName, ObjectOrigin, parseBundlePath } from "./bundle.ts";
import { protoFromV1, protoSummary, readProtoManifest } from "./proto.ts";
import { objectJsonSchema, objectSchemaIds, validateBundleFile, validateObject } from "./schemas.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");
const yaml = (text: string) => Bun.YAML.parse(text);

describe("bundle names and paths", () => {
	test("suffixes map to kinds", () => {
		expect(kindOfBundleName("plan.ydoc")).toBe("doc");
		expect(kindOfBundleName("shop.app")).toBe("app");
		expect(kindOfBundleName("trip.yalbum")).toBe("album");
		expect(kindOfBundleName("SHED-1.item")).toBe("item");
		expect(kindOfBundleName("notes.md")).toBeNull();
		expect(kindOfBundleName("..ydoc")).toBeNull();
		expect(kindOfBundleName(".hidden.ydoc")).toBeNull();
	});
	test("paths", () => {
		expect(bundlePathOf("doc", "plan")).toBe(".yard/docs/plan.ydoc");
		expect(parseBundlePath(".yard/docs/plan.ydoc")).toEqual({ kind: "doc", stem: "plan", name: "plan.ydoc" });
		expect(parseBundlePath(".yard/items/SHED-4.item/sketch.ycanvas")?.kind).toBe("canvas");
		expect(parseBundlePath(".yard/apps/plan.ydoc")).toBeNull();
		expect(parseBundlePath(".yard/docs/../x.ydoc")).toBeNull();
		expect(parseBundlePath(".yard/docs/a\0.ydoc")).toBeNull();
		expect(() => bundlePathOf("doc", "../up")).toThrow();
	});
	test("file paths stay inside", () => {
		for (const bad of ["/etc/passwd", "../x", "a/../../b", "a//b", "a\0b", "a\\b", "."]) expect(BundleFilePath.safeParse(bad).success).toBe(false);
		expect(BundleFilePath.safeParse("assets/cover.png").success).toBe(true);
	});
	test("stems from titles", () => {
		expect(bundleStemFromTitle("Launch plan (v2)")).toBe("launch-plan-v2");
		expect(bundleStemFromTitle("Café déjà vu")).toBe("cafe-deja-vu");
		expect(bundleStemFromTitle("!!!")).toBe("untitled");
	});
	test("an origin names something", () => {
		expect(ObjectOrigin.safeParse({}).success).toBe(false);
		expect(ObjectOrigin.safeParse({ item: "SHED-41" }).success).toBe(true);
		expect(ObjectOrigin.safeParse({ automation: "../x.flow" }).success).toBe(false);
	});
});

describe("schemas", () => {
	test("every registered schema has a JSON Schema", () => {
		for (const id of objectSchemaIds()) expect(objectJsonSchema(id)).toBeObject();
		expect(objectJsonSchema("yard/nope@1")).toBeNull();
	});
	test("every schema'd bundle file names a registered schema", () => {
		const ids = new Set(objectSchemaIds());
		for (const def of Object.values(BUNDLE_KINDS)) for (const f of Object.values(def.files)) expect(ids.has(f.schema)).toBe(true);
	});
	test.each([
		["doc", ".meta/meta.json", "doc.meta.json"],
		["canvas", ".meta/meta.json", "canvas.meta.json"],
		["proto", "prototype.json", "proto.v1.json"],
		["proto", "prototype.json", "proto.v2.json"],
		["app", "app.yaml", "app.yaml"],
		["album", "album.json", "album.json"],
	] as const)("%s %s fixture %s is valid and round-trips", (kind, file, name) => {
		const text = fixture(name);
		const first = validateBundleFile(kind, file, text, yaml);
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		const again = validateBundleFile(kind, file, JSON.stringify(first.data), JSON.parse);
		expect(again).toEqual(first);
	});
	test("integration fixture", () => {
		expect(validateObject("yard/integration@1", JSON.parse(fixture("integration.json"))).ok).toBe(true);
	});
	test("bad files are refused with a path", () => {
		const bad = validateBundleFile("album", "album.json", JSON.stringify({ schema: "yard/album@1", title: "x", photos: [{ path: "a.jpg" }, { path: "a.jpg" }] }));
		expect(bad.ok).toBe(false);
		if (!bad.ok) expect(bad.errors[0]?.path).toBe("photos.1.path");
		const notJson = validateBundleFile("doc", ".meta/meta.json", "{ nope");
		expect(notJson.ok).toBe(false);
		const app = validateBundleFile("app", "app.yaml", "schema: yard/app@1\nname: x\nbuild: { kind: service }\npersistence: reset_daily\n", yaml);
		expect(app.ok).toBe(false);
		if (!app.ok) expect(app.errors.map((e) => e.path)).toContain("seed");
	});
	test("files without a schema pass as they are", () => {
		expect(validateBundleFile("doc", "index.md", "# hi").ok).toBe(true);
		expect(validateBundleFile("doc", "assets/a.png", "").ok).toBe(true);
	});
});

describe("prototype manifest v2", () => {
	test("v1 reads as v2, screens in order on one track", () => {
		const read = readProtoManifest(JSON.parse(fixture("proto.v1.json")));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.from).toBe(1);
		const r2 = read.manifest.rounds.find((r) => r.round === 2)!;
		expect(r2.tracks).toHaveLength(1);
		expect(r2.tracks[0]!.clips.map((c) => [c.id, c.kind, c.startMs])).toEqual([
			["library", "html", 0],
			["today", "image", 5000],
		]);
		expect(protoSummary(read.manifest)).toEqual({ rounds: 2, screens: 2, durationMs: 10000, mediaKinds: ["html", "image"] });
	});
	test("v2 is read as it is", () => {
		const read = readProtoManifest(JSON.parse(fixture("proto.v2.json")));
		expect(read.ok && read.from).toBe(2);
		if (read.ok) expect(protoSummary(read.manifest).mediaKinds).toEqual(["html", "image", "audio"]);
	});
	test("v2 refuses overlapping clips and a video on a voice track", () => {
		const m = JSON.parse(fixture("proto.v2.json"));
		m.rounds[0].tracks[0].clips[1].startMs = 1000;
		expect(readProtoManifest(m).ok).toBe(false);
		const n = JSON.parse(fixture("proto.v2.json"));
		n.rounds[0].tracks[1].clips[0] = { id: "v", kind: "video", src: "a.mp4", startMs: 0, durationMs: 10 };
		expect(readProtoManifest(n).ok).toBe(false);
	});
	test("v1 to v2 is stable", () => {
		const read = readProtoManifest(JSON.parse(fixture("proto.v1.json")));
		if (!read.ok) throw new Error(read.error);
		expect(readProtoManifest(JSON.parse(JSON.stringify(read.manifest)))).toEqual({ ...read, from: 2 });
		expect(typeof protoFromV1).toBe("function");
	});
});
