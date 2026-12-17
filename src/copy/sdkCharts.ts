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


// The chart card pattern's gallery demo (`src/sdk/gallery/demos/chartCard.demo.tsx`). Invented data.
export const SDK_DEMO_CHART_CARD_TITLE = 'Chart card';
export const SDK_DEMO_CHART_CARD_LATENCY = 'Request latency';
export const SDK_DEMO_CHART_CARD_TAKEAWAY = 'p95 is 1.2 s now, against 1.1 s typical';
/** How the takeaway's figure was measured: the caption's hover card (`captionHover`), never the caption. */
export const SDK_DEMO_CHART_CARD_METHOD = 'p95 of 5-minute buckets';
export const SDK_DEMO_CHART_CARD_SPEND = 'Spend';
export const sdkDemoChartCardReadout = (time: string, value: string): string => `${time}: ${value}`;
export const sdkDemoChartCardLabel = (title: string, takeaway?: string): string => (takeaway ? `${title}. ${takeaway}` : title);
