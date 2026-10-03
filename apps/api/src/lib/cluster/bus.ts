/**
 * A message bus between API processes. `MemoryBus` connects processes inside
 * one Bun process (tests run several API stacks side by side); `PgBus` uses
 * Postgres LISTEN/NOTIFY on a dedicated connection, so no other service is
 * needed. Messages are JSON; a handler sees every message on its topic,
 * including the ones its own process sent (it filters by sender).
 */
import { randomToken } from "@yard/shared";
import { eq, lt } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { busPayload } from "../../db/schema/index.ts";

export interface BusMessage {
	topic: string;
	from: string;
	body: unknown;
}

export interface ClusterBus {
	publish(message: BusMessage): Promise<void>;
	subscribe(handler: (message: BusMessage) => void): () => void;
	close(): Promise<void>;
}

const groups = new Map<string, Set<(message: BusMessage) => void>>();

export class MemoryBus implements ClusterBus {
	private readonly handlers: Set<(message: BusMessage) => void>;
	private readonly own = new Set<(message: BusMessage) => void>();

	constructor(group: string) {
		let set = groups.get(group);
		if (!set) groups.set(group, (set = new Set()));
		this.handlers = set;
	}

	async publish(message: BusMessage): Promise<void> {
		// Copied, as a real bus would: no handler shares objects with the sender.
		const copy = JSON.parse(JSON.stringify(message)) as BusMessage;
		for (const handler of [...this.handlers]) queueMicrotask(() => handler(copy));
	}

	subscribe(handler: (message: BusMessage) => void): () => void {
		this.handlers.add(handler);
		this.own.add(handler);
		return () => {
			this.handlers.delete(handler);
			this.own.delete(handler);
		};
	}

	async close(): Promise<void> {
		for (const handler of this.own) this.handlers.delete(handler);
		this.own.clear();
	}
}

const CHANNEL = "yard_bus";
/** NOTIFY payloads are limited to 8000 bytes; bigger messages go through a table. */
const INLINE_MAX = 7000;

export class PgBus implements ClusterBus {
	private readonly handlers = new Set<(message: BusMessage) => void>();
	private sql: import("postgres").Sql | null = null;
	private sweeper: ReturnType<typeof setInterval> | null = null;

	constructor(
		private readonly url: string,
		private readonly db: Db,
	) {}

	async start(): Promise<void> {
		const { default: postgres } = await import("postgres");
		this.sql = postgres(this.url, { max: 1, onnotice: () => {} });
		await this.sql.listen(CHANNEL, (raw) => void this.receive(raw));
		this.sweeper = setInterval(() => void this.db.delete(busPayload).where(lt(busPayload.createdAt, new Date(Date.now() - 10 * 60_000))).catch(() => {}), 60_000);
		this.sweeper.unref?.();
	}

	private async receive(raw: string): Promise<void> {
		try {
			let message = JSON.parse(raw) as BusMessage | { ref: string };
			if ("ref" in message) {
				const [row] = await this.db.select().from(busPayload).where(eq(busPayload.id, message.ref));
				if (!row) return;
				message = row.body as BusMessage;
			}
			for (const handler of this.handlers) handler(message as BusMessage);
		} catch (err) {
			console.error(JSON.stringify({ tag: "bus_message_failed", error: String(err) }));
		}
	}

	async publish(message: BusMessage): Promise<void> {
		if (!this.sql) throw new Error("the bus is not started");
		const text = JSON.stringify(message);
		if (text.length <= INLINE_MAX) return void (await this.sql.notify(CHANNEL, text));
		const ref = randomToken(16);
		await this.db.insert(busPayload).values({ id: ref, body: message });
		await this.sql.notify(CHANNEL, JSON.stringify({ ref }));
	}

	subscribe(handler: (message: BusMessage) => void): () => void {
		this.handlers.add(handler);
		return () => this.handlers.delete(handler);
	}

	async close(): Promise<void> {
		if (this.sweeper) clearInterval(this.sweeper);
		await this.sql?.end({ timeout: 5 });
		this.sql = null;
	}
}
