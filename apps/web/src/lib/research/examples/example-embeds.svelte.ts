/**
 * Research examples shown inside a conversation (`ExampleEmbed`): each is read once, by id, when its card is opened,
 * with its model files turned into blob URLs the three.js loaders fetch, as the example's own page does. The
 * conversation's page owns one (`ItemDetailState`) and hands it down; `dispose` lets the blob URLs go.
 */
import { errorText } from "#lib/format/nav.ts";
import { exampleFileBytes, researchApi } from "#lib/research/research-api.ts";
import { exampleFromDetail, fileRole, type ExampleFile, type ExampleView } from "./manifest.ts";

export type ExampleEmbedState = { status: "loading" } | { status: "ready"; example: ExampleView } | { status: "error"; error: string };

/** The type a file's blob is given, so the browser draws it: an SVG only ever as an image. */
const MIME: Record<string, string> = {
	png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml",
	mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", pdf: "application/pdf",
	glb: "model/gltf-binary",
};

/** What a conversation is handed: `ExampleEmbeds`, or a catalog story's stand-in. */
export interface ExampleEmbedSource {
	state(id: string): ExampleEmbedState | null;
	open(id: string): void;
	readText?: (file: ExampleFile) => Promise<string>;
	readUrl?: (file: ExampleFile) => Promise<string>;
}

export class ExampleEmbeds implements ExampleEmbedSource {
	#shown = $state<Record<string, ExampleEmbedState>>({});
	#blobs = new Map<string, string>();
	#gone = false;

	/** What the card for `id` shows: nothing before `open`. */
	state(id: string): ExampleEmbedState | null {
		return this.#shown[id] ?? null;
	}

	/** Read the example (once; again after it failed). */
	open(id: string): void {
		const now = this.#shown[id];
		if (now && now.status !== "error") return;
		this.#shown[id] = { status: "loading" };
		void this.#load(id);
	}

	async #load(id: string): Promise<void> {
		try {
			const view = exampleFromDetail(await researchApi.example(id));
			if (this.#gone) return;
			if (!view.ok) {
				this.#shown[id] = { status: "error", error: view.error };
				return;
			}
			const example = await this.#withModelUrls(view.example);
			if (!this.#gone) this.#shown[id] = { status: "ready", example };
		} catch (err) {
			if (!this.#gone) this.#shown[id] = { status: "error", error: errorText(err) };
		}
	}

	async #blob(file: ExampleFile): Promise<string> {
		if (!file.url) throw new Error(`${file.path} has no address`);
		const known = this.#blobs.get(file.url);
		if (known) return known;
		const ext = file.path.split(".").pop()?.toLowerCase() ?? "";
		const url = URL.createObjectURL(new Blob([(await exampleFileBytes(file.url)) as BlobPart], { type: MIME[ext] ?? "text/plain" }));
		this.#blobs.set(file.url, url);
		return url;
	}

	async #withModelUrls(view: ExampleView): Promise<ExampleView> {
		const files = await Promise.all(
			view.files.map(async (f) => {
				const role = fileRole(f.path);
				if (!f.url || (role !== "gltf" && role !== "obj" && role !== "model")) return f;
				const url = await this.#blob(f).catch(() => undefined);
				return { ...f, url };
			}),
		);
		return { ...view, files };
	}

	/** A text file of an open example. */
	readText = async (file: ExampleFile): Promise<string> => {
		if (!file.url) throw new Error(`${file.path} has no address`);
		if (file.url.startsWith("blob:")) return (await fetch(file.url)).text();
		return new TextDecoder().decode(await exampleFileBytes(file.url));
	};

	/** A URL the browser loads a picture, media file or PDF of an open example from. */
	readUrl = (file: ExampleFile): Promise<string> => (file.url?.startsWith("blob:") ? Promise.resolve(file.url) : this.#blob(file));

	dispose(): void {
		this.#gone = true;
		for (const url of this.#blobs.values()) URL.revokeObjectURL(url);
		this.#blobs.clear();
	}
}
