import type { AgentLoginEvent } from "@horus/shared/contract";
import type { BoxDriver, BoxSpec } from "../../box/driver.ts";

/** What a provider's login driver gets to work with. */
export interface LoginContext {
	driver: BoxDriver;
	spec: BoxSpec;
	/** The (empty) credential directory, as the box sees it and as the host sees it. */
	credsBoxDir: string;
	credsHostDir: string;
	emit(event: AgentLoginEvent): void;
	/** Call exactly once: the CLI is signed in (credentials are in the directory), or it failed. */
	finish(result: { ok: true } | { ok: false; message: string }): void;
	/** Multiplies every wait; tests use a small value. */
	timeScale: number;
}

export interface LoginDriver {
	/** The user pasted the code the provider showed them. */
	submitCode(code: string): void;
	kill(): void;
}

export const ANSI_RE = /\x1b(?:\[[0-9;?]*[a-zA-Z]|\][^\x07]*\x07)/g;
export const stripAnsi = (text: string) => text.replace(ANSI_RE, "").replace(/\r/g, "");

/** Reads a stream as text chunks until it ends. */
export async function pump(stream: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<void> {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return;
		onText(decoder.decode(value, { stream: true }));
	}
}
