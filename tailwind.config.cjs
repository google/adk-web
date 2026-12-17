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

/** @type {import('tailwindcss').Config} */
function accSmoothRadius(api) {
  var EXTENT = 'var(--acc-corner-extent, 1)';
  var SHAPE = 'var(--acc-corner-shape, round)';
  var TL = ['border-top-left-radius', 'corner-top-left-shape'];
  var TR = ['border-top-right-radius', 'corner-top-right-shape'];
  var BR = ['border-bottom-right-radius', 'corner-bottom-right-shape'];
  var BL = ['border-bottom-left-radius', 'corner-bottom-left-shape'];
  var SS = ['border-start-start-radius', 'corner-start-start-shape'];
  var SE = ['border-start-end-radius', 'corner-start-end-shape'];
  var EE = ['border-end-end-radius', 'corner-end-end-shape'];
  var ES = ['border-end-start-radius', 'corner-end-start-shape'];
  var utilities = {
    'rounded': [['border-radius', 'corner-shape']],
    'rounded-s': [SS, ES],
    'rounded-e': [SE, EE],
    'rounded-t': [TL, TR],
    'rounded-r': [TR, BR],
    'rounded-b': [BR, BL],
    'rounded-l': [TL, BL],
    'rounded-ss': [SS],
    'rounded-se': [SE],
    'rounded-ee': [EE],
    'rounded-es': [ES],
    'rounded-tl': [TL],
    'rounded-tr': [TR],
    'rounded-br': [BR],
    'rounded-bl': [BL],
  };
  function smooth(value) {
    var v = String(value).trim();
    if (v === 'inherit') return { radius: v, shape: 'inherit' };
    if (/%$/.test(v)) return { radius: v, shape: 'round' };
    var m = /^([\d.]+)(px|rem|em)?$/.exec(v);
    if (!m) return { radius: 'calc((' + v + ') * ' + EXTENT + ')', shape: SHAPE };
    var n = Number(m[1]);
    var unit = m[2] || 'px';
    if (n === 0) return { radius: v, shape: null };
    if ((unit === 'px' ? n : n * 16) >= 999) return { radius: v, shape: 'round' };
    return { radius: 'calc(' + n + unit + ' * ' + EXTENT + ')', shape: SHAPE };
  }
  Object.keys(utilities).forEach(function (name) {
    var util = {};
    util[name] = function (value) {
      var s = smooth(value);
      var css = {};
      utilities[name].forEach(function (pair) {
        css[pair[0]] = s.radius;
        if (s.shape) css[pair[1]] = s.shape;
      });
      return css;
    };
    api.matchUtilities(util, { values: api.theme('borderRadius') });
  });
}

