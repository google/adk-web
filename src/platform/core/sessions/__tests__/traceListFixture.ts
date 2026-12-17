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

// A real `agents-cli deployments traces --agent demo-adk-tools --environment dev --json --limit 3` answer (trace-list/v1),
// trimmed to its shape: three traces, one with no session_id, newest first, the first two in different sessions.
export const REAL_TRACE_LIST = {
  schema: 'trace-list/v1',
  agent: 'demo-adk-tools',
  env: 'dev',
  source: 'cloud_trace',
  content_captured: false,
  bigquery_provisioned: false,
  location: { kind: 'cloud_trace', uri: 'https://console.cloud.google.com/traces/list?project=123456789012' },
  traces: [
    { id: '0a71d39d7d6487ce4da8193d735d3fa0', start: '2026-11-09T16:26:05.155700Z', status: 'ok', source: 'deployed', steps: 4, schema_version: 'ATIF-v1.8', duration_ms: 8257, title: 'invoke_workflow demo_adk_tools', session_id: '2496491831479500800' },
    { id: '160f8cca00c56dba005a031abcba329a', start: '2026-11-08T00:53:48.237807687Z', status: 'ok', source: 'deployed', steps: 4, schema_version: 'ATIF-v1.8', duration_ms: 3974, title: 'invoke_workflow demo_adk_tools', session_id: '2204415363653828608' },
    { id: '22dc258afa5e0ce24d100316c3c7b761', start: '2026-11-08T00:53:46.256728392Z', status: 'ok', source: 'deployed', steps: 1, schema_version: 'ATIF-v1.8', duration_ms: 0, title: 'a2a.server.events.event_queue_v2.EventQueueSource.remove_sink' },
  ],
  next_page_token: 'abc',
} as const;
