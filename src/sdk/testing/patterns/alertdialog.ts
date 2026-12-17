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

// The WAI-ARIA alert dialog pattern: the modal dialog rules, plus the message it points at with aria-describedby.

import type { PatternDefinition, PatternRule } from '../engine.ts';
import { locateModal, modalRules, referencedText } from './dialog.ts';

const base = modalRules('alertdialog');
const description: PatternRule = {
  id: 'description',
  title: 'The alert dialog points aria-describedby at its message',
  requires: ['open'],
  run(context) {
    const dialog = context.shared.dialog as HTMLElement;
    if (!referencedText(dialog, 'aria-describedby')) {
      context.fail('needs aria-describedby pointing at its message, so a screen reader reads it on open (APG alert dialog).', dialog);
    }
  },
};

export const pattern: PatternDefinition = {
  name: 'alertdialog',
  locate: (context) => locateModal(context, 'alertdialog'),
  // The description right after the name: the escape rule closes the dialog, so it runs last.
  rules: [...base.slice(0, 2), description, ...base.slice(2)],
};
