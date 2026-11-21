# Sparkz Hub — Design System (Round 1: Visual Foundation)

Documents the design tokens and component rules chosen for Round 1. This is
documentation of direction, not a proposal to change it. Light theme only.

## Typography

| Role | Family | Weight | Size | Tracking | Leading |
|------|--------|--------|------|----------|---------|
| Page titles | Hanken Grotesk | 300 | ~54px desktop, ~36px phone | `-0.03em` | 1 |
| Body / UI | Hanken Grotesk | 400 / 500 | 14–15px | — | — |
| Small uppercase tracked labels | IBM Plex Mono / JetBrains Mono | — | 11px | `0.09em` | — |
| Order codes | Monospace (IBM Plex Mono) | — | — | — | — |
| Page description (one line under title) | Newsreader (serif) | — | 16px | — | — |
| Summary values | Hanken Grotesk | 300 | — | `-0.04em` | — |

Fonts load with `font-display: swap`; Google Fonts are preconnected; a sensible system fallback stack is kept.

## Palette

| Role | Value | Usage |
|------|-------|-------|
| Brand (sky blue) | `#8DDAFF` | Primary buttons, focus ring, active states |
| Brand deep | `#0A5C82` | Links, active sidebar nav, deep text accents |
| Brand ink | `#0B2A3A` | Primary button text, dark ink on brand |
| Highlight (yellow) | `#FFF3B4` | "Add buyer"-style highlight actions |
| Paid | `#1F7A4D` | Paid status (unchanged meaning/hue) |
| Pending | `#9A4A00` | Pending status (unchanged meaning/hue) |
| Cancelled | `#5B606A` | Cancelled status (unchanged meaning/hue) |
| Overdue | `#B91C1C` | Overdue/danger status |
| Ink (primary text) | `#0B2A3A` | Body and heading text |
| Muted | `#585858` | Secondary / small uppercase labels |
| Surface | `#FFFFFF` | Cards, page background |
| Border (hairline) | `#E3E8EC` | Card borders, row dividers, input borders |
| Haze | `rgba(141, 218, 255, 0.28)` | Soft sky-blue page-top haze |

## Radii

| Role | Value |
|------|-------|
| Card / tile / filter box / modal / input / select / dropdown / sidebar parcel card / sidebar active nav item | `4px` |
| Buttons, badges, status pills | `9999px` (pill) |

## Focus ring

`3px #E8F6FD` outline with a `#8DDAFF` border, always visible for keyboard focus (`:focus-visible`).

## Typography

| Role | Family | Weight | Size | Tracking | Leading |
|------|--------|--------|------|----------|---------|
| Page titles | Inter / Inter Tight | 300 | ~54px desktop, ~36px phone | `-0.03em` | 1 |
| Body / UI | Inter | 400 / 500 | 14–15px | — | — |
| Small uppercase tracked labels | IBM Plex Mono / JetBrains Mono | — | 11px | `0.09em` | — |
| Order codes | Monospace (IBM Plex Mono) | — | — | — | — |
| Page description (one line under title) | Newsreader (serif) | — | 16px | — | — |
| Summary values | Inter | 300 | — | `-0.04em` | — |

Fonts load with `font-display: swap`; Google Fonts are preconnected; a sensible system fallback stack is kept.

## Component rules

- **Cards / summary tiles**: white surface, `1px #E3E8EC` hairline border, `4px` radius, **no shadow**.
- **Page-top haze**: radial gradient from `rgba(141,218,255,0.28)` fading to the page background within ~360px at the top of every page.
- **Buttons**: pills (`9999px`). Primary: `#8DDAFF` background, `#0B2A3A` ink text, subtle sky glow on hover. Secondary: white with `1px` hairline border. Yellow `#FFF3B4` reserved for highlight-style actions such as "Add buyer".
- **Badges / status pills**: pill-shaped, hairline border, status colors keep their existing hues.
- **Tables**: hairline row dividers, mono uppercase tracked headers, generous row height.
- **Dropdown menus, modals, toasts**: `4px` radius, hairline border, no heavy drop shadow.
- **Sidebar**: nav items, current-parcel box and profile footer restyled to the token system (4px radius on parcel card and active nav item).
- **Skeleton / loading states and empty states**: restyled to tokens, no colored accent stripes.
- **Summary cards**: colored accent stripes removed — plain white tiles with a mono uppercase label on top and a light large value.

## Anti-patterns avoided (Impeccable)

No colored left/top accent stripes on cards, no heavy drop shadows, no gradient text, no glassmorphism, no nested cards, no pill-everything, no emoji icons, no generic purple/blue gradients.

## Scope note

Round 1 is CSS/markup-class tokens and shared components only. No behavior, data, API, element ID, `data-action` attribute, or worker changes. No layout changes (page sections stay where they are; layout fixes deferred to Round 2).

## Token file

CSS custom properties live in `:root` in `public/css/styles.css`. Existing `--sz-*` names are kept working as aliases so nothing that references them breaks; hard-coded values are replaced with variables.
