// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { pinnedPath, recentFiles, starredFiles, trayFiles } from "./collections.ts";
import { parseFilesPath } from "./listing.ts";

const href = (folder: string) => `/north/ACME/files/${folder}`;

describe("Files' Recent, Starred and Tray (A14)", () => {
	test("the side views parse from the path", () => {
		expect(parseFilesPath("~recent")).toEqual({ view: "recent" });
		expect(parseFilesPath("~starred")).toEqual({ view: "starred" });
		expect(parseFilesPath("~tray")).toEqual({ view: "tray" });
		expect(parseFilesPath("docs/~tray")).toEqual({ view: "folder", path: "docs/~tray" });
	});

	test("Recent keeps the project's files, the latest first", () => {
		const rows = recentFiles(
			[
				{ kind: "file", id: "docs/a.md", workspace: "ws_1", at: "2026-12-01T00:00:00Z" },
				{ kind: "doc", id: "d1", workspace: "ws_1", at: "2026-12-03T00:00:00Z" },
				{ kind: "file", id: "b.txt", workspace: "ws_1", at: "2026-12-02T00:00:00Z" },
				{ kind: "file", id: "c.txt", workspace: "ws_2", at: "2026-12-04T00:00:00Z" },
			],
			"ws_1",
			href,
		);
		expect(rows.map((row) => [row.id, row.folder, row.href])).toEqual([
			["b.txt", "", "/north/ACME/files/"],
			["docs/a.md", "docs", "/north/ACME/files/docs"],
		]);
	});

	test("Starred reads file pins in order and drops the repo suffix", () => {
		expect(pinnedPath("file:docs/a.md@repo_1")).toBe("docs/a.md");
		expect(pinnedPath("doc:d1")).toBeNull();
		const rows = starredFiles(
			[
				{ entityKey: "file:z.md", projectId: "ws_1", position: 2 },
				{ entityKey: "file:docs/a.md", projectId: "ws_1", position: 1 },
				{ entityKey: "doc:d1", projectId: "ws_1", position: 0 },
				{ entityKey: "file:other.md", projectId: "ws_2", position: 0 },
			],
			"ws_1",
			href,
		);
		expect(rows.map((row) => row.id)).toEqual(["docs/a.md", "z.md"]);
	});

	test("Tray keeps its files and their own links", () => {
		const rows = trayFiles([{ kind: "file", id: "a/b.png", href: "/x" }, { kind: "doc", id: "d" }, { kind: "file", id: "c.md" }], href);
		expect(rows.map((row) => [row.id, row.href])).toEqual([
			["a/b.png", "/x"],
			["c.md", "/north/ACME/files/"],
		]);
	});
});
