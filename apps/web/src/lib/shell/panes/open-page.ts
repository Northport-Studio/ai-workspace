/** Opens an address of the app where asked: here, in a tab of its own, or in a pane beside this one. The org layout sets it; a page's own menus use it. */
import { getContext, setContext } from "svelte";

export type OpenPage = (href: string, where: "here" | "tab" | "right") => void;

const KEY = Symbol("open-page");

/** Names the tab of the page on screen, for a page the object registry does not know by its address. */
export type NameTab = (title: string) => void;
const NAME_KEY = Symbol("name-tab");
export const setNameTab = (name: NameTab): NameTab => setContext(NAME_KEY, name);
/** Undefined outside the org layout (stories, tests). */
export const getNameTab = (): NameTab | undefined => getContext<NameTab | undefined>(NAME_KEY);

export const setOpenPage = (open: OpenPage): OpenPage => setContext(KEY, open);
/** Undefined outside the org layout (stories, tests). */
export const getOpenPage = (): OpenPage | undefined => getContext<OpenPage | undefined>(KEY);
