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
 * Unreported KPI card helper: renders `"–"` and `"Not reported by the hub"` cleanly
 * when the Hub does not yet serve a telemetry family, without fabricating values.
 */
import { ACC_AGENT_STAT_NONE, ACC_HUB_FOOTER_NONE } from '../../../../copy.ts';
import type { Status } from '../../../../platform/shared/calm/StatusCard.tsx';

export const unreported = (status: Status): Status => {
  if (status.footer && !status.footerChart) {
    return {
      ...status,
      value: ACC_AGENT_STAT_NONE,
      detail: undefined,
      footer: {
        label: status.footer.label,
        rows: [],
        empty: ACC_HUB_FOOTER_NONE,
        kind: status.footer.kind,
      },
      footerChart: undefined,
      foot: undefined,
      onClick: undefined,
      actionLabel: undefined,
    };
  }
  return {
    ...status,
    value: ACC_AGENT_STAT_NONE,
    detail: undefined,
    footer: undefined,
    footerChart: {
      label: status.footerChart?.label ?? status.footer?.label ?? status.title,
      kind: status.footerChart?.kind ?? 'line',
      points: [],
      caption: ACC_HUB_FOOTER_NONE,
      unreported: true,
    },
    foot: undefined,
    onClick: undefined,
    actionLabel: undefined,
  };
};
