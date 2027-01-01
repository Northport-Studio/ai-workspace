<script lang="ts">
	/*
	 * "Make or change with AI": say what you want, then have an agent do it in the mod editor's chat or as a project
	 * with a spec. The Mods page uses it to make a mod (it opens Make a mod with the text), a mod's panel and page to
	 * change that mod. What happens next is the caller's: `onchat` and `onproject` get the text.
	 */
	import { Button, Icon, TextArea } from "@yard/shared/ui";

	interface Props {
		label: string;
		placeholder: string;
		/** The agent works on it in the mod editor's chat. */
		onchat: (text: string) => Promise<unknown> | void;
		/** The agent works on it as a project. */
		onproject: (text: string) => Promise<unknown> | void;
		/** Read-only people cannot ask. */
		disabled?: boolean;
	}

	let { label, placeholder, onchat, onproject, disabled = false }: Props = $props();
	let text = $state(""); // ui-state: what is being asked
	let busy = $state<"chat" | "project" | null>(null); // ui-state: the ask being sent

	async function send(how: "chat" | "project"): Promise<void> {
		const what = text.trim();
		if (!what || busy) return;
		busy = how;
		try {
			await (how === "chat" ? onchat(what) : onproject(what));
			text = "";
		} finally {
			busy = null;
		}
	}
</script>

<div class="flex flex-col gap-2 rounded-(--r-3) border border-line px-4 py-3" data-ask-mod-ai>
	<span class="flex items-center gap-2 text-(length:--text-sm)/(--lh) font-semibold"><Icon name="zap" size={14} />{label}</span>
	<TextArea ariaLabel={label} {placeholder} rows={2} autosize maxRows={8} value={text} {disabled} oninput={(v) => (text = v)} onkeydown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void send("chat")} />
	<div class="flex flex-wrap items-center gap-2">
		<Button variant="primary" size="sm" disabled={disabled || !text.trim()} loading={busy === "chat"} onclick={() => void send("chat")} data-ask-mod-chat><Icon name="message-square" size={14} />In the mod editor</Button>
		<Button variant="secondary" size="sm" disabled={disabled || !text.trim()} loading={busy === "project"} onclick={() => void send("project")} data-ask-mod-project><Icon name="folder" size={14} />As a project</Button>
		<span class="min-w-0 flex-1 basis-[16rem] text-(length:--text-sm)/(--lh) text-(--text-2)">An agent sends its changes as drafts; nothing is on before you approve one.</span>
	</div>
</div>
