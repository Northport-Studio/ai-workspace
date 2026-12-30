<script lang="ts">
	import { onMount } from "svelte";
	import { Toggle } from "@yard/shared/ui";
	import { PASTE_AS_FILE_MAX, PASTE_AS_FILE_MIN } from "@yard/shared";
	import { ComposerTabView } from "./composer-tab.svelte.ts";

	const view = new ComposerTabView();
	const fieldId = "account-paste-as-file-at";

	onMount(view.load);
</script>

<div class="contents" data-account-section="composer">
	<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">How the message boxes treat what you paste: in a chat, a new request and comments. Kept on your account.</p>

	<div class="flex flex-col rounded-(--r-3) border border-line bg-(--panel)">
		<div class="flex min-h-11 items-center gap-[12px] px-[16px] py-[12px]" data-composer-setting="paste-as-file">
			<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
				<span class="text-(length:--text-md)/(--lh) font-medium" id="account-paste-as-file-label">Attach long pasted text as a file</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The text goes with the message as a .txt file instead of filling the box.</span>
			</div>
			<Toggle checked={view.on} label="Attach long pasted text as a file" onchange={view.setOn} />
		</div>
		<div class="flex flex-col gap-[6px] border-t border-line px-[16px] py-[12px]">
			<label for={fieldId} class="flex flex-wrap items-center gap-[8px] text-(length:--text-md)/(--lh)" class:text-(--text-2)={!view.on}>
				From
				<input
					id={fieldId}
					type="number"
					inputmode="numeric"
					min={PASTE_AS_FILE_MIN}
					max={PASTE_AS_FILE_MAX}
					step={1000}
					disabled={!view.on}
					value={view.shown}
					aria-invalid={view.error ? "true" : undefined}
					aria-describedby="account-paste-as-file-hint"
					class="h-9 w-32 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-3 font-mono text-(length:--text-md)/(--lh) text-fg tabular-nums outline-none focus:border-accent disabled:opacity-60 aria-[invalid=true]:border-danger"
					data-paste-as-file-at
					oninput={(e) => view.type(e.currentTarget.value)}
					onchange={view.commit}
					onblur={view.commit}
					onkeydown={(e) => e.key === "Enter" && view.commit()}
				/>
				characters
			</label>
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
			<span id="account-paste-as-file-hint" class="text-(length:--text-sm)/(--lh) text-(--text-2)">Text that would make a message too long to send is always attached as a file.</span>
		</div>
	</div>
</div>
