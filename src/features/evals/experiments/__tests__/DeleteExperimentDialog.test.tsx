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

import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { EvalExperimentRecord, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';
import { DeleteExperimentDialog } from '../DeleteExperimentDialog.tsx';
import { savedExperimentKey, useSavedExperiment, useSavedExperiments, type SavedExperiment } from '../savedExperiments.ts';

const RECORD: EvalExperimentRecord = {
  experiment_id: 'exp-1',
  display_name: 'Baseline Compare',
  dataset_id: 'billing',
  dataset_version: 'v-1',
  baseline_run_id: 'r1',
  run_ids: ['r1', 'r2'],
  created_at: '2026-09-04T00:00:00Z',
  updated_at: '2026-09-04T00:00:00Z',
};

const EXPERIMENT: SavedExperiment = {
  id: 'exp-1',
  name: 'Baseline Compare',
  dataset: 'billing',
  datasetName: 'billing',
  version: 'v-1',
  runs: [],
  baseline: null,
  updated: '2026-09-04T00:00:00Z',
  invalid: null,
};

afterEach(() => {
  cleanup();
  toast.dismiss();
});

describe('DeleteExperimentDialog', () => {
  it('cancels and clears active saved experiment without triggering a 404 detail refetch after delete', async () => {
    let deleted = false;
    const getEvalExperiment = vi.fn(async () => RECORD);
    const listEvalExperiments = vi.fn(async () => ({
      schema: 'eval-experiments-list/v1' as const,
      agent: 'hub_agent',
      experiments: deleted ? [] : [RECORD],
      notes: [],
    }));
    const deleteEvalExperiment = vi.fn(async () => {
      deleted = true;
      return { schema: 'eval-experiment-delete/v1' as const, deleted: true, experiment_id: 'exp-1' };
    });
    const hub = createFakeHubClient({
      transport: 'http',
      getEvalExperiment,
      listEvalExperiments,
      deleteEvalExperiment,
    } as Partial<HubClient>);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const Harness: React.FC<{ startFromList?: boolean }> = ({ startFromList = false }) => {
      const [activeId, setActiveId] = useState<string | null>('exp-1');
      const [open, setOpen] = useState(true);
      const list = useSavedExperiments('hub_agent');
      const fromList = startFromList ? list.data?.find((e) => e.experiment_id === activeId) : undefined;
      const needSingle = Boolean(activeId && (!startFromList || (!fromList && !list.isLoading)));
      const detail = useSavedExperiment(needSingle ? 'hub_agent' : '', needSingle ? activeId : null);
      return (
        <>
          <output data-testid="state">{detail.data?.experiment_id ?? (fromList?.experiment_id || 'none')}</output>
          <DeleteExperimentDialog
            app="hub_agent"
            experiment={open ? EXPERIMENT : null}
            onClose={() => setOpen(false)}
            onDeleted={() => setActiveId(null)}
          />
        </>
      );
    };

    render(
      <PlatformQueryProvider client={hub} queryClient={qc}>
        <Harness />
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('exp-1'));
    expect(getEvalExperiment).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteEvalExperiment).toHaveBeenCalledWith('hub_agent', 'exp-1'));
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('none'));
    expect(getEvalExperiment).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(qc.getQueryData(savedExperimentKey('hub_agent', 'exp-1'))).toBeUndefined());
  });

  it('clears active saved list view before pruning list cache so getEvalExperiment is not triggered', async () => {
    let deleted = false;
    const getEvalExperiment = vi.fn(async () => RECORD);
    const listEvalExperiments = vi.fn(async () => ({
      schema: 'eval-experiments-list/v1' as const,
      agent: 'hub_agent',
      experiments: deleted ? [] : [RECORD],
      notes: [],
    }));
    const deleteEvalExperiment = vi.fn(async () => {
      deleted = true;
      return { schema: 'eval-experiment-delete/v1' as const, deleted: true, experiment_id: 'exp-1' };
    });
    const hub = createFakeHubClient({
      transport: 'http',
      getEvalExperiment,
      listEvalExperiments,
      deleteEvalExperiment,
    } as Partial<HubClient>);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const ListHarness: React.FC = () => {
      const [activeId, setActiveId] = useState<string | null>('exp-1');
      const [open, setOpen] = useState(true);
      const list = useSavedExperiments('hub_agent');
      const fromList = activeId ? list.data?.find((e) => e.experiment_id === activeId) : undefined;
      const needSingle = Boolean(activeId && !fromList && !list.isLoading);
      useSavedExperiment(needSingle ? 'hub_agent' : '', needSingle ? activeId : null);
      return (
        <>
          <output data-testid="state">{fromList?.experiment_id ?? 'none'}</output>
          <DeleteExperimentDialog
            app="hub_agent"
            experiment={open ? EXPERIMENT : null}
            onClose={() => setOpen(false)}
            onDeleted={() => setActiveId(null)}
          />
        </>
      );
    };

    render(
      <PlatformQueryProvider client={hub} queryClient={qc}>
        <ListHarness />
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('exp-1'));
    expect(getEvalExperiment).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteEvalExperiment).toHaveBeenCalledWith('hub_agent', 'exp-1'));
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('none'));
    expect(getEvalExperiment).not.toHaveBeenCalled();
  });
});
