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
 * Shared personal Google access controls (New agent modal, agent Identity section):
 * three access levels (Cloud Storage, BigQuery, All of Google Cloud), segmented rows on a page and filled
 * picks in a dialog (`picks`), gateway warning when
 * All of Google Cloud is On, bucket chips only when Cloud Storage is the only one on, the live
 * "What this agent can do" summary, and the caller's grant status note.
 */
import React, { useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { isSubmitKey } from '../../sdk/core/text/enterKey.ts';
import { Icon } from '../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import type { IdentityGrantSummary, PresetSpec } from '../../hub/index.ts';
import { SegmentedSwitch, type SegmentedOption } from '../../ui/shared/SegmentedSwitch.tsx';
import { ACC_CARD_DIVIDER_ABOVE, ACC_CARD_MUTED, ACC_CARD_TEXT, ACC_CARD_TITLE } from '../../ui/shared/card.ts';
import { ACC_CARD_GAP } from '../../ui/shared/calm/calm.ts';
import { ACC_FOCUS_RING, ACC_HOVER_LAYER } from '../../ui/shared/hoverInk.ts';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { FormSelectField, type FieldOption } from '../shared/fields.tsx';
import {
  MAX_BUCKETS,
  bucketsEnabled,
  grantCoversPresets,
  isValidBucketName,
  normalizeBucketInput,
  presetsFromAccess,
  summarizeIdentity,
  type BigQueryLevel,
  type GoogleAccessSelection,
  type OtherLevel,
  type StorageLevel,
} from './identityModel.ts';
import {
  ACC_GA_ACCESS_ARIA,
  ACC_GA_BQ_DESC,
  ACC_GA_BQ_TITLE,
  ACC_GA_BUCKETS_ADD,
  ACC_GA_BUCKETS_INVALID,
  ACC_GA_BUCKETS_LABEL,
  ACC_GA_BUCKETS_LIMIT,
  ACC_GA_BUCKETS_PLACEHOLDER,
  ACC_GA_GATEWAY_WARNING,
  ACC_GA_GRANT_NEEDS_OAUTH,
  ACC_GA_OPT_OFF,
  ACC_GA_OPT_ON,
  ACC_GA_OPT_READ,
  ACC_GA_OPT_WRITE,
  ACC_GA_OTHER_DESC,
  ACC_GA_OTHER_TITLE,
  ACC_GA_STORAGE_DESC,
  ACC_GA_STORAGE_TITLE,
  ACC_GA_SUM_CAN,
  ACC_GA_SUM_CANT,
  ACC_GA_SUM_REACHES,
  ACC_GA_SUM_RUNS_AS,
  ACC_GA_SUM_WHO,
  ACC_GA_SUMMARY_TITLE,
  BUTTON_REMOVE,
  accGaBucketsRemoveAria,
  accGaGrantBroken,
} from '../../copy.ts';

const STORAGE_OPTIONS: readonly SegmentedOption<StorageLevel>[] = [
  { id: 'off', label: ACC_GA_OPT_OFF },
  { id: 'read', label: ACC_GA_OPT_READ },
  { id: 'write', label: ACC_GA_OPT_WRITE },
];

const BQ_OPTIONS: readonly SegmentedOption<BigQueryLevel>[] = [
  { id: 'off', label: ACC_GA_OPT_OFF },
  { id: 'read', label: ACC_GA_OPT_READ },
  { id: 'write', label: ACC_GA_OPT_WRITE },
];

const OTHER_OPTIONS: readonly SegmentedOption<OtherLevel>[] = [
  { id: 'off', label: ACC_GA_OPT_OFF },
  { id: 'on', label: ACC_GA_OPT_ON },
];

const AccessRow: React.FC<{
  id: string;
  icon: string;
  title: string;
  description: string;
  control: React.ReactNode;
}> = ({ id, icon, title, description, control }) => (
  <div id={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div className="flex min-w-0 items-center gap-3">
      <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface-variant">
        {icon}
      </Icon>
      <div className="min-w-0">
        <div className={ACC_CARD_TEXT}>{title}</div>
        <div className={ACC_CARD_MUTED}>{description}</div>
      </div>
    </div>
    {control}
  </div>
);

const asFieldOptions = <T extends string>(options: readonly SegmentedOption<T>[]): FieldOption[] => options.map((o) => ({ value: o.id, label: o.label }));

/**
 * The three access levels as filled picks side by side, each label inside its box and the service's words its tip: a
 * dialog's form draws no segmented control.
 */
const AccessPicks: React.FC<{ id: string; access: GoogleAccessSelection; onAccessChange: (next: GoogleAccessSelection) => void }> = ({
  id,
  access,
  onAccessChange,
}) => {
  const allOn = access.other === 'on';
  return (
    <div role="group" aria-label={ACC_GA_ACCESS_ARIA} className="flex flex-col gap-3 sm:flex-row">
      <FormSelectField
        id={`${id}-storage`}
        label={ACC_GA_STORAGE_TITLE}
        tip={ACC_GA_STORAGE_DESC}
        options={asFieldOptions(STORAGE_OPTIONS)}
        // All of Google Cloud already reads and writes Storage and BigQuery.
        value={allOn ? 'write' : access.storage}
        disabled={allOn}
        onChange={(storage) => onAccessChange({ ...access, storage: storage as StorageLevel })}
        className="sm:flex-1"
      />
      <FormSelectField
        id={`${id}-bigquery`}
        label={ACC_GA_BQ_TITLE}
        tip={ACC_GA_BQ_DESC}
        options={asFieldOptions(BQ_OPTIONS)}
        value={allOn ? 'write' : access.bigquery}
        disabled={allOn}
        onChange={(bigquery) => onAccessChange({ ...access, bigquery: bigquery as BigQueryLevel })}
        className="sm:flex-1"
      />
      <FormSelectField
        id={`${id}-other`}
        label={ACC_GA_OTHER_TITLE}
        tip={ACC_GA_OTHER_DESC}
        options={asFieldOptions(OTHER_OPTIONS)}
        value={access.other}
        onChange={(other) => onAccessChange({ ...access, other: other as OtherLevel })}
        className="sm:flex-1"
      />
    </div>
  );
};

export const GoogleAccessControls: React.FC<{
  id: string;
  access: GoogleAccessSelection;
  onAccessChange: (next: GoogleAccessSelection) => void;
  buckets: readonly string[];
  onBucketsChange: (next: string[]) => void;
  email: string | null;
  grant: IdentityGrantSummary | null;
  presetMap?: Readonly<Record<string, PresetSpec>>;
  summaryTitle?: string;
  /** In a dialog's form (New agent): the levels as filled picks. A page keeps the segmented rows. */
  picks?: boolean;
}> = ({ id, access, onAccessChange, buckets, onBucketsChange, email, grant, presetMap, summaryTitle = ACC_GA_SUMMARY_TITLE, picks = false }) => {
  const [bucketDraft, setBucketDraft] = useState('');
  const [bucketError, setBucketError] = useState<string | null>(null);

  const showBuckets = bucketsEnabled(access);
  const allOn = access.other === 'on';
  const presets = presetsFromAccess(access);
  const covered = grantCoversPresets(grant, presets, presetMap);
  const summary = summarizeIdentity({ email: grant?.email ?? email, access, buckets, presetMap });

  const addBuckets = (raw: string) => {
    const tokens = raw.split(/[\s,]+/).map(normalizeBucketInput).filter(Boolean);
    if (tokens.length === 0) return;
    const next = [...buckets];
    for (const token of tokens) {
      if (!isValidBucketName(token)) {
        setBucketError(ACC_GA_BUCKETS_INVALID);
        return;
      }
      if (!next.includes(token)) {
        if (next.length >= MAX_BUCKETS) {
          setBucketError(ACC_GA_BUCKETS_LIMIT);
          return;
        }
        next.push(token);
      }
    }
    setBucketError(null);
    setBucketDraft('');
    onBucketsChange(next);
  };

  const removeBucket = (name: string) => {
    setBucketError(null);
    onBucketsChange(buckets.filter((b) => b !== name));
  };

  return (
    <div id={id} className="flex flex-col gap-4">
      {picks ? (
        <AccessPicks id={id} access={access} onAccessChange={onAccessChange} />
      ) : (
        <div role="group" aria-label={ACC_GA_ACCESS_ARIA} className="flex flex-col gap-3">
          <AccessRow
            id={`${id}-storage-row`}
            icon="folder"
            title={ACC_GA_STORAGE_TITLE}
            description={ACC_GA_STORAGE_DESC}
            control={
              <SegmentedSwitch
                id={`${id}-storage`}
                label={ACC_GA_STORAGE_TITLE}
                options={STORAGE_OPTIONS}
                // All of Google Cloud already reads and writes Storage and BigQuery.
                value={allOn ? 'write' : access.storage}
                disabled={allOn}
                onChange={(storage) => onAccessChange({ ...access, storage })}
              />
            }
          />
          <AccessRow
            id={`${id}-bigquery-row`}
            icon="table"
            title={ACC_GA_BQ_TITLE}
            description={ACC_GA_BQ_DESC}
            control={
              <SegmentedSwitch
                id={`${id}-bigquery`}
                label={ACC_GA_BQ_TITLE}
                options={BQ_OPTIONS}
                value={allOn ? 'write' : access.bigquery}
                disabled={allOn}
                onChange={(bigquery) => onAccessChange({ ...access, bigquery })}
              />
            }
          />
          <AccessRow
            id={`${id}-other-row`}
            icon="cloud"
            title={ACC_GA_OTHER_TITLE}
            description={ACC_GA_OTHER_DESC}
            control={
              <SegmentedSwitch
                id={`${id}-other`}
                label={ACC_GA_OTHER_TITLE}
                options={OTHER_OPTIONS}
                value={access.other}
                onChange={(other) => onAccessChange({ ...access, other })}
              />
            }
          />
        </div>
      )}

      {access.other === 'on' && (
        <div
          id={`${id}-gateway-warning`}
          role="status"
          className={cn('flex items-start gap-3 rounded-small bg-ui-warning-container px-4 py-3', ACC_CARD_TEXT)}
        >
          <Icon size={20} aria-hidden className="shrink-0 text-ui-warning">
            warning
          </Icon>
          <span>{ACC_GA_GATEWAY_WARNING}</span>
        </div>
      )}

      {showBuckets && (
        <div id={`${id}-buckets`} className="flex flex-col gap-2">
          <label htmlFor={`${id}-buckets-input`} className={ACC_CARD_MUTED}>
            {ACC_GA_BUCKETS_LABEL}
          </label>
          <div className="flex flex-wrap items-center gap-2 rounded-small bg-ui-surface-dim px-3 py-2">
            {buckets.map((bucket) => (
              <span
                key={bucket}
                data-bucket-chip={bucket}
                className={cn(
                  'inline-flex items-center gap-1 rounded-small bg-ui-surface-bright py-0.5 pl-2.5 pr-1 ring-1 ring-inset ring-ui-on-surface-low',
                  ACC_CARD_TEXT,
                )}
              >
                <span>{bucket}</span>
                {/* Icon-only, so it names itself in the kit tooltip; the chip already names the bucket. */}
                <Tooltip content={BUTTON_REMOVE}>
                  <button
                    id={`${id}-bucket-remove-${bucket}`}
                    type="button"
                    aria-label={accGaBucketsRemoveAria(bucket)}
                    onClick={() => removeBucket(bucket)}
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full text-ui-on-surface',
                      ACC_HOVER_LAYER,
                      ACC_FOCUS_RING,
                    )}
                  >
                    <Icon size={16} aria-hidden>
                      close
                    </Icon>
                  </button>
                </Tooltip>
              </span>
            ))}
            <input
              id={`${id}-buckets-input`}
              type="text"
              value={bucketDraft}
              placeholder={ACC_GA_BUCKETS_PLACEHOLDER}
              aria-invalid={bucketError ? true : undefined}
              onChange={(e) => {
                setBucketDraft(e.target.value);
                if (bucketError) setBucketError(null);
              }}
              onKeyDown={(e) => {
                // Enter or a comma (the full-width one too) adds the draft, never while an input method composes.
                if (isComposing(e)) return;
                if (isSubmitKey(e, { keys: [','] })) {
                  e.preventDefault();
                  addBuckets(bucketDraft);
                } else if (e.key === 'Backspace' && !bucketDraft && buckets.length > 0) {
                  removeBucket(buckets[buckets.length - 1]);
                }
              }}
              onBlur={() => {
                if (bucketDraft.trim()) addBuckets(bucketDraft);
              }}
              className="min-w-[140px] flex-1 bg-transparent body-medium text-ui-on-surface placeholder:text-ui-on-surface-variant focus:outline-none"
            />
            {bucketDraft.trim().length > 0 && (
              <button
                id={`${id}-buckets-add`}
                type="button"
                onClick={() => addBuckets(bucketDraft)}
                className={cn(
                  'rounded-full px-2.5 py-1',
                  ACC_CARD_TEXT,
                  ACC_HOVER_LAYER,
                  ACC_FOCUS_RING,
                )}
              >
                {ACC_GA_BUCKETS_ADD}
              </button>
            )}
          </div>
          {bucketError && (
            <p id={`${id}-buckets-error`} role="alert" className="body-medium text-ui-error">
              {bucketError}
            </p>
          )}
        </div>
      )}

      <div id={`${id}-summary`} className={cn(ACC_CARD_DIVIDER_ABOVE, 'pt-4 flex flex-col gap-3')}>
        <div className={ACC_CARD_TITLE}>{summaryTitle}</div>
        <dl className={cn('grid grid-cols-1 sm:grid-cols-[120px_minmax(0,1fr)]', ACC_CARD_GAP)}>
          <dt className={ACC_CARD_MUTED}>{ACC_GA_SUM_RUNS_AS}</dt>
          <dd id={`${id}-sum-runs-as`} className={ACC_CARD_TEXT}>
            {summary.runsAs}
          </dd>

          <dt className={ACC_CARD_MUTED}>{ACC_GA_SUM_CAN}</dt>
          <dd id={`${id}-sum-can`} className={ACC_CARD_TEXT}>
            <ul className="flex flex-col gap-0.5">
              {summary.can.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </dd>

          <dt className={ACC_CARD_MUTED}>{ACC_GA_SUM_CANT}</dt>
          <dd id={`${id}-sum-cant`} className={ACC_CARD_MUTED}>
            {summary.cant.join(', ')}
          </dd>

          <dt className={ACC_CARD_MUTED}>{ACC_GA_SUM_REACHES}</dt>
          <dd id={`${id}-sum-reaches`} className={cn('flex flex-wrap gap-x-2 gap-y-1', ACC_CARD_TEXT)}>
            {summary.hasAccess ? (
              summary.reaches.map((host) => (
                <code
                  key={host}
                  className="rounded-small bg-ui-surface-dim px-1.5 py-0.5"
                  style={{ fontFamily: CODE_FONT_FAMILY }}
                >
                  {host}
                </code>
              ))
            ) : (
              <span className={ACC_CARD_MUTED}>{summary.reaches[0]}</span>
            )}
          </dd>

          <dt className={ACC_CARD_MUTED}>{ACC_GA_SUM_WHO}</dt>
          <dd id={`${id}-sum-who`} className={ACC_CARD_TEXT}>
            {summary.who}
          </dd>
        </dl>
      </div>

      {grant && grant.configured && presets.length > 0 && (grant.broken_reason || !covered) && (
        <div
          id={`${id}-grant-note`}
          className={cn('flex items-start gap-3 rounded-small bg-ui-surface-dim px-4 py-3', ACC_CARD_TEXT)}
        >
          <Icon
            size={20}
            aria-hidden
            className={cn('shrink-0', grant.broken_reason ? 'text-ui-warning' : 'text-ui-on-surface-variant')}
          >
            {grant.broken_reason ? 'warning' : 'login'}
          </Icon>
          <span>
            {grant.broken_reason ? accGaGrantBroken(grant.broken_reason) : ACC_GA_GRANT_NEEDS_OAUTH}
          </span>
        </div>
      )}
    </div>
  );
};
