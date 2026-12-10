/**
 * The question a mod switch asks before it leaves a mod without one it needs (`switch-ask.ts`). Every switch (the Mods
 * page, the mod page, a project's mod switches, Inspect) sends through `run`: the first try goes as it is; on a 409
 * the question shows (`ModSwitchAskDialog`) and the switch waits for the answer, then sends again with it.
 */
import { answerBody, switchConflict, switchQuestion, type SwitchAnswer, type SwitchConflict, type SwitchQuestion } from "./switch-ask.ts";

type Extra = { confirm?: boolean; withNeeded?: boolean };

export class ModSwitchAsk {
	/** The question showing, if any. */
	question = $state.raw<SwitchQuestion | null>(null);
	#conflict: SwitchConflict | null = null;
	#answer: ((answer: SwitchAnswer) => void) | null = null;

	/**
	 * Sends the switch. Null when the person cancelled. `asked` is true when a question was answered: other mods may
	 * have changed too (turned on with it), so the caller loads the list again.
	 */
	async run<T>(modName: string, send: (extra: Extra) => Promise<T>): Promise<{ value: T; asked: boolean } | null> {
		try {
			return { value: await send({}), asked: false };
		} catch (err) {
			const conflict = switchConflict(err);
			if (!conflict) throw err;
			this.#conflict = conflict;
			this.question = switchQuestion(modName, conflict);
			const answer = await new Promise<SwitchAnswer>((resolve) => (this.#answer = resolve));
			this.question = null;
			this.#answer = null;
			if (answer === "cancel") return null;
			return { value: await send(answerBody(conflict, answer)), asked: true };
		}
	}

	answer(answer: SwitchAnswer): void {
		this.#answer?.(answer);
	}

	get conflict(): SwitchConflict | null {
		return this.question ? this.#conflict : null;
	}
}
