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
 * Generic typed settings section (`extension-settings/v1`) for `AccExtensionsDrawer` Details view:
 * renders `enum`, `bool`, `number` (with `unit`), `string`, `agents`, and `secret_ref` controls,
 * effective value, `effective_from` source scope pill, validation, Reset, and `putExtensionSetting`.
 */
import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { Switch } from '../../../ui/switches-controls/Switch.tsx';
import { cn } from '../../../lib/utils.ts';
import { handleEnterKey } from '../../../sdk/core/text/enterKey.ts';
import {
  HubError,
  type ExtensionSettingSpec,
  type ExtensionSettingValue,
  type ExtensionSettingWrite,
  type ExtensionSettingsDoc,
  staleFor,
} from '../../../hub/index.ts';
import { ACC_CARD_MUTED, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { MultiSelectField, type MultiOption } from '../../../ui/shared/MultiSelectField.tsx';
import { SettingsSelectField } from '../../../ui/shared/SettingsFields.tsx';
import {
  ADK_BOX,
  ADK_BOX_ERROR,
  ADK_FIELD_LINE_INSET,
  FieldHelp,
  FormTextField,
} from '../../../platform/shared/fields.tsx';
import { currentHubSession } from '../../../platform/cloud/cloudStatus.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import {
  effectiveSettingValue,
  effectiveSourceOf,
  hasRemoteUserOverride,
  overlayRemoteUserSettings,
  parseNumberSetting,
  resetScopeFor,
  useRemoteUserSettingsVersion,
  validateSecretRef,
  writeRemoteUserSetting,
  writeScopeFor,
} from './settingModel.ts';
import {
  ACC_EXT_SETTINGS_CHOOSE_AGENTS,
  ACC_EXT_SETTINGS_NO_AGENTS,
  ACC_EXT_SETTINGS_READ_ONLY_NOTE,
  ACC_EXT_SETTINGS_REMOTE_USER_NOTE,
  ACC_EXT_SETTINGS_RESET,
  ACC_EXT_SETTINGS_SAVE,
  ACC_EXT_SETTINGS_SAVE_ERROR,
  ACC_EXT_SETTINGS_SAVING,
  ACC_EXT_SETTINGS_SEARCH_AGENTS,
  ACC_EXT_SETTINGS_SECRET_REF_HINT,
  ACC_EXT_SETTINGS_SECRET_REF_PLACEHOLDER,
  ACC_EXT_SETTINGS_SECTION_TITLE,
  ACC_EXT_SETTINGS_SOURCE_LABELS,
  accExtAgentsCount,
} from '../../../copy.ts';

export interface ExtensionSettingsSectionProps {
  idPrefix: string;
  extensionName: string;
  open: boolean;
  agent?: string;
  candidateAgents: readonly string[];
  readOnly: boolean;
  remote?: boolean;
}

const SEARCH_FROM = 8;

const SourceAndActionsBar: React.FC<{
  fieldId: string;
  sourceLabel: string;
  sourceKey: string;
  canReset: boolean;
  busy: boolean;
  readOnly: boolean;
  onReset: () => void;
  save?: { disabled: boolean; onSave: () => void };
}> = ({ fieldId, sourceLabel, sourceKey, canReset, busy, readOnly, onReset, save }) => (
  <div className={cn('flex flex-wrap items-center justify-between gap-2 pt-1', ADK_FIELD_LINE_INSET)}>
    <div className="flex items-center gap-2">
      <StatusBadge
        id={`${fieldId}-source`}
        data-setting-source={sourceKey}
        variant="label"
        compact
        label={sourceLabel}
      />
      {canReset && !readOnly && (
        <button
          id={`${fieldId}-reset`}
          type="button"
          disabled={busy}
          onClick={onReset}
          className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small disabled:pointer-events-none disabled:opacity-38')}
        >
          {ACC_EXT_SETTINGS_RESET}
        </button>
      )}
    </div>
    {save && !readOnly && (
      <Button
        id={`${fieldId}-save`}
        type="button"
        variant="tonal-kit"
        size="ui-xsmall"
        disabled={save.disabled || busy}
        onClick={save.onSave}
      >
        {busy ? ACC_EXT_SETTINGS_SAVING : ACC_EXT_SETTINGS_SAVE}
      </Button>
    )}
  </div>
);

