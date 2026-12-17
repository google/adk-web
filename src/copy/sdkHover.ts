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

// Copy for the SDK hover card pattern (`sdk/patterns/hover-card/`), its gallery demo and its guard messages.

export const SDK_HOVER_DEMO_TITLE = 'Hover card pattern';
export const SDK_HOVER_DEMO_HINT =
  'Rest on a name or Tab to it: its card opens at once. Move into the card and it stays. Tab again to reach its actions; Escape closes it.';
export const SDK_HOVER_DEMO_OWNERS = {
  maria: { name: 'Maria Lopez', team: 'Payments platform', email: 'maria@example.com' },
  ken: { name: 'Ken Ito', team: 'Support agents', email: 'ken@example.com' },
} as const;
export const SDK_HOVER_DEMO_BODY = 'Owns 4 agents. Reviews every new deployment before it goes live.';
export const SDK_HOVER_DEMO_CHAT = 'Chat';
export const SDK_HOVER_DEMO_EMAIL = 'Send email';
/** A dev warning when a hover card is handed more than two actions. */
export const SDK_HOVER_TOO_MANY_ACTIONS = 'HoverCard: a hover card holds at most two actions; the rest were left out ([hover card actions]).';
/** A dev warning when a hover card's body renders an icon or SVG. */
export const SDK_HOVER_BODY_ICON = 'HoverBody: body text in a hover card takes no icons or glyphs; use plain text or HoverBullets ([hover body no icons]).';
/**
 * A dev warning when a hover card's trigger spread props of its own over the card's (`{...props} onFocus={…}`, or
 * `{...merge(…)} {...rest}`): the card kept its ref and handlers, and the warning names the one way to write it.
 */
export const sdkHoverTriggerKept = (keys: string) =>
  `HoverCard: the trigger's own props replaced the card's ${keys}; the card kept both. Spread {...merge({ ...yours })} alone, never your props after {...props} or after merge.`;
/** Words the hover owners' tests render (invented). */
export const SDK_HOVER_TEST = {
  owner: 'Maria Lopez',
  ownerTeam: 'Payments platform',
  ownerBody: 'Owns 4 agents.',
  pin: 'Pin',
  chat: 'Chat',
  spend: 'Spend this month',
  model: 'Model: gemini-2.5-flash',
  deploy: 'Deploy',
  failed: 'Failed 2 minutes ago.',
  retry: 'Retry',
} as const;

// The hover card forms' demos (invented): facts as lines with a subtitle, and one card shared by items that hold actions.
export const SDK_HOVER_FACTS_TITLE = 'Hover card: subtitle and facts as lines';
export const SDK_HOVER_FACTS_HINT = 'Rest on a figure: the card reads its title, the window as its subtitle, then one bullet per fact. No table, no footer.';
export const SDK_HOVER_FACTS_DEMO = {
  trigger: 'Error rate 0.4%',
  title: 'Error rate',
  subtitle: 'Last 7 days',
  facts: [
    { label: 'Basis', value: 'Measured, 5xx of requests' },
    { label: 'Coverage', value: '343 of 354 agents' },
    { label: 'Prior 7 days', value: '0.5%' },
  ],
} as const;
export const SDK_HOVER_ACTIONS_TITLE = 'Hover card: actions per item';
export const SDK_HOVER_ACTIONS_HINT =
  'Rest on an item or press Enter on it: its card opens with its actions, and a key moves focus into them. Escape or a press outside closes it; Tab past the last action hands focus back.';
export const SDK_HOVER_ACTIONS_DEMO = [
  { id: 'trace', label: 'Cloud Trace API', meta: 'Google Cloud API', line: 'Enabled on this project.', primary: 'Open in console', secondary: 'Read docs' },
  { id: 'role', label: 'Cloud Trace User role', meta: 'IAM role', line: 'Ask your project admin to grant it.', primary: 'Copy command', secondary: 'Read docs' },
] as const;