module.exports = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx,js,jsx}',
    '!./src/**/__tests__/**',
    '!./src/**/*.test.{ts,tsx,js,jsx}',
    // The SDK gallery and test helpers ship in no `vite build` (App.tsx loads the gallery only when
    // `import.meta.env.DEV`), so their classes stay out of the production stylesheet. The dev server keeps them.
    ...(process.env.NODE_ENV === 'production' ? ['!./src/sdk/gallery/**', '!./src/sdk/testing/**'] : []),
  ],
  darkMode: 'class',
  corePlugins: { borderRadius: false },
  plugins: [accSmoothRadius],
  theme: {
    extend: {
      screens: {
        'bp800': '800px',
      },
      borderRadius: {
        'extra-small': '0.25rem', // 4px
        'small': '0.5rem', // 8px
        'medium': '0.75rem', // 12px
        'large': '1rem', // 16px
        'large-increased': '1.25rem', // 20px
        'large-max': '1.5rem', // 24px
        'extra-large': '1.75rem', // 28px
        'extra-large-increased': '2rem', // 32px
        'extra-large-max': '2.5rem', // 40px
        'extra-extra-large': '3rem', // 48px
        'extra-extra-large-increased': '3.5rem', // 56px
        'card': 'var(--acc-card-corner, 1.5rem)', // C10 baked default: 24px (large-max)
      },
      fontFamily: {
        'google-code': ['"Google Sans Code"', 'Menlo', 'Monaco', '"Courier New"', 'monospace'],
        'google-flex': ['"Google Sans Flex"', 'sans-serif'],
      },
      transitionTimingFunction: {
        'standard': 'cubic-bezier(0.2, 0.0, 0, 1.0)',
        'standard-accelerate': 'cubic-bezier(0.3, 0.0, 1, 1)',
        'standard-decelerate': 'cubic-bezier(0, 0, 0, 1)',
        'emphasized': 'cubic-bezier(0.2, 0.0, 0, 1.0)',
        'emphasized-accelerate': 'cubic-bezier(0.3, 0.0, 0.8, 0.15)',
        'emphasized-decelerate': 'cubic-bezier(0.05, 0.7, 0.1, 1.0)',
        'emphasized-spring-decelerate': 'cubic-bezier(0.34, 1.56, 0.64, 1)',
        'emphasized-spring-accelerate': 'cubic-bezier(0.68, -0.55, 0.26, 1.55)',
        'standard-spring-decelerate': 'cubic-bezier(0.18, 0.89, 0.32, 1.28)',
        'standard-spring-accelerate': 'cubic-bezier(0.6, -0.28, 0.735, 0.045)',
      },
      transitionDuration: {
        'short1': '50ms',
        'short2': '100ms',
        'short3': '150ms',
        'short4': '200ms',
        'medium1': '250ms',
        'medium2': '300ms',
        'medium3': '350ms',
        'medium4': '400ms',
        'long1': '450ms',
        'long2': '500ms',
        'long3': '550ms',
        'long4': '600ms',
        'extra-long1': '700ms',
        'extra-long2': '800ms',
        'extra-long3': '900ms',
        'extra-long4': '1000ms',
      },
      boxShadow: {
        'elevation-1': 'var(--shadow-elevation-1)',
        'elevation-2': 'var(--shadow-elevation-2)',
        'elevation-3': 'var(--shadow-elevation-3)',
        'elevation-4': 'var(--shadow-elevation-4)',
        'elevation-5': 'var(--shadow-elevation-5)',
        // Ambient elevation glow using theme-aware elevation-1 and elevation-2
        // tokens (colors-ge.ts), so dark mode gets the stronger shadow it needs.
        'ui-1': '0 0 20px 0 var(--sys-color-elevation-1)',
        'ui-2': '0 0 20px 0 var(--sys-color-elevation-2)',
      },
      colors: {
        'cyan-40': '#00687C',
        'purple-40': 'var(--color-purple-40)',
        primary: 'var(--color-primary)',
        'on-primary': 'var(--color-on-primary)',
        'primary-container': 'var(--color-primary-container)',
        'on-primary-container': 'var(--color-on-primary-container)',
        secondary: 'var(--color-secondary)',
        'on-secondary': 'var(--color-on-secondary)',
        'secondary-container': 'var(--color-secondary-container)',
        'on-secondary-container': 'var(--color-on-secondary-container)',
        tertiary: 'var(--color-tertiary)',
        'on-tertiary': 'var(--color-on-tertiary)',
        'tertiary-container': 'var(--color-tertiary-container)',
        'on-tertiary-container': 'var(--color-on-tertiary-container)',
        error: 'var(--color-error)',
        'on-error': 'var(--color-on-error)',
        'error-container': 'var(--color-error-container)',
        'on-error-container': 'var(--color-on-error-container)',
        background: 'var(--color-background)',
        'on-background': 'var(--color-on-background)',
        surface: 'var(--color-surface)',
        'on-surface': 'var(--color-on-surface)',
        'surface-variant': 'var(--color-surface-variant)',
        'on-surface-variant': 'var(--color-on-surface-variant)',
        outline: 'var(--color-outline)',
        'outline-variant': 'var(--color-outline-variant)',
        shadow: 'var(--color-shadow)',
        scrim: 'var(--color-scrim)',
        'inverse-surface': 'var(--color-inverse-surface)',
        'inverse-on-surface': 'var(--color-inverse-on-surface)',
        'inverse-primary': 'var(--color-inverse-primary)',
        'surface-tint': 'var(--color-surface-tint)',
        'surface-dim': 'var(--color-surface-dim)',
        'surface-bright': 'var(--color-surface-bright)',
        'surface-container-lowest': 'var(--color-surface-container-lowest)',
        'surface-container-low': 'var(--color-surface-container-low)',
        'surface-container': 'var(--color-surface-container)',
        'surface-container-high': 'var(--color-surface-container-high)',
        'surface-container-highest': 'var(--color-surface-container-highest)',
        'primary-fixed': 'var(--color-primary-fixed)',
        'on-primary-fixed': 'var(--color-on-primary-fixed)',
        'primary-fixed-dim': 'var(--color-primary-fixed-dim)',
        'on-primary-fixed-variant': 'var(--color-on-primary-fixed-variant)',
        'secondary-fixed': 'var(--color-secondary-fixed)',
        'on-secondary-fixed': 'var(--color-on-secondary-fixed)',
        'secondary-fixed-dim': 'var(--color-secondary-fixed-dim)',
        'on-secondary-fixed-variant': 'var(--color-on-secondary-fixed-variant)',
        'tertiary-fixed': 'var(--color-tertiary-fixed)',
        'on-tertiary-fixed': 'var(--color-on-tertiary-fixed)',
        'tertiary-fixed-dim': 'var(--color-tertiary-fixed-dim)',
        'on-tertiary-fixed-variant': 'var(--color-on-tertiary-fixed-variant)',

        /* Custom tokens */
        'ui-surface': 'var(--sys-color-surface)',
        'ui-surface-bright': 'var(--sys-color-surface-bright)',
        'ui-nav-rail-surface': 'var(--sys-color-nav-rail-surface)',
        'ui-surface-dim': 'var(--sys-color-surface-dim)',
        'ui-surface-cool': 'var(--sys-color-surface-cool)',
        'ui-surface-cool-container': 'var(--sys-color-surface-cool-container)',
        'ui-accent': 'var(--sys-color-accent)',
        'ui-accent-container': 'var(--sys-color-accent-container)',
        'ui-error': 'var(--sys-color-error)',
        'ui-error-container': 'var(--sys-color-error-container)',
        'ui-positive': 'var(--sys-color-positive)',
        'ui-positive-container': 'var(--sys-color-positive-container)',
        'ui-warning': 'var(--sys-color-warning)',
        'ui-warning-container': 'var(--sys-color-warning-container)',
        'ui-on-surface': 'var(--sys-color-on-surface)',
        'ui-on-surface-variant': 'var(--sys-color-on-surface-variant)',
        'ui-on-surface-low': 'var(--sys-color-on-surface-low)',
        'ui-state-hover': 'var(--sys-color-state-hover)',
        'ui-state-pressed': 'var(--sys-color-state-pressed)',
        'ui-state-disabled': 'var(--sys-color-state-disabled)',
        'ui-state-disabled-label': 'var(--sys-color-state-disabled-label)',
        'ui-black': 'rgb(var(--sys-color-black-rgb) / <alpha-value>)',
        'ui-tooltip-surface': 'var(--sys-color-tooltip-surface)',
        'ui-tooltip-on-surface': 'var(--sys-color-tooltip-on-surface)',
        'home-prompt-1': 'var(--color-home-prompt-1)',
        'home-prompt-2': 'var(--color-home-prompt-2)',
        'ge-agents-grey': 'var(--color-ge-agents-grey)',
        'ge-agents-on-grey': 'var(--color-ge-agents-on-grey)',
        'ge-agents-teal': 'var(--color-ge-agents-teal)',
        'ge-agents-on-teal': 'var(--color-ge-agents-on-teal)',
        'ge-agents-cyan': 'var(--color-ge-agents-cyan)',
        'ge-agents-on-cyan': 'var(--color-ge-agents-on-cyan)',
        'ge-agents-blue': 'var(--color-ge-agents-blue)',
        'ge-agents-on-blue': 'var(--color-ge-agents-on-blue)',
        'blue-95': '#E7F2FF',
        'ge-agents-violet': 'var(--color-ge-agents-violet)',
        'ge-agents-on-violet': 'var(--color-ge-agents-on-violet)',
        'ge-agents-purple': 'var(--color-ge-agents-purple)',
        'ge-agents-on-purple': 'var(--color-ge-agents-on-purple)',
        'ge-agents-pink': 'var(--color-ge-agents-pink)',
        'ge-agents-on-pink': 'var(--color-ge-agents-on-pink)',
        'ge-agents-red': 'var(--color-ge-agents-red)',
        'ge-agents-on-red': 'var(--color-ge-agents-on-red)',
        'ge-agents-orange': 'var(--color-ge-agents-orange)',
        'ge-agents-on-orange': 'var(--color-ge-agents-on-orange)',
        'ge-agents-yellow': 'var(--color-ge-agents-yellow)',
        'ge-agents-on-yellow': 'var(--color-ge-agents-on-yellow)',

        /* Opacity-based tokens */
        'on-surface-8': 'rgba(var(--color-on-surface-rgb), 0.08)',
        'on-surface-10': 'rgba(var(--color-on-surface-rgb), 0.10)',
        'on-surface-12': 'rgba(var(--color-on-surface-rgb), 0.12)',
        'on-surface-16': 'rgba(var(--color-on-surface-rgb), 0.16)',
        'on-surface-38': 'rgba(var(--color-on-surface-rgb), 0.38)',
        'on-surface-variant-8': 'rgba(var(--color-on-surface-variant-rgb), 0.08)',
        'on-surface-variant-10': 'rgba(var(--color-on-surface-variant-rgb), 0.10)',
        'on-surface-variant-16': 'rgba(var(--color-on-surface-variant-rgb), 0.16)',
        'outline-8': 'rgba(var(--color-outline-rgb), 0.08)',
        'outline-10': 'rgba(var(--color-outline-rgb), 0.10)',
        'outline-16': 'rgba(var(--color-outline-rgb), 0.16)',
        'outline-variant-8': 'rgba(var(--color-outline-variant-rgb), 0.08)',
        'outline-variant-10': 'rgba(var(--color-outline-variant-rgb), 0.10)',
        'outline-variant-16': 'rgba(var(--color-outline-variant-rgb), 0.16)',
        'surface-8': 'rgba(var(--color-surface-rgb), 0.08)',
        'surface-10': 'rgba(var(--color-surface-rgb), 0.10)',
        'surface-16': 'rgba(var(--color-surface-rgb), 0.16)',
        'surface-40': 'rgba(var(--color-surface-rgb), 0.40)',
        'primary-8': 'rgba(var(--color-primary-rgb), 0.08)',
        'primary-10': 'rgba(var(--color-primary-rgb), 0.10)',
        'primary-16': 'rgba(var(--color-primary-rgb), 0.16)',
        'primary-24': 'rgba(var(--color-primary-rgb), 0.24)',
        'on-primary-8': 'rgba(var(--color-on-primary-rgb), 0.08)',
        'on-primary-10': 'rgba(var(--color-on-primary-rgb), 0.10)',
        'on-primary-16': 'rgba(var(--color-on-primary-rgb), 0.16)',
        'on-secondary-8': 'rgba(var(--color-on-secondary-container-rgb), 0.08)',
        'on-secondary-10': 'rgba(var(--color-on-secondary-container-rgb), 0.10)',
        'on-secondary-16': 'rgba(var(--color-on-secondary-container-rgb), 0.16)',
        'secondary-8': 'rgba(var(--color-secondary-rgb), 0.08)',
        'secondary-10': 'rgba(var(--color-secondary-rgb), 0.10)',
        'secondary-16': 'rgba(var(--color-secondary-rgb), 0.16)',
      },
    },
  },
};
