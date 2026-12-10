import { ADMIN_RUNNERS_HREF, APP_HOME_HREF, orgRunnersHref } from "@yard/shared";
import { deviceProofMessage, type LinkDevice } from "@yard/shared/protocol";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { org, orgMember, runner, runnerDeviceChange, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { notify, settle, subjects } from "./notify.ts";

export type RunnerRow = typeof runner.$inferSelect;

/** Machines that may wait for a decision on one runner at a time. */
const MAX_WAITING_CHANGES = 3;
export type DeviceChangeRow = typeof runnerDeviceChange.$inferSelect;

/** True when `signature` is the device key's Ed25519 signature over the challenge. */
export async function verifyDeviceProof(device: LinkDevice, nonce: string, signature: string): Promise<boolean> {
	try {
		const key = await crypto.subtle.importKey("raw", Buffer.from(device.publicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
		return await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(signature, "base64"), new TextEncoder().encode(deviceProofMessage(nonce)));
	} catch {
		return false;
	}
}

/** A connection the API keeps open but gives no work, until an admin decides about its machine. */
interface Held {
	changeId: string;
	/** Finishes the greeting: attach to the registry and say `welcome`. */
	admit: () => Promise<void>;
	reject: () => void;
}

/**
 * Runner device pinning. A runner is pinned to the first machine it proves
 * (its device key, and the hash of key and machine id). A connection from
 * another machine is recorded as a `runner_device_change`, the org's admins
 * (instance admins for official runners) are told, and the connection is
 * held, without RPCs or placement, until one of them approves or rejects it.
 */
export class RunnerDevices {
	private readonly held = new Map<string, Held>();

	constructor(private readonly deps: AppDeps) {
		// Several API processes: the held connection may be on another one; the decision reaches it through the bus.
		deps.cluster.on("device.decided", (body) => {
			const { runnerId, changeId, admit } = body as { runnerId: string; changeId: string; admit: boolean };
			void this.#settle(runnerId, changeId, admit);
		});
	}

	/** Lets a held connection in, or closes it, when it is held on this process. */
	async #settle(runnerId: string, changeId: string, admit: boolean): Promise<void> {
		const held = this.held.get(runnerId);
		if (held?.changeId !== changeId) return;
		this.held.delete(runnerId);
		if (admit) await held.admit();
		else held.reject();
	}

	/** Tells this process and the others what was decided about a held connection. */
	async #decided(runnerId: string, changeId: string, admit: boolean): Promise<void> {
		await this.#settle(runnerId, changeId, admit);
		await this.deps.cluster.publish("device.decided", { runnerId, changeId, admit });
	}

	/** What to do with a proven device: admit it (pinning it when the runner has no pin yet), hold it, or refuse it. */
	async decide(row: RunnerRow, device: LinkDevice, ip: string | null): Promise<{ action: "admit" } | { action: "hold"; change: DeviceChangeRow } | { action: "reject" }> {
		const { db } = this.deps;
		if (!row.devicePublicKey) {
			await db.update(runner).set({ devicePublicKey: device.publicKey, deviceMachineIdHash: device.machineIdHash, deviceHostname: device.hostname, deviceOs: device.os, devicePinnedAt: new Date() }).where(eq(runner.id, row.id));
			return { action: "admit" };
		}
		if (row.devicePublicKey === device.publicKey && row.deviceMachineIdHash === device.machineIdHash) {
			if (row.deviceHostname !== device.hostname) await db.update(runner).set({ deviceHostname: device.hostname, deviceOs: device.os }).where(eq(runner.id, row.id));
			return { action: "admit" };
		}
		const same = and(eq(runnerDeviceChange.runnerId, row.id), eq(runnerDeviceChange.publicKey, device.publicKey), eq(runnerDeviceChange.machineIdHash, device.machineIdHash));
		const [previous] = await db.select().from(runnerDeviceChange).where(same).orderBy(desc(runnerDeviceChange.firstSeenAt)).limit(1);
		if (previous?.decision === "rejected") return { action: "reject" };
		if (previous && previous.decision === null) {
			const [updated] = await db.update(runnerDeviceChange).set({ lastSeenAt: new Date(), ip, hostname: device.hostname }).where(eq(runnerDeviceChange.id, previous.id)).returning();
			return { action: "hold", change: updated! };
		}
		// Someone with a leaked token cannot bury the real request under fresh keys: a few at a time, then refused.
		const waiting = await db.select({ id: runnerDeviceChange.id }).from(runnerDeviceChange).where(and(eq(runnerDeviceChange.runnerId, row.id), isNull(runnerDeviceChange.decision)));
		if (waiting.length >= MAX_WAITING_CHANGES) {
			console.warn(JSON.stringify({ tag: "device_change_refused", runnerId: row.id, waiting: waiting.length, note: "too many machines are waiting for a decision" }));
			return { action: "reject" };
		}
		const [change] = await db.insert(runnerDeviceChange).values({ runnerId: row.id, publicKey: device.publicKey, machineIdHash: device.machineIdHash, hostname: device.hostname, os: device.os, arch: device.arch, ip, lastSeenAt: new Date() }).returning();
		await this.tellAdmins(row, change!);
		return { action: "hold", change: change! };
	}

	hold(runnerId: string, held: Held): void {
		this.held.get(runnerId)?.reject();
		this.held.set(runnerId, held);
	}

	/** The held connection closed. */
	release(runnerId: string, changeId: string): void {
		if (this.held.get(runnerId)?.changeId === changeId) this.held.delete(runnerId);
	}

	isHeld(runnerId: string): boolean {
		return this.held.has(runnerId);
	}

	/** The undecided change for a runner, if any. */
	async pendingChange(runnerId: string): Promise<DeviceChangeRow | null> {
		const [row] = await this.deps.db
			.select()
			.from(runnerDeviceChange)
			.where(and(eq(runnerDeviceChange.runnerId, runnerId), isNull(runnerDeviceChange.decision)))
			// The first machine that waited is shown first: later ones cannot push it out of view.
			.orderBy(asc(runnerDeviceChange.firstSeenAt))
			.limit(1);
		return row ?? null;
	}

	/** Pins the runner to the change's machine; a held connection goes live without reconnecting. */
	async approve(row: RunnerRow, change: DeviceChangeRow, by: string): Promise<void> {
		const { db } = this.deps;
		await db.update(runner).set({ devicePublicKey: change.publicKey, deviceMachineIdHash: change.machineIdHash, deviceHostname: change.hostname, deviceOs: change.os, devicePinnedAt: new Date() }).where(eq(runner.id, row.id));
		await db.update(runnerDeviceChange).set({ decision: "approved", decidedAt: new Date(), decidedBy: by }).where(eq(runnerDeviceChange.id, change.id));
		await this.#decided(row.id, change.id, true);
		// Decided by one admin: every admin's notification about it is settled (a reset admits it through here too).
		await settle(this.deps, subjects.deviceChange(change.id));
	}

	/** Refuses the change's machine: its connection is closed and it is refused from now on. */
	async reject(row: RunnerRow, change: DeviceChangeRow, by: string): Promise<void> {
		await this.deps.db.update(runnerDeviceChange).set({ decision: "rejected", decidedAt: new Date(), decidedBy: by }).where(eq(runnerDeviceChange.id, change.id));
		await this.#decided(row.id, change.id, false);
		await settle(this.deps, subjects.deviceChange(change.id));
		// Someone else has this runner's token: whatever it was granted is taken back (decision 22). An admin rotates the
		// vault if the refused machine may have held it.
		await this.deps.vaults.revokeRunner(row.id);
	}

	/** Forgets the pin: the next device-proven connection is pinned on trust, like the first. A held one is admitted now. */
	async reset(row: RunnerRow, by: string): Promise<void> {
		const { db } = this.deps;
		await db.update(runner).set({ devicePublicKey: null, deviceMachineIdHash: null, deviceHostname: null, deviceOs: null, devicePinnedAt: null }).where(eq(runner.id, row.id));
		// A machine waiting now is the one the admin means: it is pinned (wherever its connection is held).
		const pending = await this.pendingChange(row.id);
		if (pending) await this.approve({ ...row, devicePublicKey: null }, pending, by);
	}

	private async tellAdmins(row: RunnerRow, change: DeviceChangeRow): Promise<void> {
		const { db } = this.deps;
		// A personal runner's machine is its owner's call; an organization's, its admins'; an official one, the instance admins'.
		const admins =
			row.scope === "personal"
				? row.ownerId
					? [row.ownerId]
					: []
				: row.scope === "org" && row.orgId
				? (await db.select({ id: orgMember.userId, role: orgMember.role }).from(orgMember).where(eq(orgMember.orgId, row.orgId))).filter((m) => m.role === "owner" || m.role === "admin").map((m) => m.id)
				: (await db.select({ id: user.id }).from(user).where(eq(user.isAdmin, true))).map((u) => u.id);
		// The owner's first organization shows their personal runners; with none, the app home.
		const orgId = row.scope === "personal" ? (row.ownerId ? (await db.select({ orgId: orgMember.orgId }).from(orgMember).where(eq(orgMember.userId, row.ownerId)).orderBy(orgMember.createdAt).limit(1))[0]?.orgId : undefined) : row.orgId;
		const [owner] = orgId ? await db.select({ slug: org.slug }).from(org).where(eq(org.id, orgId)) : [];
		const href = owner ? orgRunnersHref(owner.slug) : row.scope === "personal" ? APP_HOME_HREF : ADMIN_RUNNERS_HREF;
		for (const userId of admins) {
			await notify(this.deps, {
				userId,
				workspaceId: null,
				kind: "needs_input",
				title: `Computer ${row.name} connected from another machine`,
				body: `${change.hostname} (${change.os}${change.ip ? `, ${change.ip}` : ""}) is using ${row.name}'s token. It gets no work until an admin approves or rejects it on the Computers page.`,
				href,
				email: "security",
				subject: subjects.deviceChange(change.id),
			}).catch((err) => console.error(JSON.stringify({ tag: "device_change_notify_failed", error: String(err) })));
		}
	}
}
