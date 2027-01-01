/**
 * The state chip beside a project made from a feedback entry ("Working", "Ready for PR", "Merged"…). The old mod read
 * it from the workspace session's containers; here each project the shown entries made is read once
 * (`GET /v1/containers/{id}`) and kept. One that cannot be read shows no chip.
 */
import type { StatusTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { projectStatus } from "#lib/workspace/project-groups.ts";
import type { FeedbackEntry } from "./inbox.svelte.ts";

type Made = FeedbackEntry["made"][number];
type Container = Parameters<typeof projectStatus>[0];
export type MadeState = { label: string; tone: StatusTone };

export type MadeStatesDeps = { read: (id: string) => Promise<Container> };

const DEPS: MadeStatesDeps = { read: async (id) => await unwrap(api.GET("/v1/containers/{id}", { params: { path: { id } } })) };

export class MadeStates {
	#states = $state.raw<Record<string, MadeState | null>>({});
	readonly #asked = new Set<string>();

	constructor(readonly deps: MadeStatesDeps = DEPS) {}

	/** Reads the projects the entries made that are not read yet. */
	load(entries: readonly FeedbackEntry[] | null | undefined): void {
		for (const entry of entries ?? [])
			for (const m of entry.made) {
				if (m.kind !== "project" || m.removed || this.#asked.has(m.id)) continue;
				this.#asked.add(m.id);
				void this.deps
					.read(m.id)
					.then((container) => projectStatus(container))
					.catch(() => null)
					.then((state) => {
						this.#states = { ...this.#states, [m.id]: state ? { label: state.label, tone: state.tone } : null };
					});
			}
	}

	/** The chip for one made thing: a project that is still there and could be read. */
	of = (m: Made): MadeState | null => (m.kind === "project" && !m.removed ? (this.#states[m.id] ?? null) : null);
}
