/**
 * Actions (docs/public/features/actions.md): a workspace's repeatable work. An action is a folder
 * `actions/<slug>/` in the workspace home with an `action.yaml` manifest (`ActionManifest`) and its scripts; a
 * workflow is an action whose steps call other actions, scripts, approvals, waits and agent steps. Every applied
 * change is a numbered version (a commit of the `actions/` git repository); a run keeps the version it started on.
 */
import { z } from "zod";
import { SealedSecret } from "./vault.ts";
import { CONTEXT_LIMIT, ContextEntity, ContextPath } from "./context.ts";

// ---------------------------------------------------------------------------
// The manifest (action.yaml)
// ---------------------------------------------------------------------------

/** Slugs and step ids: lowercase, digits and dashes, starting with a letter. Also folder names, so nothing else. */
export const ActionSlug = z
	.string()
	.min(1)
	.max(64)
	.regex(/^[a-z][a-z0-9-]*$/, "use lowercase letters, digits and dashes, starting with a letter")
	.meta({ id: "ActionSlug" });

const InputName = z.string().min(1).max(64).regex(/^[a-z_][a-z0-9_]*$/, "use lowercase letters, digits and underscores");
const SecretName = z.string().min(1).max(128).regex(/^[A-Z_][A-Z0-9_]*$/, "use uppercase letters, digits and underscores");

export const ActionInputType = z.enum(["text", "choice", "files", "bool", "number"]).meta({ id: "ActionInputType" });
export type ActionInputType = z.infer<typeof ActionInputType>;

export const ActionInput = z
	.object({
		name: InputName,
		label: z.string().max(200).optional(),
		type: ActionInputType,
		required: z.boolean().default(false),
		default: z.union([z.string(), z.number(), z.boolean()]).optional(),
		/** `choice`: the values to pick from. */
		options: z.array(z.string().max(200)).max(50).optional(),
		/** `files`: accepted extensions (`png`, `jpg`). */
		accept: z.array(z.string().max(16)).max(20).optional(),
		/** What it is for: shown under the field and given to agents calling the action as a tool. */
		description: z.string().max(1000).optional(),
	})
	.superRefine((input, ctx) => {
		if (input.type === "choice" && !input.options?.length) ctx.addIssue({ code: "custom", path: ["options"], message: "a choice needs options" });
	})
	.meta({ id: "ActionInput" });
export type ActionInput = z.infer<typeof ActionInput>;

export const ActionStepKind = z.enum(["script", "action", "approval", "wait", "agent", "if", "notify"]).meta({ id: "ActionStepKind" });
export type ActionStepKind = z.infer<typeof ActionStepKind>;

/** A step that waits for a person outside Yard (Steam Guard, a 2FA prompt) instead of failing. */
export const ActionWait = z
	.object({
		/** A log line matching this (a case-insensitive regular expression) starts the wait; `::yard-wait <label>` always does. */
		match: z.string().max(500).optional(),
		/** Shown as "Waiting for <label>". */
		label: z.string().min(1).max(100),
		/** How long the step waits for the person before it fails. */
		timeoutMs: z.number().int().min(60_000).max(24 * 3_600_000).default(15 * 60_000),
		/** Folders (relative to the step's home) kept on the runner between runs: a sign-in that should not ask every time. */
		keep: z.array(z.string().max(200)).max(10).default([]),
	})
	.meta({ id: "ActionWait" });
export type ActionWait = z.infer<typeof ActionWait>;

