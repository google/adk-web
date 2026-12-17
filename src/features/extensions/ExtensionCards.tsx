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
 * One extension as one in-page card:
 * - `EXT_CARD_GRID`: flat 2-column auto-fill grid (`minmax(min(100%, 400px), 1fr)`), 16px gap (`gap-4`), sorted A to Z.
 * - `ExtensionTile`: 40px rounded-medium inset fill (`ACC_CARD_INSET_FILL`, no ring), 24px glyph in primary ink; or, for
 *   an extension with a brand logo of its own, that logo on a white tile with the card's hairline.
 * - `ExtensionCard`: 72px `ACC_CARD` button with product name (`ACC_CARD_TITLE`) over 1-line muted subtext (`tagline`
 *   when uninstalled; `"Installed on all agents"`, `"Installed on N agents"`, or `"Installed on <agent>"` when
 *   installed), plus sibling trailing controls (`data-acc-on-card=""`): the tonal `+` (`add_2`) before install, or a
 *   bare `check` once installed. In the drawer (`layout`) an
 *   installed card's check gives way on hover or focus inside it to the pin, which makes the extension its own Home tab
 *   (`push_pin`, `aria-pressed`, no limit), and the grip at the end; a pinned card keeps its filled pin at rest, left of the check,
 *   where the pin control sits on hover. No More menu: Remove is the details page's primary action. A notice puts the
 *   one `AlertBadge` on the tile.
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import {
  ACC_CARD,
  ACC_CARD_EDGE,
  ACC_CARD_INSET_FILL,
  ACC_CARD_MUTED,
  ACC_CARD_STATE_LAYER,
  ACC_CARD_TITLE,
} from '../../ui/shared/card.ts';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { AlertBadge } from '../../ui/shared/AlertBadge.tsx';
import { ACC_ELEVATION } from '../../ui/shared/elevation.ts';
import { PinGlyph } from '../../platform/navigation/RowPin.tsx';
import { GripIcon, REORDER_GRIP } from '../../sdk/patterns/connected-cards/reorderParts.tsx';
import {
  installScopeOfEntry,
  type MarketEntry,
} from '../../platform/extensions/marketplace.ts';
import {
  ACC_EXT_CARD_SCOPE_ALL_AGENTS,
  ACC_EXT_CARD_SCOPE_PER_AGENT,
  ACC_EXT_CARD_SCOPE_TOP_BAR,
  ACC_EXT_PIN_TAB_TIP,
  ACC_EXT_UNPIN_TAB_TIP,
  ACC_STATUS_MOVE_TIP,
  ADK_EXT_MARKET_INSTALL,
  ADK_EXT_MARKET_INSTALLED,
  accExtCardScopeAgent,
  accExtCardScopeAgents,
  accExtDrawerCardNotice,
  accExtPinTabLabel,
  accExtUnpinTabLabel,
  accExtInstallActionLabel,
  accStatusMove,
} from '../../copy.ts';

/** Builds concise installed scope + capability subtext for catalog cards (`Top bar · On N agents · Channels`). */
export function installedCardSubtext(entry: MarketEntry): string | null {
  if (!entry.installed || !entry.enabled) return null;
  const parts: string[] = [];
  if (entry.fleet) parts.push(ACC_EXT_CARD_SCOPE_TOP_BAR);
  const scope = installScopeOfEntry(entry);
  if (scope === 'all') {
    if (entry.binds) parts.push(ACC_EXT_CARD_SCOPE_PER_AGENT);
    else if (entry.fits !== 'none') parts.push(ACC_EXT_CARD_SCOPE_ALL_AGENTS);
  } else if (Array.isArray(scope) && scope.length === 1) {
    parts.push(accExtCardScopeAgent(scope[0]));
  } else if (Array.isArray(scope) && scope.length > 1) {
    parts.push(accExtCardScopeAgents(scope.length));
  }
  const adds = entry.slots[0]?.label;
  if (adds && !parts.includes(adds)) parts.push(adds);
  return parts.length > 0 ? parts.join(', ') : ADK_EXT_MARKET_INSTALLED;
}

/**
 * Flat two-up card grid: columns at least 400px wide (two on desktop, one under 816px),
 * 16px (`gap-4`) apart both ways; `auto-fill` keeps empty tracks so a single filtered card keeps its column width.
 */
