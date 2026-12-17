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
import { createPortal } from 'react-dom';
import {
  SDK_DEMO_MENUBAR_LABEL,
  SDK_DEMO_MENUBAR_MENUS,
  SDK_DEMO_PAGE_ACTION,
  SDK_DEMO_PANEL_BODY,
  SDK_DEMO_PANEL_CLOSE,
  SDK_DEMO_PANEL_HEADING,
  SDK_DEMO_PANEL_OPEN,
  SDK_DEMO_POPOVER_APPLY,
  SDK_DEMO_POPOVER_FAILED,
  SDK_DEMO_POPOVER_HEADING,
  SDK_DEMO_POPOVER_MINE,
  SDK_DEMO_POPOVER_OPEN,
  SDK_DEMO_POPOVER_TITLE,
  SDK_POPUP_PHASES,
  sdkPopupPhase,
} from '../../../copy/sdkPopups.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Menu } from '../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../ui/menu/MenuItem.tsx';
import { ACC_FLOAT_SURFACE } from '../../../ui/shared/elevation.ts';
import { popoverPreset, sidePanelPreset } from '../../core/popups/presets.ts';
import { usePopup } from '../../react/usePopup.ts';
import { useRovingFocus } from '../../react/useRovingFocus.ts';
import type { SdkDemo } from '../registry.ts';

const TRIGGER =
  'inline-flex h-9 items-center rounded-full border border-ui-on-surface-low bg-ui-surface-bright px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const POPOVER = `${ACC_FLOAT_SURFACE} z-[1000] flex w-[260px] flex-col gap-3 rounded-medium p-4 text-ui-on-surface outline-none transition-opacity duration-100 data-[state=closing]:opacity-0 motion-reduce:transition-none`;
const HEADING = 'body-medium-emphasized text-ui-on-surface';
const CHECK_ROW = 'flex items-center gap-2 body-medium text-ui-on-surface';
const TONAL_BUTTON =
  'inline-flex h-8 items-center self-end rounded-full bg-ui-surface-dim px-3 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// The studio frame: 12px from the window's edges, surface-bright, 24px corners, a hairline, no shadow
// and no scrim.
const PANEL =
  'fixed bottom-3 right-3 top-3 z-[900] flex w-[320px] flex-col gap-3 rounded-large-max border border-ui-on-surface-low bg-ui-surface-bright p-6 text-ui-on-surface outline-none transition-opacity duration-150 data-[state=closing]:opacity-0 motion-reduce:transition-none';
const ICON_BUTTON =
  'absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const MENUBAR = 'inline-flex items-center gap-1 rounded-full border border-ui-on-surface-low p-1';
const MENUBAR_ITEM =
  'inline-flex h-8 items-center rounded-full px-3 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover aria-expanded:bg-ui-surface-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const READOUT = 'body-small text-ui-on-surface-variant';

/** A filter popover on `popoverPreset`: non-modal, placed under its trigger, focus in and back. */
const FilterPopover: React.FC = () => {
  const popup = usePopup(popoverPreset);
  return (
    <>
      <button type="button" {...popup.props('trigger')} className={TRIGGER} data-demo="popover-trigger">
        {SDK_DEMO_POPOVER_OPEN}
      </button>
      {popup.mounted &&
        createPortal(
          <div {...popup.props('content')} className={POPOVER} data-demo="popover">
            <h3 {...popup.props('title')} className={HEADING}>
              {SDK_DEMO_POPOVER_HEADING}
            </h3>
            <label className={CHECK_ROW}>
              <input type="checkbox" defaultChecked />
              {SDK_DEMO_POPOVER_FAILED}
            </label>
            <label className={CHECK_ROW}>
              <input type="checkbox" />
              {SDK_DEMO_POPOVER_MINE}
            </label>
            <button type="button" {...popup.props('close')} className={TONAL_BUTTON}>
              {SDK_DEMO_POPOVER_APPLY}
            </button>
          </div>,
          document.body,
        )}
      <span className={READOUT}>{sdkPopupPhase(SDK_DEMO_POPOVER_HEADING, SDK_POPUP_PHASES[popup.phase])}</span>
    </>
  );
};