export const ActionStep = z
	.object({
		id: ActionSlug,
		name: z.string().min(1).max(200),
		kind: ActionStepKind,
		/** `script`: the script's path in the action's folder, or a command line. `action`: the called action's slug. */
		run: z.string().max(4000).optional(),
		/** `action`: inputs passed to it, templated (`{{inputs.version}}`). */
		with: z.record(z.string(), z.string().max(2000)).optional(),
		/** Toolbox programs the step needs. */
		tools: z.array(z.string().max(64)).max(20).default([]),
		/** `files/` folders, `repo@ref` paths and inputs it reads (shown on the step). */
		reads: z.array(z.string().max(500)).max(20).default([]),
		/** `files/` folders it writes. */
		writes: z.array(z.string().max(500)).max(20).default([]),
		/** Secret names given to the step as environment variables. */
		secrets: z.array(SecretName).max(20).default([]),
		/** `<repo>@<ref>`: a read-only checkout of that repository for the run, at `$YARD_REPO`. */
		repo: z.string().max(300).optional(),
		/** Runs the step only when this is true (`{{inputs.branch}} equals default`). */
		if: z.string().max(2000).optional(),
		/** Agent steps: may be switched off per run; `optionalInput` names the bool input that does it. */
		optional: z.boolean().default(false),
		optionalInput: InputName.optional(),
		wait: ActionWait.optional(),
		/** `approval`: user ids, or `members` (anyone who may edit the workspace). */
		approvers: z.array(z.string().max(64)).max(20).default([]),
		/** `agent`: what the agent is asked. `notify`: the message. */
		prompt: z.string().max(8000).optional(),
		timeoutMs: z.number().int().min(1000).max(6 * 3_600_000).default(30 * 60_000),
	})
	.superRefine((step, ctx) => {
		if ((step.kind === "script" || step.kind === "action") && !step.run?.trim()) ctx.addIssue({ code: "custom", path: ["run"], message: `a ${step.kind} step needs run` });
		if ((step.kind === "agent" || step.kind === "notify") && !step.prompt?.trim()) ctx.addIssue({ code: "custom", path: ["prompt"], message: `a ${step.kind} step needs prompt` });
		if (step.kind === "wait" && !step.wait) ctx.addIssue({ code: "custom", path: ["wait"], message: "a wait step needs wait" });
	})
	.meta({ id: "ActionStep" });
export type ActionStep = z.infer<typeof ActionStep>;
export type ActionStepInput = z.input<typeof ActionStep>;

export const ActionTrigger = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("manual") }),
		/** 5-field cron in `timezone`. */
		z.object({ kind: z.literal("schedule"), cron: z.string().min(9).max(100), timezone: z.string().max(64).default("UTC") }),
		/** A tag pushed to a repository of the workspace; `version` is set to the tag (without a leading `v`). */
		z.object({ kind: z.literal("tag"), repo: z.string().min(1).max(200), pattern: z.string().min(1).max(100).default("v*") }),
		/** Files added to a `files/` folder start one run for the batch, its new files as `input`. */
		z.object({ kind: z.literal("files"), folder: z.string().min(1).max(300), glob: z.string().max(100).default("*"), input: InputName.optional() }),
	])
	.meta({ id: "ActionTrigger" });
export type ActionTrigger = z.infer<typeof ActionTrigger>;

export const ActionToolSettings = z
	.object({
		name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64).optional(),
		/** What agents read to decide when to call it. */
		description: z.string().max(2000).optional(),
	})
	.meta({ id: "ActionToolSettings" });

/** A repository an action reads: its name in the workspace (`godot-game` or `northport/godot-game`) and what of it. */
export const ActionRepo = z
	.object({
		repo: z.string().min(1).max(200),
		/** A branch (its newest commit, fetched before each run), a tag or a commit. Default: the branch the workspace reads. */
		ref: z.string().max(200).optional(),
	})
	.meta({ id: "ActionRepo" });
export type ActionRepo = z.infer<typeof ActionRepo>;

