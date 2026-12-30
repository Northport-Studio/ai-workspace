/** Demo data of the Actions stories: rows, a run's steps, tools, params, secrets and a version's diff. */
import type { ActionBadgeKind, ActionSecretItem, ActionTableRow, IconName, StatusTone } from "@yard/shared/ui";

export const DEMO_ACTION_ROWS: { title: string; href: string; icon: IconName; line: string; commit: string | null; trigger: { icon: IconName; text: string }; badges: { kind: ActionBadgeKind; label?: string }[]; lastRun: { label: string; tone: StatusTone } }[] = [
	{ title: "Publish to Steam", href: "#publish", icon: "workflow", line: "Workflow · 5 steps", commit: "a41c9e2 · Fix depot content root", trigger: { icon: "tag", text: "tag v* on godot-game · or by hand" }, badges: [{ kind: "script" }, { kind: "approval", label: "1 approval" }], lastRun: { label: "v0.9.2 · 2 d", tone: "ok" } },
	{ title: "Vectorize menu", href: "#menu", icon: "list", line: "Action · 3 steps · PNG in, PDF out", commit: "7be03d1 · Letter paper size", trigger: { icon: "list", text: "form · 8 runs" }, badges: [{ kind: "script" }, { kind: "agent", label: "Agent checks text" }], lastRun: { label: "Wine list · 6 d", tone: "ok" } },
	{ title: "Store screenshots", href: "#screens", icon: "square-terminal", line: "Action · resize to Steam's capsule sizes", commit: "on branch draft/store-screenshots", trigger: { icon: "folder", text: "files added to files/screenshots/" }, badges: [{ kind: "script" }], lastRun: { label: "Draft by Claude Code", tone: "info" } },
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
