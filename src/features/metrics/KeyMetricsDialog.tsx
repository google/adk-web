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
 * The Key metrics dialog, one for
 * every page's Key metrics and every Manager section's stats: the pick-and-order dialog (`AdkPickOrderDialog`)
 * over the page's catalog. Each row holds the metric's name in Body M and today's figure at its end
 * in Body M muted, so the person sees what a card would say, then the grip and the check. Save keeps the checked metrics
 * in the list's order, which is the cards' order.
 *
 * Inside a view it also holds the section's custom modules as one draft with the list: a
 * module the composer adds (in place, under the list) joins the list as a checked row, and a
 * module row's Remove takes it out. Save stores the added modules, deletes the removed ones and saves the list, in that
 * order; Cancel, Escape and the scrim drop all of it. The host keys the dialog per opening, so each opening starts clean.
 *
 * Inside a view section it is the section's Edit dialog (`useSectionEdit()`): its title is the
 * section's name as a field, so the section is renamed here, and its footer starts with the section's inline delete,
 * then Reset to default.
 */
import React, { useMemo, useRef, useState } from 'react';
import { PickOrderDialog, type PickOrderAddCustom } from '../../platform/shared/PickOrderDialog.tsx';
import type { PickOrderItem } from '../../platform/shared/PickOrderList.tsx';
import {
  customModuleTitleOf,
  useCustomModuleHost,
  type CustomModuleSectionSources,
} from '../../platform/views/customModuleContext.tsx';
import { addCustomModule, customModuleKey, removeCustomModule, sectionFiguresOf, useCustomModules } from '../../platform/views/customModules.ts';
import { useSectionEdit } from '../../platform/views/sectionDelete.tsx';
import type { ViewCardSpec, ViewScope } from '../../platform/views/viewTypes.ts';
import type { KeyMetricsEntry } from './KeyMetricsSection.tsx';
import {
  ACC_CUSTOM_MODULE_ADD,
  accCustomModuleRemove,
  ACC_KM_DIALOG_LEAD_PAGE,
  ACC_KM_DIALOG_LIST,
  ACC_KM_DIALOG_MIN,
  ACC_KM_DIALOG_TITLE,
  ACC_SECTION_MODULES_LEAD,
} from '../../copy.ts';

const NO_IDS: ReadonlySet<string> = new Set();
const NO_CARDS: readonly ViewCardSpec[] = [];
const NO_META: Readonly<Record<string, string>> = {};

/** Whether `key` names one of the section's stored modules. */
const storedByKeyHas = (stored: readonly ViewCardSpec[], keyOf: (card: ViewCardSpec) => string, key: string) => stored.some((c) => keyOf(c) === key);

