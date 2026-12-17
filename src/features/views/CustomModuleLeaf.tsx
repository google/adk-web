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
 * The streamlined inline custom-module composer (it replaces a collapsed button step and a
 * 3-box filled select row). Rendered directly inline in a section's Edit dialog (`PickOrderDialog`, `mode="dialog"`)
 * AND directly beneath a section's cards on the page (`SectionAddModuleInline`, `mode="section"`), with no container:
 *
 * 1. At rest (idle): one 48px tonal inline row (`ADD_SLOT`) holding `add_2`, a live describe input ("Add module, e.g.
 *    tokens by model"), and a quiet `Pick metric` trigger at its end (plus Close in `mode="section"`). No duplicate
 *    default preview card shows before the user types or picks.
 * 2. While composing (once the user types a matching query or picks a metric):
 *    - The trailing `Pick metric` swaps to a quiet Clear (`close`) button.
 *    - One optional muted note line reports anything a typed phrase could not use (`readCustomModuleText`).
 *    - One compact 36px inline row holds the sleek pill pickers (Metric, Breakdown as "Overall" or "by <Dimension>",
 *      and Chart only when more than one chart fits the pair) with the tonal `Add` button at its end.
 *    - Directly under it stands the live WYSIWYG card (`StatusCard`, `PREVIEW_EDGES` dashed edge, full opacity, real
 *      section card width) with its inline editable title (`INLINE_TITLE_FIELD_BOX` + muted `edit` glyph) and "Preview"
 *      at its title line's end.
 *
 * Add (or Enter in the describe line or card title) commits the module and resets the composer back to idle.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { PillSelect } from '../../platform/shared/PillSelect.tsx';
import { ADK_TONAL_ON_DIALOG } from '../../platform/shared/fields.tsx';
import { INLINE_TITLE_FIELD_BOX } from '../../platform/shared/InlineEditableTitle.tsx';
import { ACC_STATUS_TITLE, StatusCard } from '../../platform/shared/calm/StatusCard.tsx';
import { useHubMetrics } from '../../platform/metrics/useHubMetrics.ts';
import { ADD_SLOT_INPUT, ADD_SLOT_PREVIEW_WORD, PREVIEW_EDGES } from '../../ui/shared/addSlot.ts';
import { handleEnterKey } from '../../sdk/core/text/index.ts';
import {
  CUSTOM_MODULE_GROUP_LABELS,
  CUSTOM_MODULE_KIND_LABELS,
  CUSTOM_MODULE_MEASURES,
  customModuleBreakdowns,
  customModuleCard,
  customModuleDefaultTitle,
  customModuleKinds,
  customModuleMeasure,
  customModulePreviewCard,
  customModuleStatus,
  extensionMeasuresOf,
  fitCustomModuleDraft,
  readCustomModuleText,
  uniqueCustomModuleTitle,
  useCustomModuleReadings,
  type CustomModuleDraft,
  type CustomModuleGroupBy,
  type CustomModuleKind,
  type CustomModuleLeafComponent,
  type CustomModuleLeafProps,
  type ViewCardKind,
} from '../../platform/views/index.ts';
import {
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CM_BY_OVERALL,
  ACC_CUSTOM_MODULE_ADD_ACTION,
  ACC_CUSTOM_MODULE_BREAKDOWN,
  ACC_CUSTOM_MODULE_CHART,
  ACC_CUSTOM_MODULE_CLEAR,
  ACC_CUSTOM_MODULE_CLOSE,
  ACC_CUSTOM_MODULE_DATA_POINT,
  ACC_CUSTOM_MODULE_DESCRIBE,
  ACC_CUSTOM_MODULE_DESCRIBE_PLACEHOLDER,
  ACC_CUSTOM_MODULE_PICK,
  ACC_CUSTOM_MODULE_TITLE_FIELD,
  accCustomModuleByTrigger,
} from '../../copy.ts';
import { CustomModuleFace } from './CustomModuleFace.tsx';

/** The composer's DOM id for a section's store key. */
export const customModuleLeafId = (scope: string) => `acc-custom-module-${scope.replace(/[^a-z0-9-]+/gi, '-')}`;

const NO_TITLES: readonly string[] = [];
const SENTINEL_MEASURE = '__none__';
const SENTINEL_DRAFT: CustomModuleDraft = { measure: SENTINEL_MEASURE, groupBy: 'none', kind: 'kpi' };

interface CustomModuleLeafValue {
  /** The words in the describe line. */
  text: string;
  /** Resolved module draft, or null at rest (no preview until the user types a match or picks a metric). */
  draft: CustomModuleDraft | null;
  /** True once the user picked a metric/breakdown/chart by hand, so clearing text keeps the chosen draft. */
  manualPick: boolean;
  /** Custom title typed directly on the preview card, or null while following the default title. */
  title: string | null;
  /** Muted line under the row: what a typed sentence could not use (`readCustomModuleText`). */
  note: string | null;
}

const EMPTY_VALUE: CustomModuleLeafValue = {
  text: '',
  draft: null,
  manualPick: false,
  title: null,
  note: null,
};

/** Baseline draft used when a typed phrase names only a breakdown or chart (uses the section's default measure). */
const fallbackDraftOf = (defaultMeasure: string): CustomModuleDraft =>
  fitCustomModuleDraft({
    measure: customModuleMeasure(defaultMeasure) ? defaultMeasure : CUSTOM_MODULE_MEASURES[0]!.id,
    groupBy: 'none',
    kind: 'kpi',
  });

/**
 * The describe input inside the 48px inline row (`ADD_SLOT_INPUT`): muted placeholder combining the action and one
 * realistic example, full-ink typed text.
 */
const DESCRIBE_FIELD = `${ADD_SLOT_INPUT} placeholder:!text-ui-on-surface-variant`;

/**
 * The preview card's inline editable title input (`INLINE_TITLE_FIELD_BOX` wraps it with a muted `edit` glyph, matching
 * `SectionNameField` in the dialog header): no box at rest, state layer on hover, editing outline on focus.
 */
const TITLE_INPUT = `${ACC_STATUS_TITLE} min-w-0 bg-transparent p-0 [field-sizing:content] caret-ui-on-surface outline-none placeholder:text-ui-on-surface-variant`;

/** Where the card draws its title, in the card's own box: the editable title takes that place. */
interface TitleBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Live WYSIWYG preview card mounted only while a draft is active (no reads or ResizeObserver while idle). */
const CustomModulePreviewCard: React.FC<{
  id: string;
  frameId: string;
  draft: CustomModuleDraft;
  defaultTitle: string;
  title: string | null;
  onTitleChange: (next: string) => void;
  onSubmit: () => void;
  onValueChange: (value: string) => void;
  extras: ReturnType<typeof extensionMeasuresOf>;
  sources: CustomModuleLeafProps['sources'];
  viewScope: CustomModuleLeafProps['viewScope'];
  sizeOf: string | undefined;
}> = ({ id, frameId, draft, defaultTitle, title, onTitleChange, onSubmit, onValueChange, extras, sources, viewScope, sizeOf }) => {
  const shownTitle = title?.trim() ? title : defaultTitle;
  const previewCard = useMemo(() => customModulePreviewCard(draft, shownTitle, extras), [draft, shownTitle, extras]);
  const previewCards = useMemo(() => [previewCard], [previewCard]);
  const readings = useCustomModuleReadings(previewCards, sources, viewScope);
  const reading = readings.get(previewCard.id) ?? null;
  const donut = previewCard.kind === 'donut_share' && reading ? <CustomModuleFace card={previewCard} title={shownTitle} reading={reading} /> : undefined;
  const built = customModuleStatus(previewCard, shownTitle, reading, donut);
  // The card draws an empty title line (one line high, so nothing moves); the editable field stands in its place.
  const status = { ...built, title: '\u00a0' };

  useEffect(() => {
    const formatted = built.value ? `${built.value}${built.unit ? ` ${built.unit}` : ''}` : '';
    onValueChange(formatted);
  }, [built.value, built.unit, onValueChange]);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [titleBox, setTitleBox] = useState<TitleBox | null>(null);
  useLayoutEffect(() => {
    const host = cardRef.current;
    const frame = document.getElementById(frameId);
    if (!host || !frame || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const sized = sizeOf ? document.getElementById(sizeOf)?.getBoundingClientRect().width : undefined;
      setWidth((w) => (sized && Math.round(sized) !== w ? Math.round(sized) : w));
      const head = host.querySelector('[data-acc-status-head]');
      if (!head) return;
      const a = host.getBoundingClientRect();
      const b = head.getBoundingClientRect();
      const next = { left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height };
      setTitleBox((prev) =>
        prev && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    ro.observe(host);
    return () => ro.disconnect();
  }, [frameId, sizeOf]);

  return (
    <div
      ref={cardRef}
      data-custom-module-preview={previewCard.kind}
      className={cn('relative mt-2.5 max-w-full', PREVIEW_EDGES)}
      style={width ? { width } : undefined}
    >
      <div inert className="flex">
        <StatusCard status={status} frame="cell" />
      </div>
      <div
        className={cn('absolute flex items-center gap-2', !titleBox && 'invisible')}
        style={titleBox ? { left: titleBox.left, top: titleBox.top, width: titleBox.width, height: titleBox.height } : undefined}
      >
        <label className={cn(INLINE_TITLE_FIELD_BOX, 'flex h-full min-w-0 items-center gap-1')} data-custom-module-title-box="">
          <input
            id={`${id}-title`}
            type="text"
            autoComplete="off"
            aria-label={ACC_CUSTOM_MODULE_TITLE_FIELD}
            placeholder={defaultTitle}
            className={TITLE_INPUT}
            value={title ?? ''}
            onKeyDown={(e) => handleEnterKey(e, { submit: onSubmit })}
            onChange={(e) => onTitleChange(e.target.value)}
          />
          <Icon aria-hidden size={16} className="shrink-0 text-ui-on-surface-variant">
            edit
          </Icon>
        </label>
        <span aria-hidden className={cn('ms-auto', ADD_SLOT_PREVIEW_WORD)} data-custom-module-preview-word="">
          {ACC_ADD_SECTION_PREVIEW_LABEL}
        </span>
      </div>
    </div>
  );
};

const CustomModuleComposer: React.FC<CustomModuleLeafProps> = ({
  scope,
  defaultMeasure = 'spend',
  takenTitles = NO_TITLES,
  frameId,
  row,
  registerSubmit,
  registerClear,
  onDraftChange,
  submit,
  onAdd,
  mode = 'dialog',
  addLabel,
  autoFocus = false,
  onClose,
  sources,
  viewScope,
  sizeOf,
}) => {
  const id = customModuleLeafId(scope);
  const extensionDoc = useHubMetrics();
  const extras = useMemo(() => extensionMeasuresOf(extensionDoc), [extensionDoc]);
  const [fields, setFields] = useState<CustomModuleLeafValue>(EMPTY_VALUE);
  const valueRef = useRef('');
  const handleValueChange = useCallback((v: string) => {
    valueRef.current = v;
  }, []);

  const { text, draft, title, note } = fields;
  const dirty = draft !== null || text.trim().length > 0;
  const ready = draft !== null;

  const defaultTitle = draft ? uniqueCustomModuleTitle(customModuleDefaultTitle(draft.measure, draft.groupBy, extras), takenTitles) : '';
  const shownTitle = title?.trim() ? title : defaultTitle;

  const clear = useCallback(() => {
    valueRef.current = '';
    setFields(EMPTY_VALUE);
  }, []);

  const commit = useCallback((): string | void => {
    if (!draft) return undefined;
    const card = customModuleCard(draft, uniqueCustomModuleTitle(shownTitle.trim() || defaultTitle, takenTitles), extras);
    const val = valueRef.current || undefined;
    valueRef.current = '';
    setFields(EMPTY_VALUE);
    return onAdd(card, val);
  }, [draft, shownTitle, defaultTitle, takenTitles, extras, onAdd]);

  useEffect(() => registerSubmit(commit), [registerSubmit, commit]);
  useEffect(() => registerClear?.(clear), [registerClear, clear]);
  useEffect(() => onDraftChange?.({ ready, dirty }), [onDraftChange, ready, dirty]);

  const pickDraft = (next: CustomModuleDraft) =>
    setFields((prev) => ({ ...prev, draft: fitCustomModuleDraft(next, extras), manualPick: true, note: null }));

  const measureOptions = useMemo(
    () => [...CUSTOM_MODULE_MEASURES, ...extras].map((m) => ({ value: m.id, label: m.label, group: m.group })),
    [extras],
  );

  const breakdownOptions = draft
    ? customModuleBreakdowns(draft.measure, extras).map((g) => ({
        value: g,
        label: g === 'none' ? ACC_CM_BY_OVERALL : CUSTOM_MODULE_GROUP_LABELS[g],
      }))
    : [];

  const kindOptions = draft
    ? customModuleKinds(draft.measure, draft.groupBy, extras).map((k) => ({
        value: k,
        label: CUSTOM_MODULE_KIND_LABELS[k as CustomModuleKind] ?? k,
      }))
    : [];

  const selectedBreakdownTrigger = draft
    ? draft.groupBy === 'none'
      ? ACC_CM_BY_OVERALL
      : accCustomModuleByTrigger(CUSTOM_MODULE_GROUP_LABELS[draft.groupBy])
    : '';

  const noteId = `${id}-describe-note`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const handleTextChange = (words: string) => {
    if (!words.trim()) {
      setFields((prev) => (prev.manualPick ? { ...prev, text: words, note: null } : EMPTY_VALUE));
      return;
    }
    const base = draft ?? fallbackDraftOf(defaultMeasure);
    const read = readCustomModuleText(words, base, extras);
    if (!draft) {
      const probe = readCustomModuleText(words, SENTINEL_DRAFT, extras);
      const noMatch = probe.draft.measure === SENTINEL_MEASURE && read.note !== null && probe.note === read.note;
      if (noMatch) {
        setFields((prev) => ({ ...prev, text: words, draft: null, note: read.note }));
        return;
      }
    }
    setFields((prev) => ({ ...prev, text: words, draft: read.draft, note: read.note }));
  };

  const trailing = dirty ? (
    <HeaderIconButton
      id={`${id}-clear`}
      icon="close"
      label={ACC_CUSTOM_MODULE_CLEAR}
      data-custom-module-clear=""
      onClick={() => {
        clear();
        inputRef.current?.focus({ preventScroll: true });
      }}
    />
  ) : (
    <>
      <span data-custom-module-pick="" className="contents">
        <PillSelect<string>
          id={`${id}-pick`}
          label={ACC_CUSTOM_MODULE_DATA_POINT}
          value={null}
          placeholder={ACC_CUSTOM_MODULE_PICK}
          ariaLabel={ACC_CUSTOM_MODULE_PICK}
          options={measureOptions}
          onChange={(measure) => pickDraft({ measure, groupBy: 'none', kind: 'kpi' })}
          compact
        />
      </span>
      {mode === 'section' && onClose && (
        <HeaderIconButton id={`${id}-close`} icon="close" label={ACC_CUSTOM_MODULE_CLOSE} data-custom-module-close="" onClick={onClose} />
      )}
    </>
  );

  return (
    <div id={id} data-custom-module-leaf="" className="flex min-w-0 flex-col">
      {row(
        <input
          ref={inputRef}
          id={`${id}-describe`}
          type="text"
          autoComplete="off"
          aria-label={ACC_CUSTOM_MODULE_DESCRIBE}
          placeholder={ACC_CUSTOM_MODULE_DESCRIBE_PLACEHOLDER}
          className={DESCRIBE_FIELD}
          value={text}
          aria-describedby={note ? noteId : undefined}
          onKeyDown={(e) => handleEnterKey(e, { submit })}
          onChange={(e) => handleTextChange(e.target.value)}
        />,
        trailing,
      )}
      <div aria-live="polite" data-custom-module-note="">
        {note && (
          <p id={noteId} className="pt-2 body-small text-ui-on-surface-variant">
            {note}
          </p>
        )}
      </div>
      {draft && (
        <>
          <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-2" data-custom-module-picks="">
            <PillSelect<string>
              id={`${id}-measure`}
              label={ACC_CUSTOM_MODULE_DATA_POINT}
              value={draft.measure}
              options={measureOptions}
              onChange={(measure) => pickDraft({ ...draft, measure })}
            />
            {breakdownOptions.length > 1 && (
              <PillSelect<string>
                id={`${id}-breakdown`}
                label={ACC_CUSTOM_MODULE_BREAKDOWN}
                value={draft.groupBy}
                displayLabel={selectedBreakdownTrigger}
                options={breakdownOptions}
                onChange={(groupBy) => pickDraft({ ...draft, groupBy: groupBy as CustomModuleGroupBy })}
              />
            )}
            {kindOptions.length > 1 && (
              <PillSelect<string>
                id={`${id}-kind`}
                label={ACC_CUSTOM_MODULE_CHART}
                value={draft.kind}
                options={kindOptions}
                onChange={(kind) => pickDraft({ ...draft, kind: kind as ViewCardKind })}
              />
            )}
            <Button
              id={`${frameId}-add`}
              type="button"
              variant="tonal-kit"
              size="ui-small"
              className={cn('ms-auto', mode === 'dialog' && ADK_TONAL_ON_DIALOG)}
              data-custom-module-add=""
              onClick={submit}
            >
              {addLabel ?? ACC_CUSTOM_MODULE_ADD_ACTION}
            </Button>
          </div>
          <CustomModulePreviewCard
            id={id}
            frameId={frameId}
            draft={draft}
            defaultTitle={defaultTitle}
            title={title}
            onTitleChange={(nextTitle) => setFields((prev) => ({ ...prev, title: nextTitle }))}
            onSubmit={submit}
            onValueChange={handleValueChange}
            extras={extras}
            sources={sources}
            viewScope={viewScope}
            sizeOf={sizeOf}
          />
        </>
      )}
    </div>
  );
};

/** The composer, carrying the module face, so the host value `{ Leaf }` gives a section both. */
export const CustomModuleLeaf: CustomModuleLeafComponent = Object.assign(CustomModuleComposer, { Face: CustomModuleFace });
