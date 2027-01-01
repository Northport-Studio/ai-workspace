<script lang="ts" module>
	export interface EnvRow {
		name: string;
		/** Null for a secret whose stored value is kept (it is never sent to the browser). */
		value: string | null;
		secret: boolean;
		/** For a secret: a value is stored. A secret without one "needs a value" (an app proposal leaves those for a person to type). */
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
			// A secret that came without a value (`null`) may stay so: it is listed as needing one. A new one is typed.
			if (row.secret && row.value === "" && !row.set) return `${row.name} is secret and has no value yet.`;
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
		/** Opens one app's own Environment (its settings): offered on each app's group. */
		onopenapp?: (repo: string, app: string) => void;
	}

	let { entries, repos = [], apps = [], readOnly = false, dirty = false, saving = false, error = null, onchange, onsave, onopenapp }: Props = $props();

	/** The rows by what they apply to: every app first, then each repository, then each app. Rows keep their place in `entries`. */
	const groups = $derived.by(() => {
		const out = new Map<string, { key: string; title: string; repo: string | null; app: string | null; rows: { row: EnvRow; index: number }[] }>();
		entries.forEach((row, index) => {
			const key = `${row.repo ?? ""}\u0000${row.app ?? ""}`;
			if (!out.has(key)) out.set(key, { key, title: row.app ? `${row.repo}/${row.app}` : row.repo ? `${row.repo}, every app` : "All apps", repo: row.repo, app: row.app, rows: [] });
			out.get(key)!.rows.push({ row, index });
		});
		const rank = (g: { repo: string | null; app: string | null }) => (g.app ? 2 : g.repo ? 1 : 0);
		return [...out.values()].sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
	});
	const needsValue = (row: EnvRow) => row.secret && !row.set && !row.value;

	const problem = $derived(envProblem(entries));
	const scoped = $derived(repos.length > 0);

	function update(index: number, patch: Partial<EnvRow>) {
		onchange(entries.map((row, i) => (i === index ? { ...row, ...patch } : row)));
	}

	const field = "h-8 min-w-0 rounded-(--r-2) border border-line-strong bg-(--panel) px-2 font-mono text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2) disabled:opacity-60";
</script>

<div class="flex flex-col gap-[8px] text-fg" data-env-editor data-env-count={entries.length}>
	{#if entries.length}
		<div class="flex flex-col gap-[12px]">
			{#each groups as group (group.key)}
				<div class="flex flex-col gap-[6px]" data-env-group={group.title}>
					<div class="flex min-h-6 flex-wrap items-center gap-x-[8px]">
						<span class={group.app || group.repo ? "font-mono text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" : "text-(length:--text-sm)/(--lh) font-medium text-(--text-2)"}>{group.title}</span>
						{#if group.app && group.repo && onopenapp}
							{@const [repo, app] = [group.repo, group.app]}
							<Button variant="ghost" size="sm" onclick={() => onopenapp(repo, app)}>Everything {app} gets</Button>
						{/if}
					</div>
					{#each group.rows as { row, index: i } (i)}
						<div class="flex flex-wrap items-center gap-[6px] rounded-(--r-3) border border-line bg-(--panel) px-[8px] py-[6px]" data-env-row={row.name} data-env-needs-value={needsValue(row) ? "" : undefined}>
							<input class="{field} flex-[1_1_140px]" aria-label="Name" placeholder="Name" spellcheck="false" value={row.name} disabled={readOnly} oninput={(event) => update(i, { name: event.currentTarget.value.trim() })} />
							<input
								class="{field} flex-[2_1_180px]"
								aria-label="Value of {row.name || 'the variable'}"
								type={row.secret ? "password" : "text"}
								autocomplete="off"
								spellcheck="false"
								placeholder={needsValue(row) ? "Needs a value" : row.secret && row.set && row.value === null ? "Set. Type to replace it" : "Value"}
								value={row.value ?? ""}
								disabled={readOnly}
								oninput={(event) => update(i, { value: event.currentTarget.value })}
							/>
							{#if needsValue(row)}<span class="flex flex-none items-center gap-1 text-(length:--text-sm)/(--lh) text-warn-text" data-env-needs><Icon name="circle-alert" size={14} class="flex-none" />Needs a value</span>{/if}
							<span class="flex flex-none items-center gap-[6px] px-[2px] text-(length:--text-sm)/(--lh) text-(--text-2)">
								<Checkbox checked={row.secret} label="Secret" size={14} disabled={readOnly} onchange={(secret) => update(i, secret ? { secret } : { secret, value: row.value ?? "", set: false })} />
								<span aria-hidden="true">Secret</span>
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
								<IconButton label="Remove {row.name || 'variable'}" size={28} variant="bare" onclick={() => onchange(entries.filter((_, j) => j !== i))}><Icon name="x" size={16} /></IconButton>
							{/if}
						</div>
					{/each}
				</div>
			{/each}
		</div>
	{:else}
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">No variables.</p>
	{/if}

	{#if error || (dirty && problem)}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" data-env-problem>{error ?? problem}</p>
	{/if}

	{#if !readOnly}
		<div class="flex flex-wrap items-center gap-[8px]">
			<Button variant="ghost" size="sm" onclick={() => onchange([...entries, { name: "", value: "", secret: false, set: false, repo: null, app: null }])}><Icon name="plus" size={16} />Add variable</Button>
			<span class="flex-1"></span>
			{#if dirty}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Unsaved</span>{/if}
			<Button variant="primary" size="sm" loading={saving} disabled={!dirty || !!problem} onclick={() => onsave()}>Save</Button>
		</div>
	{/if}
</div>