/** `$YARD_REPO_<NAME>` for a repository: its name upper-cased, every other character an underscore. */
export const repoEnvName = (slug: string) => `YARD_REPO_${slug.replace(/^.*\//, "").toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;

/** A step's `repo` (`godot-game@v0.9.3`) as a repository and ref. */
export function parseStepRepo(text: string): ActionRepo {
	const at = text.lastIndexOf("@");
	return at > 0 ? { repo: text.slice(0, at), ref: text.slice(at + 1) || undefined } : { repo: text };
}

/** Every repository a manifest reads: its `repos` and its steps' `repo`, each repository and ref once. */
export function manifestRepos(m: Pick<ActionManifest, "repos" | "steps">): ActionRepo[] {
	const all = [...(m.repos ?? []), ...m.steps.flatMap((s) => (s.repo ? [parseStepRepo(s.repo)] : []))];
	const seen = new Set<string>();
	return all.filter((r) => {
		const key = `${r.repo}@${r.ref ?? ""}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export const ActionManifest = z
	.object({
		kind: z.enum(["action", "workflow"]).default("action"),
		title: z.string().min(1).max(200),
		description: z.string().max(4000).default(""),
		inputs: z.array(ActionInput).max(30).default([]),
		steps: z.array(ActionStep).min(1).max(50),
		/** Templated paths of what the action makes (`files/menus/out/{{inputs.name}}/*.pdf`). */
		outputs: z.array(z.string().max(500)).max(20).default([]),
		triggers: z.array(ActionTrigger).max(10).default([]),
		tool: ActionToolSettings.optional(),
		/**
		 * Repositories of the workspace every run gets, fetched first so a run always uses their newest commit at `ref`
		 * (the branch the workspace reads by default; a tag or commit pins it). Each is at `$YARD_REPO_<NAME>` (read-only copy).
		 */
		repos: z.array(ActionRepo).max(10).default([]),
	})
	.superRefine((m, ctx) => {
		const ids = new Set<string>();
		m.steps.forEach((s, i) => {
			if (ids.has(s.id)) ctx.addIssue({ code: "custom", path: ["steps", i, "id"], message: `step id "${s.id}" is used twice` });
			ids.add(s.id);
			if (s.optionalInput && !m.inputs.some((input) => input.name === s.optionalInput && input.type === "bool"))
				ctx.addIssue({ code: "custom", path: ["steps", i, "optionalInput"], message: `"${s.optionalInput}" is not a yes/no input` });
		});
		const names = new Set<string>();
		m.inputs.forEach((input, i) => {
			if (names.has(input.name)) ctx.addIssue({ code: "custom", path: ["inputs", i, "name"], message: `input "${input.name}" is used twice` });
			names.add(input.name);
		});
	})
	.meta({ id: "ActionManifest" });
export type ActionManifest = z.infer<typeof ActionManifest>;
export type ActionManifestInput = z.input<typeof ActionManifest>;

/** Where a manifest went wrong: `steps.2.run: a script step needs run`. */
export function manifestProblems(error: z.ZodError): string[] {
	return error.issues.map((issue) => `${issue.path.length ? `${issue.path.join(".")}: ` : ""}${issue.message}`);
}

/** Whether a step needs an agent when it runs. */
export const usesAgent = (m: Pick<ActionManifest, "steps">) => m.steps.some((s) => s.kind === "agent");

// ---------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------

export const ActionRunStatus = z.enum(["queued", "running", "waiting", "succeeded", "failed", "cancelled"]).meta({ id: "ActionRunStatus" });
export type ActionRunStatus = z.infer<typeof ActionRunStatus>;
export const ActionRunTrigger = z.enum(["manual", "form", "schedule", "tag", "files", "workflow", "agent", "cli"]).meta({ id: "ActionRunTrigger" });
export type ActionRunTrigger = z.infer<typeof ActionRunTrigger>;
export const ActionStepStatus = z.enum(["pending", "running", "waiting", "passed", "failed", "skipped", "not_run"]).meta({ id: "ActionStepStatus" });
export type ActionStepStatus = z.infer<typeof ActionStepStatus>;
export const ActionToolAccess = z.enum(["all", "projects", "people"]).meta({ id: "ActionToolAccess" });
export type ActionToolAccess = z.infer<typeof ActionToolAccess>;

export const ActionVersionRef = z
	.object({ id: z.string(), number: z.number().int().nullable(), commitSha: z.string(), summary: z.string().nullable(), createdAt: z.string() })
	.meta({ id: "ActionVersionRef" });

export const ActionLastRun = z
	.object({ id: z.string(), number: z.number().int(), status: ActionRunStatus, label: z.string().nullable(), at: z.string(), waitingLabel: z.string().nullable() })
	.meta({ id: "ActionLastRun" });

