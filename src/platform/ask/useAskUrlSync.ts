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
 * Keeps a list's chips and the URL's `ask` parameter in step:
 * the command bar lands on a list with `?ask=...`; the list adopts those chips, and clearing/editing writes them
 * back with `replace: true` so a filtered view stays shareable.
 */
import { useEffect, useEffectEvent, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ACC_ASK_PARAM,
  askChipsFor,
  askNormalizeChips,
  decodeAskChips,
  encodeAskChips,
  type AskChip,
  type AskSurface,
} from './askChips.ts';

export function useAskUrlSync(
  surface: AskSurface,
  value: readonly AskChip[],
  onChange: (chips: AskChip[]) => void,
) {
  const [params, setParams] = useSearchParams();
  const urlRaw = params.get(ACC_ASK_PARAM) ?? '';
  const encoded = encodeAskChips(value);
  const adopting = useRef<string | null>(null);
  const written = useRef<string | null>(null);

  const adoptFromUrl = useEffectEvent((raw: string) => {
    if (raw === encoded || raw === written.current) return;
    const fromUrl = askNormalizeChips(askChipsFor(surface, decodeAskChips(raw)));
    if (encodeAskChips(fromUrl) === encoded) return;
    adopting.current = encodeAskChips(fromUrl);
    onChange(fromUrl);
  });

  useEffect(() => {
    adoptFromUrl(urlRaw);
  }, [urlRaw]);

  const writeToUrl = useEffectEvent((nextEncoded: string) => {
    if (adopting.current !== null) {
      if (adopting.current !== nextEncoded) return;
      adopting.current = null;
    }
    if (nextEncoded === urlRaw) return;
    written.current = nextEncoded;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextEncoded) next.set(ACC_ASK_PARAM, nextEncoded);
        else next.delete(ACC_ASK_PARAM);
        return next;
      },
      { replace: true },
    );
  });

  useEffect(() => {
    writeToUrl(encoded);
  }, [encoded]);
}
