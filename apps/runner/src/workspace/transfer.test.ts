import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import type { StreamContext } from "../rpc.ts";
import { exportArgs, type ExportChunk, importArgs, importWorkspace, type ImportChunk, MOUNT_POINT_EXCLUDE, tarError } from "./transfer.ts";

/** Runs the box commands on this machine: `tar` behaves as it does in a box, with this account as the workspace user. */
const hostDriver = {
	exec(_spec: BoxSpec, argv: string[], options: { interactive?: boolean } = {}): ExecHandle {
		const proc = Bun.spawn(argv, { stdin: options.interactive ? "pipe" : "ignore", stdout: "pipe", stderr: "pipe" });
		return {
			stdout: proc.stdout,
			stderr: proc.stderr,
			write: (data) => void proc.stdin!.write(data),
			drain: async () => void (await proc.stdin!.flush()),
			closeStdin: () => void proc.stdin!.end(),
			exited: proc.exited,
			kill: () => proc.kill(),
		};
	},
} as unknown as BoxDriver;

const spec = { workspaceId: "ws_test" } as BoxSpec;

/** A stream the test drives: what the runner writes is collected; `send` plays the API. */
function fakeStream() {
	const written: unknown[] = [];
	let onData: (chunk: unknown) => void = () => {};
	let ended!: () => void;
	const done = new Promise<void>((resolve) => (ended = resolve));
	const stream: StreamContext = { sid: "s1", write: (c) => written.push(c), end: () => ended(), onData: (l) => (onData = l), onEnd: () => {} };
	return { stream, written, done, send: (chunk: ExportChunk) => onData(chunk) };
}

const dirs: string[] = [];
const temp = () => {
	const dir = tempDir("yard-transfer-");
	dirs.push(dir);
	return dir;
};
afterEach(() => {
	for (const dir of dirs.splice(0)) {
		Bun.spawnSync(["chmod", "-R", "u+rwx", dir]);
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("moving a workspace between Docker runners", () => {
	test("packing leaves out the box's ~/workspace mount point", () => {
		expect(exportArgs("/srv/home")).toContain(MOUNT_POINT_EXCLUDE);
		expect(MOUNT_POINT_EXCLUDE).toBe("--exclude=./.yard/userhome/workspace");
	});

	test("package caches in $HOME go along; node_modules of worktrees and other caches stay behind", () => {
		const source = temp();
		const put = (path: string) => {
			mkdirSync(join(source, path, ".."), { recursive: true });
			writeFileSync(join(source, path), "x");
		};
		put(".yard/userhome/.cache/bun/pkg.tgz");
		put(".yard/userhome/.cache/pnpm/v11/index");
		put(".yard/userhome/.cache/yard/node_modules/atlas/abc/node_modules/left-pad/index.js");
		put(".yard/userhome/.cache/ms-playwright/chromium");
		put(".yard/userhome/.bashrc");
		put("bulk-select/atlas/node_modules/left-pad/index.js");
		put("bulk-select/atlas/src/app.ts");
		const archive = Bun.spawnSync(exportArgs(source), { cwd: tmpdir() });
		expect(archive.exitCode).toBe(0);
		const home = temp();
		const unpacked = Bun.spawnSync(importArgs(home), { stdin: archive.stdout });
		expect(unpacked.exitCode).toBe(0);
		for (const kept of [".yard/userhome/.cache/bun/pkg.tgz", ".yard/userhome/.cache/pnpm/v11/index", ".yard/userhome/.cache/yard/node_modules/atlas/abc/node_modules/left-pad/index.js", ".yard/userhome/.bashrc", "bulk-select/atlas/src/app.ts"]) expect([kept, existsSync(join(home, kept))]).toEqual([kept, true]);
		for (const left of [".yard/userhome/.cache/ms-playwright", "bulk-select/atlas/node_modules"]) expect([left, existsSync(join(home, left))]).toEqual([left, false]);
	});

	test("an archive from an older runner that packed the mount point unpacks where Docker made it as root", async () => {
		// The source: an older runner's archive with the mount point (and, to make tar fail loudly, a file in it).
		const source = temp();
		mkdirSync(join(source, ".yard", "userhome", "workspace"), { recursive: true });
		writeFileSync(join(source, ".yard", "userhome", "workspace", "stray"), "x");
		writeFileSync(join(source, ".yard", "userhome", ".bashrc"), "# kept\n");
		writeFileSync(join(source, "spec.md"), "# spec\n");
		const archive = Bun.spawnSync(["tar", "-czf", "-", "-C", source, "."]).stdout;

		// The target: the box made the mount point already, owned by someone else (root as in the incident) or not writable.
		const home = temp();
		const mount = join(home, ".yard", "userhome", "workspace");
		mkdirSync(mount, { recursive: true });
		if (process.getuid?.() === 0) chownSync(mount, 65534, 65534);
		chmodSync(mount, 0o555);

		const { stream, written, done, send } = fakeStream();
		importWorkspace(hostDriver, spec, home, stream);
		send({ type: "data", data: Buffer.from(archive).toString("base64") });
		send({ type: "end", bytes: archive.length });
		await done;

		const result = written.at(-1) as ImportChunk;
		expect(result).toEqual({ type: "done", bytes: archive.length });
		expect(readFileSync(join(home, "spec.md"), "utf8")).toBe("# spec\n");
		expect(readFileSync(join(home, ".yard", "userhome", ".bashrc"), "utf8")).toBe("# kept\n");
		expect(existsSync(join(mount, "stray"))).toBe(false);
	});

	test("a failed tar is explained by its first real error line", () => {
		const stderr = "tar: ./a: Cannot utime: Operation not permitted\ntar: Exiting with failure status due to previous errors\n";
		expect(tarError(stderr)).toBe("tar: ./a: Cannot utime: Operation not permitted");
		expect(tarError("tar: Exiting with failure status due to previous errors\n")).toBe("tar: Exiting with failure status due to previous errors");
	});
});
