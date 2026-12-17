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

// An extension card's subtext is one concise tagline that never truncates; its accessible name keeps the full description.
// Its tile draws the extension's own brand logo on white when it has one, else the glyph on the inset fill.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { keys } from '../../../platform/core/state.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { ExtensionCard, ExtensionEntryCard, ExtensionTile } from '../ExtensionCards.tsx';
import { ACC_CARD_EDGE, ACC_CARD_INSET_FILL } from '../../../ui/shared/card.ts';
import { accExtEntryCardLabel, accExtEntryPage } from '../../../copy.ts';
import { EXT_TAGLINES, MARKETPLACE_CATALOG, marketEntries, type MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { ExtensionHostProvider } from '../../../platform/extensions/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
/** The narrowest the drawer resizes to is 384 px, which fits 30 characters of Body S subtext after the tile and action. */
const TAGLINE_MAX = 30;

const renderAt = (ui: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  client.setQueryData(keys.apps, ['billing_assistant']);
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ExtensionHostProvider>
        <ThemeProvider>
          <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>{ui}</MemoryRouter>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
};

beforeEach(() => {
  resetAccModeForTests();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

const listed = () => marketEntries({ specs: [], hub: [], apps: ['billing_assistant'], adkAgents: ['billing_assistant'] });

describe('extension taglines (EXT_TAGLINES)', () => {
  it('keeps every tagline short, in sentence case and without a trailing period, so a card never truncates it', () => {
    for (const [id, text] of Object.entries(EXT_TAGLINES)) {
      expect(text.length, id).toBeGreaterThan(0);
      expect(text.length, `${id}: "${text}"`).toBeLessThanOrEqual(TAGLINE_MAX);
      expect(text, id).not.toMatch(/[.!]$/);
      expect(text, id).toBe(text.trim());
      expect(text[0], id).toBe(text[0].toUpperCase());
    }
  });

  it('names a tagline for every catalog entry and no id that matches none', () => {
    const entries = listed();
    for (const c of MARKETPLACE_CATALOG) {
      const id = c.names[0];
      expect(EXT_TAGLINES[id], `${id} has no tagline`).toBeTruthy();
      expect(EXT_TAGLINES[id].length).toBeLessThan(c.description.length);
    }
    const known = new Set([...MARKETPLACE_CATALOG.flatMap((c) => c.names), ...entries.map((e) => e.id)]);
    for (const id of Object.keys(EXT_TAGLINES)) expect(known.has(id), `${id} matches no extension`).toBe(true);
  });
});

describe('ExtensionCard subtext', () => {
  it('shows the tagline when present and keeps the full description in the accessible name', () => {
    const entry = { ...listed().find((e) => e.id === 'adk')!, installed: false, enabled: false };
    renderAt(
      <ul>
        <ExtensionCard entry={entry} canMutate={false} onOpen={() => {}} />
      </ul>,
    );
    const card = document.getElementById('adk-extensions-hub-item-adk')!;
    const sub = card.querySelector('[data-ext-subtext]')!;
    expect(sub.textContent).toBe(EXT_TAGLINES.adk);
    expect(card.textContent).not.toContain(entry.description);
    expect(card.getAttribute('aria-label')).toContain(entry.description);
  });
});

describe('ExtensionTile ([extension logo])', () => {
  const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/);
  const WHITE = 'bg-[color:var(--sys-color-white)]';

  it("draws an extension's own logo on a white tile with the card's hairline, in place of the glyph", () => {
    const { container } = render(<ExtensionTile entry={{ icon: 'anchor', logo: '/brand/logo.svg' }} />);
    const tile = container.querySelector('[data-ext-tile]')!;
    expect(tile.hasAttribute('data-ext-tile-logo')).toBe(true);
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(classes(tile)).toEqual(expect.arrayContaining(['size-10', 'rounded-medium', WHITE, ...ACC_CARD_EDGE.split(' ')]));
    expect(classes(tile)).not.toContain(ACC_CARD_INSET_FILL);
    const img = tile.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/brand/logo.svg');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('draggable')).toBe('false');
    expect(classes(img)).toEqual(expect.arrayContaining(['h-1/2', 'w-4/5', 'object-contain']));
    expect(tile.textContent).toBe('');
  });

  it("keeps the page tile's size and corner with a logo", () => {
    const { container } = render(<ExtensionTile entry={{ icon: 'anchor', logo: '/brand/logo.png' }} size="page" />);
    const tile = container.querySelector('[data-ext-tile="page"]')!;
    expect(classes(tile)).toEqual(expect.arrayContaining(['size-16', 'rounded-large', WHITE]));
    expect(tile.querySelector('img')?.getAttribute('src')).toBe('/brand/logo.png');
  });

  it('without a logo keeps the glyph on the inset fill', () => {
    const { container } = render(<ExtensionTile entry={{ icon: 'forum' }} />);
    const tile = container.querySelector('[data-ext-tile]')!;
    expect(tile.hasAttribute('data-ext-tile-logo')).toBe(false);
    expect(classes(tile)).toEqual(expect.arrayContaining(['size-10', 'rounded-medium', ACC_CARD_INSET_FILL]));
    expect(classes(tile)).not.toContain(WHITE);
    expect(tile.querySelector('img')).toBeNull();
    expect(tile.textContent).toContain('forum');
  });

  it("an entry card draws its extension's logo", () => {
    const page = accExtEntryPage('builder');
    const { container } = render(
      <ul>
        <ExtensionEntryCard id="entry" icon="memory" logo="/brand/logo.svg" name={page} subtext={page} label={accExtEntryCardLabel(page, page)} onOpen={() => {}} />
      </ul>,
    );
    expect(container.querySelector('[data-ext-tile-logo] img')?.getAttribute('src')).toBe('/brand/logo.svg');
  });

  it('renders logo tiles only when a catalog entry provides a logo, falling back to the glyph for ADK', () => {
    const adkEntry = listed().find((e) => e.id === 'adk')!;
    const { container: adkContainer } = render(<ExtensionTile entry={adkEntry} />);
    const adkTile = adkContainer.querySelector('[data-ext-tile]');
    expect(adkTile?.hasAttribute('data-ext-tile-logo')).toBe(false);
    expect(classes(adkTile!)).toContain(ACC_CARD_INSET_FILL);
    const custom = { icon: 'hub', logo: '/ext/custom.svg' } satisfies Pick<MarketEntry, 'icon' | 'logo'>;
    const { container } = render(<ExtensionTile entry={custom} />);
    expect(container.querySelector('[data-ext-tile-logo] img')?.getAttribute('src')).toBe('/ext/custom.svg');
  });
});
