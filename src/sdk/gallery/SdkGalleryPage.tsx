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

// The SDK gallery (`#/tune/sdk`, dev only, out of the hub bundle): every behavior and pattern with a live demo.

import React from 'react';
import { SDK_GALLERY_BEHAVIORS, SDK_GALLERY_NO_PATTERNS, SDK_GALLERY_PATTERNS, SDK_GALLERY_TITLE } from '../../copy/sdk.ts';
import { SDK_DEMOS, type SdkDemo } from './registry.ts';
import { PageScroller } from '../patterns/page-scroller/PageScroller.tsx';

const DemoSection: React.FC<{ demo: SdkDemo }> = ({ demo }) => (
  <section id={demo.id} data-sdk-demo={demo.id} className="flex flex-col gap-5">
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <h3 className="body-large-emphasized text-ui-on-surface">{demo.title}</h3>
      <code className="body-small text-ui-on-surface-variant">{demo.helpers.join(' · ')}</code>
    </div>
    <demo.Component />
  </section>
);

const Group: React.FC<{ title: string; demos: readonly SdkDemo[]; empty?: string }> = ({ title, demos, empty }) => (
  <div className="flex flex-col gap-10">
    <h2 className="headline-small text-ui-on-surface">{title}</h2>
    {demos.length === 0 && empty ? <p className="body-medium text-ui-on-surface-variant">{empty}</p> : null}
    {demos.map((demo) => (
      <DemoSection key={demo.id} demo={demo} />
    ))}
  </div>
);

// The page scrolls in the SDK's page scroller, as every product page does (`PageScroller`: the gutter stays).
const SdkGalleryPage: React.FC = () => (
  <main data-sdk-gallery="" className="flex h-screen flex-col bg-ui-surface text-ui-on-surface">
    <PageScroller>
      <div className="mx-auto flex max-w-[960px] flex-col gap-14 px-7 py-12">
        <h1 className="headline-medium">{SDK_GALLERY_TITLE}</h1>
        <Group title={SDK_GALLERY_BEHAVIORS} demos={SDK_DEMOS.filter((demo) => demo.kind === 'behavior')} />
        <Group title={SDK_GALLERY_PATTERNS} demos={SDK_DEMOS.filter((demo) => demo.kind === 'pattern')} empty={SDK_GALLERY_NO_PATTERNS} />
      </div>
    </PageScroller>
  </main>
);

export default SdkGalleryPage;
