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
 * `LiveIcon`: an `<Icon>` that plays its story on hover. It takes what `<Icon>` takes and
 * forwards it to the glyph, so `className="text-[20px]"` still lands on the glyph span and the span is still the first
 * `[class*="symbols"]` inside. The story comes from the registry (`ICON_FX_REGISTRY`, from `stories/`); a glyph with no
 * story, and a selected (`filled`) icon whose story has no selected telling, hold still (`data-icon-fx="none"`); a
 * selected icon that plays carries `data-icon-fx-selected` and plays its story's selected telling.
 * `effect="none"` holds it still too; `effect={false}` draws a plain `<Icon>`.
 *
 * The selected form (`filled`): a glyph with designed selected art at its size (`selectedArtFor`) draws the
 * glyph at rest (hidden for an entry with `outline: 'none'`) over `<SelectedArt>`, both inside the glyph layer, in the
 * glyph's unscaled 1em box, so a story's clip clips them together and the box, the baseline and the layout stay the
 * unselected icon's. Any other glyph draws `<Icon filled>` (the font's form). The glyph span says which form is drawn:
 * `data-icon-filled="art" | "fill" | "stroke"`. The swap is instant: nothing transitions.
 *
 * It plays when the pointer settles on its hover host: the nearest ancestor with `iconFxHostProps`
 * (`data-icon-fx-host`), else the live icon itself. The rules and the listener are in `iconEffectPlayer.ts`.
 *
 * Layout: a grid of one cell, as big as the glyph's 1em box. The glyph sits in a layer whose `clip-path` a story
 * animates. A story with extras stacks one `aria-hidden` `<svg viewBox="0 0 100 100">` over the glyph (no layout, no
 * pointer events, no text), its paths hidden at rest and drawn in the glyph's ink. The SVG does not clip at its viewBox:
 * an extra may paint up to `ICON_FX_REACH` past the box (the host's leading slot leaves a live glyph unclipped). Nothing
 * ever moves.
 *
 * `LiveMark` gives a non-glyph mark (an avatar) the same behaviour: its ring redrawn while its face holds (`ICON_FX_MARK`).
 */
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Icon, resolveIconName, resolveIconPx, type IconProps } from '../Icons.tsx';
import { extraPath } from './iconDraw.ts';
import { EXTRA_DASHARRAY, EXTRA_HIDDEN_OFFSET, effectExtras, resolveIconEffect, type IconEffectName } from './iconEffects.ts';
import { ICON_FX_ATTR, ICON_FX_EXTRA_ATTR, ICON_FX_GLYPH_ATTR, ICON_FX_LAYER_ATTR, ICON_FX_MARK_ATTR, ICON_FX_PART_ATTR, ICON_FX_SELECTED_ATTR, installIconEffects, stopIconEffect } from './iconEffectPlayer.ts';
import { selectedArtFor } from './iconSelectedArt.ts';
import { isCover, type IconExtra } from './iconStrokes.ts';
import { SelectedArt } from './SelectedArt.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/** The attribute a textless copy of the glyph draws its name from (`::before { content: attr(…) }`). */
const COPY_ATTR = 'data-icon-fx-copy';
/** Draws the glyph's name from `COPY_ATTR` (Tailwind writes the rule from this literal class). */
const COPY_CLASS = 'before:content-[attr(data-icon-fx-copy)]';

/**
 * A copy of the glyph with no text node: exactly the element `<Icon>` renders for these props (`Icon` is a pure function
 * of its props, no hooks), its text moved into a `::before` drawn from an attribute. Same font, axes, optical scale and
 * box; it adds nothing to the row's text or accessible name.
 */
const textlessCopy = (props: IconProps): React.ReactNode => {
  const plain = (Icon as (p: IconProps) => React.ReactElement<{ className?: string }>)(props);
  return React.cloneElement(plain, { className: cn(plain.props.className, COPY_CLASS), [COPY_ATTR]: resolveIconName(props.children) } as Record<string, unknown>, null);
};

/** One grid cell for every layer, so the layers stack without changing the box. */
const CELL: React.CSSProperties = { gridArea: '1 / 1' };

/** Installs the one delegated listener (idempotent; safe under StrictMode and module reloads). */
const useIconEffects = () => {
  useEffect(() => installIconEffects(), []);
};

export interface LiveIconProps extends IconProps {
  /** Override the registry: `'none'` holds the icon still; `false` draws a plain `<Icon>`. */
  effect?: IconEffectName | false;
  /** Classes for the wrapper (its layout in the parent, e.g. `shrink-0`); `className` goes to the glyph. */
  wrapperClassName?: string;
}

