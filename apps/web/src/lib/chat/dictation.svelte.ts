/**
 * Dictation with the browser's own speech recognition (Web Speech API): no
 * server and no key. Chrome and Safari have it; elsewhere `supported` is
 * false and the mic button is not shown. Ported from Eye of Horus's
 * `speech.ts`. Each finished phrase goes to the callback given to `toggle`.
 */
import { toasts } from "#lib/state/toasts.svelte.ts";

interface RecognitionResult {
	0: { transcript: string };
	isFinal: boolean;
}
interface Recognition {
	continuous: boolean;
	interimResults: boolean;
	lang: string;
	onresult: ((event: { resultIndex: number; results: { length: number; [i: number]: RecognitionResult } }) => void) | null;
	onend: (() => void) | null;
	onerror: ((event: { error?: string }) => void) | null;
	start(): void;
	stop(): void;
}

function recognitionClass(): (new () => Recognition) | null {
	if (typeof window === "undefined") return null;
	const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
	return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Joins a dictated phrase to what is already written. */
export const appendDictated = (text: string, phrase: string): string => (text && !/\s$/.test(text) ? `${text} ${phrase}` : `${text}${phrase}`);

export class Dictation {
	readonly supported = recognitionClass() !== null;
	listening = $state(false);
	#recognition: Recognition | null = null;
	/** Stopped on purpose: the engine's own end after a pause starts it again otherwise. */
	#stopped = true;

	toggle(onphrase: (phrase: string) => void): void {
		if (this.listening) this.stop();
		else this.start(onphrase);
	}

	start(onphrase: (phrase: string) => void): void {
		const Ctor = recognitionClass();
		if (!Ctor || this.listening) return;
		const recognition = new Ctor();
		recognition.continuous = true;
		recognition.interimResults = false;
		recognition.lang = navigator.language || "en-US";
		recognition.onresult = (event) => {
			for (let i = event.resultIndex; i < event.results.length; i++) {
				const result = event.results[i]!;
				const phrase = result.isFinal ? result[0].transcript.trim() : "";
				if (phrase) onphrase(phrase);
			}
		};
		recognition.onerror = (event) => {
			if (event.error !== "not-allowed" && event.error !== "service-not-allowed") return;
			toasts.show("Microphone access was refused. Allow it in the browser to dictate.", "error");
			this.stop();
		};
		recognition.onend = () => {
			if (this.#stopped || this.#recognition !== recognition) return;
			try {
				recognition.start();
			} catch {
				this.listening = false;
			}
		};
		this.#recognition = recognition;
		this.#stopped = false;
		try {
			recognition.start();
			this.listening = true;
		} catch {
			this.listening = false;
		}
	}

	stop(): void {
		this.#stopped = true;
		this.listening = false;
		try {
			this.#recognition?.stop();
		} catch {
			// Already stopped.
		}
		this.#recognition = null;
	}
}
