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
 * Guards the Playground's inline composer banner, AdkTrySwitcher, Body L sizing, and AdkCanvas header.
 */
import React, { useRef } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { listDeployments } from '../../../platform/core/hubMappers.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { deploymentName } from '../../../platform/core/format.ts';
import type { Deployment } from '../../../platform/core/adkTypes.ts';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { Canvas } from '../canvas/Canvas.tsx';
import { useCanvasTabs } from '../useCanvasTabs.ts';
import { expectHoverAnatomy } from '../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import {
  ACC_ENV_LOCAL,
  ACC_ENV_PROD,
  ACC_ENV_STAGING,
  ACC_ENV_TIER_UNSET,
  ACC_O30S_LOCAL_DETAIL,
  ADK_PLAYGROUND_CLOUD_PICK,
  ADK_PLAYGROUND_CLOUD_WHY,
  ADK_PLAYGROUND_CLOUD_WHY_LABEL,
  ADK_PLAYGROUND_NO_TARGET,
  ADK_TRY_BANNER_PROD_LIVE,
} from '../../../copy.ts';

afterEach(() => {
  cleanup();
});

type Props = React.ComponentProps<typeof PlaygroundComposer>;

const composer = (props: Partial<Props> = {}) =>
  render(
    <MemoryRouter>
      <PlaygroundComposer
        app="docs_qa_bot"
        source={{ kind: 'local' }}
        draft=""
        onDraftChange={vi.fn()}
        onSend={vi.fn()}
        running={false}
        onStop={vi.fn()}
        starters={[]}
        showStarters={false}
        composerRef={{ current: null }}
        onLeaveTry={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );

const bannerOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-composer-banner]');
const rowOf = (container: HTMLElement) => bannerOf(container)!.firstElementChild as HTMLElement;
const trySource: Props['source'] = { kind: 'try', deploymentId: 'd1', deploymentName: 'prod-engine', userId: 'u1' };

const prodEngine: Deployment = {
  id: 'd1',
  target: 'agent_runtime',
  region: 'us-central1',
  project: 'p',
  resourceName: 'projects/1/locations/us-central1/reasoningEngines/1',
  displayName: 'prod-engine',
  state: 'ready',
  labels: { env: 'prod' },
  matchesApp: true,
};

const stagingRun: Deployment = {
  id: 'd2',
  target: 'cloud_run',
  region: 'us-central1',
  project: 'p',
  resourceName: 'staging-run',
  displayName: 'staging-run',
  state: 'ready',
  labels: { env: 'staging' },
  matchesApp: true,
};