/** The story's extras: an SVG over the glyph's box, every path hidden at rest (opacity 0, dashed out of view). */
const Extras: React.FC<{ extras: readonly IconExtra[]; pen: number }> = ({ extras, pen }) => (
  <svg
    viewBox="0 0 100 100"
    className="pointer-events-none absolute inset-0 size-full overflow-visible"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    {...{ [ICON_FX_LAYER_ATTR]: 'extras' }}
  >
    {extras.map((x, i) => (
      <path
        key={i}
        d={extraPath(x)}
        pathLength={1}
        strokeWidth={x.fill ? 0 : x.width ?? pen}
        fill={x.fill ? 'currentColor' : 'none'}
        strokeLinecap={x.cap}
        strokeDasharray={EXTRA_DASHARRAY}
        strokeDashoffset={x.fill || isCover(x) || (!isCover(x) && x.enter === 'fade') ? 0 : EXTRA_HIDDEN_OFFSET}
        opacity={0}
        {...{ [ICON_FX_EXTRA_ATTR]: i }}
      />
    ))}
  </svg>
);

/** On the glyph span: which selected form is drawn (`art`; `<Icon filled>` itself sets `fill` or `stroke`). */
const SELECTED_FORM_ATTR = 'data-icon-filled';

/** The pen of extras when a story does not name one: 6% of the box, matching the 20px Material Symbols Rounded stroke. */
const DEFAULT_PEN = 6;

export const LiveIcon: React.FC<LiveIconProps> = ({ effect, wrapperClassName, children, className, size, style, filled, font, rounded, ...rest }) => {
  useIconEffects();
  const liveRef = useRef<HTMLSpanElement>(null);
  const spec = resolveIconEffect(children, effect === false ? 'none' : effect, false, !!filled);
  // When the form changes (selected or not, another glyph or telling) or the icon unmounts, whatever it plays or holds
  // stops at once: no mark is ever left on the new form.
  useLayoutEffect(() => {
    const el = liveRef.current;
    return () => stopIconEffect(el);
  }, [children, filled, spec]);
  const glyphProps = { className, size, style, filled, font, rounded };
  if (effect === false) return <Icon {...glyphProps} {...rest}>{children}</Icon>;
  const extras = effectExtras(spec);
  const parts = spec.effect === 'story' ? spec.story?.parts : undefined;
  // The designed selected form: the glyph at rest (positioned, so it paints over the art) on the art, in one 1em box.
  const px = resolveIconPx(size, className, style);
  const art = filled ? selectedArtFor(children, px) : undefined;
  const artGlyph = art
    ? {
      filled: false,
      className: cn(className, 'relative'),
      style: art.outline === 'none' ? { ...style, visibility: 'hidden' as const } : style,
      [SELECTED_FORM_ATTR]: 'art',
    }
    : null;
  return (
    <span
      ref={liveRef}
      className={cn('relative grid shrink-0', wrapperClassName)}
      {...{ [ICON_FX_ATTR]: spec.effect, [ICON_FX_GLYPH_ATTR]: children }}
      {...(filled && spec.effect === 'story' ? { [ICON_FX_SELECTED_ATTR]: '' } : {})}
    >
      <span className={cn('grid', art && 'relative')} style={CELL} {...{ [ICON_FX_LAYER_ATTR]: 'glyph' }}>
        {parts
          // A glyph whose pieces move (`parts`): one copy per piece in the one cell, each clipped to its region (through
          // the gaps, so at rest they compose to the plain glyph) about its origin. The first copy is the glyph span; the
          // others draw the glyph's name from an attribute (`::before`), so the row's text stays the glyph's name once.
          ? parts.map((part, i) => (
            <span key={part.id} className={cn('grid', art && 'relative')} style={{ ...CELL, clipPath: part.region, transformOrigin: part.origin }} {...{ [ICON_FX_PART_ATTR]: i }}>
              {art && <SelectedArt glyph={children} px={px} />}
              {i === 0 ? <Icon {...glyphProps} {...rest} {...artGlyph}>{children}</Icon> : textlessCopy({ ...glyphProps, ...rest, ...artGlyph, children })}
            </span>
          ))
          : <>
            {art && <SelectedArt glyph={children} px={px} />}
            <Icon {...glyphProps} {...rest} {...artGlyph}>{children}</Icon>
          </>}
      </span>
      {extras.length > 0 && <Extras extras={extras} pen={spec.story?.pen ?? DEFAULT_PEN} />}
    </span>
  );
};
LiveIcon.displayName = 'LiveIcon';

export interface LiveMarkProps {
  children: React.ReactNode;
  /** `'none'` holds the mark still; `false` for no live wrapper at all. */
  effect?: IconEffectName | false;
  className?: string;
}

/** A non-glyph mark (an avatar, a logo) that plays a story like a live icon: its ring redrawn by default. */
export const LiveMark: React.FC<LiveMarkProps> = ({ children, effect, className }) => {
  useIconEffects();
  if (effect === false) return <span className={cn('grid shrink-0', className)}>{children}</span>;
  const spec = resolveIconEffect(undefined, effect, true);
  return (
    <span className={cn('grid shrink-0', className)} {...{ [ICON_FX_ATTR]: spec.effect, [ICON_FX_MARK_ATTR]: '' }}>
      <span className="grid" style={CELL} {...{ [ICON_FX_LAYER_ATTR]: 'glyph' }}>
        {children}
      </span>
    </span>
  );
};
LiveMark.displayName = 'LiveMark';
