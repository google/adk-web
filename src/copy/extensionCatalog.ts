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

// The Extensions catalog's two sections and its entry cards
// (`adk/extensions/ExtensionCatalog.tsx`).
// Re-exported from src/copy.ts: import it from there like any other string.

/** An entry card's subtext: the page the card opens ("Extension page"). */
export const accExtEntryPage = (_mode?: 'builder' | 'manager') => 'Extension page';

/** An entry card's accessible name ("AX, Extension page"). */
export const accExtEntryCardLabel = (name: string, page: string) => `${name}, ${page}`;
