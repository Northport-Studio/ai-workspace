<script lang="ts">
	/* Home's parts on the design system: the start composer (empty, with context, while a doc is dragged over it, in a new workspace), its agent menu, a picker of its bar, and the Home lists. */
	import { AgentMenu, Composer, ComposerPicker, HomeList, ResourceChip, type ComposerChip, type HomeListRow, type WorkMode } from "@yard/shared/ui";

	let {
		kind = "Composer",
		look = "empty",
		open = false,
		multiple = true,
		list = "needs",
		loading = false,
	}: { kind?: string; look?: string; open?: boolean; multiple?: boolean; list?: string; loading?: boolean } = $props();

	const CHIPS: ComposerChip[] = [
		{ id: "doc:doc_mainspec", label: "Main spec" },
		{ id: "prototype:proto_bulkbar", label: "Bulk bar" },
		{ id: "repo:rpo_atlas", label: "atlas", branch: { label: "main", open: false } },
	];
	let value = $state("");
	let mode = $state<WorkMode>("work");
	let spec = $state(false);
	let chips = $state.raw<ComposerChip[]>([]);
	let note = $state("nothing yet");
	$effect(() => {
		value = look === "context" ? "Add bulk select to the asset grid, like @Bulk bar. Reuse the action bar from the users table." : "";
		chips = look === "context" ? CHIPS : [];
	});
	const empty = $derived(look === "new workspace");
	const repository = $derived(empty ? { label: "Choose a repository", onpick: () => (note = "pick a repository") } : { label: "atlas", detail: "main", onpick: () => (note = "pick a repository") });
	const hint = $derived(empty ? "Project: works on a new branch of the repository you choose in its own container. A question switches it to Ask." : "Project: works on a new branch of atlas in its own container. A question switches it to Ask.");

	let anchor = $state<HTMLElement | null>(null);
	let selected = $state<string[]>(["claude", "codex"]);
	$effect(() => {
		anchor = open ? (document.querySelector("[data-story-agent-anchor]") as HTMLElement | null) : null;
	});
	const AGENTS = [
		{ id: "claude", label: "Claude Code", connected: true, models: [{ id: "opus", label: "Opus 5.5" }, { id: "sonnet", label: "Sonnet 5" }] },
		{ id: "codex", label: "Codex", connected: true, models: [{ id: "gpt", label: "GPT-6.1" }] },
		{ id: "cursor", label: "Cursor", connected: false, models: [{ id: "auto", label: "Auto" }] },
	];

	const NEEDS: HomeListRow[] = [
		{ key: "a", icon: "layers", label: "Bulk select for assets", href: "#", status: { label: "Asks a question", tone: "warn" }, who: "Claude Code", action: { label: "Answer", onclick: () => (note = "answer") } },
		{ key: "b", icon: "layers", label: "Rename buckets to spaces", href: "#", status: { label: "Spec waits for review", tone: "warn" }, who: "Claude Code", action: { label: "Review spec", onclick: () => (note = "review spec") } },
		{ key: "c", icon: "target", label: "Build my own Discord", href: "#", status: { label: "Goal waits for a decision", tone: "warn" }, who: "Goal", action: { label: "Answer", onclick: () => (note = "answer goal") } },
		{ key: "h", icon: "note", label: "Pricing page copy", href: "#", status: { label: "Asks a question", tone: "warn" }, who: "Doc", action: { label: "Answer", onclick: () => (note = "answer doc") } },
		{ key: "d", icon: "layers", label: "Search across sheets", href: "#", status: { label: "Ready to review", tone: "ok" }, who: "Codex", action: { label: "Review", onclick: () => (note = "review") } },
	];
	const FILES: HomeListRow[] = [
		{ key: "tab:doc:doc_limits", ref: { kind: "doc", id: "doc_limits", label: "Upload limits" }, icon: "note", label: "Upload limits", href: "#", kind: "Doc", when: "Open tab", note: "You wrote something and did not send it" },
		{ key: "tab:project:bulk", ref: { kind: "project", id: "bulk", label: "Bulk select for assets" }, icon: "layers", label: "Bulk select for assets", href: "#", kind: "Project", when: "Open tab", note: "You selected “Reuse the action bar from the users…”" },
		{ key: "e", ref: { kind: "doc", id: "doc_mainspec", label: "Main spec" }, icon: "note", label: "Main spec", href: "#", kind: "Doc · opened often", who: "Hannah", when: "2 min ago" },
		{ key: "f", icon: "monitor", label: "Bulk bar", href: "#", kind: "Prototype", who: "Claude Code", when: "1 h ago" },
		{ key: "g", icon: "repo", label: "atlas", href: "#", kind: "Repository", who: "Alex", when: "today" },
	];
	const START: HomeListRow[] = [
		{ key: "repo", label: "Connect a repository", detail: "Agents work on its code, each in its own container. Ask, Project and Prototype need one.", action: { label: "Connect GitHub", primary: true, onclick: () => (note = "connect") } },
		{ key: "ask", label: "Ask about your code", detail: "Claude Code reads it and answers. Nothing is changed.", action: { label: "Ask a question", onclick: () => (note = "ask") } },
	];
	const rows = $derived(list === "files" ? FILES : list === "start" ? START : list === "empty" ? [] : NEEDS);
