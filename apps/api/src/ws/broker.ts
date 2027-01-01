import type { ServerEventName, ServerMessage } from "@yard/shared/protocol";

/** Anything that can receive a text frame. A WebSocket in production, a stub in tests. */
export interface Subscriber {
	send(text: string): void;
}

/** Channel → subscribers, in memory. Authorisation happens before `subscribe` is called. */
export class Broker {
	private readonly channels = new Map<string, Set<Subscriber>>();
	/** Several API processes: every event is also sent to the others (set by the cluster). */
	relay: ((channel: string, name: ServerEventName, payload: unknown) => void) | null = null;

	private readonly taps = new Set<(channel: string, name: ServerEventName, payload: unknown) => void>();

	/** Sees every event this process publishes, on any channel (server-side followers such as `MetaMirror`). Returns the untap. */
	tap(fn: (channel: string, name: ServerEventName, payload: unknown) => void): () => void {
		this.taps.add(fn);
		return () => this.taps.delete(fn);
	}

	subscribe(channel: string, subscriber: Subscriber): void {
		let set = this.channels.get(channel);
		if (!set) this.channels.set(channel, (set = new Set()));
		set.add(subscriber);
	}

	unsubscribe(channel: string, subscriber: Subscriber): void {
		const set = this.channels.get(channel);
		if (!set) return;
		set.delete(subscriber);
		if (set.size === 0) this.channels.delete(channel);
	}

	unsubscribeAll(subscriber: Subscriber, channels: Iterable<string>): void {
		for (const channel of channels) this.unsubscribe(channel, subscriber);
	}

	/** Sends an event to everyone on a channel, optionally skipping one subscriber, here and on the other API processes. */
	publish(channel: string, name: ServerEventName, payload: unknown, except?: Subscriber): void {
		this.relay?.(channel, name, payload);
		for (const tap of this.taps) {
			try {
				tap(channel, name, payload);
			} catch {
				// A tap never breaks a publish.
			}
		}
		this.deliver(channel, name, payload, except);
	}

	/** Sends an event to this process's subscribers only (one that came from another process). */
	deliver(channel: string, name: ServerEventName, payload: unknown, except?: Subscriber): void {
		const set = this.channels.get(channel);
		if (!set) return;
		const text = JSON.stringify({ type: "event", channel, name, payload } satisfies ServerMessage);
		for (const subscriber of set) if (subscriber !== except) subscriber.send(text);
	}

	count(channel: string): number {
		return this.channels.get(channel)?.size ?? 0;
	}
}
