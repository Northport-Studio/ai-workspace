import {
	apiMethods,
	type ApiMethod,
	type MethodParams,
	type MethodResult,
	runnerEvents,
	type RunnerEvent,
	runnerMethods,
	type RunnerMethod,
	runnerStreams,
	type RunnerStream,
} from "@yard/shared/protocol";
import type { z } from "zod";

/** Error with a stable code that travels back over the link. */
export class RpcError extends Error {
	constructor(
		public readonly code: string,
		message?: string,
		/** What the API keeps and shows next to the message (a failed git command's `GitFailureDetail`); redacted already. */
		public detail?: Record<string, unknown>,
	) {
		super(message ?? code);
		this.name = "RpcError";
	}
}

export type MethodHandler<M extends RunnerMethod> = (
	params: z.output<(typeof runnerMethods)[M]["params"]>,
) => Promise<z.input<(typeof runnerMethods)[M]["result"]>> | z.input<(typeof runnerMethods)[M]["result"]>;

/** One open stream, from the runner's side. */
export interface StreamContext {
	sid: string;
	write(chunk: unknown): void;
	end(code?: number, error?: string): void;
	/** Chunks sent by the API. */
	onData(listener: (chunk: unknown) => void): void;
	/** The API closed the stream (`dropped` false), or the link under it went away (`dropped` true). */
	onEnd(listener: (info: { dropped: boolean }) => void): void;
	/** Bytes queued on the link and not yet sent; bulk streams wait while it is high. Absent outside the link (0). */
	buffered?(): number;
}

export type StreamHandler<S extends RunnerStream> = (params: z.output<(typeof runnerStreams)[S]>, stream: StreamContext) => Promise<void> | void;

/** What handlers use to talk back to the API. Implemented by the link. */
export interface ApiChannel {
	call<M extends ApiMethod>(method: M, params: MethodParams<typeof apiMethods, M>): Promise<MethodResult<typeof apiMethods, M>>;
	emit<E extends RunnerEvent>(name: E, payload: z.input<(typeof runnerEvents)[E]>): void;
}

/** Registry of everything this runner can do. The link dispatches into it. */
export class RpcRegistry {
	// biome-ignore lint/suspicious/noExplicitAny: handlers are stored type-erased and validated at dispatch
	private readonly methods = new Map<string, (params: any) => unknown>();
	// biome-ignore lint/suspicious/noExplicitAny: as above
	private readonly streams = new Map<string, (params: any, stream: StreamContext) => unknown>();
	/**
	 * Runs before every method and stream with its validated params; throws to refuse the call. It may wait (local
	 * control asks the machine's owner) and say how it let the call through (`approved`), for `observe`.
	 */
	guard: ((name: string, params: unknown) => void | Promise<string | void>) | null = null;
	/** Told how every call with valid params ended: the activity log (`control/activity.ts`). Never throws into the call. */
	observe: ((name: string, params: unknown, outcome: { note?: string; error?: unknown }) => void) | null = null;

	private seen(name: string, params: unknown, outcome: { note?: string; error?: unknown }): void {
		try {
			this.observe?.(name, params, outcome);
		} catch {
			// The log must not change what the call answers.
		}
	}

	method<M extends RunnerMethod>(name: M, handler: MethodHandler<M>): void {
		this.methods.set(name, handler);
	}

	stream<S extends RunnerStream>(name: S, handler: StreamHandler<S>): void {
		this.streams.set(name, handler);
	}

	isStream(name: string): boolean {
		return this.streams.has(name);
	}

	async dispatch(name: string, rawParams: unknown): Promise<unknown> {
		const def = (runnerMethods as Record<string, { params: z.ZodType; result: z.ZodType }>)[name];
		const handler = this.methods.get(name);
		if (!def || !handler) throw new RpcError("unknown_method", `unknown method ${name}`);
		const params = def.params.safeParse(rawParams);
		if (!params.success) throw new RpcError("invalid_params", params.error.issues[0]?.message ?? "invalid params");
		let note: string | void = undefined;
		try {
			note = await this.guard?.(name, params.data);
			const result = await handler(params.data);
			this.seen(name, params.data, { note: note ?? undefined });
			return result;
		} catch (error) {
			this.seen(name, params.data, { note: note ?? undefined, error });
			throw error;
		}
	}

	async openStream(name: string, rawParams: unknown, stream: StreamContext): Promise<void> {
		const schema = (runnerStreams as Record<string, z.ZodType>)[name];
		const handler = this.streams.get(name);
		if (!schema || !handler) throw new RpcError("unknown_method", `unknown stream ${name}`);
		const params = schema.safeParse(rawParams);
		if (!params.success) throw new RpcError("invalid_params", params.error.issues[0]?.message ?? "invalid params");
		let note: string | void = undefined;
		try {
			note = await this.guard?.(name, params.data);
			await handler(params.data, stream);
			this.seen(name, params.data, { note: note ?? undefined });
		} catch (error) {
			this.seen(name, params.data, { note: note ?? undefined, error });
			throw error;
		}
	}
}
