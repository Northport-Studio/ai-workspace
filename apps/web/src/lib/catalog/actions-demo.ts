/**
 * Demo data of the Actions pages: rows for the catalog's stories, and API answers the capture stands in for (the
 * stack's seed has no actions, and runs need a runner). Plain data, so bun scripts can import it.
 */
import type { ActionBadgeKind, ActionSecretItem, ActionTableRow, IconName, StatusTone } from "@yard/shared/ui";

export const DEMO_ACTION_ROWS: { title: string; href: string; icon: IconName; line: string; commit: string | null; trigger: { icon: IconName; text: string }; badges: { kind: ActionBadgeKind; label?: string }[]; lastRun: { label: string; tone: StatusTone } }[] = [
	{ title: "Publish to Steam", href: "#publish", icon: "workflow", line: "Workflow · 5 steps", commit: "a41c9e2 · Fix depot content root", trigger: { icon: "tag", text: "tag v* on godot-game · or by hand" }, badges: [{ kind: "script" }, { kind: "approval", label: "1 approval" }], lastRun: { label: "v0.9.2 · 2 d", tone: "ok" } },
	{ title: "Vectorize menu", href: "#menu", icon: "list", line: "Action · 3 steps · PNG in, PDF out", commit: "7be03d1 · Letter paper size", trigger: { icon: "list", text: "form · 8 runs" }, badges: [{ kind: "script" }, { kind: "agent", label: "Agent checks text" }], lastRun: { label: "Wine list · 6 d", tone: "ok" } },
	{ title: "Store screenshots", href: "#screens", icon: "terminal", line: "Action · resize to Steam's capsule sizes", commit: "on branch draft/store-screenshots", trigger: { icon: "folder", text: "files added to files/screenshots/" }, badges: [{ kind: "script" }], lastRun: { label: "Draft by Claude Code", tone: "info" } },
	{ title: "Weekly save-file cleanup", href: "#cleanup", icon: "clock", line: "Action · on a schedule", commit: "c02d5be · First version", trigger: { icon: "clock", text: "Mondays 06:00" }, badges: [{ kind: "script" }], lastRun: { label: "Never run", tone: "neutral" } },
];

export const DEMO_RUN_STEPS: { title: string; state: "passed" | "failed" | "not_run"; status: { label: string; tone: StatusTone }; summary?: string; outputs: { path: string; size: string }[]; events: { kind: "info" | "ok" | "wait" | "error"; text: string }[] }[] = [
	{ title: "Export Godot build", state: "passed", status: { label: "3 m 12 s", tone: "ok" }, outputs: [{ path: "files/builds/0.9.3/windows", size: "412 MB" }, { path: "…/linux", size: "398 MB" }], events: [] },
	{ title: "Check the build", state: "passed", status: { label: "4 s", tone: "ok" }, summary: "exe present · 412 MB · version 0.9.3", outputs: [], events: [] },
	{ title: "Ask before uploading", state: "passed", status: { label: "approved", tone: "ok" }, summary: "Henrik Schwebcke, from the phone, 14:02", outputs: [], events: [] },
	{
		title: "Upload to Steam",
		state: "failed",
		status: { label: "Failed after 1 m 6 s", tone: "danger" },
		outputs: [],
		events: [
			{ kind: "ok", text: "Signed in as STEAM_USER with STEAM_PASSWORD · secrets, never shown" },
			{ kind: "wait", text: "Steam Guard confirmed by Henrik on the Steam app · waited 57 s" },
			{ kind: "error", text: "Building depot 2814091: content folder not found" },
		],
	},
	{ title: "Draft patch notes", state: "not_run", status: { label: "not run", tone: "neutral" }, outputs: [], events: [] },
];

export const DEMO_TOOLS: ActionTableRow[] = [
	{ id: "steamcmd", cells: [{ text: "steamcmd", mono: true }, "latest", "steamcdn-a.akamaihd.net", { chips: [{ label: "Cached on hel-1", tone: "ok" }] }] },
	{ id: "godot", cells: [{ text: "godot", mono: true }, "4.3 headless", "github.com/godotengine/godot", { chips: [{ label: "Cached on hel-1", tone: "ok" }] }] },
	{ id: "vtracer", cells: [{ text: "vtracer", mono: true }, "0.6.4", "pip", { chips: [{ label: "Not installed yet", tone: "neutral" }] }] },
];

