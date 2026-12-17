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

import { elevationTokens } from './elevation-gm3.ts';
import { geColors } from './colors-ge.ts';

export type ThemePalette = { [cssVar: string]: string };

export interface Theme {
  key: string;
  displayName: string;
  light: ThemePalette;
  dark: ThemePalette;
}

const defaultTheme: Theme = {
  key: 'default',
  displayName: 'Default',
  light: {
    '--color-primary': '#0065B0',
    '--color-on-primary': '#FFFFFF',
    '--color-secondary': '#166A9C',
    '--color-on-secondary': '#FFFFFF',
    '--color-secondary-container': '#C5E5FF',
    '--color-on-secondary-container': '#0D4263',
    '--color-error': '#C22733',
    '--color-background': '#FCFBFA',
    '--color-surface': '#FCFBFA',
    '--color-on-surface': '#1C1C1C',
    '--color-on-surface-variant': '#4A4A4A',
    '--color-outline': '#757575',
    '--color-outline-variant': '#C6C6C6',
    '--color-inverse-surface': '#2E2E2E',
    '--color-inverse-on-surface': '#F3F3F2',
    '--color-surface-container-low': '#F5F4F3',
    '--color-surface-container-high': '#EAE9E8',
    '--color-surface-container-highest': '#E0DFDE',
    '--color-selection-background': '#C7E1FD',
    '--color-selection-text': '#121212',
    ...elevationTokens.light,
    ...geColors.light,
  },
  dark: {
    '--color-primary': '#99C9FC',
    '--color-on-primary': '#062D50',
    '--color-secondary': '#9ACFF8',
    '--color-on-secondary': '#0D334C',
    '--color-secondary-container': '#134B6E',
    '--color-on-secondary-container': '#C5E5FF',
    '--color-error': '#FEB4AF',
    '--color-background': '#111111',
    '--color-surface': '#111111',
    '--color-on-surface': '#EAEAEA',
    '--color-on-surface-variant': '#C6C6C6',
    '--color-outline': '#8E8E8E',
    '--color-outline-variant': '#4A4A4A',
    '--color-inverse-surface': '#EAEAEA',
    '--color-inverse-on-surface': '#111111',
    '--color-surface-container-low': '#1C1C1C',
    '--color-surface-container-high': '#282828',
    '--color-surface-container-highest': '#323232',
    '--color-selection-background': '#305477',
    '--color-selection-text': '#F2F2F2',
    ...elevationTokens.dark,
    ...geColors.dark,
  },
};

export const themes: { [key: string]: Theme } = {
  default: defaultTheme,
};
