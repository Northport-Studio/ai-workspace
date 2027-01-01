<script lang="ts" module>
	/** A project a prototype is in, as its strip names it. */
	export interface PrototypeStripProject {
		slug: string;
		title: string;
		state: "active" | "done";
		/** "Working", "Spec ready", "PR #12 merged". */
		statusLabel: string;
		tone?: "ok" | "warn" | "danger" | "info" | "neutral";
		/** "step 3 of 5", while it is open and has a plan. */
		step?: string;
	}
</script>

<script lang="ts">
	/*
	 * The strip over a prototype's head that says which project it is in: "Project · Fix invite emails · Working · step
	 * 3 of 5" with Open project, tinted in the project's tone. In two or more open projects its button reads "2 projects"
	 * and opens a menu of them, open first, then the done ones. In none it stays, quiet: "Not in a project yet", with
	 * Link to a project and Start work for someone who may edit.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		/** Open ones first, then done ones. */
		projects: PrototypeStripProject[];
		canEdit?: boolean;
		/** A project was chosen: open its page. */
		onopen: (slug: string) => void;
		/** "Link to a project", without one. */
		onlink?: (anchor: HTMLElement) => void;
		/** "Start work", without one: the work composer with this prototype as a chip. */
		onstart?: () => void;
	}

	let { projects, canEdit = true, onopen, onlink, onstart }: Props = $props();

	const open = $derived(projects.filter((p) => p.state === "active"));
	const done = $derived(projects.filter((p) => p.state !== "active"));
	const first = $derived(projects[0] ?? null);
	/** Only done ones: the strip says so in the ok tone. */
	/** The strip's tint: an open project's tone (a neutral one, a draft, is tinted as info so it never reads as no project), green once all are done. */
	const tone = $derived(!first ? "neutral" : !open.length ? "ok" : first.tone && first.tone !== "neutral" ? first.tone : "info");
	/** The menu lists them all when there is more than one to choose from. */
	const many = $derived(open.length > 1 || (!open.length && done.length > 1));
	const others = $derived(open.slice(1));

	const STRIP = { ok: "border-ok bg-ok-bg", warn: "border-warn bg-warn-bg", danger: "border-danger bg-danger-bg", info: "border-info bg-info-bg", neutral: "border-line bg-(--panel)" } as const;
	const TAG = { ok: "bg-ok-text text-(--panel)", warn: "bg-warn-text text-(--panel)", danger: "bg-danger-text text-(--panel)", info: "bg-info-text text-(--panel)", neutral: "bg-(--hover) text-(--text-2)" } as const;

	let menu = $state<HTMLElement | null>(null);
	const pick = (slug: string) => ((menu = null), onopen(slug));
	const words = (p: PrototypeStripProject) => [p.statusLabel, p.step].filter(Boolean).join(" · ");
</script>

<!-- Narrow, the buttons go to a line of their own rather than squeezing the project's name away. -->
<div class={["flex min-h-12 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2", STRIP[tone]]} data-project-strip={first ? "in" : "none"} data-project-tone={tone}>
	<span class={["inline-flex h-6 flex-none items-center gap-1 rounded-(--r-2) px-1.5 text-(length:--text-sm)/(--lh) font-semibold", TAG[tone]]}><Icon name="layers" size={13} />Project</span>
	{#if first}
		<span class="flex min-w-[12rem] flex-1 items-center gap-2.5 overflow-hidden whitespace-nowrap">
			<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg" data-strip-project={first.slug}>{first.title || "Project"}</span>
			<Status label={first.statusLabel} tone={first.state === "active" ? (first.tone ?? "info") : "ok"} variant="plain" />
			{#if first.step}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-strip-step>{first.step}</span>{/if}
			{#if others.length}
				<span class="min-w-0 shrink-[4] truncate text-(length:--text-sm)/(--lh) text-(--text-2)">and {others.map((p) => `${p.title || "Project"} (${p.statusLabel.toLowerCase()})`).join(", ")}</span>
			{/if}
		</span>
		<span class="ml-auto flex flex-none">
			{#if many}
				<Button size="sm" onclick={(event: MouseEvent) => (menu = event.currentTarget as HTMLElement)}><Icon name="external-link" size={14} class="text-(--text-2)" />{open.length || done.length} projects</Button>
			{:else}
				<Button size="sm" onclick={() => onopen(first.slug)}><Icon name="external-link" size={14} class="text-(--text-2)" />Open project</Button>
			{/if}
		</span>
	{:else}
		<span class="min-w-[10rem] flex-1 truncate text-(length:--text-md)/(--lh) text-(--text-2)">Not in a project yet</span>
		{#if canEdit && (onlink || onstart)}
			<span class="ml-auto flex flex-none gap-2">
				{#if onlink}<Button size="sm" onclick={(event: MouseEvent) => onlink(event.currentTarget as HTMLElement)}><Icon name="link" size={14} class="text-(--text-2)" />Link to a project</Button>{/if}
				{#if onstart}<Button size="sm" onclick={onstart}><Icon name="play" size={14} class="text-(--text-2)" />New project</Button>{/if}
			</span>
		{/if}
	{/if}
</div>

{#if menu}
	<Menu anchor={menu} placement="bottom-end" width={340} label="Projects" onclose={() => (menu = null)}>
		<span class="px-2.5 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">This prototype is in {open.length || done.length} {(open.length || done.length) === 1 ? "project" : "projects"}</span>
		{#each open as p (p.slug)}
			<MenuItem onselect={() => pick(p.slug)}>
				{#snippet leading()}<Icon name="layers" size={14} class="text-(--text-2)" />{/snippet}
				<span class="flex min-w-0 flex-1 items-center gap-3" data-strip-menu-project={p.slug}><span class="min-w-0 flex-1 truncate font-medium">{p.title || "Project"}</span><span class={["flex-none text-(length:--text-sm)/(--lh)", p.tone === "info" || !p.tone ? "text-info-text" : p.tone === "ok" ? "text-ok-text" : p.tone === "warn" ? "text-warn-text" : p.tone === "danger" ? "text-danger-text" : "text-(--text-2)"]}>{words(p)}</span></span>
			</MenuItem>
		{/each}
		{#if done.length}
			{#if open.length}<MenuDivider />{/if}
			<span class="px-2.5 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">Done</span>
			{#each done as p (p.slug)}
				<MenuItem onselect={() => pick(p.slug)}>
					{#snippet leading()}<Icon name="circle-check" size={14} class="text-ok-text" />{/snippet}
					<span class="flex min-w-0 flex-1 items-center gap-3" data-strip-menu-project={p.slug}><span class="min-w-0 flex-1 truncate">{p.title || "Project"}</span><span class="flex-none text-(length:--text-sm)/(--lh) text-ok-text">{p.statusLabel}</span></span>
				</MenuItem>
			{/each}
		{/if}
	</Menu>
{/if}
