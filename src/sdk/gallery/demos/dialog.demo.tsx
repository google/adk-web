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
  SDK_DEMO_ALERT_BODY,
  SDK_DEMO_ALERT_CONFIRM,
  SDK_DEMO_ALERT_HEADING,
  SDK_DEMO_ALERT_OPEN,
  SDK_DEMO_DIALOG_BODY,
  SDK_DEMO_DIALOG_CANCEL,
  SDK_DEMO_DIALOG_FIELD,
  SDK_DEMO_DIALOG_FIELD_VALUE,
  SDK_DEMO_DIALOG_HEADING,
  SDK_DEMO_DIALOG_OPEN,
  SDK_DEMO_DIALOG_SAVE,
  SDK_DEMO_DIALOG_TITLE,
  SDK_POPUP_PHASES,
  sdkPopupLastReason,
  sdkPopupPhase,
} from '../../../copy/sdkPopups.ts';
import { ACC_ELEVATION } from '../../../ui/shared/elevation.ts';
import { alertDialogPreset, dialogPreset } from '../../core/popups/presets.ts';
import { usePopup } from '../../react/usePopup.ts';
import type { SdkDemo } from '../registry.ts';

const TRIGGER =
  'inline-flex h-9 items-center rounded-full border border-ui-on-surface-low bg-ui-surface-bright px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// The product dialog frame (the kit's FormDialog): the scrim (black 20% light, 32% dark), the 420px small surface with
// the extra large corners and the float glow, no close X on any step (Cancel in
// the footer closes it), and the Material 2 fade (75ms out). Above the page and below the menu layer, as the kit's
// `DIALOG_LAYER`.
const BACKDROP =
  'fixed inset-0 z-[30000] bg-ui-black/20 dark:bg-ui-black/[0.32] transition-opacity duration-75 ease-linear data-[state=closing]:opacity-0 motion-reduce:transition-none';
const VIEWPORT = 'fixed inset-0 z-[30000] flex items-center justify-center p-4';
const PANEL = `relative flex w-full max-w-[420px] max-h-[calc(100vh-64px)] flex-col overflow-hidden rounded-extra-large-max bg-ui-surface-bright text-ui-on-surface outline-none transition-opacity duration-75 ease-linear data-[state=closing]:opacity-0 motion-reduce:transition-none ${ACC_ELEVATION.float}`;
// Header 24px from the top and sides with the lead 4px under the title (dialogs.06, .07); body 16px under it
// (dialogs.08); footer actions 16px from the edges, 8px apart (dialogs.10).
const HEADER = 'flex flex-col gap-1 px-6 pt-6';
const HEADING = 'headline-small text-ui-on-surface';
const LEAD = 'body-medium text-ui-on-surface-variant';
const CONTENT = 'flex flex-col gap-6 px-6 pt-4';
const ALERT_BODY = 'body-medium text-ui-on-surface-variant px-6 pt-4';
const FIELD_LABEL = 'flex flex-col gap-1 body-small text-ui-on-surface-variant';
const FIELD =
  'h-10 rounded-small border border-ui-on-surface-low bg-transparent px-3 body-medium text-ui-on-surface outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const FOOTER = 'flex justify-end gap-2 p-4';
const TEXT_BUTTON =
  'inline-flex h-9 items-center rounded-full px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const TONAL_BUTTON =
  'inline-flex h-9 items-center rounded-full bg-ui-surface-dim px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const DANGER_BUTTON =
  'inline-flex h-9 items-center rounded-full bg-ui-error px-4 body-medium text-ui-surface-bright ui-state-layer transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const READOUT = 'flex flex-col gap-1 body-small text-ui-on-surface-variant';