interface SettingRowProps {
  idPrefix: string;
  spec: ExtensionSettingSpec;
  agent?: string;
  candidateAgents: readonly string[];
  readOnly: boolean;
  canResetOverride?: boolean;
  busy: boolean;
  onWrite: (write: ExtensionSettingWrite) => void;
}

const SettingRow: React.FC<SettingRowProps> = ({
  idPrefix,
  spec,
  agent,
  candidateAgents,
  readOnly,
  canResetOverride,
  busy,
  onWrite,
}) => {
  const fieldId = `${idPrefix}-setting-${spec.id}`;
  const effective = effectiveSettingValue(spec);
  const source = effectiveSourceOf(spec);
  const sourceLabel = ACC_EXT_SETTINGS_SOURCE_LABELS[source];
  const canReset = canResetOverride !== undefined ? canResetOverride : source !== 'default';

  const serverText = effective === null || effective === undefined ? '' : String(effective);
  const syncKey = `${spec.id}\u0000${serverText}\u0000${source}`;
  const [draftState, setDraftState] = useState<{ syncKey: string; text: string; touched: boolean } | null>(null);
  const draft = draftState?.syncKey === syncKey ? draftState.text : serverText;
  const touched = draftState?.syncKey === syncKey ? draftState.touched : false;
  const setDraft = (text: string) => setDraftState({ syncKey, text, touched: true });
  const dirty = draft !== serverText;

  const targetWrite = writeScopeFor(spec, agent);
  const saveValue = (value: ExtensionSettingValue) => {
    if (readOnly || busy) return;
    onWrite({
      key: spec.id,
      value,
      scope: targetWrite.scope,
      ...(targetWrite.agent ? { agent: targetWrite.agent } : {}),
    });
  };
  const resetValue = () => {
    if (readOnly || busy || !canReset) return;
    const targetReset = resetScopeFor(spec, agent);
    onWrite({
      key: spec.id,
      value: null,
      scope: targetReset.scope,
      ...(targetReset.agent ? { agent: targetReset.agent } : {}),
    });
  };

  if (spec.type === 'bool') {
    const checked = effective === true;
    return (
      <div data-ext-setting={spec.id} data-setting-type="bool" className="flex flex-col gap-1">
        <div className="flex min-h-9 items-center gap-2 rounded-medium px-2 py-1">
          <label
            htmlFor={fieldId}
            className={cn(
              'min-w-0 flex-1 body-medium text-ui-on-surface',
              readOnly ? 'opacity-38' : 'cursor-pointer',
            )}
          >
            {spec.label}
          </label>
          <StatusBadge
            id={`${fieldId}-source`}
            data-setting-source={source}
            variant="label"
            compact
            label={sourceLabel}
          />
          {canReset && !readOnly && (
            <button
              id={`${fieldId}-reset`}
              type="button"
              disabled={busy}
              onClick={resetValue}
              className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small disabled:pointer-events-none disabled:opacity-38')}
            >
              {ACC_EXT_SETTINGS_RESET}
            </button>
          )}
          <Switch
            id={fieldId}
            size="small"
            checked={checked}
            disabled={readOnly || busy}
            onCheckedChange={(next) => saveValue(next)}
          />
        </div>
        {spec.description && (
          <p id={`${fieldId}-desc`} className="px-2 body-small text-ui-on-surface-variant">
            {spec.description}
          </p>
        )}
      </div>
    );
  }

  if (spec.type === 'enum' && Array.isArray(spec.options) && spec.options.length > 0) {
    const strValue = typeof effective === 'string' ? effective : null;
    return (
      <div data-ext-setting={spec.id} data-setting-type="enum" className="flex flex-col gap-1">
        <SettingsSelectField
          row={{
            id: fieldId,
            label: spec.label,
            value: strValue,
            options: spec.options,
            onChange: (next) => saveValue(next),
          }}
          disabled={readOnly || busy}
          describedBy={spec.description ? `${fieldId}-desc` : undefined}
        />
        <SourceAndActionsBar
          fieldId={fieldId}
          sourceLabel={sourceLabel}
          sourceKey={source}
          canReset={canReset}
          busy={busy}
          readOnly={readOnly}
          onReset={resetValue}
        />
        {spec.description && (
          <FieldHelp id={`${fieldId}-desc`} underBox>
            {spec.description}
          </FieldHelp>
        )}
      </div>
    );
  }

  if (spec.type === 'agents') {
    const selected = Array.isArray(effective) ? effective.filter((v): v is string => typeof v === 'string') : [];
    const pool = [...new Set([...candidateAgents, ...selected])];
    const options: MultiOption[] = pool.map((name) => ({
      value: name,
      label: name,
      selected: selected.includes(name),
    }));
    const displayValue =
      selected.length === 0 ? null : selected.length === 1 ? selected[0] : accExtAgentsCount(selected.length);
    return (
      <div data-ext-setting={spec.id} data-setting-type="agents" className="flex flex-col gap-1">
        <MultiSelectField
          id={fieldId}
          label={spec.label}
          value={displayValue}
          placeholder={pool.length === 0 ? ACC_EXT_SETTINGS_NO_AGENTS : ACC_EXT_SETTINGS_CHOOSE_AGENTS}
          options={options}
          onOptionChange={(name, on) => {
            const next = on ? [...selected.filter((x) => x !== name), name] : selected.filter((x) => x !== name);
            saveValue(next);
          }}
          searchPlaceholder={options.length > SEARCH_FROM ? ACC_EXT_SETTINGS_SEARCH_AGENTS : undefined}
          describedBy={spec.description ? `${fieldId}-desc` : undefined}
          disabled={readOnly || busy || pool.length === 0}
        />
        <SourceAndActionsBar
          fieldId={fieldId}
          sourceLabel={sourceLabel}
          sourceKey={source}
          canReset={canReset}
          busy={busy}
          readOnly={readOnly}
          onReset={resetValue}
        />
        {spec.description && (
          <FieldHelp id={`${fieldId}-desc`} underBox>
            {spec.description}
          </FieldHelp>
        )}
      </div>
    );
  }

  if (spec.type === 'number') {
    const parsed = parseNumberSetting(draft);
    const numberError = 'error' in parsed ? parsed.error : undefined;
    const showError = dirty || touched ? numberError : undefined;
    const handleSaveNumber = () => {
      if (!dirty || !('value' in parsed)) return;
      saveValue(parsed.value);
    };
    return (
      <div data-ext-setting={spec.id} data-setting-type="number" className="flex flex-col gap-1">
        <div data-filled-field="" className={cn(ADK_BOX, showError && ADK_BOX_ERROR)}>
          <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-ui-surface-bright opacity-50" />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] transition-colors duration-short3 ease-standard group-hover/field:bg-ui-state-hover"
          />
          <label id={`${fieldId}-label`} htmlFor={fieldId} className="block cursor-text truncate px-3 pt-2 body-small text-ui-on-surface-variant">
            {spec.label}
          </label>
          <div className="flex items-center gap-2">
            <input
              id={fieldId}
              type="number"
              step="any"
              value={draft}
              disabled={readOnly || busy}
              aria-invalid={showError ? true : undefined}
              aria-describedby={showError || spec.description ? `${fieldId}-help` : undefined}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => handleEnterKey(e, { stop: true, submit: () => handleSaveNumber() })}
              className="min-w-0 flex-1 bg-transparent px-3 pb-2 pt-0.5 body-medium tabular-nums text-ui-on-surface placeholder:text-ui-on-surface-variant focus:outline-none disabled:text-ui-state-disabled-label"
            />
            {spec.unit && (
              <span data-setting-unit="" className="shrink-0 pb-2 pr-3 pt-0.5 body-small text-ui-on-surface-variant">
                {spec.unit}
              </span>
            )}
          </div>
        </div>
        <FieldHelp id={`${fieldId}-help`} error={showError} underBox>
          {spec.description}
        </FieldHelp>
        <SourceAndActionsBar
          fieldId={fieldId}
          sourceLabel={sourceLabel}
          sourceKey={source}
          canReset={canReset}
          busy={busy}
          readOnly={readOnly}
          onReset={resetValue}
          save={{ disabled: !dirty || !parsed.ok, onSave: handleSaveNumber }}
        />
      </div>
    );
  }

  const isSecretRef = spec.type === 'secret_ref';
  const secretErr = isSecretRef && (dirty || touched) ? (validateSecretRef(draft) ?? undefined) : undefined;
  const canSaveText = dirty && (!isSecretRef || validateSecretRef(draft) === null);
  const handleSaveText = () => {
    if (!canSaveText) return;
    saveValue(isSecretRef ? draft.trim() : draft);
  };
  const helpText = isSecretRef
    ? [spec.description, ACC_EXT_SETTINGS_SECRET_REF_HINT].filter(Boolean).join(' ')
    : spec.description;

  return (
    <div data-ext-setting={spec.id} data-setting-type={spec.type} className="flex flex-col gap-1">
      <FormTextField
        id={fieldId}
        label={spec.label}
        value={draft}
        disabled={readOnly || busy}
        placeholder={isSecretRef ? ACC_EXT_SETTINGS_SECRET_REF_PLACEHOLDER : undefined}
        autoComplete={isSecretRef ? 'off' : undefined}
        spellCheck={isSecretRef ? false : undefined}
        error={secretErr}
        help={helpText || undefined}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => handleEnterKey(e, { stop: true, submit: () => handleSaveText() })}
      />
      <SourceAndActionsBar
        fieldId={fieldId}
        sourceLabel={sourceLabel}
        sourceKey={source}
        canReset={canReset}
        busy={busy}
        readOnly={readOnly}
        onReset={resetValue}
        save={{ disabled: !canSaveText, onSave: handleSaveText }}
      />
    </div>
  );
};

