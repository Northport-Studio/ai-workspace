import { chmodSync, chownSync, existsSync, lchownSync, lstatSync, mkdirSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { join, sep } from "node:path";
import { SCRATCH_DIR } from "@yard/shared";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { RunnerConfig } from "../config.ts";
import type { HostExec } from "../exec.ts";
import { log } from "../log.ts";
import type { PosixAllocator } from "./alloc.ts";
import type { BoxMember } from "../box/driver.ts";

export type { BoxMember };

/**
 * Bumped when what the shared-files migration does changes: a workspace whose home was migrated with an older one is
 * migrated again (`BoxManager`), inside its box.
 */
export const SHARED_FILES_VERSION = 1;

/** Where a workspace's member homes live on the host: next to its home, never inside it (the box could swap it). */
export const membersDirOf = (home: string) => `${home}.members`;

/**
 * One POSIX user and one POSIX group per workspace, and one uid per person
 * who works in it. The workspace user's home directory *is* the workspace,
 * so `~` means the same thing on the host and inside every box.
 *
 * The workspace user owns the files and runs the runner's own commands (git
 * for the file API, monitors, insight queries). Each member uid has the
 * workspace group as its primary group; the home is setgid and every box
 * process runs with umask 002, so whatever anyone creates stays writable to
 * the whole workspace and to nobody outside it.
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
		const user = this.alloc.user(input.workspaceId, input.orgId);
		const home = join(this.config.homeRoot, user.name);
		mkdirSync(home, { recursive: true });
		await this.settle(input.workspaceId, home);
		return this.lookup(input.workspaceId)!;
	}

	/**
	 * Brings a workspace provisioned before member uids up to date, when its home is there: its own group (host
	 * accounts too), the home's owner and mode. Its files are migrated inside its box (`BoxManager`).
	 */
	async upgradeWorkspace(workspaceId: string): Promise<void> {
		const account = this.lookup(workspaceId);
		if (!account || !existsSync(account.home)) return;
		await this.settle(workspaceId, account.home);
	}

	/** The group, the host accounts, and the home's owner and mode. */
	private async settle(workspaceId: string, home: string): Promise<void> {
		const user = this.alloc.lookupUser(workspaceId)!;
		const group = this.alloc.workspaceGroup(workspaceId);
		const mode = this.config.posixMode;
		if (mode === "host") {
			await this.ensureGroup(group.name, group.gid);
			await this.ensureUser(user.name, user.uid, group.gid, home);
		}
		if (mode !== "off") chownSync(home, user.uid, group.gid);
		// The workspace user and the workspace's members may enter it (its group, setgid so what is made in it keeps
		// that group); other workspaces in the same org, and anyone else, cannot.
		chmodSync(home, 0o2770);
		const members = membersDirOf(home);
		mkdirSync(members, { recursive: true });
		// Owned by the runner: no box process can rename or replace a member's directory in it.
		chmodSync(members, 0o711);
	}

	/**
	 * A person's uid in a workspace, with their own directory (`BoxMember.dir`): made the first time they work in it,
	 * checked (owner, mode, nothing swapped for a link) every time after.
	 */
	async ensureMember(workspaceId: string, userId: string, options: { workspaceLink?: string } = {}): Promise<BoxMember> {
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) throw new Error("invalid member id");
		const account = this.lookup(workspaceId);
		if (!account) throw new Error(`workspace ${workspaceId} is not provisioned here`);
		const allocated = this.alloc.member(workspaceId, userId);
		const mode = this.config.posixMode;
		if (mode === "host") await this.ensureUser(allocated.name, allocated.uid, account.gid, join(membersDirOf(account.home), allocated.name, "home"));
		const uid = mode === "off" ? (process.getuid?.() ?? 0) : allocated.uid;
		const members = membersDirOf(account.home);
		mkdirSync(members, { recursive: true, mode: 0o711 });
		const dir = join(members, allocated.name);
		// The members directory belongs to the runner, so the entry is the runner's own: whatever is there that is not a
		// plain directory (a link, a file) was not made by Yard and goes.
		const st = lstatSync(dir, { throwIfNoEntry: false });
		if (st && !st.isDirectory()) rmSync(dir, { force: true });
		mkdirSync(dir, { recursive: true });
		chmodSync(dir, 0o700);
		if (mode !== "off") chownSync(dir, uid, account.gid);
		// `home/` and `run/` are the member's own: made by the runner through the open directory, never followed.
		for (const sub of ["home", "run"]) {
			const path = join(dir, sub);
			const found = lstatSync(path, { throwIfNoEntry: false });
			if (found && (!found.isDirectory() || found.isSymbolicLink())) rmSync(path, { force: true, recursive: false });
			if (!lstatSync(path, { throwIfNoEntry: false })) {
				mkdirSync(path, { mode: 0o700 });
				// A new home gets `~/workspace`, where the workspace is in every box: made before the member owns the directory.
				// A junction on Windows: a symbolic link there needs admin rights or Developer Mode.
				if (sub === "home" && options.workspaceLink) symlinkSync(options.workspaceLink, join(path, "workspace"), process.platform === "win32" ? "junction" : undefined);
				if (mode !== "off") {
					if (sub === "home" && options.workspaceLink) lchownSync(join(path, "workspace"), uid, account.gid);
					lchownSync(path, uid, account.gid);
				}
			}
		}
		return { id: userId, user: allocated.name, uid, dir };
	}

	/** Every member uid of a workspace allocated here (without touching their directories). */
	membersOf(workspaceId: string): BoxMember[] {
		const account = this.lookup(workspaceId);
		if (!account) return [];
		const off = this.config.posixMode === "off";
		return Object.entries(this.alloc.membersOf(workspaceId)).map(([id, m]) => ({ id, user: m.name, uid: off ? (process.getuid?.() ?? 0) : m.uid, dir: join(membersDirOf(account.home), m.name) }));
	}

	/** Whether the workspace's files still need the shared-files migration. */
	needsSharedMigration(workspaceId: string): boolean {
		return this.alloc.sharedVersion(workspaceId) < SHARED_FILES_VERSION;
	}

	markShared(workspaceId: string, version = SHARED_FILES_VERSION): void {
		this.alloc.setSharedVersion(workspaceId, version);
	}

	/** Every workspace provisioned here. */
	workspaceIds(): string[] {
		return this.alloc.workspaceIds();
	}

	/** Account for a workspace that was provisioned earlier, or null. */
	lookup(workspaceId: string): WorkspaceAccount | null {
		const user = this.alloc.lookupUser(workspaceId);
		if (!user) return null;
		// The workspace's own group, also for a workspace made before it had one (allocated now; `upgradeWorkspace`
		// makes the host account follow).
		const group = this.alloc.workspaceGroup(workspaceId);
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
			for (const member of Object.values(this.alloc.membersOf(workspaceId))) {
				const gone = await this.exec(["userdel", member.name]);
				if (gone.code !== 0 && !/does not exist/.test(gone.stderr)) log.warn("userdel_failed", { user: member.name, stderr: gone.stderr.trim() });
			}
			const group = this.alloc.workspaceGroup(workspaceId);
			const dropped = await this.exec(["groupdel", group.name]);
			if (dropped.code !== 0 && !/does not exist/.test(dropped.stderr)) log.warn("groupdel_failed", { group: group.name, stderr: dropped.stderr.trim() });
		}
		// Member homes hold dotfiles and agent state, nothing of the workspace's own: they go with the account.
		rmSync(membersDirOf(join(this.config.homeRoot, user.name)), { recursive: true, force: true });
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
			const fields = existing.stdout.split(":");
			const currentUid = Number(fields[2]);
			if (currentUid !== uid) throw new Error(`user ${name} exists with uid ${currentUid}, expected ${uid}`);
			// A workspace user made when its primary group was the org's: it moves to the workspace's own group.
			if (Number(fields[3]) !== gid) {
				const moved = await this.exec(["usermod", "-g", String(gid), name]);
				if (moved.code !== 0) throw new Error(`usermod ${name} failed: ${moved.stderr.trim()}`);
			}
			return;
		}
		// -M: the runner creates the home itself so its mode and owner are exact.
		const res = await this.exec(["useradd", "-u", String(uid), "-g", String(gid), "-d", home, "-M", "-s", "/bin/bash", name]);
		if (res.code !== 0) throw new Error(`useradd ${name} failed: ${res.stderr.trim()}`);
	}

	/** Gives a path (and everything under it) to the workspace user. Symlinks are re-owned, never followed. */
	chownTree(path: string, account: Pick<WorkspaceAccount, "uid" | "gid"> & Partial<Pick<WorkspaceAccount, "workspaceId" | "home">>): void {
		// A whole home handed back (restored, unarchived) may come with modes from before member uids: migrated again.
		if (account.workspaceId && account.home === path) this.alloc.setSharedVersion(account.workspaceId, 0);
		if (this.config.posixMode === "off" || !existsSync(path)) return;
		ownTree(path, account.uid, account.gid);
	}
}

/** A project's scratch folder (`SCRATCH_DIR`), as the last components of a path. */
const SCRATCH_SUFFIX = `${sep}${SCRATCH_DIR.split("/").join(sep)}`;

/**
 * Gives a path and everything under it to `uid:gid`, with lchown semantics: a symlink is re-owned, never followed.
 * A project's scratch folder is given, but not what is in it: each member's agent keeps its CLI's temp folder there
 * (`claude-<uid>/`), and the CLI refuses one owned by another uid.
 */
export function ownTree(path: string, uid: number, gid: number, chown: (path: string, uid: number, gid: number) => void = lchownSync): void {
	const visit = (p: string) => {
		const stat = lstatSync(p);
		try {
			chown(p, uid, gid);
		} catch (err) {
			log.warn("chown_failed", { path: p, error: String(err) });
		}
		if (stat.isDirectory() && !p.endsWith(SCRATCH_SUFFIX)) for (const name of readdirSync(p)) visit(join(p, name));
	};
	visit(path);
}
