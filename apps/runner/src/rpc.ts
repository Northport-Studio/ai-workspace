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
import { allowed, type CallOrigin, onlyReferences } from "./direct/policy.ts";

/** Error with a stable code that travels back over the link. */
export class RpcError extends Error {
	constructor(
		public readonly code: string,
		message?: string,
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
	/** Private content mode (`direct/policy.ts`): content calls are refused on the link. Set from the runner's own config. */
	privateMode = false;
	/** Runs before every method and stream with its validated params; throws to refuse the call. */
	guard: ((name: string, params: unknown) => void) | null = null;
	/** Runs after `guard` and may fill in the params (a private runner's own GitHub tokens, `GitAuth.user`). */
	prepare: ((name: string, params: unknown) => Promise<void>) | null = null;

	method<M extends RunnerMethod>(name: M, handler: MethodHandler<M>): void {
		this.methods.set(name, handler);
	}

	stream<S extends RunnerStream>(name: S, handler: StreamHandler<S>): void {
		this.streams.set(name, handler);
	}

	isStream(name: string): boolean {
		return this.streams.has(name);
	}

	/** Names of every registered method and stream. */
	names(): string[] {
		return [...this.methods.keys(), ...this.streams.keys()];
	}

	private refusePrivate(name: string, origin: CallOrigin, params?: unknown): void {
		if (!allowed(name, origin, this.privateMode, params)) throw new RpcError("private_runner", `${name} carries content and this runner is private: it is served only to browsers on the runner's own address`);
	}

	async dispatch(name: string, rawParams: unknown, origin: CallOrigin = "link"): Promise<unknown> {
		this.refusePrivate(name, origin);
		const def = (runnerMethods as Record<string, { params: z.ZodType; result: z.ZodType }>)[name];
		const handler = this.methods.get(name);
		if (!def || !handler) throw new RpcError("unknown_method", `unknown method ${name}`);
		const params = def.params.safeParse(rawParams);
		if (!params.success) throw new RpcError("invalid_params", params.error.issues[0]?.message ?? "invalid params");
		this.guard?.(name, params.data);
		await this.prepare?.(name, params.data);
		return handler(params.data);
	}

	async openStream(name: string, rawParams: unknown, stream: StreamContext, origin: CallOrigin = "link"): Promise<void> {
		// Refused before the params are read when nothing could make it allowed; else once they are checked.
		if (!(onlyReferences as Record<string, unknown>)[name]) this.refusePrivate(name, origin);
		const schema = (runnerStreams as Record<string, z.ZodType>)[name];
		const handler = this.streams.get(name);
		if (!schema || !handler) throw new RpcError("unknown_method", `unknown stream ${name}`);
		const params = schema.safeParse(rawParams);
		// Params that do not parse carry no references: a content stream is refused for being content first.
		if (!params.success) this.refusePrivate(name, origin);
		if (!params.success) throw new RpcError("invalid_params", params.error.issues[0]?.message ?? "invalid params");
		this.refusePrivate(name, origin, params.data);
		this.guard?.(name, params.data);
		await this.prepare?.(name, params.data);
		await handler(params.data, stream);
	}
}
