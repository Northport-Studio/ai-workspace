/**
 * The doc last opened in each project, kept in this browser: what "Insert into a doc" on a prototype puts it in
 * without asking. The doc page writes it; a project with none known offers its docs to pick from.
 */

/** Where it is kept: web storage in the app, a map in tests. */
export interface LastDocStore {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

const keyOf = (projectId: string): string => `yard.lastDoc.${projectId}`;
const store = (): LastDocStore | null => (typeof localStorage === "undefined" ? null : localStorage);

/** Notes that `docId` was opened in the project. */
export function rememberDoc(projectId: string, docId: string, at: LastDocStore | null = store()): void {
	if (!projectId || !docId) return;
	try {
		at?.setItem(keyOf(projectId), docId);
	} catch {
		// Storage full or refused: the next insert asks which doc.
	}
}

/** The doc last opened in the project, or null when none is known here. */
export function lastDocOf(projectId: string, at: LastDocStore | null = store()): string | null {
	if (!projectId) return null;
	try {
		return at?.getItem(keyOf(projectId)) || null;
	} catch {
		return null;
	}
}
