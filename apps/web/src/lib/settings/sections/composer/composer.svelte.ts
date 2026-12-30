/** You → Composer (O10): from how many characters pasted text goes as a file. The rules are `ComposerTabView`'s. */
import { ComposerTabView } from "#lib/account/composer-tab.svelte.ts";

export class ComposerSystem extends ComposerTabView {
	mount = () => this.load();
}

export const create = () => new ComposerSystem();