export const EXT_CARD_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,400px),1fr))] gap-4';

const CARD_LIT = 'group-hover/ext:after:bg-ui-state-hover';
const ACTION = 'absolute end-4 top-1/2 z-[1] flex size-9 -translate-y-1/2 items-center justify-center';
/** The drawer's installed trailing run: the pin slot, then the end slot (check at rest, grip on hover), 36px each. */
const RUN = 'absolute end-4 top-1/2 z-[1] flex -translate-y-1/2 items-center';
const SLOT = 'relative flex size-9 items-center justify-center';
/** Shown at rest, gone on hover or focus inside the card (and on touch, where the controls always show). */
const AT_REST =
  'pointer-events-none absolute inset-0 flex items-center justify-center text-ui-on-surface group-hover/ext:opacity-0 group-focus-within/ext:opacity-0 [@media(hover:none)]:opacity-0';
/** Gone at rest, shown on hover or focus inside the card (always on touch). */
const ON_HOVER =
  'flex opacity-0 group-hover/ext:opacity-100 group-focus-within/ext:opacity-100 [@media(hover:none)]:opacity-100';

/** A logo's tile: white in both themes, with the card's hairline so it keeps its edge on a white card. */
const LOGO_FILL = `bg-[color:var(--sys-color-white)] ${ACC_CARD_EDGE}`;
/**
 * A logo's box in its tile: 80% of the tile's width and half its height, the logo fitted inside (`object-contain`). A
 * square mark comes out half the tile's height (20px of 40, 32px of 64), half its height clear on every side as the
 * brands ask (Arize Phoenix's brand README); a wordmark spans 80% of the width.
 */
const LOGO_BOX = 'h-1/2 w-4/5 object-contain';

/**
 * The extension's app-item tile, shared by `ExtensionCard`,
 * `ExtensionEntryCard`, the details page's header and the dialogs: 40px `rounded-medium` (the page's 64px `rounded-large`).
 * - The glyph: `ACC_CARD_INSET_FILL` with no border/ring and the 24px glyph (32px on the page) in primary `on-surface` ink.
 * - The extension's own brand logo (`entry.logo`, from `listing.yaml`), when it has one: `LOGO_FILL` (white, the card's
 *   hairline) with the logo in its own colors in `LOGO_BOX`. A brand mark is content, not chrome: never tinted.
 */
export const ExtensionTile: React.FC<{ entry: Pick<MarketEntry, 'icon' | 'logo'>; size?: 'card' | 'page' }> = ({ entry, size = 'card' }) => {
  // The details page's lockup is the card's, one size up: a 64px tile, its 32px glyph.
  const frame =
    size === 'page'
      ? 'flex size-16 shrink-0 items-center justify-center rounded-large'
      : 'flex size-10 shrink-0 items-center justify-center rounded-medium';
  return entry.logo ? (
    <span aria-hidden data-ext-tile={size === 'page' ? 'page' : ''} data-ext-tile-logo="" className={`${frame} ${LOGO_FILL}`}>
      <img src={entry.logo} alt="" draggable={false} className={LOGO_BOX} />
    </span>
  ) : (
    <span aria-hidden data-ext-tile={size === 'page' ? 'page' : ''} className={`${frame} ${ACC_CARD_INSET_FILL}`}>
      <Icon size={size === 'page' ? 32 : 24} className="text-ui-on-surface">
        {entry.icon}
      </Icon>
    </span>
  );
};

/** What a drawer card needs to pin as a tab and reorder. Without it the card shows the check alone. */
interface ExtensionCardLayout {
  pinned: boolean;
  onTogglePin: () => void;
  /** The grip's props from the reorder owner (`useReorder().handleProps`), or none while the search has text. */
  grip?: Record<string, unknown>;
  /** The id of the hidden "Drag, or press the arrow keys" hint the grip names as its description. */
  gripHintId?: string;
}

/** What the extension needs from the person (`useExtensionCatalog().notices`): the tile's badge and the name's addition. */
export interface ExtensionCardNotice {
  count: number;
  level: 'warn' | 'error';
  reason: string | null;
}

