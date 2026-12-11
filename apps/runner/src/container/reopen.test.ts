import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { ARCHIVED_DIR } from "../fs/layout.ts";
import { type ContainerDeps, reopenContainer } from "./lifecycle.ts";

const me = { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 };

function setup(owner = { ...me, chown: false }) {
	const home = tempDir("yard-reopen-");
	const trashDir = tempDir("yard-reopen-trash-");
	const account = { workspaceId: "ws_1", user: "yws-1", home } as unknown as WorkspaceAccount;
	const deps = { owner: () => owner, trashDir, boxes: { spec: () => ({}), ensure: async (s: unknown) => s }, gitOps: {} } as unknown as Pick<ContainerDeps, "boxes" | "gitOps" | "owner" | "trashDir">;
	const archived = join(home, ARCHIVED_DIR, "app");
	mkdirSync(join(archived, "canvas"), { recursive: true });
	writeFileSync(join(archived, "spec.md"), "# The project");
	return { home, trashDir, account, deps, archived };
}

describe("reopening a closed project", () => {
	test("moves its directory back from the archive", async () => {
		const { home, account, deps, archived } = setup();
		await reopenContainer(deps, account, { slug: "app", repos: [] });
		expect(readFileSync(join(home, "app", "spec.md"), "utf8")).toBe("# The project");
		expect(existsSync(archived)).toBe(false);
		expect(existsSync(join(home, "app", ".yard", "scratch"))).toBe(true);
	});

	test("a folder made again while it was closed goes to trash, and the archived project comes back in its place", async () => {
		const { home, trashDir, account, deps, archived } = setup();
		// What a host write for the closed project leaves: its missing parents, made as root.
		mkdirSync(join(home, "app", ".yard", "run"), { recursive: true });
		writeFileSync(join(home, "app", ".yard", "run", "status.json"), "{}");
		await reopenContainer(deps, account, { slug: "app", repos: [] });
		expect(readFileSync(join(home, "app", "spec.md"), "utf8")).toBe("# The project");
		expect(existsSync(archived)).toBe(false);
		const stray = readdirSync(trashDir)[0] ?? "";
		expect(stray).toStartWith("yws-1-app-reopened-");
		expect(existsSync(join(trashDir, stray, ".yard", "run", "status.json"))).toBe(true);
	});

	test("its directory is given back to the workspace user when someone else owns it", async () => {
		const owner = { uid: me.uid + 1, gid: me.gid + 1, chown: true };
		const { home, account, deps } = setup(owner);
		const chowned: [string, number, number][] = [];
		await reopenContainer(deps, account, { slug: "app", repos: [] }, (path, uid, gid) => chowned.push([path, uid, gid]));
		expect(chowned).toEqual([[join(home, "app"), owner.uid, owner.gid]]);
	});

	test("with neither its directory nor an archive, it says the files are gone", async () => {
		const { account, deps, archived } = setup();
		rmSync(archived, { recursive: true });
		await expect(reopenContainer(deps, account, { slug: "app", repos: [] })).rejects.toMatchObject({ code: "not_found" });
	});
});
