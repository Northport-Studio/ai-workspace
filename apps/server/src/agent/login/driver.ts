import type { AgentLoginEvent } from "@yard/shared/contract";
import type { BoxDriver, BoxSpec } from "../../box/driver.ts";
import type { LoginTerminal, LoginTerminalIo } from "./terminal.ts";

/** What a provider's login driver gets to work with. */
export interface LoginContext {
	/** The attempt's id. */
	id: string;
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
	/**
	 * Shows the CLI's terminal to the person (`login-<id>` among the runner's terminals). The driver feeds it the raw
	 * output; the first key they type calls `io.onManual`: from then on the driver stops answering for them.
	 */
	terminal(io: LoginTerminalIo): LoginTerminal;
}

export interface LoginDriver {
	/** The user pasted the code the provider showed them. */
	submitCode(code: string): void;
	kill(): void;
}

export const ANSI_RE = /\x1b(?:\[[0-9;?]*[a-zA-Z]|\][^\x07]*\x07)/g;
export const stripAnsi = (text: string) => text.replace(ANSI_RE, "").replace(/\r/g, "");

/** Reads a stream as text chunks until it ends; `onBytes` gets the same chunks as they came (for the terminal). */
export async function pump(stream: ReadableStream<Uint8Array>, onText: (text: string) => void, onBytes?: (bytes: Uint8Array) => void): Promise<void> {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return;
		onBytes?.(value);
		onText(decoder.decode(value, { stream: true }));
	}
}
