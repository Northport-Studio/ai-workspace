<script lang="ts" module>
	/** What a member chose for a thing's personal fields: ask each time (the default), allowed in this chat, or never. */
	export type PersonalChoice = "ask" | "chat" | "never";

	export const PERSONAL_CHOICES: { value: PersonalChoice; label: string }[] = [
		{ value: "ask", label: "Ask each time" },
		{ value: "chat", label: "This chat" },
		{ value: "never", label: "Never" },
	];
</script>

<script lang="ts">
	/*
	 * The personal-data chip's popover: which fields are hidden from the AI, the three choices, and that hiding is
	 * not a guarantee, with "Report a leak". The caller says when it is open and saves the choice.
	 */
	import type { Placement } from "../../anchor.ts";
	import Popover from "../../controls/Popover.svelte";
	import Segmented from "../../controls/Segmented.svelte";

	interface Props {
		anchor: HTMLElement | null;
		placement?: Placement;
		/** The thing's name: "Ann Lee (Stripe customer)". */
		label: string;
		/** The personal fields, as `Component.field`. */
		fields: string[];
		choice: PersonalChoice;
		/** While a choice is being saved. */
		busy?: boolean;
		/** A choice that cannot be made, with why: "This chat" before the chat exists. */
		unavailable?: Partial<Record<PersonalChoice, string>>;
		onchoose: (choice: PersonalChoice) => void;
		/** Opens the feedback dialog, filled in. Without it the link is left out. */
		onreport?: () => void;
		onclose: () => void;
	}

	let { anchor, placement = "top-start", label, fields, choice, busy = false, unavailable = {}, onchoose, onreport, onclose }: Props = $props();

	const allowed = $derived(choice === "chat");
	const names = $derived(fields.map((field) => field.split(".").pop() ?? field));
	const items = $derived(PERSONAL_CHOICES.map((item) => ({ ...item, disabled: !!unavailable[item.value], title: unavailable[item.value] ?? undefined, data: { "data-personal-choice": item.value } })));
	const explain: Record<PersonalChoice, string> = {
		ask: "They are removed before the agent gets it. You are asked again each time you add it to a chat.",
		chat: "The agent in this chat reads them. Other chats still don't.",
		never: "Your chats never send them to the agent, and you are not asked again.",
	};
</script>

<Popover {anchor} {placement} width={320} label="Personal data" {onclose}>
	<div class="flex flex-col gap-2.5 text-(length:--text-sm)/(--lh)" data-personal-popover data-personal-choice-now={choice}>
		<div class="flex items-baseline justify-between gap-2">
			<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">Personal data</span>
			<span class={["font-semibold", allowed ? "text-ok-text" : "text-warn-text"]} data-personal-state>{allowed ? "Allowed here" : "Hidden"}</span>
		</div>
		<p class="m-0 leading-5 text-(--text-2)">
			{fields.length === 1 ? "1 field" : `${fields.length} fields`} of <span class="font-medium text-fg">{label}</span>{names.length ? ` (${names.join(", ")})` : ""}
			{fields.length === 1 ? "is" : "are"} marked personal. {explain[choice]}
		</p>
		<Segmented {items} value={choice} onchange={(value) => onchoose(value as PersonalChoice)} role="radio" size="sm" label="Personal data in chats" disabled={busy} class="self-start" data-personal-choices />
		<div class="rounded-(--r-2) bg-warn-bg px-2.5 py-2 leading-5 text-fg" data-personal-disclaimer>
			<b>Not a guarantee.</b> Yard hides what it recognises as personal data; it can miss some. A note someone typed, a screenshot or a value from another tool can still hold personal data, and the agent can still get it wrong.
			{#if onreport}<button type="button" class="cursor-pointer border-0 bg-transparent p-0 font-medium text-accent-text hover:underline" onclick={onreport} data-personal-report>Report a leak</button>{/if}
		</div>
	</div>
</Popover>
