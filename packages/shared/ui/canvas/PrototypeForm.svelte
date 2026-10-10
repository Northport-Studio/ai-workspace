<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		/** What to mock, in plain words. */
		what: string;
		/** The page it starts from: an address of a running app, or a path in a repository. Optional. */
		from: string;
		/** Every screen is also rendered at phone size. */
		phone: boolean;
		/** The blocks it is made from (a selection), by title. They are connected to the new block. */
		blocks?: string[];
		busy?: boolean;
		error?: string | null;
		onwhat: (value: string) => void;
		onfrom: (value: string) => void;
		onphone: (value: boolean) => void;
		onsubmit: () => void;
	}

	let { what, from, phone, blocks = [], busy = false, error = null, onwhat, onfrom, onphone, onsubmit }: Props = $props();

	const ready = $derived(what.trim().length >= 3);

	function keydown(event: KeyboardEvent) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready && !busy) {
			event.preventDefault();
			onsubmit();
		}
	}
</script>

<!-- The small form a prototype starts from: what to mock, the page it starts from, and whether a phone size is wanted. -->
<form
	class="flex min-w-0 flex-col gap-4"
	data-prototype-form
	onsubmit={(event) => {
		event.preventDefault();
		if (ready && !busy) onsubmit();
	}}
>
	<h2 class="m-0 text-body font-semibold text-fg">New prototype</h2>

	<div data-prototype-form-what>
		<TextArea label="What to mock" value={what} rows={3} placeholder="Selecting several assets and deleting them at once" oninput={onwhat} onkeydown={keydown} />
	</div>

	<div data-prototype-form-from>
		<TextField label="The page it starts from (optional)" value={from} mono placeholder="app.example.com/assets or repos/web/src/routes/assets" hint="An address of a running app, or a path in a repository." oninput={onfrom} />
	</div>

	<div class="flex min-w-0 items-center gap-2" data-prototype-form-phone>
		<Checkbox checked={phone} label="Also at phone size" onchange={onphone} />
		<button type="button" class="min-h-6 border-none bg-transparent p-0 text-left text-small text-fg" tabindex="-1" onclick={() => onphone(!phone)}>Also at phone size</button>
	</div>

	{#if blocks.length}
		<p class="m-0 min-w-0 break-words text-small text-fg-muted" data-prototype-form-blocks>Made from {blocks.length === 1 ? "the selected block" : `the ${blocks.length} selected blocks`}: {blocks.join(", ")}.</p>
	{/if}

	{#if error}<p class="m-0 break-words text-small text-danger-text" role="alert">{error}</p>{/if}

	<div class="flex min-w-0 items-center gap-3">
		<span class="min-w-0 flex-1 text-small text-fg-muted">The agent mocks it on your own pages. You review the screens.</span>
		<Button variant="primary" type="submit" loading={busy} disabled={!ready}>Make the prototype</Button>
	</div>
</form>
