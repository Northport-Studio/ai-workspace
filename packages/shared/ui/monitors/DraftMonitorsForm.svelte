<script lang="ts" module>
	/** What "Draft monitors" can look for in a repository. */
	export type DraftKind = "flow" | "cron" | "environment";

	export const DRAFT_KINDS: { id: DraftKind; label: string }[] = [
		{ id: "flow", label: "API routes and OpenAPI documents, as flows" },
		{ id: "cron", label: "Scheduled jobs, as cron monitors" },
		{ id: "environment", label: "Env example files, as environments. Secrets stay empty." },
	];
</script>

<script lang="ts">
	import Checkbox from "../Checkbox.svelte";
	import Select, { type SelectOption } from "../controls/Select.svelte";

	interface Props {
		/** The workspace's repositories. `id` is what `onrepos` answers with; `has`: the monitors already written from it ("2 flows, 1 cron monitor"). */
		repos: { id: string; label: string; has?: string }[];
		/** The ones ticked. */
		picked: ReadonlySet<string>;
		kinds: ReadonlySet<DraftKind>;
		/** The documents the drafts can go in: "Docs", or a canvas by its name. */
		tabs: SelectOption[];
		tab: string;
		/** "Anything else": one optional line. */
		note: string;
		/** The repositories are still being read. */
		loading?: boolean;
		disabled?: boolean;
		onrepos: (picked: Set<string>) => void;
		onkinds: (kinds: Set<DraftKind>) => void;
		ontab: (value: string) => void;
		onnote: (value: string) => void;
		/** Enter in the line. */
		onenter?: () => void;
	}

	let { repos, picked, kinds, tabs, tab, note, loading = false, disabled = false, onrepos, onkinds, ontab, onnote, onenter }: Props = $props();
	const uid = $props.id();

	function toggle<T>(set: ReadonlySet<T>, value: T, on: boolean): Set<T> {
		const next = new Set(set);
		if (on) next.add(value);
		else next.delete(value);
		return next;
	}
	const ROW = "flex min-h-10 min-w-0 items-center gap-2.5 text-(length:--text-md)/(--lh) text-fg";
</script>

<!-- The body of "Set up monitors": which repositories, what to look for, the tab the drafts go on, and one optional line. -->
<div class="flex min-w-0 flex-col gap-5" data-draft-monitors-form>
	<fieldset class="m-0 flex min-w-0 flex-col border-none p-0" {disabled}>
		<legend class="mb-1 p-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">Repositories</legend>
		{#if loading}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status">Loading the repositories.</p>
		{:else if repos.length === 0}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-draft-no-repos>This workspace has no repository yet. Put one on a board first: the agent drafts monitors from its code.</p>
		{:else}
			{#each repos as repo (repo.id)}
				<span class={ROW} data-draft-repo={repo.label}><Checkbox checked={picked.has(repo.id)} label={repo.label} {disabled} onchange={(on) => onrepos(toggle(picked, repo.id, on))} /><span class="flex min-w-0 flex-col py-1"><span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh)">{repo.label}</span>{#if repo.has}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-draft-repo-has>Has {repo.has}</span>{/if}</span></span>
			{/each}
		{/if}
	</fieldset>
	<fieldset class="m-0 flex min-w-0 flex-col border-none p-0" {disabled}>
		<legend class="mb-1 p-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">Look for</legend>
		{#each DRAFT_KINDS as kind (kind.id)}
			<span class={ROW} data-draft-kind={kind.id}><Checkbox checked={kinds.has(kind.id)} label={kind.label} {disabled} onchange={(on) => onkinds(toggle(kinds, kind.id, on))} /><span class="min-w-0">{kind.label}</span></span>
		{/each}
	</fieldset>
	<Select label="Put the drafts on" value={tab} options={tabs} full {disabled} onchange={ontab} />
	<label class="flex min-w-0 flex-col gap-1.5 text-(length:--text-sm)/(--lh) font-semibold text-fg" for="{uid}-note">
		Anything else
		<input id="{uid}-note" class="h-11 w-full min-w-0 rounded-(--r-2) border border-(--line-strong) bg-(--panel) px-3 text-(length:--text-md)/(--lh) font-normal text-fg placeholder:text-(--text-2) disabled:opacity-60" placeholder="For example: skip the admin routes" maxlength="500" value={note} {disabled} oninput={(event) => onnote(event.currentTarget.value)} onkeydown={(event) => event.key === "Enter" && onenter?.()} />
	</label>
</div>
