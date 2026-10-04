<script lang="ts" module>
	export interface EnvRow {
		name: string;
		/** Null for a secret whose stored value is kept (it is never sent to the browser). */
		value: string | null;
		secret: boolean;
		/** For a secret: a value is stored. */
		set: boolean;
		/** Null: every repository / every app. */
		repo: string | null;
		app: string | null;
	}

	const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

	/** Why these rows cannot be saved, or null. */
	export function envProblem(rows: EnvRow[]): string | null {
		const seen = new Set<string>();
		for (const row of rows) {
			if (!NAME.test(row.name)) return row.name ? `"${row.name}": names use letters, digits and _, and do not start with a digit.` : "Every variable needs a name.";
			const key = `${row.repo ?? ""}/${row.app ?? ""}/${row.name}`;
			if (seen.has(key)) return `${row.name} is there twice for the same scope.`;
			seen.add(key);
			if (row.secret && row.value === null && !row.set) return `${row.name} is secret and has no value yet.`;
		}
		return null;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		entries: EnvRow[];
		/** Repositories a variable can be scoped to; leave empty to hide the scope. */
		repos?: string[];
		/** Apps per repository, for the app scope. */
		apps?: { repo: string; name: string }[];
		readOnly?: boolean;
		/** There are changes to save. */
		dirty?: boolean;
		saving?: boolean;
		error?: string | null;
		onchange: (entries: EnvRow[]) => void;
		onsave: () => void;
	}

	let { entries, repos = [], apps = [], readOnly = false, dirty = false, saving = false, error = null, onchange, onsave }: Props = $props();

	const problem = $derived(envProblem(entries));
	const scoped = $derived(repos.length > 0);

	function update(index: number, patch: Partial<EnvRow>) {
		onchange(entries.map((row, i) => (i === index ? { ...row, ...patch } : row)));
	}

	const field = "h-[30px] min-w-0 rounded-[7px] border border-paper-line-3 bg-paper-white px-[9px] font-mono text-[12px] text-ink outline-none placeholder:text-ink-5 focus:border-paper-accent disabled:opacity-60";
</script>

<div class="flex flex-col gap-[8px] text-ink" data-env-editor data-env-count={entries.length}>
	{#if entries.length}
		<div class="flex flex-col gap-[6px]">
			{#each entries as row, i (i)}
				<div class="flex flex-wrap items-center gap-[6px] rounded-[9px] border border-paper-line bg-paper px-[8px] py-[6px]" data-env-row={row.name}>
					<input class="{field} flex-[1_1_140px]" aria-label="Name" placeholder="NAME" spellcheck="false" value={row.name} disabled={readOnly} oninput={(event) => update(i, { name: event.currentTarget.value.trim() })} />
					<input
						class="{field} flex-[2_1_180px]"
						aria-label="Value of {row.name || 'the variable'}"
						type={row.secret ? "password" : "text"}
						autocomplete="off"
						spellcheck="false"
						placeholder={row.secret && row.set && row.value === null ? "set · type to replace" : "value"}
						value={row.value ?? ""}
						disabled={readOnly}
						oninput={(event) => update(i, { value: event.currentTarget.value })}
					/>
					<span class="flex flex-none items-center gap-[6px] px-[2px] text-[11.5px] text-ink-3">
						<Checkbox checked={row.secret} label="Secret" size={14} disabled={readOnly} onchange={(secret) => update(i, secret ? { secret } : { secret, value: row.value ?? "", set: false })} />
						<span aria-hidden="true">secret</span>
					</span>
					{#if scoped}
						<select class="{field} flex-[1_1_110px] pr-[4px] font-sans" aria-label="Repository" value={row.repo ?? ""} disabled={readOnly} onchange={(event) => update(i, { repo: event.currentTarget.value || null, app: null })}>
							<option value="">All repos</option>
							{#each repos as repo (repo)}<option value={repo}>{repo}</option>{/each}
						</select>
						<select class="{field} flex-[1_1_100px] pr-[4px] font-sans" aria-label="App" value={row.app ?? ""} disabled={readOnly || !row.repo} onchange={(event) => update(i, { app: event.currentTarget.value || null })}>
							<option value="">All apps</option>
							{#each apps.filter((app) => app.repo === row.repo) as app (app.name)}<option value={app.name}>{app.name}</option>{/each}
						</select>
					{/if}
					{#if !readOnly}
						<IconButton label="Remove {row.name || 'variable'}" size={26} variant="bare" onclick={() => onchange(entries.filter((_, j) => j !== i))}><Icon name="close" size={12} /></IconButton>
					{/if}
				</div>
			{/each}
		</div>
	{:else}
		<p class="m-0 text-[12px] text-ink-5">No variables.</p>
	{/if}

	{#if error || (dirty && problem)}
		<p class="m-0 text-[12px] text-paper-red" data-env-problem>{error ?? problem}</p>
	{/if}

	{#if !readOnly}
		<div class="flex flex-wrap items-center gap-[8px]">
			<Button variant="ghost" size="xs" onclick={() => onchange([...entries, { name: "", value: "", secret: false, set: false, repo: null, app: null }])}>+ Add variable</Button>
			<span class="flex-1"></span>
			{#if dirty}<span class="text-[11.5px] text-ink-5">Unsaved</span>{/if}
			<Button variant="primary" size="xs" loading={saving} disabled={!dirty || !!problem} onclick={() => onsave()}>Save</Button>
		</div>
	{/if}
</div>
