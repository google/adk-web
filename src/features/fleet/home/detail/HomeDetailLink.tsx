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
 * Navigation anchor and table foot linking a capped Manager Home list to its full detail view.
 * Uses real `<a href>` with `useAdkHref` / `useAdkNavigate`.
 */
import React, { useCallback } from 'react';
import { useHref, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../../../routes.ts';
import { accDetailLinkName, accOpenDetail } from '../../../../copy.ts';
import type { StatusLink } from '../../../../platform/shared/calm/StatusCard.tsx';
import { ACC_TEXT_ACTION, ACC_TEXT_ACTION_SMALL } from '../../../../ui/shared/hoverInk.ts';
import { TableFoot } from '../../../../ui/shared/table/TableFoot.tsx';
import { plainClick } from '../../../../platform/navigation/crumbHref.ts';
import { deployTargetOf, useApp, useAppHref, useAppNavigate } from '../../../../platform/core/state.ts';
import { HOME_GROUP_TITLES, homeDetailIsGroupPage, homeDetailOf, homeDetailQuery } from '../../../../platform/fleet/homeDetails.ts';

type HomeDetailAnchorSize = 'table' | 'card';

const SIZE_CLASS: Record<HomeDetailAnchorSize, string> = {
  table: ACC_TEXT_ACTION,
  card: ACC_TEXT_ACTION_SMALL,
};

export interface HomeDetailAnchorProps {
  view: string;
  label: string;
  extra?: Record<string, string | null | undefined>;
  id: string;
  size?: HomeDetailAnchorSize;
}

export const HomeDetailAnchor: React.FC<HomeDetailAnchorProps> = ({
  view,
  label,
  extra,
  id,
  size = 'table',
}) => {
  const navigate = useAppNavigate();
  const query = { app: '', tab: '', ...homeDetailQuery(view, extra) };
  const href = useAppHref(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query);
  const detail = homeDetailOf(view);
  return (
    <a
      id={id}
      href={href}
      data-home-detail-link={view}
      aria-label={
        detail && !homeDetailIsGroupPage(detail)
          ? accDetailLinkName(label, HOME_GROUP_TITLES[detail.group])
          : undefined
      }
      className={SIZE_CLASS[size]}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        navigate(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query);
      }}
    >
      {label}
    </a>
  );
};

export const HomeDetailLink: React.FC<{
  view: string;
  label: string;
  extra?: Record<string, string | null | undefined>;
  id: string;
}> = ({ view, label, extra, id }) => (
  <TableFoot
    id={`${id}-foot`}
    action={<HomeDetailAnchor id={`${id}-detail`} view={view} label={label} extra={extra} />}
  />
);

/** A direct route target for a domain card whose destination is not a `/fleet-detail/...` subpage (e.g. Home's All agents tab). */
export interface CardLinkTarget {
  readonly route: string;
  readonly query?: Readonly<Record<string, string>>;
}

/**
 * Builds `AccStatusLink` targets for Manager Home cards and key numbers without calling router hooks inside loops.
 */
export function useManagerDetailLinkBuilder(): (view: string, title: string) => StatusLink {
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const app = useApp();
  // `useHref('/')` is the page address up to the route's `/`; the route's own path follows the hash.
  const root = useHref('/').replace(/\/$/, '');
  return useCallback(
    (view: string, title: string): StatusLink => ({
      href: `${root}${deployTargetOf(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, params, { app: '', tab: '', view }, app)}`,
      label: accOpenDetail(title),
      onOpen: () => navigate(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, { app: '', tab: '', view }),
    }),
    [root, params, app, navigate],
  );
}

/** Builds `AccStatusLink` targets for a domain card pointing at a direct app route (such as Home's All agents tab). */
export function useCardTargetLinkBuilder(): (to: CardLinkTarget, title: string) => StatusLink {
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const app = useApp();
  const root = useHref('/').replace(/\/$/, '');
  return useCallback(
    (to: CardLinkTarget, title: string): StatusLink => {
      const query = { app: '', tab: '', ...(to.query ?? {}) };
      return {
        href: `${root}${deployTargetOf(to.route, params, query, app)}`,
        label: accOpenDetail(title),
        onOpen: () => navigate(to.route, query),
      };
    },
    [root, params, app, navigate],
  );
}
