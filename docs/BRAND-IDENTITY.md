# WASL — Brand Identity

**Status:** Visual direction approved by the user on 2026-12-16.

## Approved visual reference

The user-approved artwork is the source of truth for the WASL identity:
- Arabic brand: وَصْل
- Latin brand: WASL
- Symbol: a chat bubble enclosing a stylized W, with three message dots
- Palette direction: deep black, neon turquoise/cyan, and silver/white
- Overall treatment: luminous turquoise edge/glow with a metallic silver wordmark

## Usage rules

1. Preserve the approved symbol and wordmark proportions.
2. Keep the Arabic word وَصْل legible; do not crop or replace it with transliteration.
3. Keep WASL lettering as a secondary Latin identifier.
4. Use the square composition for app icons and compact brand placements.
5. For small sizes, prefer the symbol-only crop only if it is made from the approved artwork without changing the mark.
6. Do not add gradients, colors, shadows, or alternate symbols that conflict with the supplied artwork.
7. Do not claim exact HEX values based on visual estimation. Sample the original artwork before defining production design tokens.

## Export targets

| Asset | Size | Intended use |
|---|---:|---|
| Master artwork | Original dimensions | Brand source |
| App icon | 1024 × 1024 | Store / high-resolution source |
| App icon | 512 × 512 | General app icon |
| Web icon | 192 × 192 | Web app / PWA |
| Apple touch icon | 180 × 180 | iOS web shortcut |
| Favicon | 64 × 64 | Browser tab source |

## Implementation boundary

This commit records the approved brand direction and export requirements. It does not change application UI, manifests, or deployment configuration. The original image binary and generated raster exports must be committed as binary assets before they can be referenced by application code.