export const ActionSummary = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		slug: z.string(),
		kind: z.enum(["action", "workflow"]),
		title: z.string(),
		description: z.string(),
		/** Not applied yet: only a proposal on a branch. */
		draft: z.boolean(),
		/** Who is writing the draft ("Claude Code"), when an agent is. */
		draftBy: z.string().nullable(),
		draftBranch: z.string().nullable(),
		version: ActionVersionRef.nullable(),
		stepCount: z.number().int(),
		/** Steps that need an agent; 0 = Script only. */
		agentSteps: z.number().int(),
		approvals: z.number().int(),
		triggers: z.array(ActionTrigger),
		inputs: z.array(ActionInput),
		lastRun: ActionLastRun.nullable(),
		runCount: z.number().int(),
		toolName: z.string(),
		toolEnabled: z.boolean(),
		toolAccess: ActionToolAccess,
		pausedAt: z.string().nullable(),
		archivedAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "ActionSummary" });
export type ActionSummary = z.infer<typeof ActionSummary>;

export const ActionGitState = z
	.object({ enabled: z.boolean(), remote: z.string().nullable(), branch: z.string(), pushedAt: z.string().nullable(), pushError: z.string().nullable() })
	.meta({ id: "ActionGitState" });
export type ActionGitState = z.infer<typeof ActionGitState>;

export const ActionList = z.object({ actions: z.array(ActionSummary), git: ActionGitState }).meta({ id: "ActionList" });
export type ActionList = z.infer<typeof ActionList>;

export const ActionDetail = ActionSummary.extend({
	manifest: ActionManifest.nullable(),
	/** The manifest of the draft branch, when the action has one. */
	draftManifest: ActionManifest.nullable(),
	toolDescription: z.string(),
	toolProjects: z.array(z.string()),
	/** The action's own chat (`chat:act_…`), once someone used it. */
	chatId: z.string().nullable(),
	canEdit: z.boolean(),
}).meta({ id: "ActionDetail" });
export type ActionDetail = z.infer<typeof ActionDetail>;

/** A file of an action written in one save. `content: null` removes it. */
export const ActionFileWrite = z.object({ path: z.string().min(1).max(300), content: z.string().max(2_000_000).nullable() }).meta({ id: "ActionFileWrite" });
export type ActionFileWrite = z.infer<typeof ActionFileWrite>;

/** The most a description of an action may hold, in characters. A composer attaches longer pasted text as a file. */
export const ACTION_DESCRIBE_MAX = 20_000;

export const CreateActionBody = z
	.object({
		title: z.string().min(1).max(200),
		slug: ActionSlug.optional(),
		kind: z.enum(["action", "workflow"]).default("action"),
		/** The first version's files; an `action.yaml` is written from `title` when there is none. */
		files: z.array(ActionFileWrite).max(50).default([]),
		/** What a person described: kept as the draft's description for the agent to work from. */
		describe: z.string().max(ACTION_DESCRIBE_MAX).optional(),
		/** What was attached to the description, given to the agent that builds it as a chat message's context is. */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		/** The workspace's agent that builds it from `describe` (`/v1/workspaces/{ws}/agents`); the workspace's rules otherwise. */
		agentId: z.string().max(64).optional(),
		/** The runner its runs start on while it is online; the workspace's (or Settings › Actions') otherwise. */
		runnerId: z.string().max(64).optional(),
	})
	.meta({ id: "CreateActionBody" });
export type CreateActionBody = z.infer<typeof CreateActionBody>;

export const PatchActionBody = z
	.object({
		title: z.string().min(1).max(200).optional(),
		toolEnabled: z.boolean().optional(),
		toolName: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64).optional(),
		toolDescription: z.string().max(2000).optional(),
		toolAccess: ActionToolAccess.optional(),
		toolProjects: z.array(z.string()).max(100).optional(),
	})
	.meta({ id: "PatchActionBody" });
export type PatchActionBody = z.infer<typeof PatchActionBody>;

export const ActionFileChange = z.object({ path: z.string(), added: z.number().int(), removed: z.number().int() }).meta({ id: "ActionFileChange" });
export type ActionFileChange = z.infer<typeof ActionFileChange>;

