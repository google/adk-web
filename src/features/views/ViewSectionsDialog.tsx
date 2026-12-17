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
 * A view's Edit dialog: the onboarding's pick-and-order rows over the view's
 * sections, a thin wrapper on `PickOrderDialog`. Checked is shown, the order is the view's; Save
 * writes the view's layout (`viewLayoutStore`), and Reset to default brings back the spec's order with every section
 * shown (a Save at the spec's own layout stores nothing). The same dialog serves default, custom and pinned views (a
 * pinned view's sections come from its derived spec). It opens in place, from the tab's menu (`ViewTabMenu`), which
 * keys it per opening, so the draft starts from what the view shows.
 *
 * The rows stand in the page's order. Builder's own Agents stands on the band's ground (`bandSectionOf`)
 * as a section of the view's one stack: its row keeps its check (show or hide) and has no
 * grip, and another row moves past it in both directions, as the section does on the page (`locked`).
 *
 * A section the person added (every section of a custom view, a section added to a default or pinned view) can be
 * deleted from its row: its Delete (the inline delete's idle trash, `InlineDeleteGlyph`, named "Delete <section>" as on the
 * section's header) shows on the row's hover and focus (the list's `removeLabel`), takes the row out of the draft, and Save deletes the section through the one delete with its toast
 * and Undo (`deleteSectionsWithUndo`, as the section header's Delete); Cancel drops the delete. A default or pinned
 * view's own sections keep only their check: hiding is how they leave.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { PickOrderDialog } from '../../platform/shared/PickOrderDialog.tsx';
import {
  SECTION_TITLE_MAX,
  deleteSectionsWithUndo,
  isOwnSection,
  resetViewLayout,
  saveCustomView,
  setViewHidden,
  setViewHiddenAll,
  setViewOrder,
  useViewHidden,
  useViewOrder,
  useViewSections,
  type ViewSpec,
} from '../../platform/views/index.ts';
import {
  ACC_VIEW_RENAME_FIELD,
  ACC_VIEW_SECTIONS_LEAD,
  ACC_VIEW_SECTIONS_LIST,
  ACC_VIEW_SECTIONS_MIN,
  accSectionDeleteLabel,
  accViewSectionsTitle,
} from '../../copy.ts';
import { focusAfterRemoval } from '../../sdk/patterns/toast/removeForUndo.ts';
import { InlineDeleteGlyph } from '../../ui/shared/InlineDeleteButton.tsx';
import { homeGroupTitleId } from '../fleet/index.ts';
import { sectionLabel } from './sectionRegistry.tsx';

export const ViewSectionsDialog: React.FC<{ view: ViewSpec; open: boolean; onClose: () => void }> = ({ view, open, onClose }) => {
  const base = view.category === 'extension' ? view.sections : undefined;
  const all = useViewSections(view.id, base);
  // Rows the person deleted in this draft: gone from the list until Save deletes them, back on Cancel.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const sections = useMemo(() => all.filter((s) => !removed.has(s.id)), [all, removed]);
  const allIds = useMemo(() => all.map((s) => s.id), [all]);
  const ids = useMemo(() => sections.map((s) => s.id), [sections]);
  const order = useViewOrder(view.id, allIds);
  const hidden = useViewHidden(view.id);
  const shown = useMemo(() => order.filter((id) => !hidden.has(id) && !removed.has(id)), [order, hidden, removed]);
  /** A section the person added: every section of a custom view; on a default or pinned view, one beyond its spec. */
  const deletable = useCallback(
    (s: (typeof all)[number]) =>
      view.category === 'custom' || (base ? !base.some((b) => b.id === s.id) : !isOwnSection(view.id, s)),
    [view.category, view.id, base],
  );
  const catalog = useMemo(
    () =>
      sections.map((s) => {
        const label = sectionLabel(view.id, s);
        // One glyph and one name for Delete wherever a section can go: its header, its Edit dialog, here.
        // Omit Delete when only one section remains in the view (a view keeps at least one section).
        return {
          key: s.id,
          label,
          ...(sections.length > 1 && deletable(s) ? { removeLabel: accSectionDeleteLabel(label), removeIcon: <InlineDeleteGlyph /> } : {}),
        };
      }),
    [sections, view.id, deletable],
  );
  const save = (keys: string[]) => {
    // The deletes first, so the layout below is written over the sections that stay.
    // Through the one delete with its toast and Undo (`deleteSectionsWithUndo`), as on the section's header.
    const gone = all.filter((s) => removed.has(s.id)).map((s) => ({ id: s.id, label: sectionLabel(view.id, s) }));
    // A deleted section the view hid comes back hidden on Undo: the hidden set written below no longer names it (code
    // review L5).
    const wasHidden = gone.filter((g) => hidden.has(g.id)).map((g) => g.id);
    if (gone.length > 0) {
      deleteSectionsWithUndo(view.id, gone, base, (restored) => {
        for (const id of wasHidden) if (restored.includes(id)) setViewHidden(view.id, id, true);
        // As after a header's Undo: focus goes to the first restored section the page shows, through the removal owner.
        const back = gone.find((g) => restored.includes(g.id) && !wasHidden.includes(g.id));
        if (back) focusAfterRemoval(() => document.getElementById(homeGroupTitleId(back.id)));
      });
    }
    if (keys.join('|') === ids.join('|')) {
      resetViewLayout(view.id);
      return;
    }
    const picked = new Set(keys);
    setViewOrder(view.id, [...keys, ...order.filter((id) => !picked.has(id) && !removed.has(id))], ids);
    setViewHiddenAll(view.id, ids.filter((id) => !picked.has(id)));
  };
  return (
    <PickOrderDialog<string>
      id={`acc-view-${view.id}-sections`}
      open={open}
      onClose={onClose}
      title={accViewSectionsTitle(view.name)}
      lead={ACC_VIEW_SECTIONS_LEAD}
      listLabel={ACC_VIEW_SECTIONS_LIST}
      minError={ACC_VIEW_SECTIONS_MIN}
      catalog={catalog}
      shown={shown}
      defaults={ids}
      onSave={save}
      onRemove={(key) => setRemoved((prev) => new Set(prev).add(key))}
      pending={removed.size > 0}
      editableTitle={
        view.category === 'custom'
          ? {
              value: view.name,
              label: ACC_VIEW_RENAME_FIELD,
              placeholder: view.name,
              maxLength: SECTION_TITLE_MAX,
              allowEmpty: false,
              onCommit: (nextName) => saveCustomView({ ...view, name: nextName }),
            }
          : undefined
      }
    />
  );
};
