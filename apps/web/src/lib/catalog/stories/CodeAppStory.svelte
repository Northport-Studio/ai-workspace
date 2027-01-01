<script lang="ts">
	/*
	 * Demo of the Code app's depth (plans A19–A22): the agent's suggestion bar over the editor, and the bottom panel's
	 * Problems, Terminal and Git tabs. The Git tab is a real `WorktreeGit` with its state set by hand (it never starts,
	 * so nothing is fetched); the terminal is drawn as text, since a shell needs a runner. Nothing is saved.
	 */
	import { untrack } from "svelte";
	import type { CodeSuggestion } from "@yard/shared/contract";
	import { TerminalFrame } from "@yard/shared/ui";
	import BottomPanel from "#lib/code/BottomPanel.svelte";
	import GitPanel from "#lib/code/GitPanel.svelte";
	import ProblemsPanel from "#lib/code/ProblemsPanel.svelte";
	import SuggestionBar from "#lib/code/SuggestionBar.svelte";
	import type { BottomTab } from "#lib/code/bottom.svelte.ts";
	import { WorktreeGit } from "#lib/code/git.svelte.ts";
	import type { Problem } from "#lib/code/problems.svelte.ts";
	import { terminalTitle } from "#lib/terminal/worktree.ts";
	import StartWorkDialogView from "#lib/project/StartWorkDialog.svelte";
	import { StartWorkDialog } from "#lib/project/start-work-dialog.svelte.ts";
	import { gitItemRequest } from "#lib/project/start-requests.ts";

	let { kind = "SuggestionBar", panel: startTab = "problems", phone = false, pr = false, makeItemOpen = false }: { kind?: string; panel?: string; phone?: boolean; pr?: boolean; makeItemOpen?: boolean } = $props();
	let note = $state("nothing yet"); // ui-state: the demo's last action
	let tab = $state<BottomTab>("problems"); // ui-state: the demo panel's tab
	let index = $state(0); // ui-state: the demo bar's suggestion
	$effect(() => {
		tab = startTab as BottomTab;
	});

	const SUGGESTIONS: CodeSuggestion[] = [
		{ id: "sug_00000001", path: "src/schedule.ts", startLine: 12, endLine: 13, before: "\treturn addDays(from, 1);\n}\n", after: "\tconst days = from.getDay() === 5 ? 3 : 1;\n\treturn addDays(from, days);\n}\n", note: "skip the weekend when the run falls on a Friday", author: { kind: "agent", name: "Claude" }, runId: "run_1201", status: "open", createdAt: "2026-12-30T09:00:00Z" },
		{ id: "sug_00000002", path: "src/schedule.ts", startLine: 20, endLine: 20, before: "export const DAY = 86400000;\n", after: "export const DAY_MS = 24 * 60 * 60 * 1000;\n", note: "", author: { kind: "agent", name: "Claude" }, runId: "run_1201", status: "open", createdAt: "2026-12-30T09:01:00Z" },
	];

	const PROBLEMS: Problem[] = [
		{ id: "editor:src/schedule.ts:0", severity: "error", message: "Cannot find name 'addDays'.", path: "src/schedule.ts", line: 12, col: 9, source: "editor" },
		{ id: "test:tr_1:0", severity: "error", message: "nextRun skips the weekend failed (bun test)", path: "src/schedule.test.ts", line: null, col: null, source: "test", testRun: "tr_1" },
		{ id: "test:tr_1:1", severity: "error", message: "nextRun keeps the hour failed (bun test)", path: "src/schedule.test.ts", line: null, col: null, source: "test", testRun: "tr_1" },
		{ id: "editor:src/app.ts:0", severity: "warning", message: "'unused' is declared but its value is never read.", path: "src/app.ts", line: 4, col: 7, source: "editor" },
	];

	// Make item: the shared Start work dialog with its API faked (the item is "made" here, nothing is sent).
	const makeItem = new StartWorkDialog(
		{
			create: async (_project, body) => ((note = `made “${body.title}” from ${body.from?.title ?? "nothing"}`), { id: "itm_demo", key: "APP-9", title: body.title } as never),
			repos: async () => undefined,
			brief: async () => undefined,
			start: { accounts: async () => [], start: async () => ({ itemId: "itm_demo", outcome: "queued", containerId: null, queueEntry: null }) as never },
			toast: (text) => (note = text),
		},
		() => "ws_demo",
	);

	const repo = { repoId: "rpo_demo", fullName: "acme/app", slug: "app", repoSlug: "app", base: "main", branch: "launch", mode: "worktree", dirty: 2, pushed: true, unpushed: 0, aheadBase: 3, behindBase: 1, upstreamBehind: 0, operation: null, conflicted: [], pr: null } as never;
	const git = $derived.by(() => {
		const made = new WorktreeGit({ workspaceId: "ws_demo", container: { slug: "launch", title: "Launch" }, repo, toast: (text) => (note = text) });
		made.status = { branch: "launch", head: "a1b2c3d", dirty: 0, ahead: 0, behind: 0, upstream: "origin/launch", additions: 14, deletions: 5, aheadBase: 3, behindBase: 1, operation: null, conflicted: [], base: "main" } as never;
		made.loaded = true;
		made.selected = "all";
		made.pr = pr ? ({ number: 412, url: "https://github.com/acme/app/pull/412", state: "open", title: "Skip weekends in the schedule" } as never) : null;
		made.files = [
			{ path: "src/schedule.ts", status: "M", additions: 9, deletions: 3, binary: false },
			{ path: "src/schedule.test.ts", status: "A", additions: 5, deletions: 0, binary: false },
		] as never;
		made.diffs.set("src/schedule.ts", {
			lines: [
				{ type: "hunk", text: "@@ -10,6 +10,7 @@ export function nextRun(from: Date): Date {" },
				{ type: "ctx", text: "export function nextRun(from: Date): Date {", oldNo: 10, newNo: 10 },
				{ type: "del", text: "\treturn addDays(from, 1);", oldNo: 11 },
				{ type: "add", text: "\tconst days = from.getDay() === 5 ? 3 : 1;", newNo: 11 },
				{ type: "add", text: "\treturn addDays(from, days);", newNo: 12 },
				{ type: "ctx", text: "}", oldNo: 12, newNo: 13 },
			],
			truncated: false,
			loading: false,
			error: null,
		});
		made.open.add("src/schedule.ts");
		return made;
	});
	$effect(() => {
		const request = makeItemOpen ? gitItemRequest(git.source) : null;
		if (request) untrack(() => makeItem.compose(request));
	});
	const title = terminalTitle({ machine: "studio-mac", container: "launch", repo: "app", branch: "launch" });
