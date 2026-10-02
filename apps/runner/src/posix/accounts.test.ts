import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { HostExec } from "../exec.ts";
import { stateFile } from "../state.ts";
import { PosixAccounts } from "./accounts.ts";
import { GID_BASE, initialPosixState, PosixAllocator, shortId, UID_BASE } from "./alloc.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "horus-posix-"));

describe("allocation", () => {
	test("ids are stable per org/workspace, survive a restart, and are never reused", () => {
		const dir = tmp();
		const alloc = new PosixAllocator(stateFile(dir, "posix", initialPosixState()));
		const g = alloc.group("org_aaaaaaaaaaaa");
		const u1 = alloc.user("ws_1111111111", "org_aaaaaaaaaaaa");
		const u2 = alloc.user("ws_2222222222", "org_aaaaaaaaaaaa");
		expect(g).toEqual({ name: "horg-aaaaaaaa", gid: GID_BASE });
		expect(u1).toMatchObject({ name: "hws-11111111", uid: UID_BASE });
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
		expect(a.name).toBe("hws-abcdefgh");
		expect(b.name).toBe("hws-abcdefgh0002");
		expect(shortId("ws_AB-cd_ef")).toBe("abcdef");
	});
});

describe("accounts", () => {
	test("host mode creates the group and user with the allocated ids and a private home", async () => {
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
			expect(account).toMatchObject({ user: "hws-11111111", group: "horg-aaaaaaaa", uid: UID_BASE, gid: GID_BASE });
		} else {
			await result.catch(() => {});
		}
		expect(calls).toContainEqual(["groupadd", "-g", String(GID_BASE), "horg-aaaaaaaa"]);
		expect(calls).toContainEqual(["useradd", "-u", String(UID_BASE), "-g", String(GID_BASE), "-d", join(homeRoot, "hws-11111111"), "-M", "-s", "/bin/bash", "hws-11111111"]);
	});

	test("an existing account with a different id is refused rather than adopted", async () => {
		const exec: HostExec = async (argv) => (argv[0] === "getent" && argv[1] === "group" ? { code: 0, stdout: "horg-aaaaaaaa:x:999:\n", stderr: "" } : { code: 0, stdout: "", stderr: "" });
		const accounts = new PosixAccounts({ posixMode: "host", homeRoot: tmp() }, new PosixAllocator(stateFile(tmp(), "posix", initialPosixState())), exec);
		expect(accounts.ensureWorkspace({ workspaceId: "ws_1", orgId: "org_aaaaaaaaaaaa" })).rejects.toThrow(/exists with gid 999/);
	});

	test("the home is mode 0700 and lookups return the same account", async () => {
		const homeRoot = tmp();
		const accounts = new PosixAccounts({ posixMode: "off", homeRoot }, new PosixAllocator(stateFile(tmp(), "posix", initialPosixState())), async () => ({ code: 0, stdout: "", stderr: "" }));
		const account = await accounts.ensureWorkspace({ workspaceId: "ws_1111111111", orgId: "org_a" });
		expect(account.home).toBe(join(homeRoot, "hws-11111111"));
		expect(statSync(account.home).mode & 0o777).toBe(0o700);
		expect(accounts.lookup("ws_1111111111")).toEqual(account);
		expect(accounts.lookup("ws_unknown")).toBeNull();
	});
});