export const ActionVersion = z
	.object({
		id: z.string(),
		actionId: z.string(),
		number: z.number().int().nullable(),
		status: z.enum(["proposed", "applied", "discarded"]),
		branch: z.string(),
		commitSha: z.string(),
		summary: z.string().nullable(),
		filesChanged: z.array(ActionFileChange),
		byUserName: z.string().nullable(),
		byAgent: z.string().nullable(),
		chatId: z.string().nullable(),
		fromRunId: z.string().nullable(),
		testRunId: z.string().nullable(),
		appliedBy: z.string().nullable(),
		createdAt: z.string(),
		/** Problems in its `action.yaml`; a version with any cannot be applied. */
		problems: z.array(z.string()),
	})
	.meta({ id: "ActionVersion" });
export type ActionVersion = z.infer<typeof ActionVersion>;
export const ActionVersionList = z.object({ versions: z.array(ActionVersion) }).meta({ id: "ActionVersionList" });
export const ActionVersionDetail = ActionVersion.extend({ diff: z.string() }).meta({ id: "ActionVersionDetail" });
export type ActionVersionDetail = z.infer<typeof ActionVersionDetail>;

export const ProposeVersionBody = z
	.object({
		/** The branch with the change (`chat/…`, `edit/…`, `draft/…`). */
		branch: z.string().min(1).max(200),
		summary: z.string().max(500).optional(),
		fromRunId: z.string().optional(),
	})
	.meta({ id: "ProposeVersionBody" });
export type ProposeVersionBody = z.infer<typeof ProposeVersionBody>;

export const ActionFileEntry = z.object({ path: z.string(), size: z.number().int() }).meta({ id: "ActionFileEntry" });
export const ActionFiles = z.object({ ref: z.string(), files: z.array(ActionFileEntry) }).meta({ id: "ActionFiles" });
export type ActionFiles = z.infer<typeof ActionFiles>;
export const ActionFileContent = z.object({ ref: z.string(), path: z.string(), content: z.string() }).meta({ id: "ActionFileContent" });
export const CommitActionFilesBody = z
	.object({
		/** The branch to commit on; `edit/<topic>` made from the current version when it does not exist. */
		branch: z.string().min(1).max(200),
		files: z.array(ActionFileWrite).min(1).max(50),
		message: z.string().min(1).max(500),
		/** Also propose it as the next version. */
		propose: z.boolean().default(true),
	})
	.meta({ id: "CommitActionFilesBody" });
export type CommitActionFilesBody = z.infer<typeof CommitActionFilesBody>;

// Runs ----------------------------------------------------------------------

export const ActionOutputFile = z.object({ path: z.string(), bytes: z.number().int() }).meta({ id: "ActionOutputFile" });
export type ActionOutputFile = z.infer<typeof ActionOutputFile>;

export const ActionStepEvent = z
	.object({ at: z.string(), kind: z.enum(["info", "ok", "wait", "error"]), text: z.string().max(500) })
	.meta({ id: "ActionStepEvent" });
export type ActionStepEvent = z.infer<typeof ActionStepEvent>;

export const ActionStepResult = z
	.object({
		stepId: z.string(),
		name: z.string(),
		kind: ActionStepKind,
		status: ActionStepStatus,
		startedAt: z.string().nullable(),
		durationMs: z.number().int().nullable(),
		exitCode: z.number().int().nullable(),
		summary: z.string().nullable(),
		/** Sign-in lines and waits: "Signed in as STEAM_USER", "Waited 57 s for Steam Guard". */
		events: z.array(ActionStepEvent),
		/** While waiting: for whom. */
		waitingLabel: z.string().nullable(),
		approvedBy: z.string().nullable(),
		childRunId: z.string().nullable(),
		outputs: z.array(ActionOutputFile),
	})
	.meta({ id: "ActionStepResult" });
export type ActionStepResult = z.infer<typeof ActionStepResult>;

export const ActionDiagnosis = z
	.object({ text: z.string(), agent: z.string(), at: z.string(), versionId: z.string().nullable() })
	.meta({ id: "ActionDiagnosis" });
export type ActionDiagnosis = z.infer<typeof ActionDiagnosis>;

