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

import { OPTIONAL_HERO_FILES, OPTIONAL_LOGO_FILES } from '../optionalAssets.ts';

const PUBLIC_HERO_FILES = import.meta.glob<string>('./catalog/*/ui/hero.svg', {
  query: '?url',
  import: 'default',
  eager: true,
});

const PUBLIC_LOGO_FILES = import.meta.glob<string>('./catalog/*/ui/logo.{svg,png}', {
  query: '?url',
  import: 'default',
  eager: true,
});

/** Extension hero and brand logo asset URLs across public and optional internal catalogs. */
export const HERO_FILES: Readonly<Record<string, string>> = {
  ...PUBLIC_HERO_FILES,
  ...OPTIONAL_HERO_FILES,
};

export const LOGO_FILES: Readonly<Record<string, string>> = {
  ...PUBLIC_LOGO_FILES,
  ...OPTIONAL_LOGO_FILES,
};
