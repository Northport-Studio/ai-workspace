<script lang="ts">
	/* Add → Generate: a prompt for a connected service (Luma, …), image or video, with the selected images as references. */
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Select, Tag, TextArea } from "@yard/shared/ui";
	import type { GenerateState } from "./generate.svelte.ts";

	interface Props {
		generate: GenerateState;
	}

	let { generate }: Props = $props();

	const current = $derived(generate.current);
	const kinds = $derived([...(current?.image ? [{ value: "image", label: "Image" }] : []), ...(current?.video ? [{ value: "video", label: "Video" }] : [])]);
</script>

<Modal width={480} label="Generate" onclose={() => generate.close()}>
	<DialogHeader title="Generate" description="A connected service makes it; it appears on the canvas when it is ready, with the prompt on it." />
	<DialogBody>
		<div class="flex flex-col gap-[14px]" data-generate-form>
			{#if generate.generators.length > 1}
				<Select label="Service" value={generate.provider} options={generate.generators.map((g) => ({ value: g.id, label: g.name }))} onchange={(value) => (generate.provider = value)} full />
			{/if}
			<div class="flex flex-wrap items-center gap-[10px]">
				{#if kinds.length > 1}<Segmented label="What to make" items={kinds} value={generate.kind} onchange={(value) => generate.setKind(value as "image" | "video")} />{/if}
				<Select label="Aspect ratio" hideLabel size="sm" value={generate.aspectRatio} options={generate.ratios.map((r) => ({ value: r, label: r }))} onchange={(value) => (generate.aspectRatio = value)} />
			</div>
			<TextArea label="Prompt" rows={4} value={generate.prompt} placeholder={generate.kind === "video" ? "A slow dolly shot around a red chair in a sunlit studio" : "A red chair in a sunlit studio, product photo"} oninput={(value) => (generate.prompt = value)} onkeydown={(event) => (event.metaKey || event.ctrlKey) && event.key === "Enter" && void generate.submit()} />
			{#if generate.references.length}
				<div class="flex flex-col gap-[6px]">
					<span class="text-small text-fg-muted">{generate.kind === "video" ? "Start frame" : "References"}</span>
					<div class="flex flex-wrap gap-[6px]" data-generate-refs>
						{#each generate.kind === "video" ? generate.references.slice(0, 1) : generate.references as ref (ref.id)}
							<button type="button" class="rounded-control focus-visible:outline-2 focus-visible:outline-accent" title="Leave {ref.name} out" onclick={() => generate.removeRef(ref.id)}><Tag>{ref.name} ×</Tag></button>
						{/each}
					</div>
				</div>
			{:else}
				<span class="text-small text-fg-muted">Select images on the canvas before opening this to use them as {generate.kind === "video" ? "the start frame" : "references"}.</span>
			{/if}
			{#if generate.error}<Banner tone="red">{generate.error}</Banner>{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={() => generate.close()}>Cancel</Button>
		<Button variant="primary" size="sm" loading={generate.busy} disabled={!generate.prompt.trim()} onclick={() => void generate.submit()}>Generate {generate.kind}</Button>
	</DialogFooter>
</Modal>
