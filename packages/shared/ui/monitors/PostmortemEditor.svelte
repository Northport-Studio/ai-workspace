<script lang="ts" module>
	export interface PostmortemActionItemValue {
		title: string;
		owner: string | null;
		/** `YYYY-MM-DD`, or none. */
		dueDate: string | null;
		done: boolean;
	}

	/** The written part of a postmortem: what the editor changes. */
	export interface PostmortemValue {
		summary: string | null;
		impact: string | null;
		rootCause: string | null;
		contributingFactors: string | null;
		resolution: string | null;
		lessons: string | null;
		actionItems: PostmortemActionItemValue[];
	}

	export type PostmortemTextField = Exclude<keyof PostmortemValue, "actionItems">;

	/** The sections in the order a postmortem reads, with what each one answers. */
	export const POSTMORTEM_SECTIONS: { key: PostmortemTextField; label: string; hint: string }[] = [
		{ key: "summary", label: "Summary", hint: "What happened, in two or three sentences." },
		{ key: "impact", label: "Impact", hint: "Who was affected, how, and for how long." },
		{ key: "rootCause", label: "Root cause", hint: "Why it happened." },
		{ key: "contributingFactors", label: "Contributing factors", hint: "What made it worse or slower to fix." },
		{ key: "resolution", label: "Resolution", hint: "What fixed it." },
		{ key: "lessons", label: "Lessons", hint: "What went well, what did not." },
	];
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		value: PostmortemValue;
		/** Every change, with the whole postmortem. */
		onchange?: (next: PostmortemValue) => void;
		/** Read only (viewers): the fields as text. */
		disabled?: boolean;
	}

	let { value, onchange, disabled = false }: Props = $props();

	const set = (key: PostmortemTextField, text: string) => onchange?.({ ...value, [key]: text.length ? text : null });
	const setItem = (index: number, patch: Partial<PostmortemActionItemValue>) => onchange?.({ ...value, actionItems: value.actionItems.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
	const removeItem = (index: number) => onchange?.({ ...value, actionItems: value.actionItems.filter((_, i) => i !== index) });
	const addItem = () => onchange?.({ ...value, actionItems: [...value.actionItems, { title: "", owner: null, dueDate: null, done: false }] });
</script>

<div class="flex min-w-0 flex-col gap-5" data-postmortem-editor>
	{#each POSTMORTEM_SECTIONS as section (section.key)}
		{#if disabled}
			<div class="flex flex-col gap-1">
				<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold">{section.label}</h3>
				<p class="m-0 whitespace-pre-line break-words text-(length:--text-md)/(--lh) {value[section.key] ? 'text-fg' : 'text-(--text-2)'}">{value[section.key] || "None"}</p>
			</div>
		{:else}
			<div class="flex flex-col gap-1" data-postmortem-field={section.key}>
				<TextArea label={section.label} value={value[section.key] ?? ""} rows={section.key === "summary" ? 3 : 4} placeholder={section.hint} oninput={(v) => set(section.key, v)} />
			</div>
		{/if}
	{/each}

	<div class="flex flex-col gap-2" data-postmortem-actions>
		<h3 class="m-0 text-(length:--text-sm)/(--lh) font-medium text-fg">Action items</h3>
		{#if value.actionItems.length}
			<ul class="m-0 flex list-none flex-col gap-2 p-0">
				{#each value.actionItems as item, i (i)}
					<li class="flex min-w-0 flex-wrap items-center gap-2 rounded-(--r-2) border border-line p-2" data-action-item={i}>
						<Checkbox checked={item.done} label={`Done: ${item.title || "action item"}`} {disabled} onchange={(done) => setItem(i, { done })} />
						{#if disabled}
							<span class="min-w-0 flex-1 break-words text-(length:--text-md)/(--lh) {item.done ? 'text-(--text-2) line-through' : 'text-fg'}">{item.title}</span>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{[item.owner, item.dueDate ? `due ${item.dueDate}` : ""].filter(Boolean).join(", ") || "No owner"}</span>
						{:else}
							<TextField class="min-w-[180px] flex-[3_1_220px]" size="sm" value={item.title} placeholder="What will be done" oninput={(title) => setItem(i, { title })} />
							<TextField class="min-w-[120px] flex-[1_1_140px]" size="sm" value={item.owner ?? ""} placeholder="Owner" oninput={(owner) => setItem(i, { owner: owner.trim() ? owner : null })} />
							<label class="flex h-8 min-w-[140px] flex-[1_1_150px] items-center rounded-(--r-2) border border-(--line-strong) bg-(--panel)">
								<span class="sr-only">Due date</span>
								<input type="date" class="h-full min-w-0 flex-1 rounded-(--r-2) border-none bg-transparent px-2.5 text-(length:--text-sm)/(--lh) text-fg" value={item.dueDate ?? ""} oninput={(e) => setItem(i, { dueDate: e.currentTarget.value || null })} />
							</label>
							<IconButton label="Remove action item" size={32} variant="bare" onclick={() => removeItem(i)}><Icon name="trash-2" size={16} /></IconButton>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">None yet.</p>
		{/if}
		{#if !disabled}
			<span><Button variant="ghost" size="sm" onclick={addItem}><Icon name="plus" size={16} />Add action item</Button></span>
		{/if}
	</div>
</div>
