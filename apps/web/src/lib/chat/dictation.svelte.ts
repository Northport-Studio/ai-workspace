/**
 * Dictation into a composer. With a Mistral key (the person's own, or their
 * organization's: Account / Settings → Integrations) the microphone is
 * recorded and the API turns the recording into text when it stops. Without
 * one, the browser's own speech recognition (Web Speech API) is used where
 * it exists, phrase by phrase. Ported from Eye of Horus's `speech.ts`.
 */
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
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

const canRecord = () => typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** Whether the API can transcribe for this person (and organization), asked at most once a minute. */
const STATUS_MS = 60_000;
const statuses = new Map<string, { at: number; available: Promise<boolean> }>();
function serverAvailable(org: string | null): Promise<boolean> {
	// Only a signed-in person can use the API's transcription; an anonymous page (the design system) asks nothing.
	if (auth.status !== "authed") return Promise.resolve(false);
	const key = org ?? "";
	const known = statuses.get(key);
	if (known && Date.now() - known.at < STATUS_MS) return known.available;
	const available = unwrap(api.GET("/v1/stt/status", { params: { query: org ? { org } : {} } }))
		.then((status) => status.available)
		.catch(() => false);
	statuses.set(key, { at: Date.now(), available });
	return available;
}

/** Joins a dictated phrase to what is already written. */
export const appendDictated = (text: string, phrase: string): string => (text && !/\s$/.test(text) ? `${text} ${phrase}` : `${text}${phrase}`);

function base64Of(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

export class Dictation {
	readonly #browser = recognitionClass() !== null;
	/** The API has a Mistral key to transcribe with; null until asked. */
	server = $state<boolean | null>(null);
	listening = $state(false);
	/** A recording is being turned into text. */
	transcribing = $state(false);

	#recognition: Recognition | null = null;
	/** Stopped on purpose: the engine's own end after a pause starts it again otherwise. */
	#stopped = true;
	#recorder: MediaRecorder | null = null;

	/** `org`: the organization whose key may be used when the person has none of their own. */
	constructor(private readonly org: () => string | null = () => null) {
		void this.refresh();
	}

	get supported(): boolean {
		return (this.server === true && canRecord()) || this.#browser;
	}

	/** Asks again whether a key is there (after one was connected, say). */
	async refresh(): Promise<void> {
		this.server = await serverAvailable(this.org());
	}

	toggle(onphrase: (phrase: string) => void): void {
		if (this.listening) this.stop();
		else if (this.server && canRecord()) void this.#record(onphrase);
		else this.#recognize(onphrase);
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
		if (this.#recorder?.state === "recording") this.#recorder.stop();
	}

	// ── Mistral, through the API ────────────────────────────────────────

	async #record(onphrase: (phrase: string) => void): Promise<void> {
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch {
			toasts.show("Microphone access was refused. Allow it in the browser to dictate.", "error");
			return;
		}
		const chunks: Blob[] = [];
		const recorder = new MediaRecorder(stream);
		recorder.ondataavailable = (event) => {
			if (event.data.size) chunks.push(event.data);
		};
		recorder.onstop = () => {
			for (const track of stream.getTracks()) track.stop();
			this.#recorder = null;
			this.listening = false;
			void this.#transcribe(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }), onphrase);
		};
		this.#recorder = recorder;
		this.listening = true;
		recorder.start();
	}

	async #transcribe(blob: Blob, onphrase: (phrase: string) => void): Promise<void> {
		if (!blob.size) return;
		this.transcribing = true;
		try {
			const org = this.org();
			const { text } = await unwrap(api.POST("/v1/stt/transcribe", { body: { audio: await base64Of(blob), mimeType: blob.type, ...(org ? { org } : {}) } }));
			if (text) onphrase(text);
		} catch (err) {
			toasts.show(`Dictation failed: ${errorText(err)}`, "error");
		} finally {
			this.transcribing = false;
		}
	}

	// ── The browser's own speech recognition ────────────────────────────

	#recognize(onphrase: (phrase: string) => void): void {
		const Ctor = recognitionClass();
		if (!Ctor) return;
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
}