</script>

{#if kind === "AgentMenu"}
	<div class="flex flex-col items-start gap-2">
		<span data-story-agent-anchor><ComposerPicker label={selected.length > 1 ? "Claude Code and Codex" : "Claude Code"} open={open} onpick={() => (note = "toggle")} /></span>
		{#if anchor}
			<AgentMenu {anchor} agents={AGENTS} {selected} model="opus" efforts={["low", "medium", "high"]} effort="high" {multiple} roles={{ text: "Claude Code builds, Codex reviews", onchange: () => (note = "change roles") }} onpick={(id) => (selected = [id])} ontoggle={(id) => (selected = selected.includes(id) ? selected.filter((one) => one !== id) : [...selected, id])} oneffort={() => {}} onconnect={(id) => (note = `connect ${id}`)} onclose={() => (anchor = null)} />
		{/if}
		<p class="m-0 text-small text-fg-muted">last: {note}</p>
	</div>
{:else if kind === "ComposerPicker"}
	<div class="flex flex-wrap items-center gap-2">
		<ComposerPicker label="Project" icon="layers" onpick={() => (note = "mode")} />
		<ComposerPicker label="atlas" detail="main" icon="repo" ariaLabel="Repository: atlas main" {open} onpick={() => (note = "repository")} />
		<ComposerPicker label="Choose a repository" icon="repo" disabled={look === "disabled"} onpick={() => (note = "repository")} />
	</div>
{:else if kind === "HomeList"}
	<div class="w-full max-w-[1016px]">
		<HomeList {rows} label="Needs you" loading={loading ? 4 : 0} empty="Nothing needs you. Questions and reviews from agents show here." onopen={(row) => (note = `open ${row.label}`)} />
		<p class="mt-2 text-small text-fg-muted">last: {note}</p>
	</div>
{:else if kind === "ResourceChip"}
	<div class="flex flex-wrap items-center gap-2">
		<ResourceChip ref={{ kind: "doc", id: "doc_mainspec", label: "Main spec" }} note="doc" removable onremove={() => {}} />
		<ResourceChip ref={{ kind: "prototype", id: "proto_bulkbar", label: "Bulk bar" }} note="prototype" open removable onremove={() => {}} />
		<ResourceChip ref={{ kind: "upload", id: "uploads/upload-flow.png", label: "upload-flow.png" }} icon="image" note="upload" removable onremove={() => {}} />
		<ResourceChip ref={{ kind: "upload", id: "uploads/upload-flow.png", label: "upload-flow.png" }} state="failed" note="can't be read" onretry={() => {}} />
	</div>
{:else}
	<div class="w-full max-w-[1016px]" data-story-composer>
		<Composer
			variant="start"
			{value}
			placeholder="What needs doing? Type @ to add context, / for actions."
			rows={2}
			attachments={[]}
			oninput={(v) => (value = v)}
			onsend={() => (note = `started as ${mode}`)}
			onattach={(files) => (note = `attach ${files.length}`)}
			onremoveattachment={() => {}}
			{mode}
			modes={["ask", "work", "prototype", "goal"]}
			onmode={(m) => (mode = m)}
			specFirst={spec}
			onspecfirst={(on) => (spec = on)}
			onempty={() => (note = "create empty")}
			startLabel="Start"
			{chips}
			onremovechip={(id) => (chips = chips.filter((chip) => chip.id !== id))}
			onaddchip={() => (note = "add context")}
			onbranch={() => (note = "branch")}
			modelLabel="Claude Code"
			modelProvider="claude"
			onpickmodel={() => (note = "agent menu")}
			{repository}
			{hint}
			dropHint={look === "dragging"}
			dictation={{ listening: false, supported: true, ontoggle: () => (note = "dictate") }}
		/>
		<p class="mt-2 text-small text-fg-muted">last: {note}</p>
	</div>
{/if}
