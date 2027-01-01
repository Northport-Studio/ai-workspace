<script lang="ts">
	/* You → Composer (O10). Stateless: the system is `./composer.svelte.ts`. */
	import { onMount } from "svelte";
	import { PASTE_AS_FILE_MAX, PASTE_AS_FILE_MIN } from "@yard/shared";
	import { Switch } from "@yard/shared/ui";
	import type { ComposerSystem } from "./composer.svelte.ts";

	interface Props {
		system: ComposerSystem;
	}

	let { system }: Props = $props();
	const fieldId = "you-paste-as-file-at";

	onMount(system.mount);
</script>

<div class="p-settings" data-you-section="composer">
	<section class="p-setgroup" aria-labelledby="you-composer">
		<div class="p-setgroup-head"><h2 id="you-composer">Composer</h2><span class="p-c3">In a chat, a new request and comments</span></div>
		<div class="p-setgroup-body">
			<div class="p-setting" data-composer-setting="paste-as-file">
				<div class="p-setting-text"><span class="p-setting-label">Attach long pasted text as a file</span><div class="p-setting-desc">The text goes with the message as a .txt file instead of filling the box</div></div>
				<div class="p-setting-ctl"><Switch label="Attach long pasted text as a file" checked={system.on} onchange={system.setOn} /></div>
			</div>
			<div class={["p-setting", !system.on && "is-disabled"]}>
				<div class="p-setting-text">
					<label class="p-setting-label" for={fieldId}>From how many characters</label>
					<div class="p-setting-desc" id="{fieldId}-hint">Text too long to send in a message is always attached</div>
					{#if system.error}<div class="p-field-error" role="alert">{system.error}</div>{/if}
				</div>
				<div class="p-setting-ctl">
					<div class="p-input">
						<input
							id={fieldId}
							class="p-mono"
							type="number"
							inputmode="numeric"
							min={PASTE_AS_FILE_MIN}
							max={PASTE_AS_FILE_MAX}
							step={1000}
							disabled={!system.on}
							value={system.shown}
							aria-invalid={system.error ? "true" : undefined}
							aria-describedby="{fieldId}-hint"
							data-paste-as-file-at
							oninput={(e) => system.type(e.currentTarget.value)}
							onchange={system.commit}
							onblur={system.commit}
							onkeydown={(e) => e.key === "Enter" && system.commit()}
						/>
						<span class="p-affix">characters</span>
					</div>
				</div>
			</div>
		</div>
	</section>
</div>
