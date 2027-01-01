import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import type { RunnerCapabilities } from "@yard/shared/protocol";

/** What a runner's hosting reported about its machine (docs/hosting.md). */
export type HostingCapabilities = { docker: boolean; maxApps: number; lastError: string | null };
import { createdAt, id, ts } from "./_columns.ts";
import { org } from "./org.ts";
import { project } from "./project.ts";
import { user } from "./auth.ts";

export const machine = pgTable(
	"machine",
	{
		id: id("rnr"),
		/** `official` runners are shared by every org; `org` runners belong to one; `personal` runners belong to one person, in every org they are in. */
		scope: text("scope", { enum: ["official", "org", "personal"] }).notNull(),
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** Official runners marked `pro` are only offered to paid plans. */
		tier: text("tier", { enum: ["standard", "pro"] }).notNull().default("standard"),
		/**
		 * sha256 of the runner token, the one it connects with. A new runner's is never shown: the machine gets it over
		 * its link in exchange for the setup token.
		 */
		tokenHash: text("token_hash").notNull().unique(),
		/** When the runner token was last replaced (a rotation, or the setup exchange), and who rotated it (null for the setup exchange). */
		tokenRotatedAt: ts("token_rotated_at"),
		tokenRotatedBy: text("token_rotated_by").references(() => user.id, { onDelete: "set null" }),
		/**
		 * sha256 of the setup token (`yrs_…`), set until the runner has connected with it once: that connection is handed
		 * the runner token and the setup token stops working. The token itself is sealed in `secret` (instance scope,
		 * `runner-setup-token`), so its settings can show it again until then.
		 */
		setupTokenHash: text("setup_token_hash").unique(),
		capabilities: jsonb("capabilities").$type<RunnerCapabilities>(),
		version: text("version"),
		lastSeenAt: ts("last_seen_at"),
		/**
		 * Device pinning: the machine this runner is pinned to (its device key and the hash of key and machine id),
		 * set by its first device-proven connection, an admin's approval, or the first connection after a reset.
		 * Null: not pinned yet (a new runner, a reset, or a runner too old to prove a device).
		 */
		devicePublicKey: text("device_public_key"),
		deviceMachineIdHash: text("device_machine_id_hash"),
		deviceHostname: text("device_hostname"),
		deviceOs: text("device_os"),
		devicePinnedAt: ts("device_pinned_at"),
		/**
		 * The org vault (decision 22): the runner's X25519 encryption key (raw, base64url) and its device key's signature
		 * over it. Stored only when the signature verifies against the pinned device key; vault keys are wrapped for it.
		 */
		encryptionPublicKey: text("encryption_public_key"),
		encryptionKeySignature: text("encryption_key_signature"),
		/** Direct runner domains: the https origin browsers may reach this runner at, and whether it answered as this runner. */
		directUrl: text("direct_url"),
		directStatus: text("direct_status", { enum: ["unverified", "ok", "unreachable"] }),
		directCheckedAt: ts("direct_checked_at"),
		directError: text("direct_error"),
		/** A personal runner's owner: the only person who may place workspaces or run sign-ins on it. */
		ownerId: text("owner_id").references(() => user.id, { onDelete: "cascade" }),
		/** Personal runners: whether people other than the owner may edit (never own) the workspaces it hosts. */
		othersCanEdit: boolean("others_can_edit").notNull().default(false),
		/** How many agent turns the runner runs at once; null leaves it to the runner's own setting (`RUNNER_AGENT_CONCURRENCY`, 4 by default). */
		agentConcurrency: integer("agent_concurrency"),
		/** An update waits for the runner to be idle ("Update when idle", runner 0.30.0+); from its `runner.updatePending` reports, cleared when it drops. */
		updatePending: boolean("update_pending").notNull().default(false),
		/**
		 * The load gate (runner 0.12.0+): above either threshold (percent of the machine) new agent turns wait in the
		 * runner's queue, until both are below `threshold - loadHysteresis`.
		 */
		cpuThreshold: integer("cpu_threshold").notNull().default(90),
		memoryThreshold: integer("memory_threshold").notNull().default(90),
		loadHysteresis: integer("load_hysteresis").notNull().default(10),
		/** A turn that waited this long in the runner's queue ends with an error; null: no limit. */
		maxQueueWaitMinutes: integer("max_queue_wait_minutes"),
		/** At critical load, stop idle boxes early and start them again once load is back to normal. */
		autoPauseIdleBoxes: boolean("auto_pause_idle_boxes").notNull().default(true),
		/** While more turns wait than may run, a box whose turn ended is stopped after this many minutes. */
		busyIdleMinutes: integer("busy_idle_minutes").notNull().default(5),
		/**
		 * Hosting (docs/hosting.md): this runner runs apps behind its own proxy. The domain only serves once a
		 * `hosting_domain` row for it is verified; `tls` is how the proxy gets certificates.
		 */
		hostingEnabled: boolean("hosting_enabled").notNull().default(false),
		hostingDomain: text("hosting_domain"),
		hostingTls: text("hosting_tls", { enum: ["off", "manual", "http01", "dns01"] }).notNull().default("off"),
		/** How many app instances it runs at most; null: what the machine offers. */
		hostingMaxApps: integer("hosting_max_apps"),
		/** Official hosting: how many app instances one org may run on this runner; null: no cap per org. */
		hostingMaxAppsPerOrg: integer("hosting_max_apps_per_org"),
		/** Where the proxy listens (`host:port`), set in Yard; null: the runner's own (its environment, config.json, or `0.0.0.0:443`). */
		hostingListen: text("hosting_listen"),
		/** Free names on the public edge (`<app>-<id>.<edge domain>`), reached through a tunnel or by proxying to `hostingPublicOrigin`. */
		hostingPublicSubdomains: boolean("hosting_public_subdomains").notNull().default(false),
		hostingPublicMode: text("hosting_public_mode", { enum: ["proxy", "tunnel"] }).notNull().default("tunnel"),
		hostingPublicOrigin: text("hosting_public_origin"),
		/** Proxy mode: whether the origin answered as this runner (checked like a direct address). */
		hostingPublicStatus: text("hosting_public_status", { enum: ["unverified", "ok", "unreachable"] }),
		hostingPublicCheckedAt: ts("hosting_public_checked_at"),
		hostingPublicError: text("hosting_public_error"),
		/** Official runners only: this runner is the public edge. It forwards traffic and runs no apps. */
		hostingEdge: boolean("hosting_edge").notNull().default(false),
		/** False: a hosting-only runner that never takes workspaces (what one carried over from before hosting was part of runners is). */
		acceptsWorkspaces: boolean("accepts_workspaces").notNull().default(true),
		/** No longer read: a runner takes remote runs from the workspaces that allow it (`workspace_runner`). Kept so no data is dropped. */
		acceptsRemoteRuns: boolean("accepts_remote_runs").notNull().default(false),
		hostingCapabilities: jsonb("hosting_capabilities").$type<HostingCapabilities>(),
		/** The name people see (plan D, DM29); null: `name`. */
		displayName: text("display_name"),
		kind: text("kind", { enum: ["computer", "box", "phone"] }).default("computer"),
		/** Its disk as the runner last reported it (`runner.disk`, runner 0.71.0+); null: never reported. */
		diskTotalBytes: bigint("disk_total_bytes", { mode: "number" }),
		diskFreeBytes: bigint("disk_free_bytes", { mode: "number" }),
		diskReportedAt: ts("disk_reported_at"),
		/** Where it runs, from `yard machines add --region`; shown on its detail page. */
		region: text("region"),
		/**
		 * The public address it last connected from, as the API saw it behind its trusted proxies (null without
		 * TRUST_PROXY, or never connected). Machines behind one address share a network: Wake picks its relay by it.
		 */
		lastPublicIp: text("last_public_ip"),
		/** When a low-space warning was last sent for it: one warning until space is back above the threshold. */
		lowSpaceWarnedAt: ts("low_space_warned_at"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("runner_org_idx").on(t.orgId), index("runner_owner_idx").on(t.ownerId)],
);

/** @deprecated The table `runner` was renamed `machine` with its rows and `rnr_` ids (plan D, DM29). @alias */
export const runner = machine;

/** How a machine serves an org: its role, what it does when its disk fills, when on-demand copies are evicted. */
export const machineOrg = pgTable(
	"machine_org",
	{
		machineId: text("machine_id")
			.notNull()
			.references(() => machine.id, { onDelete: "cascade" }),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["primary", "on_demand", "runner_only"] }).notNull().default("primary"),
		fillPolicy: text("fill_policy", { enum: ["keep_newest", "stop_and_warn"] }).notNull().default("keep_newest"),
		warnAtGb: integer("warn_at_gb").default(50),
		/** On-demand only: 7, 14 or 30. */
		evictAfterDays: integer("evict_after_days").default(14),
		/** Phones: sync over cellular too. */
		cellular: boolean("cellular").default(false),
		/** A primary's copy: every file (`full`), or the newest that fit (`newest`). Read only when `role` is `primary`. */
		copyMode: text("copy_mode", { enum: ["full", "newest"] }).notNull().default("full"),
	},
	(t) => [primaryKey({ columns: [t.machineId, t.orgId] })],
);

