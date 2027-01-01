import { z } from "zod";
import { RUNNER_NAME_PATTERN } from "../slug.ts";

/**
 * Machines settings (plan O, O19–O20): how each machine holds an org's projects. `full` and `newest` are primaries
 * (they keep a copy: every file, or the newest that fit); `on_demand` fetches a project when it is opened and evicts
 * it after the org's keep days; `runner_only` holds no copies, it only runs work.
 */
export const MachineStorageMode = z.enum(["full", "newest", "on_demand", "runner_only"]).meta({ id: "MachineStorageMode" });
export type MachineStorageMode = z.infer<typeof MachineStorageMode>;

export const MachineFillPolicy = z.enum(["keep_newest", "stop_and_warn"]).meta({ id: "MachineFillPolicy" });
export type MachineFillPolicy = z.infer<typeof MachineFillPolicy>;

export const MACHINE_WARN_GB = [20, 50, 100] as const;
export const MACHINE_KEEP_DAYS = [7, 14, 30] as const;

const GB = 1024 ** 3;

/** A disk is low on space when less than the org's warn threshold is free (O22). */
export const isLowSpace = (freeBytes: number | null | undefined, warnGb: number): boolean => freeBytes != null && freeBytes < warnGb * GB;

/** The org's machines policy. */
export const MachinePolicy = z
	.object({
		fillPolicy: MachineFillPolicy,
		/** Warn when free space drops below this many GB. */
		warnGb: z.union([z.literal(20), z.literal(50), z.literal(100)]),
		/** On-demand copies unopened this many days are evicted. */
		onDemandKeepDays: z.union([z.literal(7), z.literal(14), z.literal(30)]),
		/** Phones sync over cellular too. */
		cellular: z.boolean(),
	})
	.meta({ id: "MachinePolicy" });
export type MachinePolicy = z.infer<typeof MachinePolicy>;

export const PatchMachinePolicyBody = MachinePolicy.partial().meta({ id: "PatchMachinePolicyBody" });
export type PatchMachinePolicyBody = z.infer<typeof PatchMachinePolicyBody>;

/** A machine's disk as its runner last reported it. */
export const MachineDisk = z
	.object({ totalBytes: z.number(), freeBytes: z.number(), reportedAt: z.string() })
	.meta({ id: "MachineDisk" });
export type MachineDisk = z.infer<typeof MachineDisk>;

export const MachineStatus = z.enum(["online", "offline", "low_space", "stopped", "setup"]).meta({ id: "MachineStatus" });
export type MachineStatus = z.infer<typeof MachineStatus>;

export const MachineRow = z
	.object({
		id: z.string(),
		name: z.string(),
		/** `phone`: an upload-only peer (DM33); it sends photos and files up and never holds copies. */
		kind: z.enum(["computer", "box", "phone"]),
		scope: z.enum(["official", "org", "personal"]),
		owner: z.object({ id: z.string(), name: z.string() }).nullable(),
		online: z.boolean(),
		status: MachineStatus,
		/** A primary keeps a copy of the org's projects (`full` or `newest`). */
		primary: z.boolean(),
		mode: MachineStorageMode,
		disk: MachineDisk.nullable(),
		/** Projects it keeps whatever its mode does (never evicted). */
		keepProjectIds: z.array(z.string()),
		region: z.string().nullable(),
		version: z.string().nullable(),
		lastSeenAt: z.string().nullable(),
		/** The caller may change its storage, keep list, name or remove it. */
		canManage: z.boolean(),
	})
	.meta({ id: "MachineRow" });
export type MachineRow = z.infer<typeof MachineRow>;

export const MachineBackup = z
	.object({
		/** False: this server has no billing provider, so backup cannot be bought here. */
		available: z.boolean(),
		status: z.enum(["off", "active", "canceled"]),
		sizeGb: z.number().int(),
		retentionDays: z.number().int(),
	})
	.meta({ id: "MachineBackup" });
export type MachineBackup = z.infer<typeof MachineBackup>;

export const MachineList = z
	.object({
		machines: z.array(MachineRow),
		policy: MachinePolicy,
		backup: MachineBackup,
		/** The caller is an org admin: may change the policy and add org machines. */
		canManage: z.boolean(),
	})
	.meta({ id: "MachineList" });
export type MachineList = z.infer<typeof MachineList>;

/** `org` is the org whose storage it is: a personal machine serves each of its owner's orgs on its own terms. */
export const PatchMachineStorageBody = z.object({ org: z.string(), mode: MachineStorageMode }).meta({ id: "PatchMachineStorageBody" });
export type PatchMachineStorageBody = z.infer<typeof PatchMachineStorageBody>;

export const PutMachineKeepBody = z
	.object({ org: z.string(), projectIds: z.array(z.string()).max(500) })
	.meta({ id: "PutMachineKeepBody" });
export type PutMachineKeepBody = z.infer<typeof PutMachineKeepBody>;

/** Wake a sleeping machine (Wake-on-LAN through another machine on its network). `org` is the org the caller acts in. */
export const WakeMachineBody = z.object({ org: z.string() }).meta({ id: "WakeMachineBody" });
export type WakeMachineBody = z.infer<typeof WakeMachineBody>;

export const WakeMachineResult = z
	.object({
		/** The machine on the same network that sent the wake packet. */
		via: z.object({ id: z.string(), name: z.string() }),
		message: z.string(),
	})
	.meta({ id: "WakeMachineResult" });
export type WakeMachineResult = z.infer<typeof WakeMachineResult>;

export const MachineName = z.string().trim().toLowerCase().regex(RUNNER_NAME_PATTERN, "Use lowercase letters, numbers and dashes");

export const CreateMachineCodeBody = z
	.object({ name: MachineName.optional(), region: z.string().trim().max(60).optional() })
	.meta({ id: "CreateMachineCodeBody" });
export type CreateMachineCodeBody = z.infer<typeof CreateMachineCodeBody>;

/** A one-time code (shown once): it adds one machine, within 15 minutes. */
export const MachineCode = z
	.object({
		code: z.string(),
		expiresAt: z.string(),
		/** `yard machines add <name> --code …` on a computer that has Yard. */
		command: z.string(),
		/** The same on a server with no Yard yet: install, then add. */
		serverCommand: z.string(),
		downloadUrl: z.string(),
	})
	.meta({ id: "MachineCode" });
export type MachineCode = z.infer<typeof MachineCode>;

export const RedeemMachineCodeBody = z
	.object({
		code: z.string().trim().min(8).max(64),
		name: MachineName,
		host: z.string().trim().max(200).optional(),
		region: z.string().trim().max(60).optional(),
	})
	.meta({ id: "RedeemMachineCodeBody" });
export type RedeemMachineCodeBody = z.infer<typeof RedeemMachineCodeBody>;

/** The machine a code made: the setup token connects it once (`yard runner up --token …`). */
export const RedeemedMachine = z
	.object({ runnerId: z.string(), name: z.string(), org: z.string(), setupToken: z.string(), server: z.string() })
	.meta({ id: "RedeemedMachine" });
export type RedeemedMachine = z.infer<typeof RedeemedMachine>;