/** A side panel on `sidePanelPreset`: no scrim, the page stays usable, Escape closes it only with focus inside. */
const DetailsPanel: React.FC = () => {
  const popup = usePopup(sidePanelPreset);
  return (
    <>
      <button type="button" {...popup.props('trigger')} className={TRIGGER} data-demo="panel-trigger">
        {SDK_DEMO_PANEL_OPEN}
      </button>
      <button type="button" className={TRIGGER} data-demo="page-action">
        {SDK_DEMO_PAGE_ACTION}
      </button>
      {popup.mounted &&
        createPortal(
          <aside {...popup.props('content')} className={PANEL} data-demo="panel">
            <h2 {...popup.props('title')} className="headline-small text-ui-on-surface pr-12">
              {SDK_DEMO_PANEL_HEADING}
            </h2>
            <p {...popup.props('description')} className="body-small text-ui-on-surface-variant">
              {SDK_DEMO_PANEL_BODY}
            </p>
            <button type="button" {...popup.props('close')} className={ICON_BUTTON} aria-label={SDK_DEMO_PANEL_CLOSE}>
              <Icon size={20} aria-hidden>
                close
              </Icon>
            </button>
          </aside>,
          document.body,
        )}
    </>
  );
};

type MenuKey = keyof typeof SDK_DEMO_MENUBAR_MENUS;
const MENUS = Object.keys(SDK_DEMO_MENUBAR_MENUS) as MenuKey[];

/**
 * A menubar (APG menubar): one Tab stop, ArrowLeft and ArrowRight across its items, and each item opens a kit Menu
 * with ArrowDown, Enter or Space; Escape closes the menu back to its item.
 */
const Menubar: React.FC = () => {
  const [open, setOpen] = useState<MenuKey | null>(null);
  const [anchors, setAnchors] = useState<Partial<Record<MenuKey, HTMLElement | null>>>({});
  const { itemProps } = useRovingFocus({ orientation: 'horizontal', loop: true });
  const anchorRef = (key: MenuKey) => (el: HTMLElement | null) => {
    if (el && anchors[key] !== el) setAnchors((prev) => ({ ...prev, [key]: el }));
  };
  return (
    <div role="menubar" aria-label={SDK_DEMO_MENUBAR_LABEL} className={MENUBAR} data-demo="menubar">
      {MENUS.map((key) => (
        <React.Fragment key={key}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === key ? 'true' : 'false'}
            className={MENUBAR_ITEM}
            {...itemProps(key, undefined, {
              ref: anchorRef(key),
              onClick: () => setOpen((current) => (current === key ? null : key)),
              onKeyDown: (event: React.KeyboardEvent) => {
                if (event.key !== 'ArrowDown') return;
                event.preventDefault();
                setOpen(key);
              },
            })}
          >
            {SDK_DEMO_MENUBAR_MENUS[key].label}
          </button>
          <Menu anchorEl={anchors[key] ?? null} open={open === key} onClose={() => setOpen(null)}>
            {SDK_DEMO_MENUBAR_MENUS[key].rows.map((row) => (
              <MenuItem key={row} headline={row} onClick={() => setOpen(null)} />
            ))}
          </Menu>
        </React.Fragment>
      ))}
    </div>
  );
};

/** A popover, a side panel and a menubar. */
export const PopoverDemo: React.FC = () => (
  <div className="flex flex-col gap-4" data-demo="popovers">
    <div className="flex flex-wrap items-center gap-3">
      <FilterPopover />
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <DetailsPanel />
    </div>
    <div>
      <Menubar />
    </div>
  </div>
);

export const demo: SdkDemo = {
  id: 'popover',
  kind: 'behavior',
  family: 'popups',
  order: 20,
  title: SDK_DEMO_POPOVER_TITLE,
  helpers: ['usePopup', 'popoverPreset', 'sidePanelPreset', 'bindPersistentLayer', 'popupTrigger', 'popupContent'],
  Component: PopoverDemo,
};