</script>

<div class="demo" class:phone>
	{#if kind === "SuggestionBar"}
		{@const shown = SUGGESTIONS[index % SUGGESTIONS.length]!}
		<div class="editor-frame">
			<SuggestionBar suggestion={shown} index={index % SUGGESTIONS.length} count={SUGGESTIONS.length} {phone} onaccept={() => (note = `accept ${shown.id}`)} onreject={() => (note = `reject ${shown.id}`)} onask={() => (note = "ask about it")} onstep={(by) => (index = (index + by + SUGGESTIONS.length) % SUGGESTIONS.length)} onreveal={(line) => (note = `go to line ${line}`)} />
			<pre class="p-mono code">{"import { addDays } from \"./dates.ts\";\n\nexport function nextRun(from: Date): Date {\n\treturn addDays(from, 1);\n}"}</pre>
		</div>
	{:else}
		<div class="editor-frame tall">
			<pre class="p-mono code">{"export function nextRun(from: Date): Date {\n\treturn addDays(from, 1);\n}"}</pre>
			<BottomPanel {tab} height={300} maximized={false} problems={PROBLEMS.length} git terminal={!phone} onselect={(t) => (tab = t)} onresize={() => {}} onmaximize={() => (note = "maximize")} onclose={() => (note = "close panel")}>
				{#snippet body(shownTab)}
					{#if shownTab === "problems"}
						<ProblemsPanel rows={PROBLEMS} fixing={{ text: "Claude is fixing 2 of these in run #1201", href: "#run-1201" }} active={null} onopen={(p) => (note = `open ${p.path}`)} />
					{:else if shownTab === "terminal"}
						<div class="term">
							<div class="bar p-sm p-mono">{title}</div>
							<TerminalFrame>
								<div class="line p-c3">~/launch/app $ bun test src/schedule.test.ts</div>
								<div class="line">✗ nextRun skips the weekend</div>
								<div class="line">✗ nextRun keeps the hour</div>
								<div class="line">3 pass · 2 fail</div>
								<div class="line">~/launch/app $</div>
							</TerminalFrame>
						</div>
					{:else}
						<GitPanel {git} {phone} onopenfile={(path) => (note = `open ${path}`)} onmakeitem={() => makeItem.compose(gitItemRequest(git.source))} />
					{/if}
				{/snippet}
			</BottomPanel>
		</div>
	{/if}
	<p class="p-sm p-c3">Last action: {note}</p>
	<StartWorkDialogView dialog={makeItem} />
</div>

<style>
	.demo {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		width: 100%;
		max-width: 1100px;
	}
	.demo.phone {
		max-width: 390px;
	}
	.editor-frame {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--panel);
		overflow: hidden;
	}
	.editor-frame.tall {
		height: 520px;
	}
	.code {
		flex: 1;
		margin: 0;
		padding: var(--s3);
		font-size: var(--text-sm);
		white-space: pre;
		overflow: auto;
	}
	.term {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.bar {
		padding: var(--s1) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.line {
		white-space: pre-wrap;
	}
</style>
