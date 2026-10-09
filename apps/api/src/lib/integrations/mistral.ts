import { RequestError } from "@yard/shared";
import type { DriverFactory } from "./provider.ts";
import { serviceFetch } from "./provider.ts";

/** Voxtral: Mistral's speech-to-text model. */
const STT_MODEL = "voxtral-mini-latest";
const EXT: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav" };

/** Mistral: speech to text for dictation. */
export const mistral: DriverFactory = (env) => ({
	async verify(key) {
		const res = await serviceFetch("Mistral", `${env.MISTRAL_API_URL}/v1/models`, { headers: { authorization: `Bearer ${key}` } });
		if (res.status === 401 || res.status === 403) throw new RequestError(400, "integration_key_refused", "Mistral refused that key. Check it and try again.");
		if (!res.ok) throw new RequestError(502, "integration_failed", `Mistral could not be reached to check the key (${res.status}).`);
	},

	async transcribe(key, audio, mimeType) {
		const type = mimeType.split(";")[0]!.trim() || "audio/webm";
		const form = new FormData();
		form.append("file", new Blob([audio], { type }), `speech.${EXT[type] ?? "webm"}`);
		form.append("model", STT_MODEL);
		const res = await serviceFetch("Mistral", `${env.MISTRAL_API_URL}/v1/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form });
		if (res.status === 401 || res.status === 403) throw new RequestError(409, "integration_key_refused", "Mistral refused the stored key. Connect it again.");
		if (!res.ok) throw new RequestError(502, "integration_failed", `Mistral could not transcribe the recording (${res.status}).`);
		return (((await res.json()) as { text?: string }).text ?? "").trim();
	},
});
