/**
 * The chat of this person's own that a request made now belongs in: the one shown when it is theirs, else their
 * newest. Someone else's chat is only read here, so a request never goes there.
 */
export function ownShownChat(chats: readonly { id: string; owner?: { id: string } | null }[], selectedId: string | null, mineId: string | null, me: string): string | null {
	const shown = chats.find((chat) => chat.id === selectedId);
	return shown && shown.owner?.id === me ? shown.id : mineId;
}
