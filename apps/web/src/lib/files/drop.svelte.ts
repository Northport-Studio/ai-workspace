/**
 * Files dragged in from the computer (A11): the folder area is a drop target while files from outside the browser
 * are over the window (`armed`), lit while over it (`over`), refused (`reject`) where nothing can be uploaded. The
 * dropped files go to `onfiles`; drags of rows inside the page are not these (no `Files` in their types), so moving
 * rows keeps working. The page binds the handlers to the area and draws `DropTarget` with `state`.
 */
import type { DropState } from "@yard/shared/ui";

/** Whether a drag carries files from the computer. */
export const carriesFiles = (data: DataTransfer | null | undefined): boolean => !!data && [...data.types].includes("Files");

/** The files of a drop: folders dragged in are skipped (a browser hands them as empty files). */
export function droppedFiles(data: DataTransfer | null | undefined): File[] {
	if (!data) return [];
	const items = [...(data.items ?? [])];
	if (items.length) {
		return items
			.filter((item) => item.kind === "file" && !(item.webkitGetAsEntry?.()?.isDirectory ?? false))
			.map((item) => item.getAsFile())
			.filter((f): f is File => !!f);
	}
	return [...(data.files ?? [])];
}

export class FileDrop {
	/** Files from outside are being dragged over the window. */
	armed = $state(false);
	/** They are over the area. */
	over = $state(false);
	#depth = 0;
	#window = 0;

	constructor(
		private readonly onfiles: (files: File[]) => void,
		private readonly enabled: () => boolean = () => true,
	) {}

	get state(): DropState {
		if (!this.armed && !this.over) return "idle";
		if (!this.enabled()) return this.over ? "reject" : "idle";
		return this.over ? "over" : "armed";
	}

	/** The window's drag events: arm while files from outside are anywhere over the page. */
	readonly window = {
		dragenter: (e: DragEvent) => {
			if (!carriesFiles(e.dataTransfer)) return;
			this.#window += 1;
			this.armed = true;
		},
		dragleave: (e: DragEvent) => {
			if (!carriesFiles(e.dataTransfer)) return;
			this.#window = Math.max(0, this.#window - 1);
			if (!this.#window) this.armed = false;
		},
		drop: () => this.reset(),
		dragend: () => this.reset(),
	};

	/** The area's drag events. */
	readonly area = {
		dragenter: (e: DragEvent) => {
			if (!carriesFiles(e.dataTransfer)) return;
			e.preventDefault();
			this.#depth += 1;
			this.over = true;
		},
		dragover: (e: DragEvent) => {
			if (!carriesFiles(e.dataTransfer)) return;
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = this.enabled() ? "copy" : "none";
		},
		dragleave: (e: DragEvent) => {
			if (!carriesFiles(e.dataTransfer)) return;
			this.#depth = Math.max(0, this.#depth - 1);
			if (!this.#depth) this.over = false;
		},
		drop: (e: DragEvent) => {
			if (!carriesFiles(e.dataTransfer)) return;
			e.preventDefault();
			const files = droppedFiles(e.dataTransfer);
			const ok = this.enabled();
			this.reset();
			if (ok && files.length) this.onfiles(files);
		},
	};

	reset(): void {
		this.#depth = 0;
		this.#window = 0;
		this.armed = false;
		this.over = false;
	}
}