export const DEMO_PARAMS: ActionTableRow[] = [
	{ id: "name", cells: [{ text: "name", mono: true }, "text", "yes", "Menu name, used for the output folder"] },
	{ id: "pages", cells: [{ text: "pages", mono: true }, "files · PNG, JPG", "yes", "Paths in the caller's project or in files/; copied into the run"] },
	{ id: "paper", cells: [{ text: "paper", mono: true }, "A4 · Letter · Same as image", "no", "Default A4"] },
];

export const DEMO_SECRETS: ActionSecretItem[] = [
	{ id: "s1", name: "STEAM_USER", empty: false, usedBy: ["Publish to Steam · step 4"], setBy: "Henrik", lastUsed: "1 h ago", scope: "Workspace" },
	{ id: "s2", name: "STEAM_PASSWORD", empty: false, usedBy: ["Publish to Steam · step 4"], setBy: "Henrik", lastUsed: "1 h ago", scope: "Workspace" },
	{ id: "s3", name: "ITCH_API_KEY", empty: true, usedBy: [], setBy: "Claude Code asked", lastUsed: "Never", scope: "Workspace" },
	{ id: "s4", name: "OPENAI_API_KEY", empty: false, usedBy: ["Vectorize menu · step 2"], setBy: "Henrik", lastUsed: "6 days ago", scope: "This action only" },
];

export const DEMO_DIFF = `--- a/publish-to-steam/workflow.yaml
+++ b/publish-to-steam/workflow.yaml
@@ -40,6 +40,14 @@ steps:
   - id: upload
     name: "Upload to Steam"
+  - id: post
+    name: "Post to #releases"
+    kind: script
+    run: "notify.sh"
+    secrets: ["SLACK_WEBHOOK"]
   - id: notes
-    name: "Draft patch notes"
+    name: "Draft patch notes (agent)"`;

// ---------------------------------------------------------------------------
// API answers for the capture
// ---------------------------------------------------------------------------

const NOW = Date.now();
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const M = 60_000;
const H = 60 * M;
const D = 24 * H;

const version = (id: string, n: number, sha: string, summary: string) => ({ id, number: n, commitSha: sha, summary, createdAt: ago(2 * D) });
const step = (id: string, name: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, name, kind, tools: [], reads: [], writes: [], secrets: [], optional: false, approvers: [], timeoutMs: 1_800_000, ...extra });
const summary = (over: Record<string, unknown>) => ({
	workspaceId: "ws",
	description: "",
	draft: false,
	draftBy: null,
	draftBranch: null,
	approvals: 0,
	agentSteps: 0,
	triggers: [{ kind: "manual" }],
	inputs: [],
	lastRun: null,
	runCount: 0,
	toolEnabled: true,
	toolAccess: "all",
	pausedAt: null,
	archivedAt: null,
	createdAt: ago(20 * D),
	...over,
});

const MENU_INPUTS = [
	{ name: "name", label: "Menu name", type: "text", required: true, default: "Brunch" },
	{ name: "pages", label: "Menu pages", type: "files", required: true, accept: ["png", "jpg"], description: "Photographed or scanned pages" },
	{ name: "paper", label: "Paper", type: "choice", required: false, options: ["A4", "Letter", "Same as image"], default: "A4" },
	{ name: "typeface", label: "Typeface", type: "choice", required: false, options: ["Closest match", "Garamond", "Inter", "Playfair", "Source Serif"], default: "Closest match" },
	{ name: "check_text", label: "Check the text with an agent", type: "bool", required: false, default: true },
];

