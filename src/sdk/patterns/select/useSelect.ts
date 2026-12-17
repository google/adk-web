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

// The select's behavior moved to the React tier (`src/sdk/react/useSelect.ts`), so the kit's own value
// pickers can use it under the layer rule. This path stays for the pattern's own files and older imports.

export { SELECT_ALIGN_END, SELECT_ALIGN_START, useSelect } from '../../react/useSelect.ts';
export type { SelectController, SelectOption, SelectPlacement, SelectValue, UseSelectOptions } from '../../react/useSelect.ts';
