# Research: round 1 references

This is the research behind the decisions in [decisions.md](decisions.md).

62 screenshots were captured for this round. They are kept with the prototype workspace, not in this repo.
Captures were 1440x900 on 2026-12-29. Values marked "measured" came from the sites' live CSS. Values marked "approx" were read off the screenshots.

## Named samples

| Sample | Identified as | What it is | What's good about it |
|---|---|---|---|
| **paradev** | **https://paradev.com** (formerly Superset, superset.sh). The only strong match. | An open-source desktop workspace for running Claude Code, Codex and other agents in parallel, in separate worktrees. Raised a USV-led seed round in Oct 2026. | Near-black UI with **Geist + Geist Mono** (measured). Mono used for small labels ("CHANGELOG", the "Download for Linux" box). Nav dropdowns marked with tiny carets. Real product screenshots instead of illustrations. The changelog table rows are one line with status dots and right-aligned meta. Borders are 1px and appear only around diagrams and frames. |
| **oneleet** | **https://oneleet.com** (also /compliance-platform, /frameworks/soc-2) | A security and compliance platform (SOC 2, ISO 27001, pentests, vCISO). | Light and airy but crisp. **General Sans 500** (measured) at 12-16px for UI text. One warm red-orange accent, used only for CTAs. Soft shadows on floating "proof" chips give depth. Section changes use a dark band instead of a rule. Status is shown with small green "Passing" tags. Weak spot: pill-shaped buttons and inputs (`--radius-pill`). |
| **northport** | **https://northport.studio** (Northport Studio, the makers of Yard). Rejected candidates: northportstudio.com is an unrelated film studio; northport.io has an expired Squarespace site. | A studio that builds websites, apps and internal tools for small businesses. | **Geist** everywhere (measured). Body text 14-15px, small text 13px, weights 500/600, almost no 700. The nav has caret items (Recent work, Industries, Services) that open the **mega menu**. It opens on hover, so it could not be captured statically. The structure: Industries alone has 11 sub-pages, so the menu groups links into columns. Pages are dense lists split by hairlines (services) and a key/value spec table (the Yard case study). Pricing marks the recommended card with one green outline. Weak spot for our brief: radii of 14-26px and `999px` pills (measured). Take the structure, not the radii. |

## Classic desktop UI rules worth keeping

