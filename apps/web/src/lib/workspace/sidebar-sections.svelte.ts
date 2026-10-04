/**
 * The sections of the left sidebar (Projects, Closed, Files): which share of
 * the height each open one takes. Their headers are always on screen; an open
 * section scrolls its own rows. Remembered on this browser.
 */
const KEY = "yard:sidebar-sections";

export type SectionId = "projects" | "closed" | "files";
const SECTIONS: readonly SectionId[] = ["projects", "closed", "files"];

/** An open section never gets shorter than its header and a couple of rows. */
export const SECTION_MIN = 84;

interface Stored {
	projectsOpen: boolean;
	sizes: Record<SectionId, number>;
}

function read(): Partial<Stored> | null {
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as Partial<Stored>) : null;
	} catch {
		return null;
	}
}

export class SidebarSections {
	projectsOpen = $state(true);
	/** Shares of the height left to the open sections: the pixels each had when last dragged. */
	sizes = $state<Record<SectionId, number>>({ projects: 300, closed: 160, files: 300 });

	/** The two sections a drag moves the line between, and their heights when it started. */
	#drag: { above: SectionId; below: SectionId; aboveSize: number; belowSize: number } | null = null;

	constructor() {
		if (typeof localStorage === "undefined") return;
		const stored = read();
		if (!stored) return;
		if (typeof stored.projectsOpen === "boolean") this.projectsOpen = stored.projectsOpen;
		for (const id of SECTIONS) {
			const size = stored.sizes?.[id];
			if (typeof size === "number" && Number.isFinite(size) && size > 0) this.sizes[id] = size;
		}
	}

	#save(): void {
		try {
			localStorage.setItem(KEY, JSON.stringify({ projectsOpen: this.projectsOpen, sizes: this.sizes } satisfies Stored));
		} catch {
			// Not remembered, then.
		}
	}

	toggleProjects(): void {
		this.projectsOpen = !this.projectsOpen;
		this.#save();
	}

	/**
	 * A drag of the line between two open sections starts. `heights` are the
	 * open sections as they are on screen, so the ones not dragged keep theirs.
	 */
	startResize(above: SectionId, below: SectionId, heights: Partial<Record<SectionId, number>>): void {
		for (const id of SECTIONS) {
			const height = heights[id];
			if (typeof height === "number" && height > 0) this.sizes[id] = height;
		}
		this.#drag = { above, below, aboveSize: this.sizes[above], belowSize: this.sizes[below] };
	}

	/** `delta` is the distance dragged since `startResize`: down is positive. */
	resize(delta: number): void {
		const drag = this.#drag;
		if (!drag) return;
		const moved = Math.round(Math.min(Math.max(delta, Math.min(0, SECTION_MIN - drag.aboveSize)), Math.max(0, drag.belowSize - SECTION_MIN)));
		this.sizes[drag.above] = drag.aboveSize + moved;
		this.sizes[drag.below] = drag.belowSize - moved;
	}

	endResize(): void {
		this.#drag = null;
		this.#save();
	}
}

export const sidebarSections = new SidebarSections();