export const KeyMetricsDialog: React.FC<{
  id: string;
  open: boolean;
  onClose: () => void;
  /** Every metric the page can show, in the catalog's order. */
  catalog: readonly KeyMetricsEntry[];
  /** The metrics the page shows now, by key, in their order. */
  shown: readonly string[];
  /** The page's default metrics, by key, in their order (catalog keys only): what Reset to default brings back. */
  defaults: readonly string[];
  onSave: (keys: string[]) => void;
  onPreview?: (keys: string[]) => void;
  /** Optional custom dialog title (e.g. a Manager section's name); defaults to "Key metrics". */
  dialogTitle?: string;
  /** Optional list aria-label; defaults to "Metrics". */
  listLabel?: string;
  /** Where the pick applies: "Pick the metrics this page tracks." unless the page says otherwise. */
  lead?: string;
  /**
   * The section's store key: with it, and inside a view (`CustomModuleProvider`), the dialog ends with the add slot "Add
   * custom module", whose composer adds a module to this section in place. Unset, or outside a view: no slot.
   */
  customModuleScope?: string;
  /** The data point the composer starts on (the section's own first measure). */
  customModuleDefault?: string;
  /**
   * What the section reads for its modules (`CustomModuleEntries`' `sources`), so the composer's card reads the figures
   * the section will show. Unset: the section's own figures from `catalog` (`sectionFiguresOf`), as Key metrics reads.
   */
  customModuleSources?: CustomModuleSectionSources;
  /**
   * The view scope the section reads its modules in (`CustomModuleReadings`' `scope`), so the composer's card reads the
   * same agents, environment and range as the stored module. Unset: the default view scope, as the section reads.
   */
  customModuleViewScope?: ViewScope;
  /** A module's key in this section's list: `custom.<card id>` (`customModuleKey`) by default; a board keys its cards by id. */
  customModuleKeyOf?: (card: ViewCardSpec) => string;
}> = ({
  catalog,
  dialogTitle = ACC_KM_DIALOG_TITLE,
  listLabel = ACC_KM_DIALOG_LIST,
  lead = ACC_KM_DIALOG_LEAD_PAGE,
  customModuleScope,
  customModuleDefault,
  customModuleKeyOf = customModuleKey,
  customModuleSources,
  customModuleViewScope,
  onSave,
  ...rest
}) => {
  const host = useCustomModuleHost();
  const scope = host ? customModuleScope : undefined;
  const stored = useCustomModules(scope);
  // The draft beside the list's: modules added inline (not stored yet) and stored modules taken out. A ref mirrors
  // `added` so a direct Save press while an inline preview is active commits and stores the module synchronously.
  const [added, setAdded] = useState<readonly ViewCardSpec[]>(NO_CARDS);
  const addedRef = useRef<readonly ViewCardSpec[]>(NO_CARDS);
  const [addedMeta, setAddedMeta] = useState<Readonly<Record<string, string>>>(NO_META);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(NO_IDS);
  const section = useSectionEdit();
  const ownSources = useMemo(() => ({ sectionFigures: sectionFiguresOf(catalog) }), [catalog]);
  const sources = customModuleSources ?? ownSources;
  // The composer's card takes the width of a card the section shows (its first predefined one).
  const sizeOf = useMemo(() => {
    const first = rest.shown.find((k) => catalog.some((e) => e.key === k && !storedByKeyHas(stored, customModuleKeyOf, k)));
    return catalog.find((e) => e.key === first)?.status.id;
  }, [rest.shown, catalog, stored, customModuleKeyOf]);

  const storedByKey = useMemo(() => new Map(stored.map((c) => [customModuleKeyOf(c), c])), [stored, customModuleKeyOf]);
  const items = useMemo<PickOrderItem<string>[]>(() => {
    const removable = (key: string, title: string) =>
      scope && (storedByKey.has(key) || added.some((c) => customModuleKeyOf(c) === key)) ? { removeLabel: accCustomModuleRemove(title) } : {};
    const listed = catalog
      .filter(({ key }) => !removed.has(storedByKey.get(key)?.id ?? ''))
      .map(({ key, status: s }) => ({ key, label: s.title, meta: `${s.value}${s.unit ? ` ${s.unit}` : ''}`, ...removable(key, s.title) }));
    const fresh = added.map((c) => {
      const key = customModuleKeyOf(c);
      const title = customModuleTitleOf(c);
      return { key, label: title, meta: addedMeta[key], ...removable(key, title) };
    });
    return [...listed, ...fresh];
  }, [catalog, removed, storedByKey, added, addedMeta, scope, customModuleKeyOf]);
  const takenTitles = useMemo(() => items.map((i) => i.label), [items]);

  const remove = (key: string) => {
    const pendingCard = addedRef.current.find((c) => customModuleKeyOf(c) === key);
    if (pendingCard) {
      addedRef.current = addedRef.current.filter((c) => c !== pendingCard);
      setAdded(addedRef.current);
      return;
    }
    const card = storedByKey.get(key);
    if (card) setRemoved(new Set(removed).add(card.id));
  };
  const save = (keys: string[]) => {
    if (scope) {
      for (const card of addedRef.current) addCustomModule(scope, card);
      for (const cardId of removed) removeCustomModule(scope, cardId);
    }
    onSave(keys);
  };

  const Leaf = host?.Leaf;
  const addCustom: PickOrderAddCustom | undefined =
    Leaf && scope
      ? {
          label: ACC_CUSTOM_MODULE_ADD,
          renderComposer: ({ frameId, row, onAdded, registerSubmit, registerClear, onDraftChange, submit, addLabel }) => (
            <Leaf
              scope={scope}
              defaultMeasure={customModuleDefault}
              takenTitles={takenTitles}
              frameId={frameId}
              row={row}
              registerSubmit={registerSubmit}
              registerClear={registerClear}
              onDraftChange={onDraftChange}
              submit={submit}
              addLabel={addLabel}
              sources={sources}
              viewScope={customModuleViewScope}
              sizeOf={sizeOf}
              onAdd={(card, value) => {
                const key = customModuleKeyOf(card);
                addedRef.current = [...addedRef.current, card];
                setAdded(addedRef.current);
                if (value) setAddedMeta((prev) => ({ ...prev, [key]: value }));
                onAdded(key);
                return key;
              }}
            />
          ),
        }
      : undefined;
  return (
    <PickOrderDialog<string>
      {...rest}
      title={dialogTitle}
      lead={addCustom ? ACC_SECTION_MODULES_LEAD : lead}
      listLabel={listLabel}
      minError={ACC_KM_DIALOG_MIN}
      catalog={items}
      onSave={save}
      addCustom={addCustom}
      onRemove={scope ? remove : undefined}
      pending={added.length > 0 || removed.size > 0}
      section={section}
    />
  );
};