/** A modal dialog on `dialogPreset`: the trap, the inert page, the scroll lock and focus return come with it. */
const RenameDialog: React.FC<{ onReason: (reason: string) => void }> = ({ onReason }) => {
  const popup = usePopup(dialogPreset, { onOpenChange: (_open, details) => onReason(details.reason) });
  return (
    <>
      <button type="button" {...popup.props('trigger')} className={TRIGGER} data-demo="dialog-trigger">
        {SDK_DEMO_DIALOG_OPEN}
      </button>
      {popup.mounted &&
        createPortal(
          <>
            <div {...popup.props('backdrop')} className={BACKDROP} />
            <div {...popup.props('viewport')} className={VIEWPORT}>
              <div {...popup.props('content')} className={PANEL} data-demo="dialog">
                <header className={HEADER}>
                  <h2 {...popup.props('title')} className={HEADING}>
                    {SDK_DEMO_DIALOG_HEADING}
                  </h2>
                  <p {...popup.props('description')} className={LEAD}>
                    {SDK_DEMO_DIALOG_BODY}
                  </p>
                </header>
                <div className={CONTENT}>
                  <label className={FIELD_LABEL}>
                    {SDK_DEMO_DIALOG_FIELD}
                    <input className={FIELD} defaultValue={SDK_DEMO_DIALOG_FIELD_VALUE} />
                  </label>
                </div>
                <div className={FOOTER}>
                  <button type="button" {...popup.props('close', { key: 'cancel' })} className={TEXT_BUTTON}>
                    {SDK_DEMO_DIALOG_CANCEL}
                  </button>
                  <button type="button" className={TONAL_BUTTON} onClick={() => popup.api.close('close-press')}>
                    {SDK_DEMO_DIALOG_SAVE}
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body,
        )}
      <p className={READOUT}>{sdkPopupPhase(SDK_DEMO_DIALOG_HEADING, SDK_POPUP_PHASES[popup.phase])}</p>
    </>
  );
};

/** An alert dialog on `alertDialogPreset`: a press outside does not close it; the confirm is filled with the error role. */
const DeleteAlert: React.FC<{ onReason: (reason: string) => void }> = ({ onReason }) => {
  const popup = usePopup(alertDialogPreset, { onOpenChange: (_open, details) => onReason(details.reason) });
  return (
    <>
      <button type="button" {...popup.props('trigger')} className={TRIGGER} data-demo="alert-trigger">
        {SDK_DEMO_ALERT_OPEN}
      </button>
      {popup.mounted &&
        createPortal(
          <>
            <div {...popup.props('backdrop')} className={BACKDROP} />
            <div {...popup.props('viewport')} className={VIEWPORT}>
              <div {...popup.props('content')} className={PANEL} data-demo="alertdialog">
                <header className={HEADER}>
                  <h2 {...popup.props('title')} className={HEADING}>
                    {SDK_DEMO_ALERT_HEADING}
                  </h2>
                </header>
                {/* With no other content the lead is the body, 16px under the title (dialogs.07). */}
                <p {...popup.props('description')} className={ALERT_BODY}>
                  {SDK_DEMO_ALERT_BODY}
                </p>
                <div className={FOOTER}>
                  <button type="button" {...popup.props('close', { key: 'cancel' })} className={TEXT_BUTTON} data-sdk-autofocus="">
                    {SDK_DEMO_DIALOG_CANCEL}
                  </button>
                  <button type="button" className={DANGER_BUTTON} onClick={() => popup.api.close('close-press')}>
                    {SDK_DEMO_ALERT_CONFIRM}
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
};

/** Both dialogs, and the reason the last one changed. */
export const DialogDemo: React.FC = () => {
  const [reason, setReason] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4" data-demo="dialogs">
      <div className="flex flex-wrap items-center gap-3">
        <RenameDialog onReason={setReason} />
        <DeleteAlert onReason={setReason} />
      </div>
      {reason ? <p className={READOUT}>{sdkPopupLastReason(reason)}</p> : null}
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'dialog',
  kind: 'behavior',
  family: 'popups',
  order: 10,
  title: SDK_DEMO_DIALOG_TITLE,
  helpers: ['usePopup', 'dialogPreset', 'alertDialogPreset', 'createModal', 'popupBackdrop', 'popupViewport', 'popupTitle', 'popupDescription', 'popupClose'],
  Component: DialogDemo,
};
