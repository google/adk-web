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

import React, { useMemo, useState } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_ACCORDION_ITEMS,
  SDK_DEMO_ACCORDION_LABEL,
  SDK_DEMO_ACCORDION_SINGLE,
  SDK_DEMO_DISCLOSURE_BODY,
  SDK_DEMO_DISCLOSURE_SECRET,
  SDK_DEMO_DISCLOSURE_TITLE,
  SDK_DEMO_DISCLOSURE_TRIGGER,
  SDK_DEMO_FOLD_QUICK,
  SDK_DEMO_REDUCED_MOTION,
  SDK_PANEL_PHASES,
  sdkDemoPanelPhase,
} from '../../../copy/sdkMotion.ts';
import { DisclosureChevron } from '../../../ui/shared/Disclosure.tsx';
import { prefersReducedMotion } from '../../core/kernel/env.ts';
import type { Feedback } from '../../core/kernel/feedback.ts';
import { usePanel } from '../../react/usePanel.ts';
import type { SdkDemo } from '../registry.ts';

type ItemKey = keyof typeof SDK_DEMO_ACCORDION_ITEMS;
const KEYS = Object.keys(SDK_DEMO_ACCORDION_ITEMS) as ItemKey[];
const DISABLED = new Set<ItemKey>(['billing']);

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const HEADER =
  'flex h-10 w-full items-center justify-between gap-2 rounded-small px-3 text-start body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface aria-disabled:text-ui-on-surface-variant aria-disabled:hover:bg-transparent';
// ACC's fold (`ACC_FOLD`): height between 0 and its own (`--sdk-panel-height`) while the content fades, 250ms open and
// 200ms close on the glide curve; `quick` on the standard curve. Reduced motion is handled by `feedback`: no animation.
const FOLD =
  'h-[var(--sdk-panel-height)] overflow-hidden transition-[height,opacity] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-200 data-[state=closed]:opacity-0 motion-reduce:transition-none';
const FOLD_QUICK =
  'h-[var(--sdk-panel-height)] overflow-hidden transition-[height,opacity] duration-[250ms] ease-standard data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-200 data-[state=closed]:opacity-0 motion-reduce:transition-none';
const BODY = 'px-3 pb-3 pt-1 body-medium text-ui-on-surface-variant';

interface ItemProps {
  item: ItemKey;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feedback: Feedback;
  quick: boolean;
}

/** One accordion section: a heading wrapping its header button, and a region labelled by it. Controlled by the group. */
const AccordionItem: React.FC<ItemProps> = ({ item, open, onOpenChange, feedback, quick }) => {
  const disabled = DISABLED.has(item);
  const panel = usePanel({ open, onOpenChange, disabled, region: true, feedback, findable: true, id: `sdk-demo-accordion-${item}` });
  return (
    <div className="border-b border-ui-on-surface-low last:border-b-0">
      <h3 className="m-0">
        <button type="button" className={HEADER} {...panel.triggerProps()}>
          <span>{SDK_DEMO_ACCORDION_ITEMS[item].title}</span>
          <DisclosureChevron open={panel.open} />
        </button>
      </h3>
      <div className={quick ? FOLD_QUICK : FOLD} {...panel.panelProps()}>
        <p className={BODY}>{SDK_DEMO_ACCORDION_ITEMS[item].body}</p>
      </div>
    </div>
  );
};

/** A disclosure (uncontrolled, findable) and an accordion (controlled, one or many open) on `usePanel` and `bindPanel`. */
export const DisclosureDemo: React.FC = () => {
  const [reduced, setReduced] = useState(false);
  const [quick, setQuick] = useState(false);
  const [single, setSingle] = useState(true);
  const [rtl, setRtl] = useState(false);
  const [openKeys, setOpenKeys] = useState<ItemKey[]>(['model']);
  // The toggle only forces reduced motion on; off, the OS setting still decides (never pass a bare `false`).
  const feedback = useMemo<Feedback>(() => ({ reducedMotion: () => reduced || prefersReducedMotion() }), [reduced]);
  const disclosure = usePanel({ findable: true, feedback, id: 'sdk-demo-disclosure' });

  const setItem = (item: ItemKey, open: boolean) =>
    setOpenKeys((keys) => (open ? (single ? [item] : [...keys.filter((key) => key !== item), item]) : keys.filter((key) => key !== item)));

  return (
    <div className="flex flex-col gap-4" dir={rtl ? 'rtl' : 'ltr'} data-sdk-part="disclosure-demo">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={reduced} onClick={() => setReduced((on) => !on)}>
          {SDK_DEMO_REDUCED_MOTION}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={quick} onClick={() => setQuick((on) => !on)}>
          {SDK_DEMO_FOLD_QUICK}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={single} onClick={() => setSingle((on) => !on)}>
          {SDK_DEMO_ACCORDION_SINGLE}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
      </div>

      <div className="w-80 rounded-medium border border-ui-on-surface-low" data-sdk-part="disclosure-demo-single">
        <button type="button" className={HEADER} {...disclosure.triggerProps()}>
          <span>{SDK_DEMO_DISCLOSURE_TRIGGER}</span>
          <DisclosureChevron open={disclosure.open} />
        </button>
        <div className={quick ? FOLD_QUICK : FOLD} {...disclosure.panelProps()}>
          <p className={BODY}>{SDK_DEMO_DISCLOSURE_BODY}</p>
          <p className={BODY}>{SDK_DEMO_DISCLOSURE_SECRET}</p>
        </div>
      </div>
      <p className="body-small text-ui-on-surface-variant">{sdkDemoPanelPhase(SDK_PANEL_PHASES[disclosure.phase])}</p>

      <section className="w-80 rounded-medium border border-ui-on-surface-low" aria-label={SDK_DEMO_ACCORDION_LABEL} data-sdk-part="disclosure-demo-accordion">
        {KEYS.map((item) => (
          <AccordionItem key={item} item={item} open={openKeys.includes(item)} onOpenChange={(open) => setItem(item, open)} feedback={feedback} quick={quick} />
        ))}
      </section>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'disclosure',
  kind: 'behavior',
  family: 'motion',
  title: SDK_DEMO_DISCLOSURE_TITLE,
  helpers: ['usePanel', 'bindPanel', 'animateIn', 'animateOut', 'bindFindable', 'hiddenAttrs'],
  Component: DisclosureDemo,
};
