import { topic, type HubEvent, type TopicKind, type TopicPayloads } from "@yard/shared/realtime";
import { hub } from "./hub.ts";

/** One topic event, typed by its name. */
export type TopicEvent<N extends keyof TopicPayloads = keyof TopicPayloads> = { channel: string; name: N; payload: TopicPayloads[N] };

export interface TopicHooks {
	/** On every (re)subscription: read what the events would have patched, since some may have been missed. */
	onReady?: () => void;
	onError?: (code: string) => void;
}

/**
 * Receives the events of one topic of the new model (plan F55): `project:<id>` (items, queue), `org:<id>` (shared
 * views, org channels) or `user:<id>` (inbox, pins). With `names`, only those events reach `handler`. Starts the hub
 * if it was not running. Returns the unsubscribe function.
 */
export function subscribeTopic<N extends keyof TopicPayloads>(kind: TopicKind, id: string, names: readonly N[] | null, handler: (event: TopicEvent<N>) => void, hooks: TopicHooks = {}): () => void {
	hub.start();
	const only = names ? new Set<string>(names) : null;
	return hub.subscribe(
		topic(kind, id),
		(event: HubEvent) => {
			if (!only || only.has(event.name)) handler(event as unknown as TopicEvent<N>);
		},
		hooks,
	);
}

export const subscribeProject = <N extends keyof TopicPayloads>(projectId: string, names: readonly N[] | null, handler: (event: TopicEvent<N>) => void, hooks?: TopicHooks) => subscribeTopic("project", projectId, names, handler, hooks);

export const subscribeOrg = <N extends keyof TopicPayloads>(orgId: string, names: readonly N[] | null, handler: (event: TopicEvent<N>) => void, hooks?: TopicHooks) => subscribeTopic("org", orgId, names, handler, hooks);