export const ActionRunSummary = z
	.object({
		id: z.string(),
		actionId: z.string(),
		actionTitle: z.string(),
		actionSlug: z.string(),
		versionNumber: z.number().int().nullable(),
		number: z.number().int(),
		status: ActionRunStatus,
		waitingFor: z.enum(["approval", "person"]).nullable(),
		waitingLabel: z.string().nullable(),
		/** The step it is at, for "step 4 of 5". */
		stepIndex: z.number().int().nullable(),
		stepCount: z.number().int(),
		preview: z.boolean(),
		triggeredBy: ActionRunTrigger,
		startedBy: z.string().nullable(),
		startedByName: z.string().nullable(),
		/** The project or chat whose agent started it. */
		caller: z.object({ kind: z.enum(["project", "chat"]), id: z.string(), title: z.string() }).nullable(),
		parentRunId: z.string().nullable(),
		/** "tag v0.9.3", "Wine list". */
		label: z.string().nullable(),
		outputs: z.array(ActionOutputFile),
		error: z.string().nullable(),
		createdAt: z.string(),
		startedAt: z.string().nullable(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "ActionRunSummary" });
export type ActionRunSummary = z.infer<typeof ActionRunSummary>;

export const ActionRunDetail = ActionRunSummary.extend({
	inputs: z.record(z.string(), z.unknown()),
	steps: z.array(ActionStepResult),
	diagnosis: ActionDiagnosis.nullable(),
	/** The repositories the run read, at the commit it used. */
	repos: z.array(z.object({ slug: z.string(), ref: z.string(), sha: z.string(), error: z.string().nullable() })),
	runnerId: z.string().nullable(),
	canApprove: z.boolean(),
}).meta({ id: "ActionRunDetail" });
export type ActionRunDetail = z.infer<typeof ActionRunDetail>;

export const ActionRunList = z.object({ runs: z.array(ActionRunSummary) }).meta({ id: "ActionRunList" });
export type ActionRunList = z.infer<typeof ActionRunList>;
export const ActionRunFilter = z.enum(["all", "waiting", "failed", "agents", "mine"]).meta({ id: "ActionRunFilter" });

export const RunActionBody = z
	.object({
		inputs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string().max(500)).max(200)])).default({}),
		/** A proposed version to try (a preview run); the current version otherwise. */
		versionId: z.string().optional(),
		/** Only from this step on, with the files of `fromRunId`. */
		fromStep: z.string().optional(),
		fromRunId: z.string().optional(),
		/** Steps to skip this time (optional agent steps switched off). */
		skip: z.array(z.string()).max(50).default([]),
		/** Runs on the runner but marks the run a test: it never counts as the action's last run. */
		preview: z.boolean().default(false),
	})
	.meta({ id: "RunActionBody" });
export type RunActionBody = z.infer<typeof RunActionBody>;

export const ActionLog = z.object({ stepId: z.string(), text: z.string(), truncated: z.boolean() }).meta({ id: "ActionLog" });
export type ActionLog = z.infer<typeof ActionLog>;

// Secrets, toolbox, folders, settings -----------------------------------------

export const ActionSecretScope = z.enum(["workspace", "actions", "step"]).meta({ id: "ActionSecretScope" });
export type ActionSecretScope = z.infer<typeof ActionSecretScope>;

export const ActionSecret = z
	.object({
		id: z.string(),
		name: z.string(),
		scope: ActionSecretScope,
		actionIds: z.array(z.string()),
		stepRef: z.string().nullable(),
		/** Named (by an agent, or a person) but nobody gave it a value: "Needs a value". */
		empty: z.boolean(),
		/** Actions and steps whose manifest lists it: "Publish to Steam · step 4". */
		usedBy: z.array(z.object({ actionId: z.string(), title: z.string(), stepId: z.string() })),
		askedBy: z.object({ chatId: z.string(), title: z.string() }).nullable(),
		setBy: z.string().nullable(),
		updatedAt: z.string(),
		lastUsedAt: z.string().nullable(),
	})
	.meta({ id: "ActionSecret" });
export type ActionSecret = z.infer<typeof ActionSecret>;
export const ActionSecretList = z.object({ secrets: z.array(ActionSecret) }).meta({ id: "ActionSecretList" });

