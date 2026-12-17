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
import {
  SDK_DEMO_MODAL_PLACE_BODY,
  SDK_DEMO_MODAL_PLACE_CANCEL,
  SDK_DEMO_MODAL_PLACE_CREATE,
  SDK_DEMO_MODAL_PLACE_HEADING,
  SDK_DEMO_MODAL_PLACE_OPEN,
  SDK_DEMO_MODAL_PLACE_PAGE,
  SDK_DEMO_MODAL_PLACE_TEXT,
  SDK_DEMO_MODAL_PLACE_TITLE,
} from '../../../copy/sdkStates.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Dialog } from '../../../ui/overlays/Dialog.tsx';
import { ACC_CARD } from '../../../ui/shared/card.ts';
import type { SdkDemo } from '../registry.ts';

/**
 * A modal over the page that pressed it: the action opens the kit Dialog from the page's own state,
 * so nothing navigates; the page keeps its scroll and content under the scrim, and Escape, the scrim or Cancel close the
 * dialog alone. Only a commit may move on (here Create just closes it).
 */
const ModalInPlaceDemo: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <div data-sdk-part="modal-in-place-page" className={ACC_CARD}>
      <div className="flex items-center justify-between gap-4">
        <h3 className="headline-small text-ui-on-surface">{SDK_DEMO_MODAL_PLACE_PAGE}</h3>
        <Button id="sdk-demo-modal-place-open" variant="tonal-kit" size="ui-small" onClick={() => setOpen(true)}>
          {SDK_DEMO_MODAL_PLACE_OPEN}
        </Button>
      </div>
      <p className="mt-2 body-medium text-ui-on-surface-variant">{SDK_DEMO_MODAL_PLACE_BODY}</p>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={SDK_DEMO_MODAL_PLACE_HEADING}
        animation="fade"
        actions={
          <>
            <Button variant="on-surface" size="ui-small" onClick={() => setOpen(false)}>
              {SDK_DEMO_MODAL_PLACE_CANCEL}
            </Button>
            <Button variant="tonal-dialog" size="ui-small" onClick={() => setOpen(false)}>
              {SDK_DEMO_MODAL_PLACE_CREATE}
            </Button>
          </>
        }
      >
        <p className="body-medium text-ui-on-surface-variant">{SDK_DEMO_MODAL_PLACE_TEXT}</p>
      </Dialog>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'modal-in-place',
  kind: 'behavior',
  family: 'popups',
  order: 11,
  title: SDK_DEMO_MODAL_PLACE_TITLE,
  helpers: ['Dialog', 'dialogPreset', 'snapshotPage', 'modalInPlaceFaults'],
  Component: ModalInPlaceDemo,
};