describe('AdkPlaygroundComposer banner and Body L sizing', () => {
  it('applies UI kit Body L sizing to the Playground composer textarea', () => {
    const { container } = composer();
    expect(container.querySelector('.acc-playground-composer')).not.toBeNull();
    const cssPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../index.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).toContain('.acc-playground-composer textarea');
    expect(css).toContain('var(--Font-size-Body-L, 17px)');
    expect(css).toContain('var(--Line-height-Body-L, 24px)');
  });

  it('draws a surface-dim tray 8px narrower than the box, tucked under it, with Choose a deployment + why hover card', () => {
    vi.useFakeTimers();
    try {
      const onChoose = vi.fn();
      const { container, getByRole } = composer({ cloudOnly: true, onChooseDeployment: onChoose });
      const banner = bannerOf(container)!;
      const bannerClasses = banner.className.split(/\s+/);
      expect(bannerClasses).toEqual(
        expect.arrayContaining(['mx-2', '-mb-7', 'rounded-t-[20px]', 'bg-ui-surface-dim', 'pt-3', 'pb-9', 'ps-4', 'pe-4']),
      );
      expect(bannerClasses).not.toContain('pb-10');
      const choose = getByRole('button', { name: ADK_PLAYGROUND_CLOUD_PICK });
      fireEvent.click(choose);
      expect(onChoose).toHaveBeenCalledTimes(1);

      const info = getByRole('button', { name: ADK_PLAYGROUND_CLOUD_WHY_LABEL });
      const why = ADK_PLAYGROUND_CLOUD_WHY.replace('{agent}', 'docs_qa_bot');
      expect(document.getElementById(info.getAttribute('aria-describedby')!)?.textContent).toBe(why);

      const card = () => document.querySelector<HTMLElement>('[data-composer-why-card]');
      const said = () => [card()?.querySelector('[data-hover-title]')?.textContent, card()?.querySelector('[data-hover-body]')?.textContent];
      fireEvent.pointerEnter(info, { pointerType: 'mouse' });
      expect(said()).toEqual([ADK_PLAYGROUND_CLOUD_WHY_LABEL, why]);
      expectHoverAnatomy(card()!.firstElementChild as HTMLElement);
      // The pointer can travel into the card and it stays (WCAG 1.4.13); while it shows it describes the button too.
      expect(card()!.className).not.toMatch(/pointer-events-none/);
      expect(info.getAttribute('aria-describedby')!.split(' ')).toContain(card()!.id);
      fireEvent.pointerLeave(info);
      for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(500));
      expect(card()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows no-target banner when cloudOnly has no deployment picker', () => {
    const { container } = composer({ cloudOnly: true });
    const banner = bannerOf(container)!;
    expect(banner.id).toBe('adk-cloud-none');
    expect(banner.textContent).toContain(ADK_PLAYGROUND_NO_TARGET.replace('{agent}', 'docs_qa_bot'));
  });

  it('holds an empty row while deploymentsPending is true for a try session, then shows AdkTrySwitcher', () => {
    const onSwitchDeployment = vi.fn();
    const onLeaveTry = vi.fn();
    const { container, rerender } = composer({
      source: { kind: 'try', deploymentId: 'd1', deploymentName: 'd1', userId: 'u1' },
      deploymentsPending: true,
      deployments: [],
      onLeaveTry,
      onSwitchDeployment,
    });
    expect(rowOf(container).childElementCount).toBe(0);

    rerender(
      <MemoryRouter>
        <PlaygroundComposer
          app="billing_assistant"
          source={trySource}
          deployments={[prodEngine, stagingRun]}
          deploymentsPending={false}
          offerLocal
          draft=""
          onDraftChange={vi.fn()}
          onSend={vi.fn()}
          running={false}
          onStop={vi.fn()}
          starters={[]}
          showStarters={false}
          composerRef={{ current: null }}
          onLeaveTry={onLeaveTry}
          onSwitchDeployment={onSwitchDeployment}
        />
      </MemoryRouter>,
    );

    const switcher = document.getElementById('adk-try-switcher')!;
    expect(switcher.textContent).toContain(ACC_ENV_PROD);
    expect(bannerOf(container)!.querySelector('[data-composer-banner-text]')?.textContent).toBe(ADK_TRY_BANNER_PROD_LIVE);
    expect(bannerOf(container)!.querySelector('[data-composer-banner-user]')?.textContent).toBe('u1');
    expect(document.getElementById('adk-cloud-why')).toBeNull();

    fireEvent.click(switcher);
    const options = [...document.querySelectorAll<HTMLButtonElement>('#adk-try-switcher-menu [data-env-option]')];
    expect(options.map((o) => o.getAttribute('data-env-option'))).toEqual(['local', 'prod', 'staging']);
    expect(options[0].textContent).toContain(ACC_ENV_LOCAL);
    expect(options[0].textContent).toContain(ACC_O30S_LOCAL_DETAIL);
    expect(options[1].textContent).toContain(ACC_ENV_PROD);
    expect(options[2].textContent).toContain(ACC_ENV_STAGING);

    fireEvent.click(options[2]);
    expect(onSwitchDeployment).toHaveBeenCalledWith('d2');

    fireEvent.click(switcher);
    const localOpt = document.querySelector<HTMLButtonElement>('#adk-try-switcher-menu [data-env-option="local"]')!;
    fireEvent.click(localOpt);
    expect(onLeaveTry).toHaveBeenCalledTimes(1);
  });

  it('names a hub Cloud Run deployment by its service name and an Agent Runtime deployment by agent + env (#1903)', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'pirate-prod-dogfood',
        env: 'prod',
        target: 'cloud_run',
        where: 'projects/acme-prod/locations/us-central1/services/pirate-prod-dogfood-prod',
        url: 'https://pirate-prod-dogfood-prod-123.us-central1.run.app',
        state: 'deployed',
        you_can: ['view', 'chat'],
        stage: 'Prod',
      },
      {
        agent: 'pirate-prod-dogfood',
        env: 'staging',
        target: 'agent_runtime',
        where: 'projects/acme-staging/locations/us-central1/reasoningEngines/9876543210',
        state: 'deployed',
        you_can: ['view', 'chat'],
        stage: 'Staging',
      },
    ];
    const hub = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });
    const res = await listDeployments(hub, 'pirate-prod-dogfood');
    const deployments = (res as { deployments: Deployment[] }).deployments;
    expect(deployments).toHaveLength(2);

    const [cr, ar] = deployments;
    expect(deploymentName(cr)).toBe('pirate-prod-dogfood-prod');
    expect(deploymentName(ar)).toBe('pirate-prod-dogfood (staging)');

    const { container } = composer({
      app: 'pirate-prod-dogfood',
      source: { kind: 'try', deploymentId: cr.id, deploymentName: deploymentName(cr), userId: 'local-user' },
      deployments,
      deploymentsPending: false,
      offerLocal: true,
    });
    expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_PROD);
    expect(bannerOf(container)!.querySelector('[data-composer-banner-text]')?.textContent).toBe(ADK_TRY_BANNER_PROD_LIVE);
    expect(bannerOf(container)!.querySelector('[data-composer-banner-user]')?.textContent).toBe('local-user');
  });

  it('lists multi-prod, custom, and unset-tier deployments in tier and manifest order without fixed placeholders', () => {
    const deployments: Deployment[] = [
      { ...stagingRun, id: 'd-legacy', env: 'legacy-qa', tier: null, labels: { env: 'legacy-qa' } },
      { ...stagingRun, id: 'd-qa', env: 'qa', tier: 'staging', order: 1, labels: { env: 'qa' } },
      { ...prodEngine, id: 'd-eu', env: 'eu-prod', tier: 'prod', order: 3, labels: { env: 'eu-prod' } },
      { ...prodEngine, id: 'd-us', env: 'us-prod', tier: 'prod', order: 2, labels: { env: 'us-prod' } },
    ];
    composer({
      source: { kind: 'try', deploymentId: 'd-us', deploymentName: 'us-prod', userId: 'u1' },
      deployments,
      deploymentsPending: false,
      offerLocal: false,
      onSwitchDeployment: vi.fn(),
    });
    const switcher = document.getElementById('adk-try-switcher')!;
    expect(switcher.textContent).toContain('us-prod');
    fireEvent.click(switcher);
    const options = [...document.querySelectorAll<HTMLButtonElement>('#adk-try-switcher-menu [data-env-option]')];
    expect(options.map((o) => o.getAttribute('data-env-option'))).toEqual(['us-prod', 'eu-prod', 'qa', 'legacy-qa']);
    expect(options[3].textContent).toContain(ACC_ENV_TIER_UNSET);
  });

  it('renders a pending banner without flashing Local while cloud-only deployments load', () => {
    const { container } = composer({
      source: { kind: 'local' },
      cloudOnly: true,
      deploymentsPending: true,
    });
    expect(bannerOf(container)).toBeTruthy();
    expect(document.getElementById('adk-try-switcher')).toBeNull();
  });

  it('places the Live caption above the environment banner so the banner tucks directly into the composer', () => {
    const { container } = composer({
      source: { kind: 'local' },
      live: {
        status: 'idle',
        micOn: false,
        micStarting: false,
        onStart: vi.fn(),
        onStop: vi.fn(),
        onToggleMic: vi.fn(),
      },
    });
    const liveStart = document.getElementById('adk-live-start')!;
    const banner = bannerOf(container)!;
    const composerBox = container.querySelector('.acc-playground-composer')!;
    expect(Boolean(liveStart.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(banner.nextElementSibling).toBe(composerBox);
  });
});

describe('AdkCanvas header polish', () => {
  it('leads directly with Event | Trace | Graph tabs + Fullscreen without a collapse square', () => {
    const onClose = vi.fn();
    const CanvasHost: React.FC = () => {
      const links = useRef({ runOf: () => undefined, eventOf: () => undefined });
      const canvas = useCanvasTabs('local||billing_assistant|s1', links);
      return <Canvas canvas={canvas} eventId={null} active="trace" onClose={onClose} app="billing_assistant" sessionId="s1" events={[]} local />;
    };
    render(
      <ThemeProvider>
        <PlatformQueryProvider queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <CanvasHost />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    expect(document.getElementById('adk-canvas-collapse-to-panel')).toBeNull();
    expect(screen.getAllByRole('tab').map((t) => t.id)).toEqual([
      'adk-canvas-tab-event',
      'adk-canvas-tab-trace',
      'adk-canvas-tab-graph',
    ]);
    const fsBtn = document.getElementById('adk-canvas-fullscreen')!;
    expect(fsBtn).toBeTruthy();
    fireEvent.click(fsBtn);
    expect(document.getElementById('adk-canvas')?.getAttribute('data-fullscreen')).toBe('true');
    fireEvent.click(document.getElementById('adk-canvas-close')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
