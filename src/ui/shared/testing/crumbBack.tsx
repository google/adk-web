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
 * Test helper: the top bar's Back as a page's sub-view sees it. A page draws no back link of its
 * own, so a page test renders this beside the page and presses it to take the sub-view's way up, as the bar's Back does.
 * It carries the bar's Back id, so a page that hands Back focus finds it.
 */
import React from 'react';
import { BUTTON_BACK } from '../../../copy.ts';
import { ACC_BREADCRUMB_BACK_ID, useBreadcrumbSubviewOf } from '../tabs/breadcrumbSubview.ts';

export const CrumbBack: React.FC = () => {
  const sub = useBreadcrumbSubviewOf();
  if (!sub) return null;
  return <button type="button" id={ACC_BREADCRUMB_BACK_ID} aria-label={BUTTON_BACK} onClick={() => sub.onBack()} />;
};
