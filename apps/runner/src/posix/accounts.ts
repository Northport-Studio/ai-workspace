import { chmodSync, chownSync, existsSync, lchownSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { RunnerConfig } from "../config.ts";
import type { HostExec } from "../exec.ts";
import { log } from "../log.ts";
import type { PosixAllocator } from "./alloc.ts";

/**
 * One POSIX group per org and one POSIX user per workspace. The user's home
 * directory *is* the workspace, so `~` means the same thing on the host and
 * inside every box.
 *
 * Modes:
 *  - `host`     real accounts via groupadd/useradd (needs root, Debian-style userland)
 *  - `numeric`  ids only: directories are chowned to the allocated uid/gid, no /etc/passwd entries
 *  - `off`      tests: everything stays owned by the current user
 */
export class PosixAccounts {
	constructor(
		private readonly config: Pick<RunnerConfig, "posixMode" | "homeRoot">,
		private readonly alloc: PosixAllocator,
		private readonly exec: HostExec,
	) {}

	async ensureWorkspace(input: { workspaceId: string; orgId: string }): Promise<WorkspaceAccount> {
		const group = this.alloc.group(input.orgId);
		const user = this.alloc.user(input.workspaceId, input.orgId);
		const home = join(this.config.homeRoot, user.name);
		const mode = this.config.posixMode;

		if (mode === "host") {
			await this.ensureGroup(group.name, group.gid);
			await this.ensureUser(user.name, user.uid, group.gid, home);
		}

		mkdirSync(home, { recursive: true });
		if (mode !== "off") {
			chownSync(home, user.uid, group.gid);
		}
		// Only the workspace user may enter its home; other workspaces in the same org cannot.
		chmodSync(home, 0o700);

		const uid = mode === "off" ? (process.getuid?.() ?? 0) : user.uid;
		const gid = mode === "off" ? (process.getgid?.() ?? 0) : group.gid;
		return { workspaceId: input.workspaceId, orgId: input.orgId, user: user.name, group: group.name, uid, gid, home };
	}

	/** Every workspace provisioned here. */
	workspaceIds(): string[] {
		return this.alloc.workspaceIds();
	}

	/** Account for a workspace that was provisioned earlier, or null. */
	lookup(workspaceId: string): WorkspaceAccount | null {
		const user = this.alloc.lookupUser(workspaceId);
		if (!user) return null;
		const group = this.alloc.group(user.orgId);
		const off = this.config.posixMode === "off";
		return {
			workspaceId,
			orgId: user.orgId,
			user: user.name,
			group: group.name,
			uid: off ? (process.getuid?.() ?? 0) : user.uid,
			gid: off ? (process.getgid?.() ?? 0) : group.gid,
			home: join(this.config.homeRoot, user.name),
		};
	}

	/** Removes the account. The home directory is left for the caller to archive. */
	async removeWorkspace(workspaceId: string): Promise<void> {
		const user = this.alloc.lookupUser(workspaceId);
		if (!user) return;
		if (this.config.posixMode === "host") {
			const res = await this.exec(["userdel", user.name]);
			if (res.code !== 0 && !/does not exist/.test(res.stderr)) log.warn("userdel_failed", { user: user.name, stderr: res.stderr.trim() });
		}
		this.alloc.releaseUser(workspaceId);
	}

	private async ensureGroup(name: string, gid: number): Promise<void> {
		const existing = await this.exec(["getent", "group", name]);
		if (existing.code === 0) {
			const currentGid = Number(existing.stdout.split(":")[2]);
			if (currentGid !== gid) throw new Error(`group ${name} exists with gid ${currentGid}, expected ${gid}`);
			return;
		}
		const res = await this.exec(["groupadd", "-g", String(gid), name]);
		if (res.code !== 0) throw new Error(`groupadd ${name} failed: ${res.stderr.trim()}`);
	}

	private async ensureUser(name: string, uid: number, gid: number, home: string): Promise<void> {
		const existing = await this.exec(["getent", "passwd", name]);
		if (existing.code === 0) {
			const currentUid = Number(existing.stdout.split(":")[2]);
			if (currentUid !== uid) throw new Error(`user ${name} exists with uid ${currentUid}, expected ${uid}`);
			return;
		}
		// -M: the runner creates the home itself so its mode and owner are exact.
		const res = await this.exec(["useradd", "-u", String(uid), "-g", String(gid), "-d", home, "-M", "-s", "/bin/bash", name]);
		if (res.code !== 0) throw new Error(`useradd ${name} failed: ${res.stderr.trim()}`);
	}

	/** Gives a path (and everything under it) to the workspace user. Symlinks are re-owned, never followed. */
	chownTree(path: string, account: Pick<WorkspaceAccount, "uid" | "gid">): void {
		if (this.config.posixMode === "off" || !existsSync(path)) return;
		const visit = (p: string) => {
			const stat = lstatSync(p);
			try {
				// lchown semantics: do not follow a symlink out of the workspace.
				lchownSync(p, account.uid, account.gid);
			} catch (err) {
				log.warn("chown_failed", { path: p, error: String(err) });
			}
			if (stat.isDirectory()) for (const name of readdirSync(p)) visit(join(p, name));
		};
		visit(path);
	}
}