| Rule (source) | Modern translation |
|---|---|
| Show menu shortcuts **right-aligned in a column** (MS guidelines; Carbon menu) | Shortcut column in the secondary text colour, in tabular or mono figures. |
| **Disable, don't hide**, commands that don't apply (MS) | Disabled items stay in place at lower contrast, with a tooltip saying why. |
| **Bold item = default action** in a menu (MS) | Use weight 600, never 700. Or mark the default with an accent dot. |
| **Explicit default button**: Enter triggers it, Esc cancels (MS, system.css thick outline, 98.css ring) | The primary button is solid accent. Show an Enter key hint on dialogs. Cancel is always a quiet button. |
| **Access keys / mnemonics**, unique per menu (MS, GNOME HIG) | Underline letters on Alt or show key hints. Keep each menu keyboard-complete. |
| **Verbs for commands, adjectives for settings**, checkbox and radio items in menus (GNOME HIG) | Menu item types: action, toggle (check), choice (radio), submenu (caret), danger (red, last, after a separator). |
| Avoid multi-column and scrolling menus (MS) | Nested submenus at most 2 levels deep. For large sets use the mega menu (sites) or the command palette (apps). |
| **Solid selection highlight** (Win2000 navy row; Tailscale's filled tile) | Selected row = solid accent-tinted fill, with white text when focused and a tinted fill when unfocused. Hover is lighter than selection. |
| **Title bars, status bars, toolbars** as fixed frame (98.css, 7.css, Haiku, PostHog) | A thin app header and a 24px status bar showing counts, sync state and selection info. Toolbars use text-plus-icon buttons. |
| **Bevels** marked raised and pressed (98.css, XP.css) | Use a 1px top inner highlight (`inset 0 1px 0 rgb(255 255 255 / .5)`) and a 1px bottom shade. On press, flip to an inner shadow and keep the size. |
| **Distinct coloured icons with unique shapes** (Ankur Sethi on Win2000) | A semantic icon set where shape and colour both carry meaning (see Icons). |
| Group boxes / fieldsets with a label (classic forms) | A section label plus spacing. Use a hairline only when groups sit side by side. |
| Win2000-era UI font was **Tahoma 8pt**, about 11px (MS) | Small UI text is fine at 12-13px if the x-height is good. |
| Hide focus rectangles until keyboard use (Win2000) | `:focus-visible` only: a 2px ring offset by 1px, in the accent colour. |

## What modern dense products do

| Product | Row / control size (approx) | UI text | How they separate things | Shadows |
|---|---|---|---|---|
| Linear | list rows ~36px, sidebar items ~28px | Inter Variable (measured), ~13px | Surface lightness steps. Per their blog: "Structure should be felt not seen", with fewer separators and softer border contrast | Only on popovers and command menu |
| GitHub Issues (Primer) | 2-line rows ~56-60px; ActionList items 32px | 14px title, 12px meta | Hairline row dividers, coloured state icons | Overlays only |
| Raycast | list rows ~40px; shortcut chips at right | Inter + Geist Mono (measured) | Selection fill, no row borders | Window shadow only |
| Fastmail | mail rows 2 lines ~44px | Proxima Nova (measured) | Solid selected row, pane dividers | None inside panes |
| Attio | table rows ~32px, tiny status glyphs | Inter / Inter Display + JetBrains Mono, Tiempos serif for brand (measured) | 1px window chrome, tinted toolbar | Soft card lift on the marketing page |
| Plane | issue property rows ~28px, chips | Inter + IBM Plex Mono (measured) | Properties sidebar on a tinted bg | Minimal |
| Paradev | table rows ~24-28px | Geist + Geist Mono | 1px frame around tables, dark surface steps | None |
| HN | ~2 lines in ~30px | Verdana ~10-13px | Nothing but whitespace and colour | None |

Patterns:
- **Density comes from line height and padding, not small fonts.** Rows are 28-36px at 13-14px text. Two-line rows put meta at 12px in a secondary colour.
- **Borders are replaced by surface steps** (bg -> raised -> overlay), hairlines between panes only, and selection fill. Linear's refresh removed separators and softened the rest.
- **Shadows are reserved for things that float** (menus, popovers, dialogs, toasts, drag ghosts). Cards in apps are flat. Marketing sites (Oneleet, Northport) use one soft shadow for "lifted" proof cards.
- **Icons get smaller and fewer.** Linear's refresh "reduces icon usage, scales their sizes down, and removes unnecessary visual treatments like colored team icon backgrounds".
- **Text tabs and segmented controls, not pills** (Linear Now page, GitHub counts as tabs).
- Density and radius as **tokens**: Radix Themes exposes radius none to full and scaling from 90% to 110%. Linear generates themes from base, accent and contrast in LCH.

## Typography findings

| Site | Fonts (measured from CSS) |
|---|---|
| Paradev | Geist, Geist Mono |
| Northport | Geist (body, display and mono vars all set to Geist) |
| Oneleet | General Sans (500), ui-monospace |
| Vercel / Geist DS | Geist, Geist Mono |
| Linear | Inter Variable |
| Raycast | Inter (with `ss03` etc. per third-party notes), Geist Mono |
| Attio | Inter, Inter Display, JetBrains Mono, Tiempos Text (serif) |
| Plane | Inter, IBM Plex Mono |
| Railway | Inter, JetBrains Mono, a serif for display |
| Superhuman | custom SuperSerif (brand) + sans |
| Fastmail | Proxima Nova, Roca (display) |
| Retool | Saans, Px Grotesk |
| PostHog | custom sans and serif, Source Code Pro |

Takeaways:
- **Geist and Inter dominate** dev-tool UI. To avoid sameness, pick a less common but similar workhorse from our kit (Instrument Sans, Onest, Public Sans, Schibsted Grotesk, Hanken Grotesk, IBM Plex Sans). Or use Geist/Inter with a distinct mono pairing.
- **Identity comes from one extra face** (serif display at Linear Method, Zed, Superhuman, Attio) or from mono labels (Paradev). The UI face stays neutral.
- Measured sizes: Northport 13 / 14 / 15 / 18px with weights 500 and 600; Oneleet 12 / 14 / 16px at 500. **No 700 in UI.** Headlines use 500-600 with tight tracking.
- Scale for a dense system: 11 (status bar) / 12 (meta) / 13 (dense UI) / 14 (default UI) / 16 / 20 / 24 / 32. Use tabular numerals for counts and times.
- Counter-examples of fat type: HEY (black-weight display) and Sentry (all-caps nav, ultra-bold).

## Colour findings
- **One accent per brand, used for action and selection only**: Oneleet red-orange, Tailscale red, Railway purple, Northport green or black, Linear indigo.
- **Neutrals carry the system.** Radix grays are tinted to the accent (mauve, slate, sage, olive, sand), so warm vs cool neutrals is a real choice. Tailscale and Bear use warm off-white. Paradev and Linear use near-black with 3-4 surface steps.
- The **12-step scale with a job per step** (Radix) maps well to states: 3 = hover bg, 4 = pressed/selected bg, 6-7 = border, 9 = solid, 11 = text.
- **LCH/OKLCH generation** (Linear) gives equal perceived lightness across hues. Use it for semantic colours so red, amber and green read at equal weight in light and dark.
- Semantic pairs are consistent everywhere: blue = suggested, red = destructive (libadwaita classes), green = passing (Oneleet), amber = warning (Geist button set).

## Icon language findings
- Classic UIs won on **distinct colour and shape** (Win2000, Haiku). Modern apps use monochrome line icons and add colour only for **state** (GitHub open = green circle, closed = purple, Plane priority bars).
- **Danger is red plus a trash shape**, placed last after a separator (Carbon menu, Primer ActionList danger item). libadwaita puts a red trash icon button next to "Delete".
- Use a recommended icon size of 14-16px in dense rows and keep icon weight consistent with the text weight. Linear shrank its icons in the refresh.
- Rule set to test: delete = red trash with red text in menus; warning = amber triangle; error = red circle-x or octagon; success = green circle-check; info = blue circle-i. Shape alone must identify each one, for colour-blind users.

## HN and blog opinions
- "XP was particularly hideous in the default fisher-price configuration, but Windows 2000 was the peak of Windows UI." (HN, via search summary) https://news.ycombinator.com/item?id=50258014
- "Good, generous whitespace can make some of the messiest interfaces look easy to use." (HN) https://news.ycombinator.com/item?id=8629538
- "Way too much space between everything means fewer stories visible on screen" (HN front-end Show HN thread) https://hn.svelte.dev/item/45632681
- "Icons are colored and have unique shapes, making them easy to identify at a glance." and "I wish we wouldn't shy away so much from bevels, reliefs, lines, and frames" (Ankur Sethi) https://ankursethi.com/blog/what-was-nice-about-the-ui-of-windows-2000/
- "Interfaces are becoming less dense." and "organizing the dots into groups changes our perception of density" (Matthew Strom) https://matthewstrom.com/writing/ui-density
- "Structure should be felt not seen" and "preserving that rich density of information without letting the interface feel overwhelming" (Linear) https://linear.app/now/behind-the-latest-design-refresh
- Reports of shadcn sameness: "every dropdown or datepicker looks identical" (RedMonk) https://redmonk.com/kholterhoff/2025/04/22/ui-component-libraries-shadcn-ui-and-the-revenge-of-copypasta/, plus Gigazine on vibe-coded Show HN sameness https://www.gigazine.net/gsc_news/en/20260423-design-slop
- "Bountiful white space has become the de facto design aesthetic in consumer apps." (uxdesign.cc) https://uxdesign.cc/how-white-space-killed-an-enterprise-app-and-why-data-density-matters-b3afad6a5f2a
- Experts prefer higher density, and the density level should be adjustable (Basis DS) https://design.basis.com/foundations/density

## Anti-patterns to avoid
- **shadcn sameness**: zinc grays, a 1px border on every card, 8px radius, a black pill primary, an outline secondary, Inter 14 everywhere. Our differentiators should be surface steps instead of borders, a tinted-neutral identity, solid selection and explicit default buttons.
- **Pill everything**: pill nav bars (Fly.io), pill inputs and buttons (Oneleet, Notion CTA, Northport's 999px). Allow 0-5px radii; pills only for status dots and avatars.
- **Oversized padding**: 48px+ rows, 24px card padding in apps, and marketing-style air inside product UI.
- **All-caps labels and eyebrows** (Sentry nav, Paradev/Linear mono eyebrows). Use sentence-case small labels instead.
- **Fat type** (HEY) and 700+ weights in UI.
- **Decorative shadows and glows** on static cards and gradient blobs (common on Godly and Raycast heroes).
- **Size changes between states**: bold-on-hover or borders that appear only on focus and shift layout. Reserve the 1px border space or use an inset shadow.
- **Hidden actions**: hover-only actions with no keyboard path, and hidden disabled commands.
- **Costume nostalgia** (Poolsuite, 98.css used straight): take the rules, not the pixels.

## Sources
Named samples: https://paradev.com - https://paradev.com/changelog - https://paradev.com/agent-orchestration - https://www.ycombinator.com/companies/paradev - https://magica.com/news/paradev-seed-funding-coding-agent-workspace - https://oneleet.com - https://www.oneleet.com/compliance-platform - https://oneleet.com/frameworks/soc-2 - https://northport.studio - https://northport.studio/services - https://northport.studio/pricing - https://northport.studio/work/yard - https://www.everydev.ai/developers/northport-studio

Products: https://linear.app - https://linear.app/method - https://linear.app/now - https://linear.app/now/how-we-redesigned-the-linear-ui - https://linear.app/now/behind-the-latest-design-refresh - https://www.raycast.com - https://culturedcode.com/things/ - https://superhuman.com - https://zed.dev - https://attio.com - https://retool.com - https://tailscale.com - https://fly.io - https://railway.com - https://sentry.io/welcome/ - https://posthog.com - https://plane.so - https://cal.com - https://www.fastmail.com - https://www.hey.com - https://bear.app - https://www.notion.com - https://vercel.com - https://github.com/microsoft/vscode/issues - https://news.ycombinator.com - https://www.figma.com/blog/behind-our-redesign-ui3/ - https://arc.net (capture dropped: Arc is sunset) - https://height.app (unreachable)

Design systems: https://vercel.com/geist/button - https://vercel.com/geist/menu - https://carbondesignsystem.com/components/button/usage/ - https://react.carbondesignsystem.com/?path=/story/components-menu--default - https://fluent2.microsoft.design/components/web/react/core/menu/usage - https://developer.gnome.org/hig/ - https://developer.gnome.org/hig/patterns/controls/menus.html - https://gnome.pages.gitlab.gnome.org/libadwaita/doc/main/style-classes.html - https://docs.elementary.io/hig - https://primer.style/product/components/action-list/ - https://primer.style/product/components/button/ - https://www.radix-ui.com/themes/playground - https://www.radix-ui.com/colors - https://atlassian.design/components/button/examples - https://ant.design/components/table - https://baseweb.design/components/menu/ - https://polaris-react.shopify.com (capture dropped) - https://learn.microsoft.com/en-us/previous-versions/ms997617(v=msdn.10) - https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-keyboard - https://devblogs.microsoft.com/oldnewthing/20061005-00/?p=29463

Classic UI on the web: https://jdan.github.io/98.css/ - https://botoxparty.github.io/XP.css/ - https://khang-nd.github.io/7.css/ - https://sakofchit.github.io/system.css/ - https://www.haiku-os.org/ - https://poolsuite.net - https://hn.svelte.dev/item/44482965 (Lisa web OS Show HN)

Writing, galleries and threads: https://ankursethi.com/blog/what-was-nice-about-the-ui-of-windows-2000/ - https://www.osnews.com/story/145346/what-was-nice-about-the-ui-of-windows-2000/ - https://matthewstrom.com/writing/ui-density - https://rauno.me/craft/interaction-design - https://www.refactoringui.com - https://godly.website - https://saaspo.com (bot wall) - https://www.nngroup.com/topic/information-density/ - https://design.basis.com/foundations/density - https://envylabs.com/insights/interface-information-density-best-practices - https://uxdesign.cc/how-white-space-killed-an-enterprise-app-and-why-data-density-matters-b3afad6a5f2a - https://news.ycombinator.com/item?id=50258014 - https://news.ycombinator.com/item?id=34394414 - https://news.ycombinator.com/item?id=8629538 - https://news.ycombinator.com/item?id=43524937 - https://hn.svelte.dev/item/45632681 - https://redmonk.com/kholterhoff/2025/04/22/ui-component-libraries-shadcn-ui-and-the-revenge-of-copypasta/ - https://www.gigazine.net/gsc_news/en/20260423-design-slop
