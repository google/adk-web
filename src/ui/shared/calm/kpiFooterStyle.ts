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
 * The Key metrics card footer style (C10 parity default: `"text"`). Bakes `'text'` (plain rows with no bar column) by default without shipping
 * prototype Fine-tune sliders or gear controls, while still allowing `'rows'` (3-column bar subgrid) where toggled
 * via `?kpiFooter=` or tests (`setAccKpiFooterStyle`).
 */
import { persistedChoice } from '../persistedChoice.ts';

export type KpiFooterStyle = 'rows' | 'text';
const ACC_KPI_FOOTER_STYLES: readonly KpiFooterStyle[] = ['rows', 'text'];
const ACC_KPI_FOOTER_STYLE_DEFAULT: KpiFooterStyle = 'text';
const ACC_KPI_FOOTER_STYLE_KEY = 'acc.kpiFooter';

const store = persistedChoice<KpiFooterStyle>(ACC_KPI_FOOTER_STYLE_KEY, ACC_KPI_FOOTER_STYLE_DEFAULT, ACC_KPI_FOOTER_STYLES);

const isStyle = (v: string | null): v is KpiFooterStyle => !!v && (ACC_KPI_FOOTER_STYLES as readonly string[]).includes(v);

const applyFromUrl = () => {
  if (typeof window === 'undefined') return;
  const hashQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const pageQuery = new URLSearchParams(window.location.search);
  const picked = hashQuery.get('kpiFooter') ?? pageQuery.get('kpiFooter');
  if (isStyle(picked)) store.set(picked);
};
applyFromUrl();

export const useKpiFooterStyle = (): KpiFooterStyle => store.use()[0];
export const setAccKpiFooterStyle = (next: KpiFooterStyle): void => store.set(isStyle(next) ? next : ACC_KPI_FOOTER_STYLE_DEFAULT);