export interface ExtensionCardProps {
  idPrefix?: string;
  entry: MarketEntry;
  canMutate: boolean;
  canOpenInstall?: boolean;
  onOpen: (entry: MarketEntry, openerId: string) => void;
  /** The drawer's pin and grip for an installed card. */
  layout?: ExtensionCardLayout;
  notice?: ExtensionCardNotice | null;
  /** The reorder owner's item props for the card's `<li>` (`useReorder().itemProps`): its ref and drag state. */
  reorderItem?: Record<string, unknown>;
  style?: React.CSSProperties;
}

/** The card's face: the tile (with its badge) and the two lines. Shared by the card and its lifted copy. */
const CardFace: React.FC<{ entry: MarketEntry; subtext: string | null; notice?: ExtensionCardNotice | null; tileId?: string }> = ({
  entry,
  subtext,
  notice,
  tileId,
}) => (
  <span className="flex min-w-0 items-center gap-3">
    {/* The badge's ring takes the card's surface, and its hover layer while the card is hovered (`AlertBadge`). */}
    <span
      className="relative flex shrink-0 [--acc-badge-ring:var(--sys-color-surface-bright)] group-hover/ext:[--acc-badge-ring-layer:var(--sys-color-state-hover)]"
      data-ext-tile-box=""
    >
      <ExtensionTile entry={entry} />
      {notice && <AlertBadge id={tileId} count={notice.count} level={notice.level} on="tile" />}
    </span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className={cn('truncate', ACC_CARD_TITLE)}>{entry.name}</span>
      <span data-ext-subtext={subtext ? 'installed' : 'tagline'} className={cn('truncate', ACC_CARD_MUTED)}>
        {subtext ?? entry.tagline ?? entry.description}
      </span>
    </span>
  </span>
);

export const ExtensionCard: React.FC<ExtensionCardProps> = ({
  idPrefix = 'adk-extensions-hub',
  entry,
  canMutate,
  canOpenInstall,
  onOpen,
  layout,
  notice,
  reorderItem,
  style,
}) => {
  const active = entry.installed && entry.enabled;
  const cardId = `${idPrefix}-item-${entry.id}`;
  const installBtnId = `${idPrefix}-install-${entry.id}`;
  const installedLabel = installedCardSubtext(entry);
  const noticeText = notice ? accExtDrawerCardNotice(notice.count, notice.reason) : null;
  const named = [entry.name, installedLabel ?? (active ? ADK_EXT_MARKET_INSTALLED : null), noticeText].filter(Boolean).join(', ');
  const accessibleName = `${named}: ${entry.description}`;
  const showInstall = (canOpenInstall ?? canMutate) && Boolean(entry.command || entry.spec);
  const drawerRun = active && layout;

  return (
    <li
      {...reorderItem}
      className={cn('group/ext relative flex min-w-0', reorderItem?.className as string | undefined)}
      data-ext-card={entry.id}
      data-pinned={layout?.pinned ? '' : undefined}
      style={style}
    >
      <button
        id={cardId}
        type="button"
        data-ext-item=""
        data-installed={active ? '' : undefined}
        aria-label={accessibleName}
        onClick={() => onOpen(entry, cardId)}
        className={cn(ACC_CARD, ACC_CARD_STATE_LAYER, CARD_LIT, 'w-full text-left', ACC_FOCUS_RING)}
      >
        {/* The trailing run is two 36px slots in the drawer (pin, then check or grip), one elsewhere. */}
        <span className={cn('flex min-w-0', drawerRun ? 'pe-20' : 'pe-12')}>
          <CardFace entry={entry} subtext={installedLabel} notice={notice} tileId={`${cardId}-badge`} />
        </span>
      </button>
      {drawerRun ? (
        <span data-ext-action="layout" data-acc-on-card="" className={RUN}>
          <span className={SLOT} data-ext-pin-slot="">
            <span className={layout.pinned ? 'flex' : ON_HOVER}>
              <HeaderIconButton
                id={`${idPrefix}-pin-${entry.id}`}
                icon={<PinGlyph pinned={layout.pinned} />}
                label={layout.pinned ? accExtUnpinTabLabel(entry.name) : accExtPinTabLabel(entry.name)}
                tooltip={layout.pinned ? ACC_EXT_UNPIN_TAB_TIP : ACC_EXT_PIN_TAB_TIP}
                aria-pressed={layout.pinned}
                data-ext-pin={entry.id}
                onClick={layout.onTogglePin}
              />
            </span>
          </span>
          <span className={SLOT} data-ext-end-slot="">
            <span aria-hidden data-ext-check="" className={layout.grip ? AT_REST : 'pointer-events-none flex text-ui-on-surface'}>
              <Icon size={20}>check</Icon>
            </span>
            {layout.grip && (
              <span className={ON_HOVER}>
                <HeaderIconButton
                  id={`${idPrefix}-move-${entry.id}`}
                  icon={<GripIcon />}
                  label={accStatusMove(entry.name)}
                  tooltip={ACC_STATUS_MOVE_TIP}
                  aria-describedby={layout.gripHintId}
                  data-ext-grip={entry.id}
                  className={REORDER_GRIP}
                  {...layout.grip}
                />
              </span>
            )}
          </span>
        </span>
      ) : (
        <span data-ext-action={active ? 'check' : 'install'} data-acc-on-card="" className={ACTION}>
          {active ? (
            <span aria-hidden data-ext-check="" className="pointer-events-none flex text-ui-on-surface">
              <Icon size={20}>check</Icon>
            </span>
          ) : showInstall ? (
            <HeaderIconButton
              id={installBtnId}
              icon="add_2"
              tone="tonal"
              label={accExtInstallActionLabel(entry.name)}
              tooltip={ADK_EXT_MARKET_INSTALL}
              onClick={() => onOpen(entry, installBtnId)}
            />
          ) : null}
        </span>
      )}
    </li>
  );
};

