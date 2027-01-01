<script lang="ts" module>
	/** Where a variable's value comes from, as the API answers it. */
	export interface AppEnvListSource {
		kind: "injected" | "database" | "link" | "spec" | "row";
		/** `database` and `link`: the app it points at. */
		app: string | null;
		/** `row`: the layer the value is in, and whether it is for every app, a repository or this app. */
		layer: "workspace" | "project" | "environment" | null;
		scope: "all" | "repo" | "app" | null;
	}

	export interface AppEnvListVar {
		name: string;
		/** Null for a secret: its value never reaches the browser. */
		value: string | null;
		/** The value as written, when placeholders in it were filled in. */
		raw: string | null;
		secret: boolean;
		source: AppEnvListSource;
		status: "ok" | "needs-value" | "broken-link";
		detail: string | null;
	}

	/** The row being edited. A new variable has its name typed in. */
	export interface AppEnvListDraft {
		name: string;
		value: string;
		secret: boolean;
		isNew: boolean;
	}

	/** Where a value comes from, in a few words. */
	export function envSourceText(source: AppEnvListSource): string {
		if (source.kind === "injected") return "Set by Yard";
		if (source.kind === "database") return `Database ${source.app ?? ""}`.trim();
		if (source.kind === "link") return `Link to ${source.app ?? "an app"}`;
		if (source.kind === "spec") return "The app's config";
		const layer = source.layer === "project" ? "Project" : source.layer === "environment" ? "Environment" : "Workspace";
		return source.scope === "app" ? `${layer}, this app` : source.scope === "repo" ? `${layer}, this repository` : `${layer}, all apps`;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Select from "../controls/Select.svelte";
	import Icon from "../Icon.svelte";
	import Tag from "../Tag.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		vars: AppEnvListVar[];
		/** The layer an edit is saved to: a value of this app's own there. */
		layer: "workspace" | "project" | "environment";
		/** Other apps of the repository, for "Link to app". */
		siblings?: string[];
		draft?: AppEnvListDraft | null;
		saving?: boolean;
		error?: string | null;
		readOnly?: boolean;
		/** Starts editing a variable (or, with null, a new one). */
		onedit?: (name: string | null) => void;
		ondraft?: (patch: Partial<AppEnvListDraft>) => void;
		/** Puts `{{app.<name>.url}}` at the end of the value being edited. */
		onlink?: (app: string) => void;
		onsave?: () => void;
		oncancel?: () => void;
		/** Removes this app's own value in `layer`: it gets what it inherits again. */
		onremove?: (name: string) => void;
	}

	let { vars, layer, siblings = [], draft = null, saving = false, error = null, readOnly = false, onedit, ondraft, onlink, onsave, oncancel, onremove }: Props = $props();

	const GROUPS = [
		{ id: "attention", title: "Needs attention" },
		{ id: "own", title: "This app's own values" },
		{ id: "inherited", title: "Inherited from all apps or the repository" },
		{ id: "config", title: "From the app's config" },
		{ id: "database", title: "Databases" },
		{ id: "injected", title: "Set by Yard" },
	] as const;
	type GroupId = (typeof GROUPS)[number]["id"];

	const groupOf = (v: AppEnvListVar): GroupId => {
		if (v.status !== "ok") return "attention";
		if (v.source.kind === "row") return v.source.scope === "app" ? "own" : "inherited";
		if (v.source.kind === "database") return "database";
		return v.source.kind === "injected" ? "injected" : "config";
	};
	const groups = $derived(GROUPS.map((g) => ({ ...g, vars: vars.filter((v) => groupOf(v) === g.id) })).filter((g) => g.vars.length > 0));
	/** Yard's own and a database's URL are not typed over here: the first follows the app, the second its binding. */
	const editable = (v: AppEnvListVar) => !readOnly && v.source.kind !== "injected" && v.source.kind !== "database";
	/** This app's own value in the layer being edited can be taken away again. */
	const removable = (v: AppEnvListVar) => !readOnly && v.source.kind === "row" && v.source.scope === "app" && v.source.layer === layer;
	const where = $derived(layer === "project" ? "this project" : layer === "environment" ? "this environment" : "the workspace");
</script>

