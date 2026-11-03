import { existsSync, lstatSync, mkdtempSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { HostExec } from "../exec.ts";
import { stateFile } from "../state.ts";
import { PosixAccounts } from "./accounts.ts";
import { GID_BASE, initialPosixState, PosixAllocator, shortId, UID_BASE } from "./alloc.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "yard-posix-"));

describe("allocation", () => {
	test("ids are stable per org/workspace, survive a restart, and are never reused", () => {
		const dir = tmp();
		const alloc = new PosixAllocator(stateFile(dir, "posix", initialPosixState()));
		const g = alloc.group("org_aaaaaaaaaaaa");
		const u1 = alloc.user("ws_1111111111", "org_aaaaaaaaaaaa");
		const u2 = alloc.user("ws_2222222222", "org_aaaaaaaaaaaa");
		expect(g).toEqual({ name: "yorg-aaaaaaaa", gid: GID_BASE });
		expect(u1).toMatchObject({ name: "yws-11111111", uid: UID_BASE });
		expect(u2.uid).toBe(UID_BASE + 1);
		expect(alloc.user("ws_1111111111", "org_aaaaaaaaaaaa")).toEqual(u1);

		const reloaded = new PosixAllocator(stateFile(dir, "posix", initialPosixState()));
		expect(reloaded.user("ws_2222222222", "org_aaaaaaaaaaaa").uid).toBe(UID_BASE + 1);
		reloaded.releaseUser("ws_1111111111");
		expect(reloaded.user("ws_3333333333", "org_aaaaaaaaaaaa").uid).toBe(UID_BASE + 2);
	});

	test("colliding short names are lengthened", () => {
		const alloc = new PosixAllocator(stateFile(tmp(), "posix", initialPosixState()));
		const a = alloc.user("ws_abcdefgh0001", "org_x");
		const b = alloc.user("ws_abcdefgh0002", "org_x");
		expect(a.name).toBe("yws-abcdefgh");
		expect(b.name).toBe("yws-abcdefgh0002");
		expect(shortId("ws_AB-cd_ef")).toBe("abcdef");
	});
});

describe("accounts", () => {
	test("host mode creates the workspace's group and user with the allocated ids", async () => {
		const calls: string[][] = [];
		const exec: HostExec = async (argv) => {
			calls.push(argv);
			return { code: argv[0] === "getent" ? 2 : 0, stdout: "", stderr: "" };
		};
		const homeRoot = tmp();
		// chown to an arbitrary uid needs root, so the filesystem half runs in `off` mode below.
		const accounts = new PosixAccounts({ posixMode: "host", homeRoot }, new PosixAllocator(stateFile(tmp(), "posix", initialPosixState())), exec);
		const result = accounts.ensureWorkspace({ workspaceId: "ws_1111111111", orgId: "org_aaaaaaaaaaaa" });
		if (process.getuid?.() === 0) {
			const account = await result;
			expect(account).toMatchObject({ user: "yws-11111111", group: "ywg-11111111", uid: UID_BASE, gid: GID_BASE });
		} else {
			await result.catch(() => {});
		}
		expect(calls).toContainEqual(["groupadd", "-g", String(GID_BASE), "ywg-11111111"]);
		expect(calls).toContainEqual(["useradd", "-u", String(UID_BASE), "-g", String(GID_BASE), "-d", join(homeRoot, "yws-11111111"), "-M", "-s", "/bin/bash", "yws-11111111"]);
	});

	test("an existing account with a different id is refused rather than adopted", async () => {
		const exec: HostExec = async (argv) => (argv[0] === "getent" && argv[1] === "group" ? { code: 0, stdout: "yorg-aaaaaaaa:x:999:\n", stderr: "" } : { code: 0, stdout: "", stderr: "" });
		const accounts = new PosixAccounts({ posixMode: "host", homeRoot: tmp() }, new PosixAllocator(stateFile(tmp(), "posix", initialPosixState())), exec);
		expect(accounts.ensureWorkspace({ workspaceId: "ws_1", orgId: "org_aaaaaaaaaaaa" })).rejects.toThrow(/exists with gid 999/);
	});

	test("a workspace user made with the org's group moves to the workspace's own group", async () => {
		const calls: string[][] = [];
		const exec: HostExec = async (argv) => {
			calls.push(argv);
			if (argv[0] === "getent" && argv[1] === "passwd") return { code: 0, stdout: `yws-11111111:x:${UID_BASE}:${GID_BASE}::/h:/bin/bash\n`, stderr: "" };
			return { code: argv[0] === "getent" ? 2 : 0, stdout: "", stderr: "" };
		};
		const alloc = new PosixAllocator(stateFile(tmp(), "posix", initialPosixState()));
		// Made before workspace groups: the org's group took the first gid.
		alloc.group("org_aaaaaaaaaaaa");
		const accounts = new PosixAccounts({ posixMode: "host", homeRoot: tmp() }, alloc, exec);
		await accounts.ensureWorkspace({ workspaceId: "ws_1111111111", orgId: "org_aaaaaaaaaaaa" }).catch(() => {});
		expect(calls).toContainEqual(["usermod", "-g", String(GID_BASE + 1), "yws-11111111"]);
	});

	test("the home is shared with the workspace group (setgid) and lookups return the same account", async () => {
		const homeRoot = tmp();
		const accounts = new PosixAccounts({ posixMode: "off", homeRoot }, new PosixAllocator(stateFile(tmp(), "posix", initialPosixState())), async () => ({ code: 0, stdout: "", stderr: "" }));
		const account = await accounts.ensureWorkspace({ workspaceId: "ws_1111111111", orgId: "org_a" });
		expect(account.home).toBe(join(homeRoot, "yws-11111111"));
		expect(statSync(account.home).mode & 0o7777).toBe(0o2770);
		expect(accounts.lookup("ws_1111111111")).toEqual(account);
		expect(accounts.lookup("ws_unknown")).toBeNull();
	});
});

describe("members", () => {
	test("each person gets their own uid and a private directory per workspace, next to the home and never inside it", async () => {
		const homeRoot = tmp();
		const alloc = new PosixAllocator(stateFile(tmp(), "posix", initialPosixState()));
		const accounts = new PosixAccounts({ posixMode: "off", homeRoot }, alloc, async () => ({ code: 0, stdout: "", stderr: "" }));
		const account = await accounts.ensureWorkspace({ workspaceId: "ws_1111111111", orgId: "org_a" });
		const a = await accounts.ensureMember("ws_1111111111", "usr_aaaaaaaa");
		const b = await accounts.ensureMember("ws_1111111111", "usr_bbbbbbbb");
		expect(a.user).toBe("ym-11111111-aaaaaaaa");
		expect(a.dir).toBe(join(`${account.home}.members`, a.user));
		expect(a.dir.startsWith(`${account.home}/`)).toBe(false);
		for (const m of [a, b]) {
			expect(statSync(m.dir).mode & 0o777).toBe(0o700);
			for (const sub of ["home", "run"]) expect(statSync(join(m.dir, sub)).mode & 0o777).toBe(0o700);
		}
		expect(statSync(`${account.home}.members`).mode & 0o777).toBe(0o711);
		// Allocated uids are distinct, stable, and never a workspace user's.
		const ua = alloc.member("ws_1111111111", "usr_aaaaaaaa");
		const ub = alloc.member("ws_1111111111", "usr_bbbbbbbb");
		expect(ua.uid).not.toBe(ub.uid);
		expect(alloc.user("ws_2222222222", "org_a").uid).toBeGreaterThan(Math.max(ua.uid, ub.uid));
		expect((await accounts.ensureMember("ws_1111111111", "usr_aaaaaaaa")).user).toBe(a.user);
		expect(accounts.membersOf("ws_1111111111").map((m) => m.id).sort()).toEqual(["usr_aaaaaaaa", "usr_bbbbbbbb"]);
		await expect(accounts.ensureMember("ws_1111111111", "../x")).rejects.toThrow(/invalid member/);
		// A link planted where a member's run directory goes is replaced, not followed.
		rmSync(join(a.dir, "run"), { recursive: true });
		symlinkSync("/etc", join(a.dir, "run"));
		await accounts.ensureMember("ws_1111111111", "usr_aaaaaaaa");
		expect(lstatSync(join(a.dir, "run")).isDirectory()).toBe(true);
		// The shared-files migration is owed once, and again after the home is handed back whole.
		expect(accounts.needsSharedMigration("ws_1111111111")).toBe(true);
		accounts.markShared("ws_1111111111");
		expect(accounts.needsSharedMigration("ws_1111111111")).toBe(false);
		accounts.chownTree(account.home, account);
		expect(accounts.needsSharedMigration("ws_1111111111")).toBe(true);
		await accounts.removeWorkspace("ws_1111111111");
		expect(existsSync(`${account.home}.members`)).toBe(false);
	});
});
