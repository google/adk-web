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

// User-facing copy for the SDK gallery demos: error states, truncated text, a row that
// opens a page, and a modal in place. Re-exported from src/copy.ts: keep all export names unique across copy/*.ts. SDK
// code imports this file directly, never the src/copy.ts barrel.

// ── Error state ────────────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_ERROR_TITLE = 'Error state';
export const SDK_DEMO_ERROR_SECTION = 'A section that failed to load';
export const SDK_DEMO_ERROR_INLINE = 'A failed part beside content that still shows';
export const SDK_DEMO_ERROR_MESSAGE = 'The hub did not answer, so the runs could not load.';
export const SDK_DEMO_ERROR_PART = 'One extension could not be read.';

// ── Truncated text ─────────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_TRUNCATED_TITLE = 'Truncated text';
export const SDK_DEMO_TRUNCATED_CUT = 'Cut: hover or Tab to read it whole';
export const SDK_DEMO_TRUNCATED_FITS = 'Fits: plain text, no tooltip, no Tab stop';
export const SDK_DEMO_TRUNCATED_IMAGE =
  'us-central1-docker.pkg.dev/example-project/cloud-run-source-deploy/invoice-triage@sha256:4f1c0a9e7b2d58c6e3a1f0b9d8c7e6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9';
export const SDK_DEMO_TRUNCATED_SHORT = 'invoice-triage';

// ── A row opens a page ─────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_ROW_PAGE_TITLE = 'A row opens a page';
export const SDK_DEMO_ROW_PAGE_TABLE = 'Deployments';
export const SDK_DEMO_ROW_PAGE_COL_NAME = 'Deployment';
export const SDK_DEMO_ROW_PAGE_COL_REGION = 'Region';
export const SDK_DEMO_ROW_PAGE_FACT_NAME = 'Name';
export const SDK_DEMO_ROW_PAGE_FACT_REGION = 'Region';
export const SDK_DEMO_ROW_PAGE_FACT_IMAGE = 'Image';
export const SDK_DEMO_ROW_PAGE_BACK = 'Deployments';
export const sdkDemoRowPageOpen = (name: string) => `Open ${name}`;

// ── A modal in place ───────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_MODAL_PLACE_TITLE = 'A modal opens in place';
export const SDK_DEMO_MODAL_PLACE_PAGE = 'Invoice triage';
export const SDK_DEMO_MODAL_PLACE_BODY = 'The page behind keeps its scroll, tabs and panels while the dialog is open.';
export const SDK_DEMO_MODAL_PLACE_OPEN = 'New agent';
export const SDK_DEMO_MODAL_PLACE_HEADING = 'New agent';
export const SDK_DEMO_MODAL_PLACE_TEXT = 'Name the agent. You can change it later.';
export const SDK_DEMO_MODAL_PLACE_CANCEL = 'Cancel';
export const SDK_DEMO_MODAL_PLACE_CREATE = 'Create';