export const ExtensionSettingsSection: React.FC<ExtensionSettingsSectionProps> = ({
  idPrefix,
  extensionName,
  open,
  agent,
  candidateAgents,
  readOnly,
  remote,
}) => {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const caps = useCapabilities();
  const isRemote = remote ?? caps.isRemote;
  const storageVersion = useRemoteUserSettingsVersion();
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const queryKey = useMemo(
    () => ['adk', 'ext-settings', extensionName, agent ?? ''] as const,
    [extensionName, agent],
  );

  const sessionQuery = useQuery({
    queryKey: ['adk', 'ext-settings-session'] as const,
    queryFn: () => currentHubSession(hub),
    enabled: Boolean(open && isRemote),
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const userEmail =
    isRemote && sessionQuery.data?.signed_in && sessionQuery.data.email ? sessionQuery.data.email : null;

  const settingsQuery = useQuery({
    queryKey,
    queryFn: () =>
      agent ? hub.getExtensionSettings(extensionName, { agent }) : hub.getExtensionSettings(extensionName),
    enabled: Boolean(open && extensionName),
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });

  const saveMutation = useMutation<ExtensionSettingsDoc, unknown, ExtensionSettingWrite>({
    mutationFn: (write) => hub.putExtensionSetting(extensionName, write),
    onMutate: (write) => {
      setSavingKey(write.key);
      setSaveError(null);
    },
    onSuccess: (doc) => {
      queryClient.setQueryData(queryKey, doc);
      void queryClient.invalidateQueries({ queryKey: ['adk', 'ext-settings', extensionName] });
    },
    onError: (err) => {
      setSaveError(err instanceof Error && err.message ? err.message : ACC_EXT_SETTINGS_SAVE_ERROR);
    },
    onSettled: () => {
      setSavingKey(null);
    },
  });

  const rawDoc = settingsQuery.data;
  const doc = useMemo(() => {
    void storageVersion;
    if (!rawDoc || !isRemote || !userEmail) return rawDoc;
    return overlayRemoteUserSettings(rawDoc, userEmail);
  }, [rawDoc, isRemote, userEmail, storageVersion]);

  if (settingsQuery.isPending || (isRemote && open && sessionQuery.isLoading)) return null;

  if (settingsQuery.isError) {
    if (settingsQuery.error instanceof HubError && settingsQuery.error.status === 404) return null;
    const msg = settingsQuery.error instanceof Error ? settingsQuery.error.message : ACC_EXT_SETTINGS_SAVE_ERROR;
    return (
      <section
        id={`${idPrefix}-settings`}
        aria-label={ACC_EXT_SETTINGS_SECTION_TITLE}
        className="col-span-full flex min-w-0 flex-col gap-2"
      >
        <h3 className={ACC_CARD_TITLE}>{ACC_EXT_SETTINGS_SECTION_TITLE}</h3>
        <p className={ACC_CARD_MUTED}>{msg}</p>
      </section>
    );
  }

  if (!doc || (doc.settings.length === 0 && doc.notes.length === 0)) return null;

  const hasEditableUserSettings =
    isRemote && !readOnly && Boolean(userEmail) && doc.settings.some((spec) => spec.scope === 'user');
  const noteText = readOnly
    ? ACC_EXT_SETTINGS_READ_ONLY_NOTE
    : isRemote
      ? hasEditableUserSettings
        ? ACC_EXT_SETTINGS_REMOTE_USER_NOTE
        : ACC_EXT_SETTINGS_READ_ONLY_NOTE
      : null;

  const handleWrite = (spec: ExtensionSettingSpec, write: ExtensionSettingWrite) => {
    if (isRemote) {
      if (readOnly || spec.scope !== 'user' || !userEmail) return;
      try {
        writeRemoteUserSetting(userEmail, extensionName, write.key, write.value);
        setSaveError(null);
      } catch {
        setSaveError(ACC_EXT_SETTINGS_SAVE_ERROR);
      }
      return;
    }
    saveMutation.mutate(write);
  };

  return (
    <section
      id={`${idPrefix}-settings`}
      aria-label={ACC_EXT_SETTINGS_SECTION_TITLE}
      className="col-span-full flex min-w-0 flex-col gap-3"
    >
      <h3 className={ACC_CARD_TITLE}>{ACC_EXT_SETTINGS_SECTION_TITLE}</h3>
      {noteText && doc.settings.length > 0 && (
        <p id={`${idPrefix}-settings-readonly`} className={ACC_CARD_MUTED}>
          {noteText}
        </p>
      )}
      {saveError && (
        <p id={`${idPrefix}-settings-error`} role="alert" className="body-small text-ui-error">
          {saveError}
        </p>
      )}
      <div className="flex flex-col gap-4">
        {doc.settings.map((spec) => {
          const rowReadOnly = readOnly || (isRemote && (spec.scope !== 'user' || !userEmail));
          const canResetOverride = isRemote
            ? spec.scope === 'user' && Boolean(userEmail) && hasRemoteUserOverride(userEmail, extensionName, spec.id)
            : undefined;
          return (
            <SettingRow
              key={spec.id}
              idPrefix={idPrefix}
              spec={spec}
              agent={agent}
              candidateAgents={candidateAgents}
              readOnly={rowReadOnly}
              canResetOverride={canResetOverride}
              busy={savingKey === spec.id}
              onWrite={(write) => handleWrite(spec, write)}
            />
          );
        })}
      </div>
      {doc.notes.length > 0 && (
        <div className="flex flex-col gap-1">
          {doc.notes.map((note) => (
            <p key={note} className="body-small text-ui-on-surface-variant">
              {note}
            </p>
          ))}
        </div>
      )}
    </section>
  );
};
