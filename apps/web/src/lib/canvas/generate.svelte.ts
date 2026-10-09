/**
 * Generate on the canvas: the form behind Add → Generate (a connected service, image or video, a prompt, an aspect
 * ratio, and the selected images as references), and Regenerate and Make video on what a service made. The job runs
 * in the API; its placeholder and then its result arrive on the canvas through the document.
 */
import type { Block, BlockOf } from "@yard/shared/canvas";
import type { CanvasState } from "./canvas.svelte.ts";
import type { CanvasGenerator } from "./host.ts";

export type GenerateKind = "image" | "video";

export const IMAGE_RATIOS = ["1:1", "16:9", "9:16", "3:2", "2:3"];
export const VIDEO_RATIOS = ["16:9", "9:16", "1:1", "4:3", "21:9"];

/** An image block that can be sent as a reference: its file is one of the workspace's uploads. */
export const referenceable = (block: Block): block is BlockOf<"image"> => block.type === "image" && !block.uploading && block.file.startsWith("uploads/");

export class GenerateState {
	open = $state(false);
	provider = $state("");
	kind = $state<GenerateKind>("image");
	prompt = $state("");
	aspectRatio = $state("1:1");
	/** Image blocks sent as references (images) or as the start frame (video, the first one). */
	refs = $state.raw<string[]>([]);
	busy = $state(false);
	error = $state<string | null>(null);

	constructor(private readonly canvas: CanvasState) {}

	get generators(): readonly CanvasGenerator[] {
		return this.canvas.host.generate ? (this.canvas.host.generators ?? []) : [];
	}

	/** Whether Generate is offered at all: a service that makes images or video is connected, and the canvas can be changed. */
	get available(): boolean {
		return !this.canvas.readOnly && this.generators.length > 0;
	}

	get current(): CanvasGenerator | undefined {
		return this.generators.find((g) => g.id === this.provider) ?? this.generators[0];
	}

	get ratios(): string[] {
		return this.kind === "video" ? VIDEO_RATIOS : IMAGE_RATIOS;
	}

	/** The reference blocks, by name, for the form. */
	get references(): { id: string; name: string }[] {
		return this.refs.flatMap((id) => {
			const block = this.canvas.byId.get(id);
			return block && referenceable(block) ? [{ id, name: block.file.split("/").pop()! }] : [];
		});
	}

	/** Opens the form, with the selected images as references. */
	show(): void {
		const first = this.current;
		this.provider = first?.id ?? "";
		this.kind = first && !first.image && first.video ? "video" : "image";
		this.aspectRatio = this.ratios[0]!;
		this.refs = this.canvas.selectedBlocks.filter(referenceable).map((b) => b.id).slice(0, 9);
		this.error = null;
		this.open = true;
	}

	close(): void {
		this.open = false;
		this.busy = false;
	}

	setKind(kind: GenerateKind): void {
		this.kind = kind;
		if (!this.ratios.includes(this.aspectRatio)) this.aspectRatio = this.ratios[0]!;
	}

	removeRef(id: string): void {
		this.refs = this.refs.filter((ref) => ref !== id);
	}

	async submit(): Promise<boolean> {
		const generator = this.current;
		const prompt = this.prompt.trim();
		if (!generator || !prompt || this.busy) return false;
		const files = this.references.map((ref) => (this.canvas.byId.get(ref.id) as BlockOf<"image">).file);
		this.busy = true;
		this.error = null;
		try {
			await this.canvas.host.generate!(generator.id, {
				type: this.kind,
				prompt,
				aspectRatio: this.aspectRatio,
				...(this.kind === "video" ? { startFrame: files[0] } : files.length ? { refs: files } : {}),
				near: this.references[0]?.id,
			});
			this.prompt = "";
			this.close();
			this.canvas.host.toast(`Generating with ${generator.name}: it appears on the canvas when it is ready.`);
			return true;
		} catch (err) {
			this.error = (err as Error)?.message || "It could not be started.";
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Regenerate: the block's job again, next to it. */
	async regenerate(block: Block): Promise<void> {
		if ((block.type !== "image" && block.type !== "file") || !block.source || !this.canvas.host.regenerate) return;
		try {
			await this.canvas.host.regenerate(block.source.jobId, block.id);
		} catch (err) {
			this.canvas.host.toast((err as Error)?.message || "It could not be started again.", "error");
		}
	}

	/** Make video: the image as the start frame of a video with the same prompt, by the first service that makes video. */
	async makeVideo(block: Block): Promise<void> {
		const video = this.generators.find((g) => g.video);
		if (!video || !referenceable(block)) return;
		try {
			await this.canvas.host.generate!(video.id, { type: "video", prompt: block.source?.prompt || block.title, startFrame: block.file, near: block.id });
			this.canvas.host.toast(`Making a video with ${video.name}: it appears beside the image when it is ready.`);
		} catch (err) {
			this.canvas.host.toast((err as Error)?.message || "It could not be started.", "error");
		}
	}
}
