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

import React, { useState } from 'react';
import {
  SDK_DEMO_TILE_GROUP_FEWER,
  SDK_DEMO_TILE_GROUP_LABEL,
  SDK_DEMO_TILE_GROUP_MORE,
  SDK_DEMO_TILE_GROUP_TILES,
  SDK_DEMO_TILE_GROUP_TITLE,
  SDK_DEMO_TILE_GROUP_WIDTH,
  sdkDemoTileGroupReadout,
} from '../../../copy/sdkTiles.ts';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../../ui/shared/card.ts';
import { TileGroup, TileGroupTile } from '../../patterns/tile-group/TileGroup.tsx';
import type { SdkDemo } from '../registry.ts';

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover disabled:opacity-[0.38] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const READOUT = 'body-small text-ui-on-surface-variant';

const MIN_WIDTH = 240;
const MAX_WIDTH = 1200;

/** Six stat tiles of one subject, joined; drag the width to watch the columns and the outline follow. */
const TileGroupDemo: React.FC = () => {
  const [count, setCount] = useState(5);
  const [width, setWidth] = useState(992);
  const [columns, setColumns] = useState(0);
  const tiles = SDK_DEMO_TILE_GROUP_TILES.slice(0, count);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} disabled={count <= 1} onClick={() => setCount((n) => Math.max(1, n - 1))}>
          {SDK_DEMO_TILE_GROUP_FEWER}
        </button>
        <button
          type="button"
          className={TOGGLE}
          disabled={count >= SDK_DEMO_TILE_GROUP_TILES.length}
          onClick={() => setCount((n) => Math.min(SDK_DEMO_TILE_GROUP_TILES.length, n + 1))}
        >
          {SDK_DEMO_TILE_GROUP_MORE}
        </button>
        <label className="flex items-center gap-2 body-small text-ui-on-surface-variant">
          {SDK_DEMO_TILE_GROUP_WIDTH}
          <input
            type="range"
            min={MIN_WIDTH}
            max={MAX_WIDTH}
            step={4}
            value={width}
            data-sdk-part="tile-group-demo-width"
            onChange={(event) => setWidth(Number(event.currentTarget.value))}
          />
        </label>
      </div>
      <div className="max-w-full" style={{ width }}>
        <TileGroup id="sdk-demo-tile-group" label={SDK_DEMO_TILE_GROUP_LABEL} onColumnsChange={setColumns}>
          {tiles.map((tile) => (
            <TileGroupTile key={tile.id} id={`sdk-demo-tile-group-${tile.id}`} title={tile.title}>
              <span className={ACC_CARD_FIGURE}>{tile.figure}</span>
              <span className={ACC_CARD_MUTED}>{tile.detail}</span>
            </TileGroupTile>
          ))}
        </TileGroup>
      </div>
      <p className={READOUT} aria-live="polite" data-sdk-part="tile-group-demo-readout">
        {sdkDemoTileGroupReadout(count, columns)}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'tile-group',
  kind: 'pattern',
  family: 'tile-group',
  title: SDK_DEMO_TILE_GROUP_TITLE,
  helpers: ['TileGroup', 'TileGroupTile', 'tileGroupTreatment'],
  Component: TileGroupDemo,
};
