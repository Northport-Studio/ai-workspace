/**
 * The work behind Items › Projects table and Items › Ready to ship (W22): the projects (containers) of the scope's
 * projects, kept current from each project's channel, grouped by `projects-table.ts`; and queuing Done ones to
 * merge. The API calls are `views-api.ts`; the merge queue itself is `#lib/runs/merge-queue.svelte.ts`.
 */
import type { ItemsTableGroup } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { projectsTable, readyToShip, type MergeQueueItem, type WorkContainer } from "./projects-table.ts";

export interface WorkProject {
	id: string;
	key: string;
	name: string;
}

export interface ProjectsWorkApi {
	containers(project: string): Promise<WorkContainer[]>;
	/** Queues Done projects to merge, in this order; the reasons for the ones skipped. */
	enqueue(project: string, containerIds: string[]): Promise<{ skipped: { containerId: string; reason: string }[] }>;
	follow(project: string, onchange: () => void): () => void;
	toast?: (text: string, tone?: "default" | "error") => void;
}

export class ProjectsWork {
	byProject = $state.raw<Record<string, WorkContainer[]>>({});
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The container ids being queued. */
	queuing = $state<string[]>([]);
	#seq = 0;

	constructor(
		private readonly api: ProjectsWorkApi,
		private readonly scope: () => { projects: WorkProject[] },
	) {}

	get projects(): WorkProject[] {
		return this.scope().projects;
	}

	readonly all = $derived.by(() => Object.values(this.byProject).flat());
	readonly groups: ItemsTableGroup[] = $derived(projectsTable(this.all));

	/** Per project, the ones ready to ship that the queue does not hold yet. */
	ready(project: string, queue: readonly MergeQueueItem[]): WorkContainer[] {
		return readyToShip(this.byProject[project] ?? [], queue);
	}

	projectOf(containerId: string): string | null {
		for (const [project, rows] of Object.entries(this.byProject)) if (rows.some((c) => c.id === containerId)) return project;
		return null;
	}

	async load(): Promise<void> {
		const projects = this.projects;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const read = await Promise.all(projects.map(async (p) => [p.id, await this.api.containers(p.id)] as const));
			if (seq !== this.#seq) return;
			this.byProject = Object.fromEntries(read);
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	async refresh(project: string): Promise<void> {
		try {
			const rows = await this.api.containers(project);
			this.byProject = { ...this.byProject, [project]: rows };
		} catch {
			// What is shown stays; the next change reads it again.
		}
	}

	follow(onchange?: (project: string) => void): () => void {
		const timers = new Map<string, ReturnType<typeof setTimeout>>();
		const offs = this.projects.map((p) =>
			this.api.follow(p.id, () => {
				clearTimeout(timers.get(p.id));
				timers.set(
					p.id,
					setTimeout(() => {
						void this.refresh(p.id);
						onchange?.(p.id);
					}, 500),
				);
			}),
		);
		return () => {
			for (const off of offs) off();
			for (const t of timers.values()) clearTimeout(t);
		};
	}

	/** Queue to merge: the projects go to the end of their project's queue, in the order given. */
	async enqueue(project: string, containerIds: string[]): Promise<boolean> {
		if (!containerIds.length) return false;
		this.queuing = [...this.queuing, ...containerIds];
		try {
			const { skipped } = await this.api.enqueue(project, containerIds);
			if (skipped.length) this.api.toast?.(skipped.map((s) => s.reason).join(" "), "error");
			else this.api.toast?.(containerIds.length === 1 ? "Queued to merge" : `${containerIds.length} queued to merge`);
			await this.refresh(project);
			return skipped.length < containerIds.length;
		} catch (err) {
			this.api.toast?.(errorText(err), "error");
			return false;
		} finally {
			this.queuing = this.queuing.filter((id) => !containerIds.includes(id));
		}
	}
}
