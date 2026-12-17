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

import React, { useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { SegmentedSwitch } from '../../ui/shared/SegmentedSwitch.tsx';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import {
  a2uiSurfaceToViewSpec,
  parseSurfaceA2uiJson,
  serializeSurfaceA2uiJson,
  viewSpecToA2uiSurface,
} from '../../platform/a2ui/index.ts';
import {
  parseViewYaml,
  serializeViewYaml,
  type ViewSpec,
} from '../../platform/views/index.ts';
import {
  ACC_VIEW_ACTION_DUPLICATE,
  ACC_VIEW_DIALOG_A2UI_APPLY,
  ACC_VIEW_DIALOG_A2UI_COPY,
  ACC_VIEW_DIALOG_A2UI_DESC,
  ACC_VIEW_DIALOG_YAML_APPLY,
  ACC_VIEW_DIALOG_YAML_COPIED,
  ACC_VIEW_DIALOG_YAML_COPY,
  ACC_VIEW_DIALOG_YAML_DESC,
  ACC_VIEW_DIALOG_YAML_FIELD_LABEL,
  ACC_VIEW_MODE_A2UI,
  ACC_VIEW_MODE_YAML,
  ACC_VIEW_YAML_READONLY_BANNER,
  ACC_VIEW_YAML_UPLOAD,
} from '../../copy.ts';

type SourceFormat = 'yaml' | 'a2ui';

/**
 * The code field of a YAML editor: the code font on the code background (dark in both themes), 16px corners and
 * padding, a hairline ring that turns to the 2px ink ring on keyboard focus.
 */
export const YAML_EDITOR_CLASS =
  'w-full resize-y rounded-large p-4 body-small leading-relaxed ring-1 ring-ui-on-surface-low focus:outline-none focus-visible:ring-2 focus-visible:ring-ui-on-surface';
export const YAML_EDITOR_STYLE: React.CSSProperties = {
  fontFamily: CODE_FONT_FAMILY,
  backgroundColor: 'var(--sys-color-code-background)',
  color: 'var(--sys-color-code-primary-text)',
};

/** A YAML editor's errors: one Body S line each in the error role, announced as they change. */
export const YamlErrors: React.FC<{ id?: string; errors: readonly string[] }> = ({ id, errors }) =>
  errors.length > 0 ? (
    <div id={id} role="alert" className="flex flex-col gap-1">
      {errors.map((err) => (
        <p key={err} className="body-small text-ui-error">
          {err}
        </p>
      ))}
    </div>
  ) : null;

export interface ViewYamlPanelProps {
  readonly id?: string;
  readonly value: string;
  readonly onChange?: (next: string) => void;
  readonly readOnly?: boolean;
  readonly embedded?: boolean;
  readonly fallbackSpec: ViewSpec;
  readonly onApply?: (parsed: ViewSpec) => void;
  readonly applyLabel?: string;
  readonly onDuplicate?: () => void;
  readonly allowA2uiToggle?: boolean;
}

export const ViewYamlPanel: React.FC<ViewYamlPanelProps> = ({
  id = 'acc-view-yaml-panel',
  value,
  onChange,
  readOnly = false,
  embedded = false,
  fallbackSpec,
  onApply,
  applyLabel,
  onDuplicate,
  allowA2uiToggle = false,
}) => {
  const baseSpec = fallbackSpec;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [format, setFormat] = useState<SourceFormat>('yaml');
  const [a2uiDraft, setA2uiDraft] = useState<string>('');
  const [submitErrors, setSubmitErrors] = useState<readonly string[]>([]);

  const liveYamlCheck = useMemo(() => parseViewYaml(value), [value]);
  const activeA2uiText = useMemo(() => {
    if (a2uiDraft) return a2uiDraft;
    const spec = liveYamlCheck.ok ? liveYamlCheck.view : baseSpec;
    return serializeSurfaceA2uiJson(viewSpecToA2uiSurface(spec));
  }, [a2uiDraft, liveYamlCheck, baseSpec]);

  const liveA2uiCheck = useMemo(() => parseSurfaceA2uiJson(activeA2uiText), [activeA2uiText]);

  const displayErrors =
    submitErrors.length > 0
      ? submitErrors
      : format === 'yaml'
        ? liveYamlCheck.ok
          ? []
          : liveYamlCheck.errors
        : liveA2uiCheck.ok
          ? []
          : [liveA2uiCheck.error];

  const activeText = format === 'yaml' ? value : activeA2uiText;
  const resolvedApplyLabel =
    applyLabel ?? (format === 'yaml' ? ACC_VIEW_DIALOG_YAML_APPLY : ACC_VIEW_DIALOG_A2UI_APPLY);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(activeText);
    toast.show(ACC_VIEW_DIALOG_YAML_COPIED);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSubmitErrors([]);
        if (format === 'a2ui') {
          setA2uiDraft(reader.result);
        } else {
          onChange?.(reader.result);
        }
      }
    };
    reader.readAsText(file);
  };

  const handleApply = () => {
    if (format === 'a2ui') {
      const parsed = parseSurfaceA2uiJson(activeA2uiText);
      if (!parsed.ok) {
        setSubmitErrors([parsed.error]);
        return;
      }
      setSubmitErrors([]);
      const spec = a2uiSurfaceToViewSpec(parsed.surface, baseSpec);
      onChange?.(serializeViewYaml(spec));
      onApply?.(spec);
      return;
    }

    const parsed = parseViewYaml(value);
    if (!parsed.ok) {
      setSubmitErrors(parsed.errors);
      return;
    }
    setSubmitErrors([]);
    setA2uiDraft(serializeSurfaceA2uiJson(viewSpecToA2uiSurface(parsed.view)));
    onApply?.(parsed.view);
  };

  const content = (
    <div id={embedded ? id : undefined} className="flex flex-col gap-3">
      {allowA2uiToggle && (
        <SegmentedSwitch
          id={`${id}-format`}
          label={ACC_VIEW_MODE_YAML}
          value={format}
          onChange={(next) => {
            const nextFormat = next as SourceFormat;
            setSubmitErrors([]);
            if (nextFormat === 'a2ui') {
              const spec = liveYamlCheck.ok ? liveYamlCheck.view : baseSpec;
              setA2uiDraft(serializeSurfaceA2uiJson(viewSpecToA2uiSurface(spec)));
            }
            setFormat(nextFormat);
          }}
          options={[
            { id: 'yaml', label: ACC_VIEW_MODE_YAML },
            { id: 'a2ui', label: ACC_VIEW_MODE_A2UI },
          ]}
        />
      )}
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 body-small text-ui-on-surface-variant">
          {format === 'a2ui' ? ACC_VIEW_DIALOG_A2UI_DESC : ACC_VIEW_DIALOG_YAML_DESC}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {!readOnly && (onChange || format === 'a2ui') && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".yaml,.yml,.json,.txt"
                onChange={handleFileChange}
                className="sr-only"
                aria-label={ACC_VIEW_YAML_UPLOAD}
              />
              <HeaderIconButton
                id={`${id}-upload`}
                icon="upload"
                label={ACC_VIEW_YAML_UPLOAD}
                onClick={() => fileInputRef.current?.click()}
              />
            </>
          )}
          <HeaderIconButton
            id={`${id}-copy`}
            icon="content_copy"
            label={format === 'a2ui' ? ACC_VIEW_DIALOG_A2UI_COPY : ACC_VIEW_DIALOG_YAML_COPY}
            onClick={handleCopy}
          />
        </div>
      </div>

      {readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-medium bg-ui-surface-dim px-3 py-2">
          <span className="body-small text-ui-on-surface-variant">{ACC_VIEW_YAML_READONLY_BANNER}</span>
          {onDuplicate && (
            <Button
              id={`${id}-duplicate`}
              variant="tonal-kit"
              size="ui-small"
              onClick={onDuplicate}
            >
              {ACC_VIEW_ACTION_DUPLICATE}
            </Button>
          )}
        </div>
      )}

      <textarea
        id={`${id}-editor`}
        aria-label={ACC_VIEW_DIALOG_YAML_FIELD_LABEL}
        value={activeText}
        readOnly={readOnly}
        onChange={(e) => {
          setSubmitErrors([]);
          if (format === 'a2ui') {
            setA2uiDraft(e.target.value);
          } else {
            onChange?.(e.target.value);
          }
        }}
        rows={embedded ? 24 : 18}
        spellCheck={false}
        style={YAML_EDITOR_STYLE}
        className={cn(embedded ? 'min-h-[55vh]' : 'min-h-[360px]', 'scroll-thin', YAML_EDITOR_CLASS)}
      />

      {!readOnly && <YamlErrors errors={displayErrors} />}

      {!readOnly && onApply && (
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            id={`${id}-apply`}
            variant="tonal-kit"
            size="ui-small"
            onClick={handleApply}
          >
            {resolvedApplyLabel}
          </Button>
        </div>
      )}
    </div>
  );

  if (embedded) return content;
  return <SectionCard id={id}>{content}</SectionCard>;
};

export function createStarterTemplateYaml(): string {
  return serializeViewYaml({
    id: 'custom-spend-latency',
    name: 'Spend & latency overview',
    description: 'Custom spend, volume, and reliability overview',
    category: 'custom',
    scope: { agents: [], env: 'all', range: '7d' },
    sections: [
      {
        id: 'board-overview',
        type: 'board',
        title: 'Fleet overview',
        cards: [
          { id: 'c-spend', kind: 'kpi', metric: 'spend', width: 'third' },
          { id: 'c-tokens', kind: 'kpi', metric: 'tokens', width: 'third' },
          { id: 'c-latency', kind: 'kpi', metric: 'latency_p95', width: 'third' },
          { id: 'c-by-agent', kind: 'bar_breakdown', metric: 'spend', groupBy: 'agent', width: 'half' },
          { id: 'c-err-agent', kind: 'bar_breakdown', metric: 'error_rate', groupBy: 'agent', width: 'half' },
          {
            id: 'c-top-failing',
            kind: 'table',
            metric: 'failed_requests',
            groupBy: 'agent',
            limit: 5,
            sort: 'desc',
            width: 'full',
          },
        ],
      },
    ],
  });
}
