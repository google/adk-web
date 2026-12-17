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

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { FleetMetricsDoc, MetricsDoc, SourceStatusDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createTestQueryWrapper } from '../../../platform/query/index.ts';
import type { ViewCardSpec } from '../../../platform/views/index.ts';
import { pointer, press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { PREVIEW_EDGES } from '../../../ui/shared/addSlot.ts';
import {
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CARD_MODAL_ADD_SUBMIT,
  ACC_CARD_MODAL_ADD_TITLE,
  ACC_CARD_MODAL_EDIT_TITLE,
  ACC_CARD_MODAL_FORMAT_LABEL,
  ACC_CARD_MODAL_PREVIEW_LABEL,
  ACC_CARD_MODAL_SAVE_SUBMIT,
  ACC_CARD_MODAL_SOURCE_LABEL,
  ACC_CM_KIND_BAR,
  ACC_CM_KIND_DONUT,
  ACC_CM_KIND_KPI,
  ACC_CM_KIND_LINE,
  ACC_CM_KIND_TABLE,
  ACC_CUSTOM_MODULE_BREAKDOWN,
  ACC_CUSTOM_MODULE_DATA_POINT,
  ACC_CUSTOM_MODULE_TITLE_FIELD,
  ACC_CUSTOM_SECTION_SOURCE_EXTENSIONS,
  ACC_VIEW_SOURCE_AGENTS_LABEL,
  ACC_VIEW_SOURCE_EVALS_LABEL,
  ACC_VIEW_SOURCE_FLEET_LABEL,
  ACC_VIEW_SOURCE_SIGNALS_LABEL,
  BUTTON_CANCEL,
} from '../../../copy.ts';
import { CardConfigModal, type CardConfigModalProps } from '../CardConfigModal.tsx';

const run = (step: () => Promise<void>) => act(step);

const MODAL_ID = 'test-card-modal';

const MON_BASIS = { kind: 'measured', source: 'cloud_monitoring', label: 'Cloud Monitoring' } as const;
const TRACE_BASIS = { kind: 'measured', source: 'cloud_trace', label: 'Cloud Trace' } as const;
const FULL_COVERAGE = { measured: 2, in_scope: 2 } as const;

const FLEET_DOC: FleetMetricsDoc = {
  schema: 'fleet-metrics/v1',
  range: '7d',
  start: '2026-12-01T00:00:00Z',
  end: '2026-12-07T00:00:00Z',
  notes: [],
  metrics: [
    {
      id: 'spend',
      label: 'Spend',
      unit: 'usd',
      kind: 'flow',
      value: 1240,
      basis: MON_BASIS,
      coverage: FULL_COVERAGE,
      series: [
        { start: '2026-12-01T00:00:00Z', value: 140 },
        { start: '2026-12-02T00:00:00Z', value: 180 },
        { start: '2026-12-03T00:00:00Z', value: 210 },
      ],
      by_model: [
        { key: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', value: 840 },
        { key: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', value: 400 },
      ],
    },
    {
      id: 'latency_p95',
      label: 'p95 latency',
      unit: 'ms',
      kind: 'percentile',
      value: 420,
      basis: TRACE_BASIS,
      coverage: FULL_COVERAGE,
      series: [
        { start: '2026-12-01T00:00:00Z', value: 390 },
        { start: '2026-12-02T00:00:00Z', value: 420 },
      ],
    },
    {
      id: 'error_rate',
      label: 'Error rate',
      unit: 'ratio',
      kind: 'ratio',
      value: 0.018,
      basis: MON_BASIS,
      coverage: FULL_COVERAGE,
    },
  ],
  agents: [
    {
      agent: 'billing_assistant',
      env: 'prod',
      values: {
        spend: {
          value: 840,
          basis: MON_BASIS,
          by_model: [{ key: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', value: 840 }],
        },
        error_rate: { value: 0.02, basis: MON_BASIS },
        latency_p95: { value: 420, basis: TRACE_BASIS },
      },
    },
    {
      agent: 'case_router',
      env: 'staging',
      values: {
        spend: {
          value: 400,
          basis: MON_BASIS,
          by_model: [{ key: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', value: 400 }],
        },
        error_rate: { value: 0.015, basis: MON_BASIS },
        latency_p95: { value: 380, basis: TRACE_BASIS },
      },
    },
  ],
};

const EXTENSION_METRICS_DOC: MetricsDoc = {
  schema: 'metrics/v1',
  window: '7d',
  notes: [],
  metrics: [
    {
      id: 'guardrail_blocks',
      label: 'Guardrail blocks',
      unit: 'count',
      aggregate: 'sum',
      total: 42,
      sources: [{ extension: 'policy-ext', label: 'Policy guard', fleet: null, total: 42 }],
    },
  ],
  rows: [
    { agent: 'billing_assistant', env: 'prod', extension: 'policy-ext', fleet: null, values: { guardrail_blocks: 30 } },
    { agent: 'case_router', env: 'staging', extension: 'policy-ext', fleet: null, values: { guardrail_blocks: 12 } },
  ],
};

const UNREADY_SOURCES_DOC: SourceStatusDoc = {
  schema: 'source-status/v1',
  notes: [],
  sources: [
    {
      id: 'cloud_monitoring',
      label: 'Cloud Monitoring',
      category: 'reliability',
      status: 'ready',
      feeds: ['fleet_metrics'],
      requirements: [],
    },
    {
      id: 'scc',
      label: 'Security Command Center',
      category: 'security',
      status: 'needs_setup',
      feeds: ['signals'],
      requirements: [],
    },
  ],
};

interface RenderOptions {
  readonly props?: Partial<CardConfigModalProps>;
  readonly hubMetrics?: MetricsDoc;
  readonly sourceStatus?: SourceStatusDoc;
  readonly querySource?: (source: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

function renderModal(opts: RenderOptions = {}) {
  const onClose = opts.props?.onClose ?? vi.fn();
  const onSave = opts.props?.onSave ?? vi.fn();
  const client = createFakeHubClient({
    ...(opts.hubMetrics ? { getMetrics: async () => opts.hubMetrics! } : {}),
    ...(opts.sourceStatus ? { listSources: async () => opts.sourceStatus! } : {}),
    ...(opts.querySource ? { querySource: opts.querySource as never } : {}),
  });
  const Wrapper = createTestQueryWrapper(client);
  const fullProps: CardConfigModalProps = {
    id: MODAL_ID,
    open: true,
    mode: 'add',
    onClose,
    onSave,
    sources: { fleet: FLEET_DOC },
    ...opts.props,
  };
  const view = render(
    <ThemeProvider>
      <Wrapper>
        <CardConfigModal {...fullProps} />
      </Wrapper>
    </ThemeProvider>,
  );
  return { ...view, onClose, onSave };
}

const el = (part: string) => document.getElementById(`${MODAL_ID}-${part}`)!;

const openSelect = async (part: string) => {
  await act(async () => el(part).focus());
  await press(document, 'ArrowDown', run);
};

const selectOptions = async (part: string): Promise<string[]> => {
  await openSelect(part);
  const labels = screen.getAllByRole('option').map((o) => o.textContent?.replace(/check$/, '').trim() ?? '');
  await press(document, 'Escape', run);
  return labels;
};

const pickSelect = async (part: string, name: RegExp) => {
  await openSelect(part);
  await pointer(screen.getByRole('option', { name }), {}, run);
};

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

describe('CardConfigModal', () => {
  it('renders Add mode with Module title at the top, no subtext/describe/size controls, dashed live preview, and commits a unique ViewCardSpec', () => {
    const { onSave, onClose } = renderModal({
      props: {
        mode: 'add',
        defaultMeasure: 'spend',
        takenTitles: ['Spend'],
      },
    });

    const dialog = screen.getByRole('dialog', { name: ACC_CARD_MODAL_ADD_TITLE });
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector('[data-dialog-lead]')).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-describe`)).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-width`)).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-height`)).toBeNull();
    expect(within(dialog).getAllByRole('radiogroup')).toHaveLength(1);
    expect(within(dialog).getByText(ACC_CARD_MODAL_SOURCE_LABEL)).toBeTruthy();
    expect(within(dialog).getByText(ACC_CUSTOM_MODULE_DATA_POINT)).toBeTruthy();
    expect(within(dialog).getByText(ACC_CUSTOM_MODULE_BREAKDOWN)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: BUTTON_CANCEL })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT })).toBeTruthy();

    // Module title sits at the top of the left pane, before Data source.
    const titleInput = el('title') as HTMLInputElement;
    const sourceControl = el('source');
    expect(titleInput.compareDocumentPosition(sourceControl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(titleInput.placeholder).toBe('Spend');

    // Right pane preview: dashed edge in Add mode, "Preview" mark, live reading from fleet doc, and no size badge.
    const previewPane = within(dialog).getByRole('region', { name: ACC_CARD_MODAL_PREVIEW_LABEL });
    expect(previewPane.querySelector('[data-card-config-size-badge]')).toBeNull();
    const previewWrap = previewPane.querySelector<HTMLElement>('[data-card-config-preview]')!;
    expect(previewWrap.getAttribute('data-card-config-preview')).toBe('kpi');
    expect(previewWrap.className.split(/\s+/)).toContain(PREVIEW_EDGES);
    expect(previewWrap.querySelector('[data-preview-word]')?.textContent).toBe(ACC_ADD_SECTION_PREVIEW_LABEL);
    expect(previewWrap.textContent).toContain('$1,240');

    fireEvent.click(within(dialog).getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = (onSave as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as ViewCardSpec;
    expect(saved.id).toMatch(/^cm-spend-2-/);
    expect(saved).toMatchObject({
      kind: 'kpi',
      metric: 'spend',
      width: 'third',
      rowSpan: 1,
      title: 'Spend 2',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pre-fills Edit mode from initialCard with solid preview and preserves id, width, and rowSpan on save', () => {
    const existing: ViewCardSpec = {
      id: 'card-spend-mix',
      kind: 'donut_share',
      metric: 'spend',
      groupBy: 'model',
      limit: 5,
      width: 'half',
      rowSpan: 2,
      title: 'Model spend mix',
    };
    const { onSave, onClose } = renderModal({
      props: {
        mode: 'edit',
        initialCard: existing,
      },
    });

    const dialog = screen.getByRole('dialog', { name: ACC_CARD_MODAL_EDIT_TITLE });
    expect(within(dialog).getByRole('button', { name: ACC_CARD_MODAL_SAVE_SUBMIT })).toBeTruthy();
    expect(dialog.querySelector('[data-dialog-lead]')).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-describe`)).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-width`)).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-height`)).toBeNull();

    // Controls pre-filled from existing card, with Module title at the top.
    expect((el('title') as HTMLInputElement).value).toBe('Model spend mix');
    expect(el('title').compareDocumentPosition(el('source')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(el('source').textContent).toContain(ACC_VIEW_SOURCE_FLEET_LABEL);
    expect(el('measure').textContent).toContain('Spend');
    expect(el('breakdown').textContent).toContain('Model');
    expect(el('format-donut_share').getAttribute('aria-checked')).toBe('true');

    // Preview is solid (no PREVIEW_EDGES, no Preview word, no size badge) and renders the Donut face.
    const previewWrap = dialog.querySelector<HTMLElement>('[data-card-config-preview]')!;
    expect(previewWrap.getAttribute('data-card-config-preview')).toBe('donut_share');
    expect(previewWrap.className.split(/\s+/)).not.toContain(PREVIEW_EDGES);
    expect(previewWrap.querySelector('[data-preview-word]')).toBeNull();
    expect(previewWrap.querySelector('[data-custom-module-face="donut_share"]')).toBeTruthy();
    expect(dialog.querySelector('[data-card-config-size-badge]')).toBeNull();

    // Edit format and title, then save; width and rowSpan remain preserved from initialCard.
    fireEvent.click(el('format-table'));
    fireEvent.change(el('title'), { target: { value: 'Spend table' } });

    fireEvent.click(within(dialog).getByRole('button', { name: ACC_CARD_MODAL_SAVE_SUBMIT }));

    expect(onSave).toHaveBeenCalledWith({
      id: 'card-spend-mix',
      kind: 'table',
      metric: 'spend',
      groupBy: 'model',
      limit: 5,
      width: 'half',
      rowSpan: 2,
      title: 'Spend table',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('filters Data point options when switching Data source and shows setup notice for unready backing sources', async () => {
    renderModal({
      hubMetrics: EXTENSION_METRICS_DOC,
      sourceStatus: UNREADY_SOURCES_DOC,
    });

    // Wait for extension metrics and source statuses to settle.
    await waitFor(async () => {
      const sources = await selectOptions('source');
      expect(sources).toEqual([
        ACC_VIEW_SOURCE_FLEET_LABEL,
        ACC_VIEW_SOURCE_AGENTS_LABEL,
        ACC_VIEW_SOURCE_SIGNALS_LABEL,
        ACC_CUSTOM_SECTION_SOURCE_EXTENSIONS,
      ]);
    });

    // Switch to Agents: picks Active agents and restricts Data point menu.
    await pickSelect('source', new RegExp(`^${ACC_VIEW_SOURCE_AGENTS_LABEL}$`));
    expect(el('measure').textContent).toContain('Active agents');
    expect(await selectOptions('measure')).toEqual(['Active agents']);
    expect(document.getElementById(`${MODAL_ID}-source-notice`)).toBeNull();

    // Switch to Signals: picks Open signals and displays setup notice because SCC needs setup.
    await pickSelect('source', new RegExp(`^${ACC_VIEW_SOURCE_SIGNALS_LABEL}$`));
    expect(el('measure').textContent).toContain('Open signals');
    expect(await selectOptions('measure')).toEqual(['Open signals']);
    await waitFor(() => {
      const notice = document.getElementById(`${MODAL_ID}-source-notice`);
      expect(notice?.textContent).toContain('Security Command Center');
    });

    // Switch to Extension metrics: picks the extension metric dynamically.
    await pickSelect('source', new RegExp(`^${ACC_CUSTOM_SECTION_SOURCE_EXTENSIONS}$`));
    expect(el('measure').textContent).toContain('Guardrail blocks');
    expect(await selectOptions('measure')).toEqual(['Guardrail blocks']);
  }, 30_000);

  it('updates valid Format options when switching Data point and Breakdown, with no weight shift on selection', async () => {
    renderModal();

    const formatGroup = screen.getByRole('radiogroup', { name: ACC_CARD_MODAL_FORMAT_LABEL });
    const formatNames = () =>
      within(formatGroup)
        .getAllByRole('radio')
        .map((r) => r.querySelector('span:last-child')?.textContent);

    // Spend + None -> Figure, Line
    expect(formatNames()).toEqual([ACC_CM_KIND_KPI, ACC_CM_KIND_LINE]);
    expect(el('format-kpi').getAttribute('aria-checked')).toBe('true');

    // Switch Breakdown to Model -> Bar, Donut, Table (auto-switches selection to Bar)
    await pickSelect('breakdown', /^Model$/);
    expect(formatNames()).toEqual([ACC_CM_KIND_BAR, ACC_CM_KIND_DONUT, ACC_CM_KIND_TABLE]);
    expect(el('format-bar_breakdown').getAttribute('aria-checked')).toBe('true');

    // Click Donut -> live preview switches to Donut face, and typography keeps body-small without emphasized weight.
    fireEvent.click(el('format-donut_share'));
    expect(el('format-donut_share').getAttribute('aria-checked')).toBe('true');
    expect(el('format-donut_share').className).toContain('body-small');
    expect(el('format-donut_share').className).not.toMatch(/emphasized|font-(?:medium|semibold|bold)/);
    expect(document.querySelector('[data-custom-module-face="donut_share"]')).toBeTruthy();

    // Switch Data point to Error rate (non-additive) + Agent -> Bar and Table only (no Donut).
    await pickSelect('measure', /^Error rate$/);
    await pickSelect('breakdown', /^Agent$/);
    expect(formatNames()).toEqual([ACC_CM_KIND_BAR, ACC_CM_KIND_TABLE]);
    expect(el('format-bar_breakdown').getAttribute('aria-checked')).toBe('true');
  }, 30_000);

  it('closes without saving when Cancel is clicked and respects defaultWidth on Add submit', () => {
    const { onSave, onClose } = renderModal({
      props: {
        allowedWidths: ['third', 'half', 'full'],
        defaultWidth: 'half',
      },
    });

    expect(screen.getByRole('textbox', { name: ACC_CUSTOM_MODULE_TITLE_FIELD })).toBeTruthy();
    expect(document.getElementById(`${MODAL_ID}-width`)).toBeNull();
    expect(document.getElementById(`${MODAL_ID}-height`)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Re-open with defaultWidth and submit -> persists defaultWidth and rowSpan 1.
    const submitted = renderModal({
      props: {
        allowedWidths: ['third', 'half', 'full'],
        defaultWidth: 'half',
      },
    });
    fireEvent.click(screen.getAllByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }).at(-1)!);
    expect(submitted.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        metric: 'spend',
        kind: 'kpi',
        width: 'half',
        rowSpan: 1,
      }),
    );
  });

  it('replaces stale source and measure fields when editing a Signals card into a Fleet metric while keeping size', async () => {
    const signalCard: ViewCardSpec = {
      id: 'sig-card-1',
      kind: 'donut_share',
      source: 'signals',
      measure: 'open_signals',
      metric: 'spend',
      groupBy: 'category',
      limit: 5,
      width: 'half',
      rowSpan: 2,
      title: 'Open signals by category',
    };
    const { onSave } = renderModal({
      props: {
        mode: 'edit',
        initialCard: signalCard,
      },
    });

    expect(el('source').textContent).toContain(ACC_VIEW_SOURCE_SIGNALS_LABEL);
    await pickSelect('source', new RegExp(`^${ACC_VIEW_SOURCE_FLEET_LABEL}$`));
    fireEvent.click(screen.getByRole('button', { name: ACC_CARD_MODAL_SAVE_SUBMIT }));

    expect(onSave).toHaveBeenCalledWith({
      id: 'sig-card-1',
      kind: 'kpi',
      metric: 'spend',
      width: 'half',
      rowSpan: 2,
      title: 'Spend',
    });
  }, 30_000);

  it('supports keyboard roving focus across the Format radiogroup', async () => {
    renderModal();

    // Format radiogroup: Spend + None -> Figure -> ArrowRight -> Line
    await act(async () => el('format-kpi').focus());
    await press(document, 'ArrowRight', run);
    expect(el('format-time_series').getAttribute('aria-checked')).toBe('true');
  });

  it('surfaces open and catalog sources when reported, previews via querySource, and saves canonical source + measure', async () => {
    const querySource = vi.fn(async (source: string) => ({
      schema: 'source-query/v1',
      source,
      range: '7d',
      start: '2026-12-01T00:00:00Z',
      end: '2026-12-07T00:00:00Z',
      measures: [
        source === 'ext.datadog'
          ? {
              id: 'slo_burn',
              label: 'SLO burn',
              kind: 'ratio',
              unit: 'ratio',
              value: 0.04,
              basis: { kind: 'reported', source: 'ext.datadog', label: 'Datadog' },
            }
          : {
              id: 'pass_rate',
              label: 'Eval pass rate',
              kind: 'ratio',
              unit: 'ratio',
              value: 0.94,
              basis: { kind: 'measured', source: 'eval', label: 'Eval runs' },
            },
      ],
      notes: [],
    }));

    const { onSave } = renderModal({
      props: { reported: true },
      sourceStatus: {
        schema: 'source-status/v1',
        notes: [],
        sources: [
          {
            id: 'ext.datadog',
            label: 'Datadog APM',
            kind: 'extension',
            category: 'reliability',
            status: 'ready',
            feeds: ['ext.datadog'],
            requirements: [],
            measures: [
              { id: 'slo_burn', label: 'SLO burn', kind: 'ratio', unit: 'ratio', dimensions: ['agent'] },
            ],
          },
        ],
      },
      querySource,
    });

    await waitFor(async () => {
      const sources = await selectOptions('source');
      expect(sources).toContain(ACC_VIEW_SOURCE_EVALS_LABEL);
      expect(sources).toContain('Datadog APM');
    });

    await pickSelect('source', /^Datadog APM$/);
    expect(el('measure').textContent).toContain('SLO burn');
    await waitFor(() => expect(querySource).toHaveBeenCalledWith('ext.datadog', expect.anything(), expect.anything()));
    await waitFor(() => expect(screen.getByRole('region', { name: ACC_CARD_MODAL_PREVIEW_LABEL }).textContent).toContain('4.0%'));

    fireEvent.click(screen.getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'ext.datadog',
        measure: 'slo_burn',
        kind: 'kpi',
      }),
    );
  }, 30_000);
});
