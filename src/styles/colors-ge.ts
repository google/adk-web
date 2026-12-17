// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

export const geColors = {
  light: {
    '--color-ge-agents-grey': '#DCDCDC',
    '--color-ge-agents-on-grey': '#595959',
    '--color-ge-agents-teal': '#A9EBDF',
    '--color-ge-agents-on-teal': '#00675B',
    '--color-ge-agents-cyan': '#A8E9F8',
    '--color-ge-agents-on-cyan': '#006474',
    '--color-ge-agents-blue': '#C5E1FF',
    '--color-ge-agents-on-blue': '#005DA2',
    '--color-ge-agents-violet': '#D9DCFF',
    '--color-ge-agents-on-violet': '#544BB7',
    '--color-ge-agents-purple': '#EED5FF',
    '--color-ge-agents-on-purple': '#7F3CA2',
    '--color-ge-agents-pink': '#FFD2E6',
    '--color-ge-agents-on-pink': '#9B336C',
    '--color-ge-agents-red': '#FFD4D2',
    '--color-ge-agents-on-red': '#AA2933',
    '--color-ge-agents-orange': '#FFD6C0',
    '--color-ge-agents-on-orange': '#944300',
    '--color-ge-agents-yellow': '#FADAA0',
    '--color-ge-agents-on-yellow': '#765500',
    // System color roles (surfaces, inks, code, semantic, and fixed values),
    // derived from an independent neutral paper/charcoal surface ramp with
    // sapphire-azure accents, pinned in both modes by src/styles/__tests__/colorTokens.test.ts.
    '--sys-color-surface': '#FCFBFA',
    '--sys-color-surface-bright': '#FFFFFF',
    // Navigation rail container surface (matches surface-bright in both modes).
    '--sys-color-nav-rail-surface': '#FFFFFF',
    '--sys-color-surface-dim': '#F1F0EF',
    // Cool (blue-gray) surface family: a tinted alternative to the neutral
    // surfaces above, for panels that read cooler than the app background (e.g.
    // the notifications popover). `-cool` is the panel/base fill (#E5EEF8);
    // `-cool-container` is the card/row that sits on it (a translucent deep-
    // blue overlay so it reads as a subtle tint on the cool panel).
    '--sys-color-surface-cool': '#E5EEF8',
    '--sys-color-surface-cool-container': 'rgba(18, 68, 128, 0.08)',
    '--sys-color-on-surface': '#121212',
    '--sys-color-on-surface-variant': 'rgba(18, 18, 18, 0.58)',
    '--sys-color-on-surface-low': 'rgba(18, 18, 18, 0.08)',
    '--sys-color-error': '#C22733',
    '--sys-color-error-container': '#FFE3E1',
    '--sys-color-on-error-container': '#AD202C',
    '--sys-color-positive': '#007644',
    '--sys-color-positive-container': '#D5F4DF',
    '--sys-color-on-positive-container': '#00663A',
    // Warning (amber): semantic "needs review / caution" color.
    // #9E5C00 clears WCAG AA for text on surface, surface-bright, and surface-dim.
    '--sys-color-warning': '#9E5C00',
    '--sys-color-warning-container': '#FFE7D1',
    '--sys-color-on-warning-container': '#8B5000',
    '--sys-color-black': '#000000',
    // Channel-format companion (R G B) so Tailwind's `/<opacity>` modifier works
    // on the `ui-black` token (e.g. scrims: `bg-ui-black/20`).
    '--sys-color-black-rgb': '0 0 0',
    '--sys-color-white': '#FFFFFF',
    // Tooltip: inverted from theme (dark bg + light text in light mode).
    '--sys-color-tooltip-surface': '#1A1A1A',
    '--sys-color-tooltip-on-surface': '#FCFBFA',
    // Elevation (shadow) colors
    '--sys-color-elevation-1': 'rgba(0, 0, 0, 0.05)',
    '--sys-color-elevation-2': 'rgba(0, 0, 0, 0.12)',
    // Accent colors
    '--sys-color-accent-container': '#E3F0FE',
    '--sys-color-accent-fixed': '#1B89E4',
    '--sys-color-accent': '#A9D0FA',
    // State layer colors (neutral on-surface opacity steps)
    '--sys-color-state-hover': 'rgba(0, 0, 0, 0.08)',
    '--sys-color-state-pressed': 'rgba(0, 0, 0, 0.12)',
    '--sys-color-state-focus': 'rgba(0, 0, 0, 0.10)',
    '--sys-color-state-disabled': 'rgba(0, 0, 0, 0.12)',
    '--sys-color-state-disabled-label': 'rgba(0, 0, 0, 0.38)',
    // Code colors (light variants).
    //
    // The `code-*` family below is intentionally dark in BOTH themes (a code
    // block should read as code wherever it lands), and several other
    // components depend on that. These `code-light-*` tokens are a SEPARATE,
    // opt-in palette for source shown on a light page (currently the coding
    // canvas's Code tab, via `TabbedCodeEditor`'s `light` prop). Adding tokens
    // rather than flipping the shared ones keeps that promise intact for
    // everyone else.
    //
    // Every syntax ink clears WCAG AA (>= 4.5:1) on the white background.
    '--sys-color-code-light-background': '#FFFFFF',
    '--sys-color-code-light-primary-text': '#212121',
    '--sys-color-code-light-grey-text': '#686868',
    '--sys-color-code-light-green-text': '#00763A',
    '--sys-color-code-light-purple-text': '#684DCA',
    '--sys-color-code-light-pink-text': '#AD3089',
    '--sys-color-code-light-yellow-text': '#915D00',
    '--sys-color-code-light-red-text': '#BA3034',
    // Code colors (dark code surface, WCAG AA >= 4.5:1 against code-background)
    '--sys-color-code-background': '#161616',
    '--sys-color-code-primary-text': '#F2F2F2',
    '--sys-color-code-grey-text': '#989898',
    '--sys-color-code-green-text': '#62D387',
    '--sys-color-code-purple-text': '#AFAAFF',
    '--sys-color-code-pink-text': '#FF9AD6',
    '--sys-color-code-yellow-text': '#FBCC4C',
    '--sys-color-code-red-text': '#FF847D',
  },
  dark: {
    '--color-ge-agents-grey': '#383838',
    '--color-ge-agents-on-grey': '#B8B8B8',
    '--color-ge-agents-teal': '#0B4139',
    '--color-ge-agents-on-teal': '#51D8C5',
    '--color-ge-agents-cyan': '#003F4B',
    '--color-ge-agents-on-cyan': '#44D4F1',
    '--color-ge-agents-blue': '#1C3B59',
    '--color-ge-agents-on-blue': '#94C8FF',
    '--color-ge-agents-violet': '#35355E',
    '--color-ge-agents-on-violet': '#BBBFFF',
    '--color-ge-agents-purple': '#482F56',
    '--color-ge-agents-on-purple': '#E1B2FF',
    '--color-ge-agents-pink': '#562C40',
    '--color-ge-agents-on-pink': '#FFABD2',
    '--color-ge-agents-red': '#5B2B2A',
    '--color-ge-agents-on-red': '#FFAFAC',
    '--color-ge-agents-orange': '#572F17',
    '--color-ge-agents-on-orange': '#FFB287',
    '--color-ge-agents-yellow': '#4A360D',
    '--color-ge-agents-on-yellow': '#F2BB4C',
    // System color roles (dark theme)
    '--sys-color-surface': '#111111',
    '--sys-color-surface-bright': '#222222',
    // Navigation rail container surface. Equal to surface-bright (the sidebar
    // role) in both modes; kept as its own token for the rail.
    '--sys-color-nav-rail-surface': '#222222',
    '--sys-color-surface-dim': '#191919',
    // Cool (blue-gray) surface family: dark-mode equivalents of the light
    // cool surfaces above. The container is a translucent light overlay (to
    // mirror the light theme's translucent tint approach) so cards/rows read
    // a step above the cool panel.
    '--sys-color-surface-cool': '#1C2127',
    '--sys-color-surface-cool-container': 'rgba(174, 206, 250, 0.09)',
    '--sys-color-on-surface': '#EAEAEA',
    '--sys-color-on-surface-variant': 'rgba(234, 234, 234, 0.60)',
    '--sys-color-on-surface-low': 'rgba(234, 234, 234, 0.12)',
    '--sys-color-error': '#FF7D7A',
    '--sys-color-error-container': '#451918',
    '--sys-color-on-error-container': '#FF928D',
    '--sys-color-positive': '#3FC67F',
    '--sys-color-positive-container': '#112C1C',
    '--sys-color-on-positive-container': '#57CE8C',
    // Warning (amber): semantic "needs review / caution" color.
    '--sys-color-warning': '#FDA74D',
    '--sys-color-warning-container': '#3F250A',
    '--sys-color-on-warning-container': '#FFB266',
    '--sys-color-black': '#000000',
    // Channel-format companion (R G B) so Tailwind's `/<opacity>` modifier works
    // on the `ui-black` token (e.g. scrims: `bg-ui-black/20`).
    '--sys-color-black-rgb': '0 0 0',
    '--sys-color-white': '#FFFFFF',
    // Tooltip surface: always light so the plain tooltip stands out in dark mode.
    // Its ink is the dark surface color, mirroring light mode (dark + surface).
    '--sys-color-tooltip-surface': '#F5F5F5',
    '--sys-color-tooltip-on-surface': '#111111',
    // Elevation (shadow) colors: dark mode uses stronger shadows than light so
    // the soft 0 0 20px glow still reads against a dark surface.
    '--sys-color-elevation-1': 'rgba(0, 0, 0, 0.30)',
    '--sys-color-elevation-2': 'rgba(0, 0, 0, 0.42)',
    // Accent colors
    '--sys-color-accent-container': '#0A3153',
    '--sys-color-accent-fixed': '#1B89E4',
    '--sys-color-accent': '#114777',
    // State layer colors (neutral on-surface opacity steps)
    '--sys-color-state-hover': 'rgba(255, 255, 255, 0.08)',
    '--sys-color-state-pressed': 'rgba(255, 255, 255, 0.12)',
    '--sys-color-state-focus': 'rgba(255, 255, 255, 0.10)',
    '--sys-color-state-disabled': 'rgba(255, 255, 255, 0.12)',
    '--sys-color-state-disabled-label': 'rgba(255, 255, 255, 0.38)',
    // Code colors (dark code surface)
    '--sys-color-code-background': '#191919',
    '--sys-color-code-primary-text': '#F2F2F2',
    '--sys-color-code-grey-text': '#989898',
    '--sys-color-code-green-text': '#62D387',
    '--sys-color-code-purple-text': '#AFAAFF',
    '--sys-color-code-pink-text': '#FF9AD6',
    '--sys-color-code-yellow-text': '#FBCC4C',
    '--sys-color-code-red-text': '#FF847D',
  },
};