export const DEMO_ACTIONS = [
	summary({ id: "act_publish", slug: "publish-to-steam", kind: "workflow", title: "Publish to Steam", stepCount: 5, approvals: 1, agentSteps: 1, triggers: [{ kind: "tag", repo: "godot-game", pattern: "v*" }, { kind: "manual" }], inputs: [{ name: "version", type: "text", required: true }, { name: "branch", type: "choice", required: false, options: ["default", "beta"], default: "default" }], version: version("ver_p4", 4, "a41c9e2f", "Fix depot content root"), lastRun: { id: "run_14", number: 14, status: "failed", label: "v0.9.3", at: ago(H), waitingLabel: null }, runCount: 14, toolName: "publish_to_steam" }),
	summary({ id: "act_menu", slug: "vectorize-menu", kind: "action", title: "Vectorize menu", description: "PNG in, PDF out", stepCount: 3, agentSteps: 1, inputs: MENU_INPUTS, version: version("ver_m3", 3, "7be03d1a", "Letter paper size"), lastRun: { id: "run_m8", number: 8, status: "succeeded", label: "Wine list", at: ago(6 * D), waitingLabel: null }, runCount: 8, toolName: "vectorize_menu" }),
	summary({ id: "act_export", slug: "export-godot-build", kind: "action", title: "Export Godot build", description: "used by Publish to Steam", stepCount: 2, version: version("ver_e2", 2, "19f7a40b", "Linux export preset"), lastRun: { id: "run_e22", number: 22, status: "succeeded", label: "0.9.2", at: ago(2 * D), waitingLabel: null }, runCount: 22, toolName: "export_godot_build" }),
	summary({ id: "act_screens", slug: "store-screenshots", kind: "action", title: "Store screenshots", description: "resize to Steam's capsule sizes", stepCount: 1, draft: true, draftBy: "Claude Code", draftBranch: "draft/store-screenshots", triggers: [{ kind: "files", folder: "files/screenshots/", glob: "*" }], version: null, toolName: "store_screenshots" }),
	summary({ id: "act_cleanup", slug: "weekly-save-file-cleanup", kind: "action", title: "Weekly save-file cleanup", description: "on a schedule", stepCount: 1, triggers: [{ kind: "schedule", cron: "0 6 * * 1", timezone: "UTC" }], version: version("ver_c1", 1, "c02d5be0", "First version"), toolName: "weekly_save_file_cleanup" }),
];

const MENU_MANIFEST = {
	kind: "action",
	title: "Vectorize menu",
	description: "Turns photographed or scanned menu pages into vector PDFs. Made from the chat “Menus to PDF” after the third menu.",
	inputs: MENU_INPUTS,
	steps: [step("trace", "Trace the shapes and lines (vtracer)", "script", { run: "trace.py", tools: ["vtracer"] }), step("check", "Read the text and check it against the picture", "agent", { prompt: "Check the text", optional: true, optionalInput: "check_text" }), step("pdf", "Set the text in the typeface and write the PDF", "script", { run: "layout.py", writes: ["files/menus/out/{{inputs.name}}/"] })],
	outputs: ["files/menus/out/{{inputs.name}}/*.pdf"],
	triggers: [{ kind: "manual" }],
};

const PUBLISH_MANIFEST = {
	kind: "workflow",
	title: "Publish to Steam",
	description: "",
	inputs: DEMO_ACTIONS[0]!.inputs,
	steps: [
		step("export", "Export Godot build", "action", { run: "export-godot-build", repo: "godot-game@tag", writes: ["files/builds/{{inputs.version}}/windows", "…/linux"] }),
		step("check", "Check the build", "script", { run: "check.sh" }),
		step("approve", "Ask before uploading", "approval", { approvers: ["members"], timeoutMs: 86_400_000 }),
		step("upload", "Upload to Steam", "script", { run: "upload.sh", tools: ["steamcmd"], reads: ["steam/*.vdf", "files/builds/{{inputs.version}}"], secrets: ["STEAM_USER", "STEAM_PASSWORD"] }),
		step("notes", "Draft patch notes", "agent", { prompt: "commits since the last tag", writes: ["files/builds/{{inputs.version}}/notes.md"], optional: true }),
	],
	outputs: ["files/builds/{{inputs.version}}/"],
	triggers: [{ kind: "tag", repo: "godot-game", pattern: "v*" }, { kind: "manual" }],
};

