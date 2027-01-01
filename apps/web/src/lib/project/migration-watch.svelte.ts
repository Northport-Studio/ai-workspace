/**
 * The system behind `MigrationNotice`: a project's folder move to the new layout (plan D, DM24), from the project's
 * `migrationState` as loaded and then live from `project.migration` events. The project shell makes one per project.
 */
import { subscribeProject } from "#lib/realtime/topics.ts";
import { migrationNotice, type MigrationEvent, type MigrationNoticeText } from "./migration-notice.ts";

export type MigrationSubscribe = (projectId: string, onevent: (event: MigrationEvent) => void) => () => void;

const live: MigrationSubscribe = (projectId, onevent) => subscribeProject(projectId, ["project.migration"], (e) => onevent({ state: e.payload.state, step: e.payload.step, error: e.payload.error ?? null }));

export class MigrationWatch {
	/** The last event; null until one arrives (the loaded state stands until then). */
	event = $state<MigrationEvent | null>(null);

	constructor(
		readonly projectId: string,
		/** The project's `migrationState` as loaded (read again when the project list reloads). */
		private readonly loaded: () => MigrationEvent["state"],
		private readonly subscribe: MigrationSubscribe = live,
	) {}

	get current(): MigrationEvent {
		const loaded = this.loaded();
		return this.event ?? { state: loaded, step: loaded === "failed" ? "rollback" : "move", error: null };
	}

	get text(): MigrationNoticeText {
		return migrationNotice(this.current);
	}

	/** Follows the project's migration events; answers the unsubscribe. */
	start = (): (() => void) =>
		this.subscribe(this.projectId, (event) => {
			this.event = event;
		});
}
