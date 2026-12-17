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

// A link to an agent's page from the feed (#899): a real `href`, so middle-click and copy-link work.
import React from 'react';
import { NOTICE_ROUTE, type NoticeTarget } from './activityFormat.ts';
import { ACTIVITY_NOTICE_OPEN, activityNoticeDeployOpen, activityNoticeEvalOpen } from '../../copy.ts';
import { ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { plainClick } from '../../platform/navigation/crumbHref.ts';
import { useAppHref, useAppNavigate } from '../../platform/core/state.ts';

export const ActivityLink: React.FC<{
  route: string;
  /** `repo` is encoded by the URL builder. */
  extra: Record<string, string>;
  label: string;
  ariaLabel?: string;
  className?: string;
}> = ({ route, extra, label, ariaLabel, className }) => {
  const navigate = useAppNavigate();
  const href = useAppHref(route, extra);
  return (
    <a
      href={href}
      aria-label={ariaLabel}
      className={`${ACC_TEXT_ACTION} body-small text-ui-on-surface ${className ?? ''}`}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        navigate(route, extra);
      }}
    >
      {label}
    </a>
  );
};

/** "Open" an agent's eval runs or deployments. */
export const ActivityOpenLink: React.FC<{ target: NoticeTarget; app: string; repo: string | null }> = ({ target, app, repo }) => (
  <ActivityLink
    route={NOTICE_ROUTE[target]}
    extra={{ app, ...(repo ? { repo } : {}) }}
    label={ACTIVITY_NOTICE_OPEN}
    ariaLabel={target === 'eval' ? activityNoticeEvalOpen : activityNoticeDeployOpen}
  />
);
