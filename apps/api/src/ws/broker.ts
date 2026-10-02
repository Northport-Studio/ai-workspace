import type { ServerEventName, ServerMessage } from "@horus/shared/protocol";

/** Anything that can receive a text frame. A WebSocket in production, a stub in tests. */
export interface Subscriber {
	send(text: string): void;
}

/** Channel → subscribers, in memory. Authorisation happens before `subscribe` is called. */
export class Broker {
	private readonly channels = new Map<string, Set<Subscriber>>();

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

	/** Sends an event to everyone on a channel, optionally skipping one subscriber. */
	publish(channel: string, name: ServerEventName, payload: unknown, except?: Subscriber): void {
		const set = this.channels.get(channel);
		if (!set) return;
		const text = JSON.stringify({ type: "event", channel, name, payload } satisfies ServerMessage);
		for (const subscriber of set) if (subscriber !== except) subscriber.send(text);
	}

	count(channel: string): number {
		return this.channels.get(channel)?.size ?? 0;
	}
}
