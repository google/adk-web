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

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../ui/foundation/Button.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { MarkdownLite } from '../../ui/shared/conversation/MarkdownLite.tsx';
import { getArtifact } from '../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { FormDialog, ADK_TONAL_ON_DIALOG } from '../../platform/shared/fields.tsx';
import { Loading } from '../../platform/shared/PageFrame.tsx';
import { readableMarkdown } from './Thread.tsx';
import type { AdkPart } from '../../platform/core/adkTypes.ts';
import {
  accArtifactFact,
  ADK_ARTIFACT_CLOSE,
  ADK_ARTIFACT_DOWNLOAD,
  ADK_ARTIFACT_FAILED,
  ADK_ARTIFACT_LOADING,
  ADK_ARTIFACT_NO_PREVIEW,
  adkArtifactVersionLabel,
} from '../../copy.ts';

/** ADK sends bytes as base64, sometimes URL-safe: decode either. */
const decodeBytes = (data: string) => {
  const binary = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};

/** The artifact as text, an image URL, or a blob to download. */
function readArtifact(part: AdkPart) {
  if (part.text !== undefined) return { mime: 'text/plain', text: part.text, blob: new Blob([part.text], { type: 'text/plain' }) };
  const mime = part.inlineData?.mimeType || 'application/octet-stream';
  const bytes = decodeBytes(part.inlineData?.data ?? '');
  const blob = new Blob([bytes], { type: mime });
  const text = mime.startsWith('text/') || mime.includes('json') ? new TextDecoder().decode(bytes) : undefined;
  return { mime, text, blob };
}

/**
 * An artifact of the session (the panel's Artifacts rows): the version the row names, else the latest, from
 * `adk web`, previewed by type (Markdown rendered, other text in code, an
 * image as itself), with Download beside Close.
 */
export const ArtifactDialog: React.FC<{
  app: string;
  userId: string;
  sessionId: string;
  repo?: string | null;
  name: string | null;
  /** The version to open; the latest when absent. */
  version?: number;
  onClose: () => void;
}> = ({ app, userId, sessionId, repo, name, version, onClose }) => {
  const hub = useHubClient();
  const artifact = useQuery({
    queryKey: repo
      ? ['adk', 'artifact', app, userId, sessionId, name, version ?? 'latest', repo]
      : ['adk', 'artifact', app, userId, sessionId, name, version ?? 'latest'],
    queryFn: () => getArtifact(hub, app, userId, sessionId, name!, undefined, version, repo).then(readArtifact),
    enabled: !!name,
  });
  const imageUrl = React.useMemo(
    () => (artifact.data?.mime.startsWith('image/') ? URL.createObjectURL(artifact.data.blob) : null),
    [artifact.data],
  );
  React.useEffect(() => () => void (imageUrl && URL.revokeObjectURL(imageUrl)), [imageUrl]);

  const download = () => {
    if (!artifact.data || !name) return;
    const url = URL.createObjectURL(artifact.data.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const data = artifact.data;
  return (
    <FormDialog
      id="adk-artifact"
      open={!!name}
      onClose={onClose}
      width={800}
      title={name && version !== undefined ? adkArtifactVersionLabel(name, version) : (name ?? '')}
      lead={data ? <p id="adk-artifact-fact">{accArtifactFact(data.mime, data.blob.size)}</p> : undefined}
      actions={
        <>
          <Button id="adk-artifact-close" type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {ADK_ARTIFACT_CLOSE}
          </Button>
          <Button id="adk-artifact-download" type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} disabled={!data} onClick={download}>
            {ADK_ARTIFACT_DOWNLOAD}
          </Button>
        </>
      }
    >
      {artifact.isLoading ? (
        <Loading label={ADK_ARTIFACT_LOADING} />
      ) : artifact.error ? (
        <p role="alert" className="body-medium text-ui-error">
          {ADK_ARTIFACT_FAILED.replace('{message}', (artifact.error as Error).message)}
        </p>
      ) : imageUrl ? (
        <img src={imageUrl} alt={name ?? ''} className="max-h-[480px] self-start rounded-medium" />
      ) : data?.text !== undefined ? (
        data.mime === 'text/markdown' ? (
          <MarkdownLite text={readableMarkdown(data.text)} />
        ) : (
          <pre className="whitespace-pre-wrap break-words rounded-card bg-ui-surface-dim p-4 text-[13px] leading-5 text-ui-on-surface" style={{ fontFamily: CODE_FONT_FAMILY }}>
            {data.text}
          </pre>
        )
      ) : (
        <p className="body-medium text-ui-on-surface-variant">{ADK_ARTIFACT_NO_PREVIEW}</p>
      )}
    </FormDialog>
  );
};
