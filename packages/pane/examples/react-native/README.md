# Pane for React Native

Expo SDK 54 (React Native 0.81, React 19.1) + TypeScript. The phone form of Pane: the components of
`docs/component-api.md` with the same names and props, built only from `tokens/` values (48 px list rows,
36 px controls), light and dark.

## Run it

```sh
npm install
npm start            # Expo dev server; scan the QR code with Expo Go (iOS or Android)
npm run web          # the same app in a browser (react-native-web)
npm run check        # tsc --noEmit
npm run export:web   # static web build into dist/
```

On web, `?screen=inbox|item|settings|gallery` and `?theme=light|dark|system` open a given state, for example
`dist/index.html?screen=gallery&theme=dark`. Serve `dist/` with any static server (it uses absolute paths).

Fonts: Geist and Geist Mono at 400, 500 and 600, loaded with expo-font in `src/theme/fonts.ts`. On web they
are the variable woff2 files from `assets/fonts`, and `fontWeight` picks the weight. iOS and Android cannot read
woff2, so they load the static ttf files from `@expo-google-fonts/geist` and `@expo-google-fonts/geist-mono`,
one family per weight (`Geist_400Regular`, `Geist_500Medium`, `Geist_600SemiBold`, and the `GeistMono_` ones).
`Txt` maps the weight to that family name and leaves `fontWeight` unset on native.

## How it reaches the shared files

`metro.config.js` adds `tokens/` and `assets/` to `watchFolders`, so the app imports `../../tokens` (typed
`tokens/index.ts` over `tokens.json`) and requires the fonts from `../../assets/fonts`. Nothing is copied.

## File map

| Path | What |
|---|---|
| `App.tsx` | Fonts, theme, and a small state switch between the four screens (no navigation library). |
| `src/theme/ThemeProvider.tsx` | `ThemeProvider` (system, light, dark override), `useTheme()` -> palette from `palette(theme)`, `shadow()`. |
| `src/theme/sizes.ts` | Phone scale built from tokens: rows 48, controls 36, top bar, tab bar, text sizes. |
| `src/theme/fonts.ts` | Loads Geist with expo-font: woff2 from `assets/fonts` on web, Google Fonts ttf per weight on native. |
| `src/components/icon.tsx` | `Icon`: sprite names mapped to lucide-react-native, stroke 1.75. Add a line to the map for a new icon. |
| `src/components/text.tsx` | `Txt`: the one text primitive (size, tone, weight, mono). |
| `src/components/actions.tsx` | `Button`, `SplitButton`, `Segmented`. |
| `src/components/menus.tsx` | `Menu` (opens as a bottom sheet), `MenuList`, `MenuItem`. |
| `src/components/sheet.tsx` | `Sheet`, `SheetRow`: the bottom sheet behind menus and pickers. |
| `src/components/inputs.tsx` | `TextField`, `Select`, `Checkbox`, `Switch`, `SearchField`. |
| `src/components/collections.tsx` | `List`, `ListGroup`, `ListRow` (solid or soft selection). |
| `src/components/navigation.tsx` | `Tabs`. |
| `src/components/feedback.tsx` | `Badge`, `Count`, `StatusDot`, `Avatar`, `AgentMark`, `Alert`, `Toast`, `Dialog`, `ConfirmDelete`, `EmptyState`, `Spinner`, `Skeleton`, `Progress`. |
| `src/components/objects.tsx` | `Card`, `ObjectChip`, `BundleName`, `AskButton`, `StartWork`, `ModelPicker`, `RunCard`. |
| `src/components/layout.tsx` | `Screen` (top bar + body + tab bar), `BackButton`, `Section`, `YardMark` (react-native-svg). |
| `src/components/index.ts` | Public exports. |
| `src/screens/Gallery.tsx` | Every component. |
| `src/screens/Inbox.tsx` | Phone inbox: search, filter, 48 px rows, Ask in the top bar. |
| `src/screens/Item.tsx` | Issue detail with `StartWork`, a `RunCard`, a reply box and delete confirmation. |
| `src/screens/Settings.tsx` | Appearance and agent accounts, several per model. |
| `src/data.ts` | Sample org Northport Studio: projects, people, agent accounts, inbox. |

## Rules kept here

- Every colour and size comes from `tokens/` (directly or through `src/theme/sizes.ts`). The only literal
  colours are the logo's own, in `YardMark`.
- Corners 0, 2, 3 or 5. Round shapes only for avatars and status dots. No uppercase text.
- Pressed states use `Pressable`; press is neutral grey, selection is accent.
- Work starts only from `StartWork`.