{#snippet editor(d: AppEnvListDraft)}
	<div class="flex flex-col gap-2 rounded-(--r-3) border border-line-strong bg-(--panel) p-3" data-app-env-draft={d.name}>
		{#if d.isNew}
			<TextField size="sm" mono label="Name" placeholder="STRIPE_SECRET_KEY" value={d.name} oninput={(value) => ondraft?.({ name: value.trim() })} />
		{:else}
			<span class="break-all font-mono text-(length:--text-sm)/(--lh) font-medium text-fg">{d.name}</span>
		{/if}
		<TextField size="sm" mono label={d.secret ? "Value (hidden once saved)" : "Value"} type={d.secret ? "password" : "text"} placeholder={d.secret ? "Paste the secret" : "A value, or a link to another app"} value={d.value} oninput={(value) => ondraft?.({ value })} />
		<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<span class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
				<Checkbox checked={d.secret} label="Secret" size={14} onchange={(secret) => ondraft?.({ secret })} />
				<span aria-hidden="true">Secret</span>
			</span>
			{#if siblings.length > 0 && !d.secret}
				<Select size="sm" label="Link to app" hideLabel value="" placeholder="Link to app…" options={siblings.map((name) => ({ value: name, label: `${name} URL` }))} onchange={(value) => value && onlink?.(value)} class="w-[170px]" />
			{/if}
			<span class="flex-1"></span>
			<Button variant="ghost" size="sm" disabled={saving} onclick={() => oncancel?.()}>Cancel</Button>
			<Button variant="secondary" size="sm" loading={saving} disabled={saving} onclick={() => onsave?.()}>Save value</Button>
		</div>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Saved as this app's own value in {where}. It wins over what the app inherits at its next start.</span>
		{#if error}<span class="break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-app-env-error>{error}</span>{/if}
	</div>
{/snippet}

<!-- Everything one app runs with: where each value comes from, and what is still missing. -->
<div class="flex flex-col gap-3 text-fg" data-app-env data-app-env-issues={vars.filter((v) => v.status !== "ok").length}>
	{#each groups as group (group.id)}
		<div class="flex flex-col gap-1" data-app-env-group={group.id}>
			<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{group.title}</span>
			<div class="flex flex-col divide-y divide-line p-card">
				{#each group.vars as v (v.name)}
					{#if draft && !draft.isNew && draft.name === v.name}
						<div class="p-2">{@render editor(draft)}</div>
					{:else}
						<div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2" data-app-env-var={v.name} data-app-env-status={v.status}>
							<span class="flex min-w-0 flex-[1_1_180px] flex-col">
								<span class="break-all font-mono text-(length:--text-sm)/(--lh) font-medium">{v.name}</span>
								{#if v.status === "needs-value"}
									<span class="flex flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-warn-text"><Icon name="circle-alert" size={14} class="flex-none" />{v.detail && v.detail !== "needs a value" ? v.detail : "Needs a value"}</span>
								{:else if v.status === "broken-link"}
									<span class="flex items-start gap-1.5 text-(length:--text-sm)/(--lh) text-danger-text"><Icon name="circle-alert" size={14} class="mt-1 flex-none" /><span class="min-w-0 break-words">{v.detail ?? "Links to an app that is not there"}</span></span>
								{:else if v.secret}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{v.source.kind === "database" && v.value === null ? "Hidden. Made when the database first starts" : "Hidden"}</span>
								{:else}
									<span class="break-all font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{v.value || "(empty)"}</span>
									{#if v.raw}<span class="break-all font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">from {v.raw}</span>{/if}
								{/if}
							</span>
							<span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
								<Tag>{envSourceText(v.source)}</Tag>
								{#if editable(v)}
									<Button variant="ghost" size="sm" label={`${v.status === "needs-value" ? "Set" : "Change"} ${v.name}`} disabled={!!draft} onclick={() => onedit?.(v.name)}>{v.status === "needs-value" ? "Set" : "Change"}</Button>
								{/if}
								{#if removable(v)}
									<Button variant="ghost" size="sm" label={`Remove this app's own ${v.name}`} disabled={!!draft || saving} onclick={() => onremove?.(v.name)}><Icon name="x" size={14} /></Button>
								{/if}
							</span>
						</div>
					{/if}
				{/each}
			</div>
		</div>
	{:else}
		{#if !draft?.isNew}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This app gets no variables.</span>{/if}
	{/each}

	{#if draft?.isNew}
		{@render editor(draft)}
	{:else if !readOnly}
		<span><Button variant="ghost" size="sm" disabled={!!draft} onclick={() => onedit?.(null)}><Icon name="plus" size={16} />Variable</Button></span>
	{/if}
	{#if error && !draft}<span class="break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-app-env-error>{error}</span>{/if}
</div>