/**
 * A drawer card lifted by its grip: the same face on a level-2 float (it rides over the drawer, itself a float), with the
 * grip at the end and no controls (as `MetricGrid`'s ghost).
 */
export const ExtensionCardLifted: React.FC<{ entry: MarketEntry; notice?: ExtensionCardNotice | null }> = ({ entry, notice }) => (
  <div aria-hidden data-ext-card-lifted={entry.id} className={cn(ACC_CARD, 'relative w-full', ACC_ELEVATION.overlay)}>
    <span className="flex min-w-0 pe-20">
      <CardFace entry={entry} subtext={installedCardSubtext(entry)} notice={notice} />
    </span>
    <span className={cn(RUN, 'text-ui-on-surface')}>
      <span className={SLOT} />
      <span className={SLOT}>
        <GripIcon />
      </span>
    </span>
  </div>
);

export interface ExtensionEntryCardProps {
  id: string;
  /** The extension's glyph, so the entry shares its extension's tile. */
  icon: string;
  /** The extension's brand logo (`MarketEntry.logo`), when it has one: the tile draws it in place of the glyph. */
  logo?: string;
  /** The entry's name, the title its page shows. */
  name: string;
  /** The page it opens ("Manager page"). */
  subtext: string;
  /** The accessible name. */
  label: string;
  onOpen: () => void;
  style?: React.CSSProperties;
}

/**
 * An extension's Builder or Manager entry as a card in the catalog's Installed section:
 * `ExtensionCard`'s frame, tile, type and trailing slot, the entry's name over the page it opens, and a bare
 * `chevron_right` in the slot, because a click opens that page instead of the extension's details.
 */
export const ExtensionEntryCard: React.FC<ExtensionEntryCardProps> = ({ id, icon, logo, name, subtext, label, onOpen, style }) => (
  <li className="group/ext relative flex min-w-0" data-ext-entry-card={id} style={style}>
    <button
      id={id}
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={cn(ACC_CARD, ACC_CARD_STATE_LAYER, CARD_LIT, 'w-full text-left', ACC_FOCUS_RING)}
    >
      <span className="flex min-w-0 items-center gap-3 pe-12">
        <ExtensionTile entry={{ icon, logo }} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn('truncate', ACC_CARD_TITLE)}>{name}</span>
          <span data-ext-subtext="entry" className={cn('truncate', ACC_CARD_MUTED)}>
            {subtext}
          </span>
        </span>
      </span>
    </button>
    <span aria-hidden data-ext-action="open" data-acc-on-card="" className={cn(ACTION, 'pointer-events-none text-ui-on-surface')}>
      <Icon size={20}>chevron_right</Icon>
    </span>
  </li>
);

