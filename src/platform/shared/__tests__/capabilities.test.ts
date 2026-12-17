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

import { describe, expect, it } from 'vitest';
import type { HubHost } from '../../../hub/index.ts';
import {
  deriveCapabilities,
  parseAccMode,
  readOnlyParam,
} from '../capabilities.ts';

describe('capabilities (Mode + Host + capabilities.cloud_writes)', () => {
  it('parses builder, manager, and legacy admin alias', () => {
    expect(parseAccMode('builder')).toBe('builder');
    expect(parseAccMode('manager')).toBe('manager');
    expect(parseAccMode('admin')).toBe('manager');
    expect(parseAccMode('other')).toBeNull();
    expect(parseAccMode(null)).toBeNull();
    expect(readOnlyParam(new URLSearchParams('mode=admin'))).toBe(true);
    expect(readOnlyParam(new URLSearchParams('mode=manager'))).toBe(true);
    expect(readOnlyParam(new URLSearchParams('readonly=1'))).toBe(true);
    expect(readOnlyParam(new URLSearchParams('readonly=true'))).toBe(true);
    expect(readOnlyParam(new URLSearchParams('mode=builder'))).toBe(false);
  });

  it('allows local and cloud writes when sessionReadOnly is false', () => {
    const caps = deriveCapabilities({ host: 'local', cloudWrites: true });
    expect(caps.isRemote).toBe(false);
    expect(caps.sessionReadOnly).toBe(false);
    expect(caps.pageReadOnly).toBe(false);
    expect(caps.readOnlyLocked).toBe(false);
    expect(caps.canWrite).toBe(true);
    expect(caps.canWriteCloud).toBe(true);
    expect(caps.canRunExtensionAction('substrate')).toBe(true);
    expect(caps.canRunExtensionAction('substrate', 'builder')).toBe(true);
    expect(caps.canRunExtensionAction('substrate', 'manager')).toBe(true);
  });

  it('keeps local writes open but blocks cloud writes on local hub when cloud_writes is false', () => {
    const caps = deriveCapabilities({ host: 'local', cloudWrites: false });
    expect(caps.isRemote).toBe(false);
    expect(caps.canWrite).toBe(true);
    expect(caps.canWriteCloud).toBe(false);
  });

  it('blocks ACC writes and builder extension actions when sessionReadOnly is enabled', () => {
    const caps = deriveCapabilities({ host: 'local', cloudWrites: true, sessionReadOnly: true });
    expect(caps.isRemote).toBe(false);
    expect(caps.sessionReadOnly).toBe(true);
    expect(caps.readOnlyLocked).toBe(true);
    expect(caps.canWrite).toBe(false);
    expect(caps.canWriteCloud).toBe(false);
    expect(caps.canRunExtensionAction('substrate')).toBe(false);
    expect(caps.canRunExtensionAction('substrate', 'builder')).toBe(false);
    expect(caps.canRunExtensionAction('substrate', 'manager')).toBe(true);
    expect(caps.canRunExtensionAction('substrate', { entry: 'manager' })).toBe(true);
  });

  it('forces read-only on remote host while allowing allowlisted extension actions and keeping readOnlyLocked false', () => {
    const caps = deriveCapabilities({
      host: 'remote',
      cloudWrites: true, // even if a malformed session claims true, remote forces read-only
      remoteActionExtensions: ['substrate'],
    });
    expect(caps.isRemote).toBe(true);
    expect(caps.sessionReadOnly).toBe(false);
    expect(caps.readOnlyLocked).toBe(false);
    expect(caps.canWrite).toBe(false);
    expect(caps.canWriteCloud).toBe(false);
    expect(caps.canRunExtensionAction('substrate')).toBe(true);
    expect(caps.canRunExtensionAction('substrate', 'builder')).toBe(true);
    expect(caps.canRunExtensionAction('partner-ext')).toBe(false);
    expect(caps.canRunExtensionAction(undefined)).toBe(false);
  });

  it('enforces both sessionReadOnly and remote extension allowlist on remote host', () => {
    const caps = deriveCapabilities({
      host: 'remote',
      cloudWrites: false,
      sessionReadOnly: true,
      remoteActionExtensions: ['substrate'],
    });
    expect(caps.isRemote).toBe(true);
    expect(caps.sessionReadOnly).toBe(true);
    expect(caps.readOnlyLocked).toBe(true);
    expect(caps.canWrite).toBe(false);
    expect(caps.canWriteCloud).toBe(false);
    expect(caps.canRunExtensionAction('substrate', 'manager')).toBe(true);
    expect(caps.canRunExtensionAction('substrate', 'builder')).toBe(false);
    expect(caps.canRunExtensionAction('partner-ext', 'manager')).toBe(false);
  });

  it('fails closed on unknown host values (no writes, no local runtime, no extension actions)', () => {
    const caps = deriveCapabilities({
      host: 'unknown' as HubHost,
      cloudWrites: true,
      remoteActionExtensions: ['substrate'],
    });
    expect(caps.isRemote).toBe(true);
    expect(caps.canWrite).toBe(false);
    expect(caps.canWriteCloud).toBe(false);
    expect(caps.canRunExtensionAction('substrate')).toBe(false);
    expect(caps.canRunExtensionAction('substrate', 'manager')).toBe(false);
  });

  it('blocks writes when pageReadOnly is set on a local hub', () => {
    const caps = deriveCapabilities({
      host: 'local',
      cloudWrites: true,
      pageReadOnly: true,
    });
    expect(caps.pageReadOnly).toBe(true);
    expect(caps.readOnlyLocked).toBe(true);
    expect(caps.canWrite).toBe(false);
    expect(caps.canWriteCloud).toBe(false);
  });
});
