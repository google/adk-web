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
 * Multi-owner contact dialog (`ContactDialog`): composes a Gmail draft or
 * copies owner emails for Google Chat using `AdkDialog` and `AdkTextArea`.
 */
import React, { useMemo, useState } from 'react';
import { Button } from '../../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, TextArea } from '../../../platform/shared/fields.tsx';
import {
  ACC_DRILL_CONTACT_CHAT,
  ACC_DRILL_CONTACT_COPY,
  ACC_DRILL_CONTACT_EMAIL,
  ACC_DRILL_CONTACT_MESSAGE,
  ACC_DRILL_CONTACT_TO,
  ACC_O28P_CHAT_COPIED,
  ADK_EXT_CLOSE,
  accDrillContactTitle,
  accO28pMailSubject,
} from '../../../copy.ts';

export interface ContactOwnerTarget {
  name?: string;
  email: string;
}

export interface ContactDialogProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  agent: string;
  owners: readonly ContactOwnerTarget[];
  subject?: string;
  initialMessage?: string;
}

function uniqueOwners(owners: readonly ContactOwnerTarget[]): ContactOwnerTarget[] {
  const seen = new Set<string>();
  const out: ContactOwnerTarget[] = [];
  for (const o of owners) {
    const email = o.email.trim();
    if (!email || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    out.push({ name: o.name?.trim() || undefined, email });
  }
  return out;
}

export const ContactDialog: React.FC<ContactDialogProps> = ({
  id = 'acc-fleet-contact-dialog',
  open,
  onClose,
  agent,
  owners,
  subject,
  initialMessage,
}) => {
  const list = useMemo(() => uniqueOwners(owners), [owners]);
  const ownerSummary = list.length === 1 ? list[0].name || list[0].email : `${list.length} owners`;
  const [draftKey, setDraftKey] = useState<string>('');
  const [draft, setDraft] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState(false);

  const key = `${agent}:${list.map((o) => o.email).join(',')}`;
  const defaultBody = initialMessage ?? `${accO28pMailSubject(agent)}\n`;
  const message = (draftKey === key ? draft : null) ?? defaultBody;
  const resolvedSubject = subject ?? accO28pMailSubject(agent);
  const emails = list.map((o) => o.email);

  const updateDraft = (value: string) => {
    setDraftKey(key);
    setDraft(value);
  };

  const copyMessage = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(message).catch(() => {});
    }
  };

  const onChatClick = () => {
    if (emails.length && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(emails.join(', ')).catch(() => {});
    }
    setChatNotice(true);
  };

  const emailUrl = useMemo(() => {
    if (!emails.length) return undefined;
    const url = new URL('https://mail.google.com/mail/');
    url.searchParams.set('view', 'cm');
    url.searchParams.set('fs', '1');
    url.searchParams.set('to', emails.join(','));
    url.searchParams.set('su', resolvedSubject);
    if (message.trim()) url.searchParams.set('body', message);
    url.searchParams.set('tf', 'cm');
    return url.toString();
  }, [emails, resolvedSubject, message]);

  return (
    <FormDialog
      id={id}
      open={open}
      onClose={onClose}
      title={accDrillContactTitle(ownerSummary, agent)}
      actions={
        <>
          <Button type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {ADK_EXT_CLOSE}
          </Button>
          <Button
            type="button"
            variant="on-surface"
            size="ui-small"
            disabled={!emails.length}
            href={emails.length ? 'https://chat.google.com/' : undefined}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onChatClick}
          >
            {ACC_DRILL_CONTACT_CHAT}
          </Button>
          <Button
            type="button"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={!emails.length}
            href={emailUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {ACC_DRILL_CONTACT_EMAIL}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="body-small text-ui-on-surface-variant">{ACC_DRILL_CONTACT_TO}</span>
          <div className="flex flex-wrap gap-1.5">
            {list.map((o) => (
              <span
                key={o.email}
                data-contact-recipient={o.email}
                className="inline-flex items-center rounded-full bg-ui-surface-dim px-2.5 py-0.5 body-small text-ui-on-surface"
              >
                {o.name ? `${o.name} (${o.email})` : o.email}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <TextArea
            id={`${id}-message`}
            label={ACC_DRILL_CONTACT_MESSAGE}
            value={message}
            rows={4}
            onChange={(e) => updateDraft(e.target.value)}
          />
          <div className="flex items-center justify-between gap-2">
            {chatNotice ? (
              <div role="status" className="body-small text-ui-on-surface-variant">
                {ACC_O28P_CHAT_COPIED}
              </div>
            ) : (
              <span />
            )}
            <HeaderIconButton id={`${id}-copy`} icon="content_copy" label={ACC_DRILL_CONTACT_COPY} onClick={copyMessage} />
          </div>
        </div>
      </div>
    </FormDialog>
  );
};