export const PutActionSecretBody = z
	.object({
		name: SecretName,
		/** Write-only, sealed in the browser to the org's vault (`sealForWorkspace`). Leave out to keep the value (or to only name it). */
		sealed: SealedSecret.optional(),
		/** A plain value, from a client without the vault (refused once `CUSTOMER_SECRETS_SEALED` is on). */
		value: z.string().max(64 * 1024).optional(),
		scope: ActionSecretScope.default("workspace"),
		actionIds: z.array(z.string()).max(100).default([]),
		stepRef: z.string().max(200).optional(),
	})
	.meta({ id: "PutActionSecretBody" });
export type PutActionSecretBody = z.infer<typeof PutActionSecretBody>;

export const ActionToolboxItem = z
	.object({
		id: z.string(),
		name: z.string(),
		version: z.string().nullable(),
		installScript: z.string(),
		source: z.string().nullable(),
		cachedOn: z.array(z.object({ runnerId: z.string(), runnerName: z.string(), version: z.string().nullable(), installedAt: z.string() })),
	})
	.meta({ id: "ActionToolboxItem" });
export type ActionToolboxItem = z.infer<typeof ActionToolboxItem>;
export const PutActionToolBody = z
	.object({
		name: z.string().regex(/^[a-z][a-z0-9_.-]*$/).max(64),
		version: z.string().max(100).optional(),
		/** The install script: it installs into `$TOOLBOX` (`$TOOLBOX/bin` is on every step's PATH). */
		script: z.string().min(1).max(64 * 1024),
		source: z.string().max(300).optional(),
	})
	.meta({ id: "PutActionToolBody" });
export type PutActionToolBody = z.infer<typeof PutActionToolBody>;

export const ActionFolder = z
	.object({
		id: z.string(),
		path: z.string(),
		holds: z.string().nullable(),
		keep: z.object({ lastN: z.number().int().optional(), days: z.number().int().optional() }).nullable(),
		usedBy: z.array(z.object({ actionId: z.string(), title: z.string() })),
		bytes: z.number().int().nullable(),
	})
	.meta({ id: "ActionFolder" });
export type ActionFolder = z.infer<typeof ActionFolder>;
export const PutActionFolderBody = z
	.object({
		path: z.string().min(7).max(300).regex(/^files\/[A-Za-z0-9._\-/]+\/?$/, "a folder under files/"),
		holds: z.string().max(300).optional(),
		keep: z.object({ lastN: z.number().int().min(1).max(1000).optional(), days: z.number().int().min(1).max(3650).optional() }).optional(),
	})
	.meta({ id: "PutActionFolderBody" });
export type PutActionFolderBody = z.infer<typeof PutActionFolderBody>;
export const ActionToolbox = z.object({ tools: z.array(ActionToolboxItem), folders: z.array(ActionFolder) }).meta({ id: "ActionToolbox" });
export type ActionToolbox = z.infer<typeof ActionToolbox>;

export const ActionInbound = z.enum(["apply", "apply_after_review", "ignore"]).meta({ id: "ActionInbound" });
export const ActionSettings = z
	.object({
		gitEnabled: z.boolean(),
		/** `owner/name` of a repository the workspace's GitHub connection may push to. */
		remoteRepo: z.string().max(200).nullable(),
		branch: z.string().min(1).max(100),
		inbound: ActionInbound,
		runnerId: z.string().nullable(),
		maxParallel: z.number().int().min(1).max(20),
		keepRunsDays: z.number().int().min(1).max(365),
		agentsMayEdit: z.boolean(),
		notifyUserIds: z.array(z.string()).max(50),
	})
	.meta({ id: "ActionSettings" });
export type ActionSettings = z.infer<typeof ActionSettings>;
export const PatchActionSettingsBody = ActionSettings.partial().meta({ id: "PatchActionSettingsBody" });

/** What an agent may call: the tools of a workspace, as a project or chat sees them. */
export const ActionToolParam = z
	.object({ name: z.string(), type: ActionInputType, required: z.boolean(), description: z.string(), options: z.array(z.string()).optional() })
	.meta({ id: "ActionToolParam" });
