<script lang="ts" module>
	/** A field of an action's form, as its `action.yaml` declares it. */
	export interface ActionFieldSpec {
		name: string;
		label?: string;
		type: "text" | "choice" | "files" | "bool" | "number";
		required?: boolean;
		options?: string[];
		/** `files`: accepted extensions (`png`). */
		accept?: string[];
		description?: string;
	}
	export type ActionFieldValue = string | number | boolean | string[];
</script>

<script lang="ts">
	/*
	 * One field of an action's form, by its type: text, a number, a yes/no switch, a choice (segments up to four options,
	 * a select beyond) or files. Files are paths in the workspace: dropped or picked files go up to `uploads/` (the caller
	 * uploads them and adds the paths), and a path under `uploads/` or `files/` can be typed in.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Select from "../controls/Select.svelte";
	import Spinner from "../Spinner.svelte";
	import TextField from "../TextField.svelte";
	import Toggle from "../Toggle.svelte";

	interface Props {
		field: ActionFieldSpec;
		value: ActionFieldValue | undefined;
		onchange: (value: ActionFieldValue) => void;
		/** `files`: files from this device, to be uploaded. */
		onfiles?: (files: File[]) => void;
		/** `files`: uploads under way. */
		uploading?: number;
		error?: string | null;
		disabled?: boolean;
	}

	let { field, value, onchange, onfiles, uploading = 0, error = null, disabled = false }: Props = $props();

	const label = $derived(field.label ?? field.name);
	const paths = $derived(Array.isArray(value) ? value : typeof value === "string" && value ? [value] : []);
	let typed = $state("");
	let over = $state(false);
	let picker = $state<HTMLInputElement>();
	const accept = $derived(field.accept?.length ? field.accept.map((ext) => `.${ext}`).join(",") : undefined);

	function addTyped() {
		const path = typed.trim();
		if (!path) return;
		if (!paths.includes(path)) onchange([...paths, path]);
		typed = "";
	}
	function dropped(event: DragEvent) {
		event.preventDefault();
		over = false;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length && onfiles) onfiles(files);
	}
</script>

<div class="flex min-w-0 flex-col gap-1.5" data-action-field={field.name}>
	{#if field.type === "bool"}
		<label class="flex min-w-0 items-center justify-between gap-3">
			<span class="text-(length:--text-md)/(--lh) font-semibold">{label}</span>
			<Toggle checked={value === true} label={label} {disabled} onchange={(on) => onchange(on)} />
		</label>
	{:else}
		<span class="text-(length:--text-md)/(--lh) font-semibold" id={`field-${field.name}`}>{label}{#if field.required}<span class="text-(--text-2)" aria-hidden="true"> *</span>{/if}</span>
		{#if field.type === "choice" && (field.options?.length ?? 0) <= 4}
			<Segmented role="radio" label={label} items={(field.options ?? []).map((o) => ({ value: o, label: o }))} value={typeof value === "string" ? value : ""} {disabled} onchange={(v) => onchange(v)} class="self-start" />
		{:else if field.type === "choice"}
			<Select hideLabel {label} value={typeof value === "string" ? value : ""} options={(field.options ?? []).map((o) => ({ value: o, label: o }))} {disabled} onchange={(v) => onchange(v)} class="max-w-[22rem]" />
		{:else if field.type === "number"}
			<TextField ariaLabel={label} value={value === undefined || value === "" ? "" : String(value)} {disabled} oninput={(v) => onchange(v === "" ? "" : Number.isNaN(Number(v)) ? v : Number(v))} />
		{:else if field.type === "files"}
			<!-- svelte-ignore a11y_no_static_element_interactions -- the drop zone; the same is done by Choose files and the path field -->
			<div
				class={["flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-dashed p-3", over ? "border-accent bg-accent-subtle" : "border-line-strong bg-bg-subtle"]}
				ondragover={(event) => {
					if (disabled || !onfiles) return;
					event.preventDefault();
					over = true;
				}}
				ondragleave={() => (over = false)}
				ondrop={dropped}
				data-action-files={field.name}
			>
				{#if paths.length}
					<ul class="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
						{#each paths as path (path)}
							<li class="flex min-w-0 max-w-full items-center gap-1 rounded-(--r-2) border border-line bg-(--panel) py-0.5 pl-2 pr-0.5 font-mono text-(length:--text-sm)/(--lh)">
								<Icon name="file" size={12} class="flex-none text-(--text-2)" /><span class="min-w-0 truncate" title={path}>{path}</span>
								<IconButton label={`Remove ${path}`} variant="bare" size={24} {disabled} onclick={() => onchange(paths.filter((p) => p !== path))}><Icon name="x" size={12} /></IconButton>
							</li>
						{/each}
					</ul>
				{/if}
				<div class="flex min-w-0 flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
					<Icon name="upload" size={14} class="flex-none" />
					<span>Drop {field.accept?.length ? field.accept.map((a) => a.toUpperCase()).join(" or ") : ""} files, or</span>
					{#if onfiles}
						<button type="button" class="border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline" {disabled} onclick={() => picker?.click()}>choose them</button>
						<input bind:this={picker} type="file" multiple {accept} class="hidden" onchange={(event) => {
							const input = event.currentTarget as HTMLInputElement;
							const files = [...(input.files ?? [])];
							input.value = "";
							if (files.length) onfiles?.(files);
						}} />
						<span>; they go to <code class="font-mono">uploads/</code></span>
					{/if}
					{#if uploading > 0}<span class="flex items-center gap-1"><Spinner size={10} />Uploading {uploading}…</span>{/if}
				</div>
				<div class="flex min-w-0 items-center gap-2">
					<TextField size="sm" mono ariaLabel={`A path for ${label}`} placeholder="or a path: files/menus/in/brunch.png" value={typed} {disabled} oninput={(v) => (typed = v)} onenter={addTyped} class="min-w-0 flex-1" />
				</div>
			</div>
		{:else}
			<TextField ariaLabel={label} value={typeof value === "string" ? value : value === undefined ? "" : String(value)} {disabled} oninput={(v) => onchange(v)} />
		{/if}
	{/if}
	{#if error}<span class="text-(length:--text-sm)/(--lh) text-danger-text">{error}</span>{:else if field.description}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{field.description}</span>{/if}
</div>
