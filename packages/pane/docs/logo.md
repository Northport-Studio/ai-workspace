# Logo

## The mark in use: E, banded flat with grass

`assets/logo/yard-mark.svg`. The same idea as the original Yard mark (a sun over a fence), drawn flat to match Pane:
three sun bands, a light fence, and three grass bands at the bottom like the original. No pixels; it still reads
at 16px.

| Part | Colour |
|---|---|
| Ground | `#264852` |
| Sun bands, top to bottom | `#F5C04A`, `#EE8A35`, `#DD5A34` |
| Grass bands, top to bottom | `#C6DD5E`, `#6BA34A`, `#2F6B3A` |
| Fence | `#EDEAE3` |

The mark is a 32 x 32 square with 5px corners (`rx="5"`), within the radius rule. Its colours are brand colours, not
tokens; use them only inside the mark.

## Sizes

| Size | Where |
|---|---|
| 16 | Smallest size; inline next to text |
| 20 | Title bar |
| 24 | Specimen and doc heads, mark plus wordmark |
| 28 | App rail (`.p-rail .p-appmark`) |
| 64 | Splash, site, about |

`YardMark` takes `size` from 16 to 64. In the rail it sits in `.p-appmark` as an `<img>`:

```html
<a class="p-appmark" href="#" aria-label="Yard"><img src="../../assets/logo/yard-mark.svg" alt=""></a>
```

## Clear space and wordmark

- Clear space: nothing closer than the gap the rail gives it (8px below the 28px mark). Next to a wordmark, 10px.
- Wordmark: "Yard" in Geist 600, 15px, letter-spacing -0.01em, after a 24px mark. Sentence case, never caps.

## On dark

The mark carries its own dark ground, so it is the same file on light and dark: no inverted or outline version.
On `#141414` it needs no ring. Do not put it on a busy photo.

## Options kept for reference

`assets/logo/options/`. Not in use; kept so the choice (decision D-54) can be read.

| File | Option | Note |
|---|---|---|
| `yard-pixel.svg` | Current (original pixel mark) | Busy at 20px; six colour bands fight the flat UI |
| `yard-a.svg` | A - Flat sun | Teal ground, one warm sun, four light pickets. Closest to Yard, calm |
| `yard-b.svg` | B - Line | Drawn with the icon stroke (2px). Matches the icon set; lighter presence |
| `yard-c.svg` | C - Lime cut-out | Ink ground, lime setting sun, light fence. Ties to the site accent |
| `yard-d.svg` | D - Banded flat | Three sunset bands as a nod to the original, flat fence |
| `../yard-mark.svg` | E - Banded flat with grass | D plus three grass bands. In use |

## Do not

- Recolour, outline, stretch, rotate or add a shadow.
- Put it in a circle or a pill.
- Use an option file in product UI.