/** A project a machine holds a copy of; `keep`: it is never evicted. */
export const machineProject = pgTable(
	"machine_project",
	{
		machineId: text("machine_id")
			.notNull()
			.references(() => machine.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		keep: boolean("keep").notNull(),
		/** When someone last opened the project on this machine: on-demand copies unopened for the org's keep days are evicted. */
		openedAt: ts("opened_at"),
	},
	(t) => [primaryKey({ columns: [t.machineId, t.projectId] })],
);

/**
 * A one-time code for adding a machine (`yard machines add <name> --code …`). Only its sha256 is kept; it works once,
 * for 15 minutes, and redeeming it creates the machine (`runner_id`).
 */
export const machineCode = pgTable(
	"machine_code",
	{
		id: id("mcd"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		codeHash: text("code_hash").notNull().unique(),
		name: text("name"),
		region: text("region"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		expiresAt: ts("expires_at").notNull(),
		usedAt: ts("used_at"),
		runnerId: text("runner_id").references(() => machine.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("machine_code_org_idx").on(t.orgId)],
);

/** A path of a project pinned to a machine: kept there even when on-demand copies are evicted. */
export const machinePin = pgTable(
	"machine_pin",
	{
		id: id("pin"),
		machineId: text("machine_id")
			.notNull()
			.references(() => machine.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		path: text("path").notNull(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("machine_pin_path").on(t.machineId, t.projectId, t.path)],
);

/** How far a machine's copy of a project has synced: its version vector, its disk, its state. */
export const syncPeerState = pgTable(
	"sync_peer_state",
	{
		id: id("syp"),
		machineId: text("machine_id")
			.notNull()
			.references(() => machine.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		/** `{v:1, clocks:{[machineId]: n}}`. */
		vector: jsonb("vector").$type<{ v: 1; clocks: Record<string, number> }>().notNull(),
		lastSeenAt: ts("last_seen_at"),
		bytesUsed: bigint("bytes_used", { mode: "number" }),
		bytesFree: bigint("bytes_free", { mode: "number" }),
		state: text("state", { enum: ["synced", "catching_up", "uploading", "full", "offline"] }),
	},
	(t) => [unique("sync_peer_state_machine_project").on(t.machineId, t.projectId)],
);

/** A runner that connected from a machine other than the one it is pinned to, and what an admin decided. */
export const runnerDeviceChange = pgTable(
	"runner_device_change",
	{
		id: id("rdc"),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		publicKey: text("public_key").notNull(),
		machineIdHash: text("machine_id_hash").notNull(),
		hostname: text("hostname").notNull(),
		os: text("os").notNull(),
		arch: text("arch").notNull(),
		ip: text("ip"),
		firstSeenAt: createdAt(),
		lastSeenAt: ts("last_seen_at").notNull(),
		decision: text("decision", { enum: ["approved", "rejected"] }),
		decidedAt: ts("decided_at"),
		decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
	},
	(t) => [index("runner_device_change_runner_idx").on(t.runnerId)],
);

/**
 * A request to make an org or personal runner official (docs/runner.md, Promoting a runner): an instance admin submits
 * it, any instance admin (the submitter too) confirms or declines it in Admin → Runners. One open request per runner.
 */
export const runnerPromotion = pgTable(
	"runner_promotion",
	{
		id: id("rpr"),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		requestedBy: text("requested_by")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		fromScope: text("from_scope", { enum: ["org", "personal"] }).notNull(),
		/** The org it belonged to, for the record (and who is told). */
		fromOrgId: text("from_org_id").references(() => org.id, { onDelete: "set null" }),
		/** A personal runner's owner when it was submitted. */
		fromOwnerId: text("from_owner_id").references(() => user.id, { onDelete: "set null" }),
		tier: text("tier", { enum: ["standard", "pro"] }).notNull().default("standard"),
		/** What its hosting becomes: kept as official hosting, turned off, or the public edge. */
		hosting: text("hosting", { enum: ["keep", "off", "edge"] }).notNull().default("keep"),
		/** Domains of the runner that go back to the former owner instead of becoming the instance's. */
		releaseDomains: jsonb("release_domains").$type<string[]>().notNull().default([]),
		note: text("note"),
		decision: text("decision", { enum: ["confirmed", "declined", "withdrawn"] }),
		decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
		decidedAt: ts("decided_at"),
		createdAt: createdAt(),
	},
	(t) => [index("runner_promotion_runner_idx").on(t.runnerId), uniqueIndex("runner_promotion_open_uniq").on(t.runnerId).where(sql`${t.decision} is null`)],
);

/** A ticket a browser takes to a runner's own domain: one use, one connection, checked with the API when used. */
export const directTicket = pgTable(
	"direct_ticket",
	{
		id: id("dtk"),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		workspaceId: text("workspace_id").notNull(),
		purpose: text("purpose", { enum: ["terminal", "file"] }).notNull(),
		expiresAt: ts("expires_at").notNull(),
		usedAt: ts("used_at"),
		createdAt: createdAt(),
	},
	(t) => [index("direct_ticket_expires_idx").on(t.expiresAt)],
);

/**
 * A runner connection waiting for the browser (docs/runner.md → Connect a runner): the device-code flow of `yard login`
 * for runners. The machine polls with its device token; once the person confirms, the runners it became are listed in
 * `registrations` and their setup tokens are sealed (in `secret`, under this row's id) until the machine picks them up,
 * once. In the database so any API process can answer.
 */
export const runnerConnect = pgTable("runner_connect", {
	id: id("rcn"),
	codeHash: text("code_hash").notNull().unique(),
	deviceTokenHash: text("device_token_hash").notNull().unique(),
	/** `connect` (`yard connect`): a key for the CLI, and a runner only when the person chooses it; `setup`/`add`: older `yard runner connect`. */
	purpose: text("purpose", { enum: ["setup", "add", "connect"] }).notNull(),
	/** What the machine said about itself (RunnerConnectMachine): shown, never trusted. */
	machine: jsonb("machine").$type<{ hostname: string; os: string; arch: string; mode: string; cpus: number; memBytes: number; version: string }>().notNull(),
	userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
	/** The runners made on approval, in order: the first is the machine's main one when it is set up. */
	registrations: jsonb("registrations").$type<{ runnerId: string; name: string; scope: "personal" | "org"; orgId: string | null; orgSlug: string | null; orgName: string | null }[]>(),
	/** The CLI key minted on approval (`connect`); revoked if the machine never picks it up. */
	keyId: text("key_id"),
	deniedAt: ts("denied_at"),
	approvedAt: ts("approved_at"),
	pickedUpAt: ts("picked_up_at"),
	expiresAt: ts("expires_at").notNull(),
	createdAt: createdAt(),
});
