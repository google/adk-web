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

/**
 * Page, landing hero, and section title type roles.
 * Console page titles take `headline-large` (28px/36px, w350), centered landing heroes keep `display-medium`
 * (36px/44px, w320), and section titles take `headline-small` (20px/24px, w470).
 */

export type TitleRole =
  | 'body-medium-emphasized'
  | 'body-large-emphasized'
  | 'headline-small'
  | 'headline-medium'
  | 'headline-large'
  | 'display-small'
  | 'display-medium'
  | 'display-large';

export const ACC_PAGE_TITLE_TYPE_DEFAULT: TitleRole = 'headline-large';
export const ACC_HERO_TITLE_TYPE_DEFAULT: TitleRole = 'display-medium';
/** Every page section title (`ACC_SECTION_TITLE`, Builder and Manager views alike). */
export const ACC_SECTION_TITLE_TYPE_DEFAULT: TitleRole = 'headline-small';
