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


export {
  cookieValue,
  createCookieStorage,
  createLocalStorage,
  createMemoryStorage,
  createSessionStorage,
  isDataAttribute,
  scriptLiteral,
  SAVED_READER,
  type CookieStorageOptions,
  type StorageFailure,
  type StorageKind,
  type StorageOptions,
  type StorageScriptOptions,
  type StorageStatus,
  type ValueStorage,
} from './storage.ts';
export {
  applyPreferences,
  bindPreferences,
  createPreference,
  decodeVersioned,
  followIn,
  paintScheme,
  preferencesScript,
  urlParamOf,
  type ApplyPreferencesOptions,
  type Preference,
  type PreferenceChangeInit,
  type PreferenceLike,
  type PreferenceOptions,
  type PreferenceReason,
  type PreferenceState,
  type PreferenceStore,
  type SchemePaint,
} from './preference.ts';
export {
  ACC_COLOR_SCHEME,
  colorSchemeOf,
  createAccColorScheme,
  createColorScheme,
  type ColorScheme,
  type ColorSchemeOptions,
  type ColorSchemeState,
  type ColorSchemeValue,
  type SystemColorScheme,
} from './colorScheme.ts';
export {
  canHover,
  createPointerKind,
  isHoverPointer,
  pointerKindOf,
  type PointerHover,
  type PointerKind,
  type PointerKindOptions,
  type PointerKindState,
  type PointerPrecision,
} from './pointerKind.ts';
export {
  ACC_MEDIA_QUERIES,
  MEDIA_FEATURES,
  createMediaFeature,
  sharedQuery,
  type MediaFeature,
  type MediaFeatureOptions,
  type MediaFeatureState,
  type SharedQuery,
} from './mediaFeature.ts';
