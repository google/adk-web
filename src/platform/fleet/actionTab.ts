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
 * The tab an extension action with a one-time link opens. The click opens it at once on ACC's own route, so no
 * popup blocker stops it, and that tab runs the action and replaces itself with the link (`AdkActionTabPage`): the
 * agent's one-time link lives only in the tab that uses it, never in this page, its URL, history or caches.
 *
 * The click hands the request over through `localStorage` under a random key the tab's URL names. The tab takes it
 * once, within a minute, so a reloaded, copied or crafted URL of that route runs nothing. When the action is done the
 * tab leaves a report without the agent's one-time link under the same key, so the page that opened it can say so and read its rows
 * again; it reads them again too when the tab closes or never reports.
 */
import { ROUTES } from '../../routes.ts';
import { dropStorageItem, readStored, storageItem, storedKeys, writeStored } from '../storage/webStorage.ts';

// The hand-off keys are used once: read or write, then forget the storage object, so none piles up in memory. None of
// these throws: blocked or full storage (some private modes) leaves the click and the tab running (`webStorage.ts`).
const takeOnce = (name: string): string | null => {
  const raw = readStored(name);
  writeStored(name, null);
  dropStorageItem(name);
  return raw;
};
const removeOnce = (name: string): void => {
  writeStored(name, null);
  dropStorageItem(name);
};

/** What the click asked for: the action, its parameters and whether its confirmation was answered. */
export interface ActionTabRequest {
  agent: string;
  action: string;
  title: string;
  params: Record<string, string>;
  target: string;
  fleet: string;
  confirmed: boolean;
  /** An action on a fleet's own row, which acts in the fleet rather than on an agent named after it. */
  group: boolean;
  /** The agent a fleet action creates: when it answers "still starting", the tab opens that agent instead of giving up. */
  creates?: string;
}

/** What the tab says back when the action is done: never the agent's one-time link. */
export interface ActionTabReport {
  /** True when the tab went on to the link. */
  opened: boolean;
  /** The extension's message. */
  text: string;
  /** The opener should read its rows again: the action failed in a way that says they are stale. */
  stale: boolean;
  /** The extension's notice with the link, such as what updating an older build keeps. */
  notice?: string;
  /** A fleet action made its agent, even when there is no link to open yet. */
  created?: boolean;
  /** A Google consent link for the page that opened the tab to follow in its own tab; the tab closes. */
  google?: string;
}

const PREFIX = 'acc-action-tab:';
const REPORT_PREFIX = 'acc-action-tab-report:';
const LIFETIME_MS = 60_000;
// A wake and a link can take minutes; a watcher left longer belongs to a tab that will never report.
const WATCH_MS = 10 * 60_000;
const CLOSED_POLL_MS = 1_000;

/** The tab a click opened: the key its request and report go under, and the window, to see it close. */
export interface ActionTab {
  key: string;
  tab: Window;
}

/** 128 random bits as hex: `crypto.randomUUID` needs a secure context, and a local hub may be plain http. */
const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Opens the tab for `request`, inside the click; null when the browser blocked it. */
export function openActionTab(request: ActionTabRequest): ActionTab | null {
  dropExpired();
  const key = randomKey();
  // The tab reads the request from storage: with storage refused it would find nothing, so no tab opens.
  const saved = writeStored(PREFIX + key, JSON.stringify({ ...request, expires: Date.now() + LIFETIME_MS }));
  dropStorageItem(PREFIX + key);
  if (!saved) {
    removeOnce(PREFIX + key);
    return null;
  }
  const url = new URL(window.location.href);
  url.hash = `${ROUTES.DEV_TOOLS_ADK_OPEN}?key=${key}`;
  const tab = window.open(url.toString(), '_blank');
  if (!tab) {
    removeOnce(PREFIX + key);
    return null;
  }
  // The tab moves on to the extension's page, which gets no handle back to ACC.
  tab.opener = null;
  return { key, tab };
}

/**
 * Calls `onReport` once the tab reports, or `onGone` when it closes first or never reports; returns the function that
 * stops watching with neither, for a page that goes away.
 */
export function watchActionTab({ key, tab }: ActionTab, onReport: (report: ActionTabReport) => void, onGone: () => void): () => void {
  const name = REPORT_PREFIX + key;
  const onReportWritten = (raw: string | null) => {
    if (raw === null) return;
    stop();
    removeOnce(name);
    const report = parseReport(raw);
    if (report) onReport(report);
  };
  const gone = () => {
    stop();
    onGone();
  };
  const timer = setTimeout(gone, WATCH_MS);
  // `closed` stays readable after the tab moves to another origin.
  const poll = setInterval(() => tab.closed && gone(), CLOSED_POLL_MS);
  // The tab writes the report from another tab: the SDK storage hears it through the shared `storage` listener.
  const unsubscribe = storageItem(name).subscribe(onReportWritten);
  const stop = () => {
    clearTimeout(timer);
    clearInterval(poll);
    unsubscribe();
  };
  return stop;
}

/** For a page that went away with the tab still running: drops the report when it comes, which may hold a Google link. */
export function detachActionTab(tab: ActionTab): void {
  removeOnce(REPORT_PREFIX + tab.key);
  watchActionTab(tab, () => undefined, () => undefined);
}

/** The tab's side: leaves the report for the page that opened it. */
export function reportActionTab(key: string, report: ActionTabReport): void {
  writeStored(REPORT_PREFIX + key, JSON.stringify(report));
  dropStorageItem(REPORT_PREFIX + key);
}

function parseReport(raw: string): ActionTabReport | null {
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.opened !== 'boolean' || typeof v.text !== 'string' || typeof v.stale !== 'boolean') return null;
    return { opened: v.opened, text: v.text, stale: v.stale, ...(typeof v.notice === 'string' && v.notice ? { notice: v.notice } : {}),
      ...(v.created === true ? { created: true } : {}),
      ...(typeof v.google === 'string' && v.google ? { google: v.google } : {}),
    };
  } catch {
    return null;
  }
}

/** The request the click left under `key`, once; null when there is none, it is used up or over a minute old. */
export function takeActionTabRequest(key: string): ActionTabRequest | null {
  const raw = takeOnce(PREFIX + key);
  dropExpired();
  return parse(raw);
}

const isText = (v: unknown): v is string => typeof v === 'string';

/** The stored request, or null for anything not written by `openActionTab` in the last minute. */
function parse(raw: string | null): ActionTabRequest | null {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const params = v.params;
  const paramsOk = !!params && typeof params === 'object' && Object.values(params).every(isText);
  const fieldsOk = [v.agent, v.action, v.title, v.target, v.fleet].every(isText) && typeof v.confirmed === 'boolean' && typeof v.group === 'boolean';
  if (!paramsOk || !fieldsOk || typeof v.expires !== 'number' || v.expires < Date.now()) return null;
  return {
    agent: v.agent as string,
    action: v.action as string,
    title: v.title as string,
    params: params as Record<string, string>,
    target: v.target as string,
    fleet: v.fleet as string,
    confirmed: v.confirmed as boolean,
    group: v.group as boolean,
    ...(isText(v.creates) && v.creates ? { creates: v.creates } : {}),
  };
}

/** Drops requests no tab took (a tab closed before it loaded) and reports no page read (the opener had closed). */
function dropExpired(): void {
  for (const name of storedKeys()) {
    if (!name.startsWith(PREFIX) && !name.startsWith(REPORT_PREFIX)) continue;
    const expired = name.startsWith(REPORT_PREFIX) || parse(readStored(name)) === null;
    if (expired) removeOnce(name);
    else dropStorageItem(name);
  }
}