export const ActionToolSpec = z
	.object({ actionId: z.string(), name: z.string(), title: z.string(), description: z.string(), params: z.array(ActionToolParam), returns: z.array(z.string()), scriptOnly: z.boolean(), approvals: z.number().int() })
	.meta({ id: "ActionToolSpec" });
export type ActionToolSpec = z.infer<typeof ActionToolSpec>;
export const ActionToolList = z.object({ tools: z.array(ActionToolSpec) }).meta({ id: "ActionToolList" });
export const ActionChatRef = z.object({ chatId: z.string() }).meta({ id: "ActionChatRef" });
export const GiveActionToChatBody = z.object({ chatId: z.string().max(64) }).meta({ id: "GiveActionToChatBody" });

// ---------------------------------------------------------------------------
// Live events, on the workspace channel
// ---------------------------------------------------------------------------

export const ActionEvent = z.discriminatedUnion("type", [
	z.object({ type: z.literal("action.run"), actionId: z.string(), runId: z.string(), status: ActionRunStatus, waitingLabel: z.string().nullable() }),
	z.object({ type: z.literal("action.step"), actionId: z.string(), runId: z.string(), step: ActionStepResult }),
	z.object({ type: z.literal("action.changed"), actionId: z.string().nullable() }),
]);
export type ActionEvent = z.infer<typeof ActionEvent>;

/** Tool names agents see: the slug with underscores. */
export const defaultToolName = (slug: string) => slug.replace(/-/g, "_");

/** The parameters an action takes as a tool, from its form. */
export function toolParams(manifest: Pick<ActionManifest, "inputs">): z.infer<typeof ActionToolParam>[] {
	return manifest.inputs.map((input) => ({
		name: input.name,
		type: input.type,
		required: input.required,
		description: [input.description ?? input.label ?? "", input.type === "files" ? "Paths in your project or under files/; copied into the run." : "", input.default !== undefined ? `Default ${String(input.default)}.` : ""].filter(Boolean).join(" "),
		...(input.options ? { options: input.options } : {}),
	}));
}

// ---------------------------------------------------------------------------
// Templates and conditions
// ---------------------------------------------------------------------------

/** What `{{…}}` in a step, an output path or a condition reads: `inputs.version`, `run.number`, `steps.export.outputs`. */
export interface ActionTemplateContext {
	inputs: Record<string, unknown>;
	run: { id: string; number: number };
	steps?: Record<string, { status: string; outputs: string[]; summary: string | null }>;
}

const lookup = (ctx: ActionTemplateContext, path: string): unknown => {
	let cur: unknown = ctx;
	for (const part of path.split(".")) {
		if (cur === null || typeof cur !== "object") return undefined;
		cur = (cur as Record<string, unknown>)[part];
	}
	return cur;
};

/** Fills `{{inputs.name}}` and the like; a missing value is empty. Arrays are joined with spaces. */
export function renderTemplate(text: string, ctx: ActionTemplateContext): string {
	return text.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_m, path: string) => {
		const v = lookup(ctx, path);
		if (v === undefined || v === null) return "";
		if (Array.isArray(v)) return v.map(String).join(" ");
		return String(v);
	});
}

/**
 * A step's `if`: `<a> equals <b>`, `<a> == <b>`, `<a> != <b>`, `<a> not_equals <b>`, `<a> contains <b>`, or one value
 * that is true unless it is empty, `false`, `no` or `0`. Quotes around a side are dropped.
 */
export function evalCondition(expr: string, ctx: ActionTemplateContext): boolean {
	const text = renderTemplate(expr, ctx).trim();
	const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, "$2");
	const m = /^(.*?)\s+(==|!=|equals|not_equals|contains)\s+(.*)$/.exec(text);
	if (m) {
		const [a, op, b] = [unquote(m[1]!), m[2]!, unquote(m[3]!)];
		if (op === "==" || op === "equals") return a === b;
		if (op === "!=" || op === "not_equals") return a !== b;
		return a.includes(b);
	}
	const v = unquote(text).toLowerCase();
	return !!v && v !== "false" && v !== "no" && v !== "0";
}
