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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeOf, pageLocale, toLocale, userLocale } from '../locale.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('toLocale', () => {
  it('keeps a tag Intl accepts, canonicalized', () => {
    expect(toLocale('en-US')).toBe('en-US');
    expect(toLocale('EN-us')).toBe('en-US');
    expect(toLocale('zh-hant-tw')).toBe('zh-Hant-TW');
  });

  it('reads POSIX tags, with their encoding and modifier dropped', () => {
    expect(toLocale('en_US')).toBe('en-US');
    expect(toLocale('en-US@posix')).toBe('en-US');
    expect(toLocale('de_DE.UTF-8@euro')).toBe('de-DE');
  });

  it('gives undefined for a tag Intl rejects, or none', () => {
    expect(toLocale('not a tag!')).toBeUndefined();
    expect(toLocale('')).toBeUndefined();
    expect(toLocale(null)).toBeUndefined();
    expect(toLocale(undefined)).toBeUndefined();
    expect(toLocale('.UTF-8')).toBeUndefined();
  });

  it('handles 1 MB tags cleanly without throwing or backtracking', () => {
    const long = `${'a_'.repeat(500_000)}x`;
    expect(toLocale(long)).toBeUndefined();
    expect(toLocale(`en_US.${'x'.repeat(1_000_000)}`)).toBe('en-US');
  });

  it('gives a tag every Intl constructor takes without a RangeError', () => {
    const locale = toLocale('de_DE.UTF-8@euro');
    expect(() => new Intl.NumberFormat(locale).format(1234.5)).not.toThrow();
    expect(new Intl.NumberFormat(locale).format(1234.5)).toBe('1.234,5');
  });
});

describe('userLocale', () => {
  it('reads the first of navigator.languages', () => {
    expect(userLocale({ languages: ['fr-CA', 'en-US'], language: 'en-US' })).toBe('fr-CA');
  });

  it('falls through an unusable first language to the next one, then to navigator.language', () => {
    expect(userLocale({ languages: ['@@@', 'en_GB'] })).toBe('en-GB');
    expect(userLocale({ languages: [], language: 'en-US@posix' })).toBe('en-US');
  });

  it('is undefined without a navigator (the server)', () => {
    vi.stubGlobal('navigator', undefined);
    expect(userLocale()).toBeUndefined();
    expect(userLocale(undefined)).toBeUndefined();
  });
});

describe('pageLocale and localeOf without a document', () => {
  it('is undefined on the server, and localeOf falls back to en-US', () => {
    vi.stubGlobal('navigator', undefined);
    expect(pageLocale()).toBeUndefined();
    expect(localeOf()).toBe('en-US');
    expect(localeOf('ja_JP')).toBe('ja-JP');
    expect(localeOf('bogus tag')).toBe('en-US');
  });
});
