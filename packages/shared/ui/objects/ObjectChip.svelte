<script lang="ts">
	import type { HTMLAnchorAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { OBJECT_ICONS, STATE_ICONS, type Hue, type ObjectState, type ObjectType } from "./types.ts";

	/**
	 * A linked object (Pane's `.p-chip`): its kind's icon, id and title. `state` says when the object behind it is gone,
	 * out of reach, archived or still loading; the icon swaps and the title stays readable.
	 */
	interface Props extends Omit<HTMLAnchorAttributes, "type" | "id" | "title" | "class"> {
		type: ObjectType;
		id?: string;
		title?: string;
		ext?: string;
		/** The object's project, when it is not the one in view (a cross-project link). */
		project?: { key: string; hue: Hue };
		icon?: IconName;
		href?: string;
		state?: ObjectState;
		selected?: boolean;
		inline?: boolean;
		/** `lg`: the 28px chip of an object's own header and of the drag ghost. */
		size?: "md" | "lg";
		/** The design system's state sheets. */
		show?: "hover" | "pressed" | "focus";
		onremove?: () => void;
		class?: string;
	}

	let { type, id, title, ext, project, icon, href, state: objState = "ok", selected = false, inline = false, size = "md", show, onremove, class: klass = "", ...rest }: Props = $props();

	// ui-state: the chip is being dragged (Pane's `.is-dragging`: the source fades while its ghost moves).
	let dragging = $state(false);

	const SHOW = { hover: "is-hover", pressed: "is-press", focus: "is-focus" } as const;
	const glyph: IconName = $derived(icon ?? STATE_ICONS[objState] ?? OBJECT_ICONS[type]);
	const shown = $derived(objState === "no-access" ? "No access" : title);
	const label = $derived(
		objState === "missing" ? `${title ?? id} (deleted)` : objState === "archived" ? `${title ?? id} (archived)` : objState === "loading" ? "Loading" : undefined,
	);
</script>

<a
	draggable="true"
	{...rest}
	class={["p-chip", size === "lg" && "lg", project && "xproj", inline && "inline", selected && "is-selected", dragging && "is-dragging", show && SHOW[show], klass]}
	data-type={type}
	data-state={objState === "ok" ? undefined : objState}
	aria-label={label}
	aria-busy={objState === "loading" || undefined}
	href={href ?? "#"}
	onclick={(e) => !href && e.preventDefault()}
	ondragstart={(e) => {
		dragging = true;
		rest.ondragstart?.(e as never);
	}}
	ondragend={(e) => {
		dragging = false;
		rest.ondragend?.(e as never);
	}}
>
	<Icon name={glyph} class={size === "lg" ? "p-i" : "p-i sm"} />
	{#if id}
		<span class="p-chip-id">{#if project}<span class="p-pdot p-hue{project.hue}" aria-hidden="true"></span>{/if}{id}</span>
	{/if}
	{#if objState === "loading"}<span class="p-chip-title" aria-hidden="true"></span>{:else if shown}<span class="p-chip-title">{shown}</span>{/if}
	{#if ext}<span class="p-ext">{ext}</span>{/if}
	{#if onremove}
		<button
			type="button"
			class="p-chip-x"
			aria-label="Unlink {title ?? id}"
			onclick={(e) => {
				e.preventDefault();
				onremove?.();
			}}><Icon name="x" class="p-i xs" /></button
		>
	{/if}
</a>