const detail = (s: (typeof DEMO_ACTIONS)[number], manifest: unknown) => ({ ...s, manifest, draftManifest: null, toolDescription: "Turns photos or scans of a printed menu into vector PDFs, one per page.", toolProjects: [], chatId: null, canEdit: true });

const runSummary = (over: Record<string, unknown>) => ({
	actionId: "act_publish",
	actionTitle: "Publish to Steam",
	actionSlug: "publish-to-steam",
	versionNumber: 4,
	waitingFor: null,
	waitingLabel: null,
	stepIndex: null,
	stepCount: 5,
	preview: false,
	triggeredBy: "tag",
	startedBy: null,
	startedByName: null,
	caller: null,
	parentRunId: null,
	label: null,
	outputs: [],
	error: null,
	finishedAt: null,
	...over,
});

export const DEMO_ACTION_RUNS = [
	runSummary({ id: "run_15", number: 15, status: "waiting", waitingFor: "person", waitingLabel: "Steam Guard", stepIndex: 3, label: "tag v0.9.3-beta", startedByName: "Claude Code", caller: { kind: "project", id: "c1", title: "Store page refresh" }, triggeredBy: "agent", createdAt: ago(M), startedAt: ago(M) }),
	runSummary({ id: "run_s3", number: 3, actionId: "act_screens", actionTitle: "Store screenshots", actionSlug: "store-screenshots", status: "succeeded", stepCount: 1, startedByName: "Claude Code", caller: { kind: "chat", id: "chat1", title: "Store page refresh" }, triggeredBy: "agent", outputs: Array.from({ length: 12 }, (_, i) => ({ path: `files/screenshots/out/${i}.png`, bytes: 200_000 })), createdAt: ago(4 * M), startedAt: ago(4 * M) }),
	runSummary({ id: "run_14", number: 14, status: "failed", stepIndex: 3, label: "tag v0.9.3", error: "Building depot 2814091: content folder not found", createdAt: ago(H), startedAt: ago(H) }),
	runSummary({ id: "run_m8", number: 8, actionId: "act_menu", actionTitle: "Vectorize menu", actionSlug: "vectorize-menu", status: "succeeded", stepCount: 3, label: "Wine list", startedByName: "Henrik", triggeredBy: "form", outputs: [{ path: "files/menus/out/wine/1.pdf", bytes: 90_000 }, { path: "files/menus/out/wine/2.pdf", bytes: 80_000 }], createdAt: ago(6 * D), startedAt: ago(6 * D) }),
];

const stepResult = (stepId: string, name: string, kind: string, status: string, over: Record<string, unknown> = {}) => ({ stepId, name, kind, status, startedAt: ago(H), durationMs: null, exitCode: null, summary: null, events: [], waitingLabel: null, approvedBy: null, childRunId: null, outputs: [], ...over });

const RUN_14 = {
	...DEMO_ACTION_RUNS[2]!,
	inputs: { version: "0.9.3", branch: "default" },
	runnerId: "rnr_hel1",
	canApprove: true,
	steps: [
		stepResult("export", "Export Godot build", "action", "passed", { durationMs: 192_000, outputs: [{ path: "files/builds/0.9.3/windows", bytes: 432_013_312 }, { path: "files/builds/0.9.3/linux", bytes: 417_333_248 }] }),
		stepResult("check", "Check the build", "script", "passed", { durationMs: 4_000, summary: "exe present · 412 MB · version 0.9.3" }),
		stepResult("approve", "Ask before uploading", "approval", "passed", { approvedBy: "Henrik Schwebcke, from the phone, 14:02" }),
		stepResult("upload", "Upload to Steam", "script", "failed", {
			durationMs: 66_000,
			exitCode: 8,
			events: [
				{ at: ago(H), kind: "ok", text: "Signed in as STEAM_USER with STEAM_PASSWORD · secrets, never shown" },
				{ at: ago(H), kind: "wait", text: "Steam Guard confirmed by Henrik on the Steam app · waited 57 s" },
				{ at: ago(H), kind: "error", text: "Building depot 2814091: content folder not found" },
			],
		}),
		stepResult("notes", "Draft patch notes", "agent", "not_run", { startedAt: null }),
	],
	diagnosis: { agent: "Claude Code", at: ago(50 * M), versionId: null, text: "Sign-in worked. The depot file still points at `..\\content\\windows`, the folder from your Windows ContentBuilder setup; on the computer the build is in `files/builds/0.9.3/windows`." },
};

