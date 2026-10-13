<script lang="ts">
	import TextField from "../TextField.svelte";

	interface Props {
		/** The endpoint typed so far; empty: the provider's own API. */
		baseUrl: string;
		/** The model typed so far, as the endpoint names it; empty: the agent's own models. */
		model: string;
		/** Why the address cannot be used. Replaces the hint under the field. */
		error?: string | null;
		/** What kind of endpoint this agent talks to, e.g. "An OpenAI-compatible endpoint, such as …". */
		hint?: string;
		disabled?: boolean;
		onbaseurl: (value: string) => void;
		onmodel: (value: string) => void;
		onenter?: () => void;
	}

	let { baseUrl, model, error = null, hint = "An OpenAI-compatible endpoint, such as https://api.deepseek.com/v1 or http://ollama:11434/v1.", disabled = false, onbaseurl, onmodel, onenter }: Props = $props();
</script>

<div class="flex flex-col gap-[10px]" data-agent-endpoint>
	<TextField type="url" name="agent-base-url" label="Base URL" autocomplete="off" size="sm" mono inset={false} placeholder="https://api.example.com/v1" value={baseUrl} {hint} {error} {disabled} oninput={onbaseurl} {onenter} />
	<TextField name="agent-model" label="Model" autocomplete="off" size="sm" mono inset={false} placeholder="deepseek-chat" value={model} hint="As the endpoint names it. The model must handle long, tool-using turns; small local models often stop half way." {disabled} oninput={onmodel} {onenter} />
</div>
