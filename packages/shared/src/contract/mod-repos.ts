/** Report broken (a mod's diagnosis and fixes), its runs, and mods kept as packages on GitHub: repos, the lock and publishing. */
import { z } from "zod";
import { KV_SCOPES, ModId, ModProblem } from "./mod-manifest.ts";

export const ModFix = z.object({
	kind: z.enum(["secret", "wait", "draft", "setup", "network", "webhook", "retry"]),
	label: z.string(),
	secret: z.string().nullable(),
	setupStep: z.number().int().nullable(),
});
export type ModFix = z.infer<typeof ModFix>;

export const ModDiagnosis = z
	.object({
		cause: z.enum(["missing_key", "expired_key", "rate_limited", "blocked_host", "outside_changed", "webhook_signature", "step_bug", "computer_offline", "unknown"]),
		title: z.string(),
		detail: z.string(),
		fixes: z.array(ModFix),
	})
	.meta({ id: "ModDiagnosis" });
export type ModDiagnosis = z.infer<typeof ModDiagnosis>;

export const ReportModBroken = z.object({
	/** A failed run (`mod.run` entity id), an entity the mod made, or a webhook: what was broken. */
	run: z.string().max(80).optional(),
	entity: z.string().max(300).optional(),
	webhook: z.string().max(80).optional(),
	note: z.string().max(2000).optional(),
});
export const ModReportDto = z
	.object({
		reportId: z.string(),
		diagnosis: ModDiagnosis,
		/** What the agent is given: steps, log, webhook history, files, last change. Never a secret's value. */
		context: z.string(),
		/** The first message of the agent chat it opens. */
		prompt: z.string(),
	})
	.meta({ id: "ModReport" });
export type ModReportDto = z.infer<typeof ModReportDto>;

// The mod page: its runs, and what it keeps in its cache

/** One kept run of a mod's action or system (a `mod.run` entity), for the mod page's Runs tab. */
export const ModRunEntry = z
	.object({
		/** The `mod.run` entity: what Report broken is given as `run`. */
		id: z.string(),
		/** The action (`jira.move`) or system that ran. */
		name: z.string(),
		status: z.enum(["done", "failed", "waiting"]),
		/** What started it: `webhook`, `manual`, `project.ready`, …; null for a person or an agent running it. */
		trigger: z.string().nullable(),
		/** Who it ran as: a user id, null for an agent. */
		by: z.string().nullable(),
		byName: z.string().nullable(),
		createdAt: z.string(),
		/** The steps' time together. */
		ms: z.number().int(),
		tokens: z.number().int(),
		error: z.string().nullable(),
		steps: z.array(z.object({ type: z.string(), id: z.string().nullable(), ms: z.number(), ok: z.boolean(), note: z.string().nullable() })),
	})
	.meta({ id: "ModRunEntry" });
export type ModRunEntry = z.infer<typeof ModRunEntry>;

/** A mod's runs here, newest first (at most 100), and how many failed since midnight (UTC). */
export const ModRunList = z.object({ runs: z.array(ModRunEntry), failedToday: z.number().int() }).meta({ id: "ModRunList" });
export type ModRunList = z.infer<typeof ModRunList>;

/** One value a mod keeps that the caller can see: their own, the project's, the org's. Its value is not sent. */
export const ModKvEntry = z
	.object({ scope: z.enum(KV_SCOPES), key: z.string(), bytes: z.number().int(), updatedAt: z.string(), expiresAt: z.string().nullable() })
	.meta({ id: "ModKvEntry" });
export type ModKvEntry = z.infer<typeof ModKvEntry>;
export const ModKvList = z.object({ entries: z.array(ModKvEntry), bytes: z.number().int() }).meta({ id: "ModKvList" });
export type ModKvList = z.infer<typeof ModKvList>;

// GitHub

const RepoName = z.string().regex(/^[\w.-]{1,100}\/[\w.-]{1,100}$/, "owner/repo");
export const InspectModRepo = z.object({ repo: RepoName, ref: z.string().max(200).optional() });
export const RepoModDto = z
	.object({
		/** The folder: "" for a repo that is one mod, `mods/<id>` for one of many. */
		path: z.string(),
		id: z.string(),
		name: z.string(),
		version: z.string(),
		description: z.string(),
		needs: z.array(z.string()),
		adds: z.object({ entities: z.array(z.string()), components: z.array(z.string()), systems: z.array(z.string()), actions: z.array(z.string()), views: z.array(z.string()) }),
		/** Needs it lacks here (`mod: insights >=2` not installed). */
		missing: z.array(z.string()),
		problems: z.array(ModProblem),
		/** This Yard can run it (`yard` in its manifest). */
		runs: z.boolean(),
		installed: z.string().nullable(),
	})
	.meta({ id: "RepoMod" });
export type RepoModDto = z.infer<typeof RepoModDto>;
export const ModRepoDto = z.object({ repo: z.string(), ref: z.string(), sha: z.string(), mods: z.array(RepoModDto) }).meta({ id: "ModRepo" });

export const InstallModsFromRepo = z.object({
	repo: RepoName,
	ref: z.string().max(200).optional(),
	/** The folders to install (`path` of each); all when not given. */
	mods: z.array(z.string().max(200)).max(50).optional(),
	for: z.enum(["org", "project", "me", "workspace"]).default("workspace"),
	project: z.string().optional(),
	/** Needs the person unticked: the install leaves them out of the manifest. */
	without: z.array(z.string().max(200)).max(50).default([]),
	/** The name to install one mod under, instead of its own id: a second copy beside one with that id. */
	as: ModId.optional(),
});
export const ModLockEntry = z.object({ name: z.string(), repo: z.string(), path: z.string(), version: z.string(), sha: z.string() });
export type ModLockEntry = z.infer<typeof ModLockEntry>;
export const ModLockDto = z.object({ entries: z.array(ModLockEntry), text: z.string(), written: z.boolean() }).meta({ id: "ModLock" });
export const InstalledFromRepo = z.object({ installed: z.array(z.string()), lock: ModLockDto }).meta({ id: "InstalledFromRepo" });
export const ModRepoSearch = z.object({ repos: z.array(z.object({ repo: z.string(), description: z.string(), stars: z.number().int(), updatedAt: z.string().nullable(), org: z.boolean() })) }).meta({ id: "ModRepoSearch" });

export const PublishMod = z.object({
	repo: RepoName,
	/** Where in the repo: "" for its root, `mods/<id>` beside others. Default: `mods/<id>` unless the repo is new. */
	path: z.string().max(200).optional(),
	/** New repo: make it (needs the App on the owner). */
	create: z.boolean().default(false),
	private: z.boolean().default(true),
	version: z.string().regex(/^\d+\.\d+\.\d+$/).optional(),
	changelog: z.string().max(10_000).optional(),
});
export const ModPublishPlan = z
	.object({
		version: z.string(),
		bump: z.enum(["major", "minor", "patch"]),
		changelog: z.string(),
		tag: z.string(),
		problems: z.array(ModProblem),
		warnings: z.array(ModProblem),
	})
	.meta({ id: "ModPublishPlan" });
export const ModPublished = z.object({ tag: z.string(), sha: z.string(), release: z.string() }).meta({ id: "ModPublished" });
export type ModRepoDto = z.infer<typeof ModRepoDto>;
export type ModLockDto = z.infer<typeof ModLockDto>;
export type InstalledFromRepo = z.infer<typeof InstalledFromRepo>;
export type ModRepoSearch = z.infer<typeof ModRepoSearch>;
export type ModPublishPlan = z.infer<typeof ModPublishPlan>;
export type ModPublished = z.infer<typeof ModPublished>;