const RUN_LOG = {
	stepId: "upload",
	truncated: false,
	text: [
		"$ steamcmd +login •••• •••• +run_app_build /tmp/app_build.vdf",
		"Logging in user '••••' to Steam Public...",
		"Steam Guard: confirm this sign-in in the Steam app",
		"… waiting for a person (Yard notified Henrik)  14:02:41",
		"Confirmed. Logged in OK  14:03:38",
		"Building depot 2814091...",
		"ERROR! Failed to build depot 2814091:",
		'  ContentRoot "..\\content\\windows" not found',
		"ERROR! Failed to build app (Invalid content root)",
		"exit 8",
	].join("\n"),
};

const VERSIONS = {
	versions: [
		{ id: "ver_p5", actionId: "act_publish", number: null, status: "proposed", branch: "chat/post-to-releases", commitSha: "d00d5e5", summary: "Post the build number to #releases", filesChanged: [{ path: "action.yaml", added: 9, removed: 1 }, { path: "notify.sh", added: 14, removed: 0 }], byUserName: null, byAgent: "Claude Code", chatId: null, fromRunId: null, testRunId: null, appliedBy: null, createdAt: ago(10 * M), problems: [] },
		{ id: "ver_p4", actionId: "act_publish", number: 4, status: "applied", branch: "edit/publish-to-steam-2", commitSha: "a41c9e2f", summary: "Fix depot content root", filesChanged: [{ path: "steam/app_build.vdf", added: 1, removed: 1 }], byUserName: "Henrik Schwebcke", byAgent: null, chatId: null, fromRunId: "run_14", testRunId: null, appliedBy: "Henrik Schwebcke", createdAt: ago(H), problems: [] },
	],
};

/** What the capture answers for the Actions pages (`mocks` of a capture target). */
export const DEMO_ACTIONS_MOCKS = [
	{ path: "^/v1/workspaces/[^/]+/actions$", method: "GET" as const, body: { actions: DEMO_ACTIONS, git: { enabled: true, remote: "northport-studio/useyard-actions", branch: "main", pushedAt: ago(3 * M), pushError: null } } },
	{ path: "^/v1/workspaces/[^/]+/action-runs$", query: "filter=waiting", body: { runs: [DEMO_ACTION_RUNS[0]] } },
	{ path: "^/v1/workspaces/[^/]+/action-runs$", query: "filter=failed", body: { runs: [DEMO_ACTION_RUNS[2]] } },
	{ path: "^/v1/workspaces/[^/]+/action-runs$", query: "action=act_publish", body: { runs: [DEMO_ACTION_RUNS[0], DEMO_ACTION_RUNS[2]] } },
	{ path: "^/v1/workspaces/[^/]+/action-runs$", body: { runs: DEMO_ACTION_RUNS } },
	{ path: "^/v1/workspaces/[^/]+/action-secrets$", body: { secrets: [] } },
	{ path: "^/v1/workspaces/[^/]+/action-toolbox$", body: { tools: [], folders: [] } },
	{ path: "^/v1/workspaces/[^/]+/action-settings$", body: { gitEnabled: true, remoteRepo: "northport-studio/useyard-actions", branch: "main", inbound: "apply_after_review", runnerId: null, maxParallel: 3, keepRunsDays: 30, agentsMayEdit: true, notifyUserIds: [] } },
	{ path: "^/v1/actions/act_menu$", body: detail(DEMO_ACTIONS[1]!, MENU_MANIFEST) },
	{ path: "^/v1/actions/act_publish$", body: detail(DEMO_ACTIONS[0]!, PUBLISH_MANIFEST) },
	{ path: "^/v1/actions/[^/]+/versions$", body: VERSIONS },
	{ path: "^/v1/action-runs/run_14$", body: RUN_14 },
	{ path: "^/v1/action-runs/run_14/log$", body: RUN_LOG },
];
