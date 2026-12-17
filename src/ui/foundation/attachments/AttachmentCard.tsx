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
import { Icon } from '../../../styles/Icons.tsx';
import { BUTTON_REMOVE, STATUS_NO_MEDIA } from '../../../copy.ts';
import { Tooltip } from '../../tooltip/Tooltip.tsx';

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * Attachment kinds. The first three are the original anatomies; the rest are
 * "product" attachments that share the file-tile anatomy but lead with a
 * brand/product icon (Figma "Attachments" — node 24128:27404). `avatar` is a
 * full-bleed photo tile with a bottom name label.
 *
 * The trailing group (`chrome`, `sharing`, `screenshare`, `shopping`) matches
 * the Figma "Attachment Chips" rows (node 27470:8056):
 *   chrome      — "Page" with the Chrome logo (a product attachment)
 *   sharing     — "Sharing" with the Chrome logo + a leading 24px icon (active screen-share)
 *   screenshare — "Share screen" outlined chip/tile, no close (inactive screen-share)
 *   shopping    — leading 40px circular media avatar (uses `previewUrl`)
 */
export type AttachmentCardType =
    | 'image' | 'file' | 'video'
    | 'youtube' | 'maps' | 'notebooklm' | 'docs' | 'slides' | 'sheets' | 'chrome'
    | 'avatar'
    | 'sharing' | 'screenshare' | 'shopping';
type AttachmentCardStyle = 'default' | 'loading' | 'error';

/** The product types that render as a dim file-style tile/chip with a leading icon. */
const PRODUCT_TYPES = ['youtube', 'maps', 'notebooklm', 'docs', 'slides', 'sheets', 'chrome'] as const;
type ProductType = typeof PRODUCT_TYPES[number];
const isProductType = (t: AttachmentCardType): t is ProductType =>
    (PRODUCT_TYPES as readonly string[]).includes(t);

/**
 * Leading semantic icon for each attachment category (Apache-2.0 Material Symbols Rounded).
 */
const PRODUCT_LEADING_ICON: Record<ProductType, React.ReactNode> = {
    youtube:    <Icon size={20} style={{ color: 'var(--sys-color-negative)' }}>play_arrow</Icon>,
    maps:       <Icon size={20} style={{ color: 'var(--sys-color-positive)' }}>location_on</Icon>,
    notebooklm: <Icon size={18} style={{ color: 'var(--sys-color-on-surface)' }}>article</Icon>,
    docs:       <Icon size={20} style={{ color: 'var(--sys-color-accent-fixed)' }}>description</Icon>,
    slides:     <Icon size={20} style={{ color: 'var(--sys-color-warning)' }}>slideshow</Icon>,
    sheets:     <Icon size={20} style={{ color: 'var(--sys-color-positive)' }}>table_chart</Icon>,
    chrome:     <Icon size={20} style={{ color: 'var(--sys-color-accent-fixed)' }}>public</Icon>,
};

/**
 * Two main variants matching the Figma "Attachments" page:
 *   'tile'  — square, 20px radius; 112px desktop / 88px mobile (see `size` below)
 *   'chip'  — 48px tall pill, hug width   (Figma "Chips / Input",  node 27470:8091)
 */
type AttachmentVariant = 'tile' | 'chip';

/**
 * Tile sizing (chip is unaffected — chips are always 48px tall):
 *   'desktop' — 112×112px, 12px padding (Figma "Attachment Tiles Desktop", node 14930:38488)
 *   'mobile'  — 88×88px,  8px padding  (Figma "Tiles / Prompt",          node 14930:38487)
 */
export type AttachmentSize = 'desktop' | 'mobile';

interface AttachmentCardProps {
    /** Visual variant: square tile (prompt) or pill chip (input) */
    variant?: AttachmentVariant;
    /** Tile sizing — desktop (112px) or mobile (88px). Default 'desktop'. Ignored for chips. */
    size?: AttachmentSize;
    /** Attachment type — drives anatomy */
    type: AttachmentCardType;
    /** File name / label */
    label?: string;
    /** Short type string shown top-left on file tiles (e.g. "PDF", "CSV") */
    typeLabel?: string;
    /** Thumbnail URL for image/video */
    previewUrl?: string;
    /** Timecode shown on video tiles/chips (e.g. "1:03") */
    duration?: string;
    /** Upload/processing style */
    style?: AttachmentCardStyle;
    /** Force hover state (for demos/static display) */
    forceHover?: boolean;
    /**
     * Force focus state (for demos/static display). Renders the Figma focus
     * indicator — a 3px on-surface ring hugging the outer edge (inset -2px,
     * matching the element radius) on top of the hover overlay, with the close
     * button revealed. Desktop tiles only for tiles; chips are size-agnostic.
     */
    forceFocus?: boolean;
    /** Remove callback — renders × button when provided */
    onRemove?: () => void;
    /** Show × even without onRemove */
    removable?: boolean;
    className?: string;
}

// ─── Shared design tokens ─────────────────────────────────────────────────────
// Every color routes through a UI kit system token (see styles/colors-ge.ts).
// NO raw hex/rgba values — the Figma "Attachment Chips/Tiles" spec maps each
// surface, overlay, and label to one of these tokens (node 27470:8091).
const ERROR_COLOR      = 'var(--sys-color-error)';            // Semantic/Error
const ERROR_BG         = 'var(--sys-color-error-container)';  // Semantic/Error Container
const ON_SURFACE       = 'var(--sys-color-on-surface)';      // On Surfaces/On Surface (label + icon)
const ON_SURFACE_VAR   = 'var(--sys-color-on-surface-variant)'; // On Surface Variant (type label)
const ON_SURFACE_LOW   = 'var(--sys-color-on-surface-low)';  // On Surfaces/On Surface Low (tile/chip fill + outline)
const STATE_HOVER      = 'var(--sys-color-state-hover)';     // States/Hover On surface
const STATE_PRESSED    = 'var(--sys-color-state-pressed)';   // States/Pressed On surface
const FIXED_WHITE      = 'var(--sys-color-white)';           // Fixed/White (close button bg)
const FIXED_BLACK      = 'var(--sys-color-black)';           // Fixed/Black (close icon, focus ring)
const ELEVATION_1      = 'var(--sys-color-elevation-1)';     // Elevation/1 (close button shadow)
// Image-darkening scrims sit ON TOP of a photo, so they're a fixed-black wash
// (derived from the Fixed/Black token) rather than a theme-reactive surface.
const SCRIM_20         = `color-mix(in srgb, ${FIXED_BLACK} 20%, transparent)`; // photo scrim
// Placeholder fill for media tiles when no preview is supplied.
const VIDEO_PLACEHOLDER = `color-mix(in srgb, ${FIXED_BLACK} 12%, transparent)`;
// Elevation/1 drop shadow used by image/video tiles + the video play pill.
const ELEVATION_1_SHADOW = `0 0 12px 0 ${ELEVATION_1}`;
const ELEVATION_1_SHADOW_LG = `0 0 20px 0 ${ELEVATION_1}`;

// ─── Attachments close button (Figma ".Attachments button", node 38522:24717) ─
//
//  Visible circle: 20×20px, borderRadius 999px
//  Tap target:     44×44px absolute centered (extended touch area)
//  Default:        bg Fixed/White, box-shadow 0 0 20px Elevation/1
//  Hover:          bg Fixed/White + States/Hover On surface overlay
//  Focus:          same as hover + 3px solid Fixed/Black ring at 24×24px
//  Pressed:        bg Fixed/White + States/Pressed On surface overlay
//  Icon:           close, 16px, On Surface

function AttachmentsCloseButton({ onRemove, label }: { onRemove: () => void; label: string }) {
    // Visible circle: 20×20px, white, subtle shadow — matches Figma "Button" frame
    // Tap target: 44×44px absolute centered — matches Figma "Tap Target" rectangle
    // No outer sizing wrapper; the button IS 20×20 so it takes zero extra space
    // Icon-only, so it names itself in the kit tooltip.
    return (
        <Tooltip content={BUTTON_REMOVE}>
        <button
            onClick={onRemove}
            aria-label={`Remove ${label}`}
            className="group relative flex items-center justify-center w-5 h-5 rounded-full overflow-hidden flex-shrink-0 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-0"
            style={{ backgroundColor: FIXED_WHITE, boxShadow: `0 0 20px 0 ${ELEVATION_1}`, ['--tw-ring-color' as string]: FIXED_BLACK }}
        >
            {/* Extended 44×44 tap target — invisible, absolute */}
            <span className="absolute -inset-[12px]" aria-hidden="true" />
            {/* State overlay: hover States/Hover, pressed States/Pressed */}
            <span className="absolute inset-0 rounded-full pointer-events-none opacity-0 group-hover:opacity-100 group-active:opacity-0 transition-opacity duration-100" style={{ backgroundColor: STATE_HOVER }} />
            <span className="absolute inset-0 rounded-full pointer-events-none opacity-0 group-active:opacity-100 transition-opacity duration-100" style={{ backgroundColor: STATE_PRESSED }} />
            <Icon className="relative z-10" style={{ fontSize: 16, fontWeight: 330, color: FIXED_BLACK }}>close</Icon>
        </button>
        </Tooltip>
    );
}

// Tile variant: the 48×48px tap-target sits at top-[-2px] right-[-2px] (Figma node 21238:10440).
// The 20px visible circle is centered inside that 48px square via translate(-50%,-50%),
// placing the circle center 22px from the tile corner — straddling the edge slightly.
function TileRemoveButton({ onRemove, label }: { onRemove: () => void; label: string }) {
    return (
        <div className="absolute top-[-2px] right-[-2px] z-10 size-[48px]">
            {/* 20px visible circle centered in the 48px tap-target; icon-only, so it names itself in the kit tooltip */}
            <Tooltip content={BUTTON_REMOVE}>
            <button
                onClick={onRemove}
                aria-label={`Remove ${label}`}
                className="group absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center w-5 h-5 rounded-full overflow-hidden focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-offset-0"
                style={{ backgroundColor: FIXED_WHITE, boxShadow: `0 0 20px 0 ${ELEVATION_1}`, ['--tw-ring-color' as string]: FIXED_BLACK }}
            >
                {/* Extended 44×44 tap target centered on the button */}
                <span className="absolute -inset-[12px]" aria-hidden="true" />
                {/* Hover/pressed state overlay (States/Hover, States/Pressed) */}
                <span className="absolute inset-0 rounded-full pointer-events-none opacity-0 group-hover:opacity-100 group-active:opacity-0 transition-opacity duration-100" style={{ backgroundColor: STATE_HOVER }} />
                <span className="absolute inset-0 rounded-full pointer-events-none opacity-0 group-active:opacity-100 transition-opacity duration-100" style={{ backgroundColor: STATE_PRESSED }} />
                <Icon className="relative z-10" style={{ fontSize: 16, fontWeight: 330, color: FIXED_BLACK }}>close</Icon>
            </button>
            </Tooltip>
        </div>
    );
}

// ─── Focus indicator ring (Figma "Focus indicator", node 38522:24753 / 38522:11277) ─
//
//  A 2px solid on-surface ring that FLOATS outside the element with a 2px gap:
//  the box sits at inset -4px and the 2px border draws inward (−4px → −2px),
//  leaving a 2px transparent gap (−2px → 0) between the element edge and the ring.
//  The on-surface token resolves to #000 (light) and a light gray (dark)
//  automatically, matching the Figma light/dark focus specs. Rendered as an
//  absolutely-positioned sibling OUTSIDE the clipped element so the negative
//  inset isn't cropped by the element's overflow-hidden. The radius is the
//  element radius bumped one notch so the floated corners stay concentric.
function FocusRing({ radius }: { radius: string }) {
    return (
        <div
            aria-hidden="true"
            className={`absolute inset-[-4px] border-2 border-ui-on-surface pointer-events-none ${radius}`}
        />
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TILE VARIANT  (88×88px squares, node 14930:38487 — Tiles / Prompt)
// ═══════════════════════════════════════════════════════════════════════════════

// Size-dependent tile geometry. Desktop is the Figma "Attachment Tiles Desktop"
// spec (112px, 12px padding); mobile is the original "Tiles / Prompt" (88px, 8px).
// The 20px radius and 8px gap (file/product tiles) are shared across both sizes.
const TILE_DIMS: Record<AttachmentSize, { box: string; pad: string }> = {
    desktop: { box: 'w-[112px] h-[112px]', pad: 'p-3' },  // 112px, 12px padding
    mobile:  { box: 'w-[88px] h-[88px]',   pad: 'p-2' },  // 88px,  8px padding
};
const tileBase = (size: AttachmentSize) =>
    `relative ${TILE_DIMS[size].box} rounded-large-increased overflow-hidden flex-shrink-0`;
// File/product tile fill — Figma "On Surfaces/On Surface Low" (applied via style).
const fileFillStyle = { backgroundColor: ON_SURFACE_LOW } as const;
// Hover overlay — Figma "States/Hover On surface".
const HoverOverlay = ({ rounded = false }: { rounded?: boolean }) => (
    <div className={`absolute inset-0 pointer-events-none ${rounded ? 'rounded-full' : ''}`} style={{ backgroundColor: STATE_HOVER }} />
);

function TileSpinner({ onImage = false }: { onImage?: boolean }) {
    // On image/video surfaces the spinner sits on Fixed/White; on dim file tiles
    // it uses On Surface so it adapts to light/dark.
    return (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <Icon className="text-[24px] animate-spin" style={{ color: onImage ? FIXED_WHITE : ON_SURFACE }}>progress_activity</Icon>
        </div>
    );
}

function FileTile({ label, typeLabel, tileStyle, size, isHovered, showClose, onRemove }: {
    label: string; typeLabel: string; tileStyle: AttachmentCardStyle; size: AttachmentSize;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    const isError   = tileStyle === 'error';
    const isLoading = tileStyle === 'loading';
    const pad = TILE_DIMS[size].pad;

    if (isLoading) {
        return (
            <div className={`${tileBase(size)} flex flex-col items-start justify-between ${pad}`} style={fileFillStyle}>
                {isHovered && <HoverOverlay />}
                <TileSpinner />
                {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
            </div>
        );
    }

    return (
        <div className={`${tileBase(size)} flex flex-col items-start justify-between ${pad}`} style={fileFillStyle}>
            {isHovered && <HoverOverlay />}
            {/* Top zone (Figma node 19159:2679): fixed 20px-tall row, items-center —
                vertically centers the type label (or error icon) so its top padding
                matches the desktop tile spec. */}
            <div className="relative z-[1] flex h-5 items-center shrink-0 overflow-hidden">
                {isError
                    ? <Icon className="flex-shrink-0" style={{ fontSize: 20, color: ERROR_COLOR }}>error</Icon>
                    : <span style={{ fontSize: 13, lineHeight: '17px', color: ON_SURFACE_VAR, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>{typeLabel}</span>
                }
            </div>
            {/* Bottom zone: filename — fixed 34px height, left-aligned, overflow ellipsis */}
            <div className="relative z-[1] flex flex-col justify-end min-w-full overflow-hidden" style={{ height: 34 }}>
                <span className="line-clamp-2 break-all" style={{ fontSize: 13, lineHeight: '17px', color: isError ? ERROR_COLOR : ON_SURFACE, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>
                    {label}
                </span>
            </div>
            {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

function ImageTile({ previewUrl, label, tileStyle, size, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; tileStyle: AttachmentCardStyle; size: AttachmentSize;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    const isError   = tileStyle === 'error';
    const isLoading = tileStyle === 'loading';

    if (isError) {
        return (
            <div className={`${tileBase(size)} flex flex-col items-start justify-between ${TILE_DIMS[size].pad}`} style={fileFillStyle}>
                {isHovered && <HoverOverlay />}
                <div className="relative z-[1] shrink-0 overflow-hidden">
                    <Icon className="flex-shrink-0" style={{ fontSize: 20, color: ERROR_COLOR }}>error</Icon>
                </div>
                <div className="relative z-[1] flex flex-col justify-end min-w-full overflow-hidden" style={{ height: 34 }}>
                    <span style={{ fontSize: 13, lineHeight: '17px', color: ERROR_COLOR, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>{STATUS_NO_MEDIA}</span>
                </div>
                {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
            </div>
        );
    }

    return (
        <div className={tileBase(size)}
            style={previewUrl
                ? { backgroundImage: `url(${previewUrl})`, backgroundSize: 'cover', backgroundPosition: 'center', boxShadow: ELEVATION_1_SHADOW }
                : { backgroundColor: ON_SURFACE_LOW, boxShadow: ELEVATION_1_SHADOW }}>
            {isLoading && (
                <>
                    <HoverOverlay />
                    <TileSpinner onImage={!!previewUrl} />
                </>
            )}
            {isHovered && !isLoading && <HoverOverlay />}
            {showClose && onRemove && isHovered && !isLoading && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

function VideoTile({ previewUrl, label, duration, tileStyle, size, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; duration?: string; tileStyle: AttachmentCardStyle; size: AttachmentSize;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    const isLoading = tileStyle === 'loading';
    return (
        <div className={`${tileBase(size)} flex flex-col justify-end ${TILE_DIMS[size].pad}`}
            style={previewUrl
                ? { backgroundImage: `url(${previewUrl})`, backgroundSize: 'cover', backgroundPosition: 'center', boxShadow: ELEVATION_1_SHADOW }
                : { backgroundColor: VIDEO_PLACEHOLDER, boxShadow: ELEVATION_1_SHADOW }}>
            {isLoading && (
                <>
                    <HoverOverlay />
                    <TileSpinner onImage />
                </>
            )}
            {isHovered && !isLoading && <HoverOverlay />}
            {!isLoading && (
                <div className="relative z-[1] flex items-center self-start rounded-full"
                    style={{ height: 28, paddingLeft: 2, paddingRight: 8, gap: 0, backgroundColor: FIXED_WHITE, boxShadow: ELEVATION_1_SHADOW_LG }}>
                    <Icon className="text-[20px]" style={{ color: FIXED_BLACK }}>play_arrow</Icon>
                    {duration && <span style={{ fontSize: 13, lineHeight: '17px', color: FIXED_BLACK, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>{duration}</span>}
                </div>
            )}
            {showClose && onRemove && isHovered && !isLoading && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Product tiles (YouTube / Maps / NotebookLM / Docs / Slides / Sheets) ──────
//
//  Figma "Attachments" rows (node 24128:27404). Same anatomy as FileTile —
//  a dim surface (surfaces/dim), 12px padding, 8px gap — but the top zone holds
//  a 20×20 brand/product leading icon instead of a type label.
function ProductTile({ productType, label, size, isHovered, showClose, onRemove }: {
    productType: ProductType; label: string; size: AttachmentSize;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className={`${tileBase(size)} flex flex-col items-start justify-between ${TILE_DIMS[size].pad}`} style={fileFillStyle}>
            {isHovered && <HoverOverlay />}
            {/* Top zone: 20×20 leading product icon, left-aligned */}
            <div className="relative z-[1] shrink-0 flex items-center justify-center" style={{ width: 20, height: 20 }}>
                {PRODUCT_LEADING_ICON[productType]}
            </div>
            {/* Bottom zone: filename — fixed 34px height, left-aligned, 2-line ellipsis */}
            <div className="relative z-[1] flex flex-col justify-end min-w-full overflow-hidden" style={{ height: 34 }}>
                <span className="line-clamp-2 break-all" style={{ fontSize: 13, lineHeight: '17px', color: ON_SURFACE, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>
                    {label}
                </span>
            </div>
            {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Avatar tile (full-bleed photo + bottom name label) ────────────────────────
//
//  Figma node 19159:10398. A cover photo with a 0.2 black scrim, a bottom-to-top
//  black gradient text scrim (37px), and a white name label anchored bottom-left.
function AvatarTile({ previewUrl, label, size, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; size: AttachmentSize;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className={`${tileBase(size)} flex flex-col justify-end ${TILE_DIMS[size].pad}`}
            style={previewUrl
                ? { backgroundImage: `url(${previewUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
                : { backgroundColor: ON_SURFACE_LOW }}>
            {/* 0.2 fixed-black scrim across the whole tile */}
            <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: SCRIM_20 }} />
            {/* Bottom text scrim: transparent → fixed-black, 37px tall */}
            <div className="absolute bottom-0 left-0 right-0 pointer-events-none" style={{ height: 37, backgroundImage: `linear-gradient(to bottom, transparent, ${FIXED_BLACK})` }} />
            {isHovered && <HoverOverlay />}
            <div className="relative z-[1] flex flex-col justify-end overflow-hidden">
                <span className="truncate" style={{ fontSize: 13, lineHeight: '17px', fontFamily: 'Google Sans Flex', fontWeight: 400, color: FIXED_WHITE }}>
                    {label}
                </span>
            </div>
            {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Screen-share (inactive) tile ──────────────────────────────────────────────
//
//  Figma "Share screen (inactive)" (chip node 28874:11859). File-tile anatomy but
//  OUTLINED: a 1.5px on-surface-low border on the dim surface, leading a 24px
//  `present_to_all` glyph, with the label below. No close button (inactive).
function ScreenShareTile({ label, size, isHovered }: {
    label: string; size: AttachmentSize; isHovered: boolean;
}) {
    return (
        <div className={`${tileBase(size)} flex flex-col items-start justify-between ${TILE_DIMS[size].pad}`}
            style={{ ...fileFillStyle, border: `1.5px solid ${ON_SURFACE_LOW}` }}>
            {isHovered && <HoverOverlay />}
            {/* Top zone: 24px leading screen-share icon, left-aligned */}
            <div className="relative z-[1] shrink-0 flex items-center">
                <Icon style={{ fontSize: 24, color: ON_SURFACE }}>present_to_all</Icon>
            </div>
            {/* Bottom zone: label — fixed 34px height, left-aligned, 2-line ellipsis */}
            <div className="relative z-[1] flex flex-col justify-end min-w-full overflow-hidden" style={{ height: 34 }}>
                <span className="line-clamp-2 break-all" style={{ fontSize: 13, lineHeight: '17px', color: ON_SURFACE, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>
                    {label}
                </span>
            </div>
        </div>
    );
}

// ─── Sharing (active) tile ─────────────────────────────────────────────────────
//
//  Figma "Sharing (active)" (chip node 28926:24869). File-tile anatomy leading a
//  24px Chrome logo with the label below. Removable.
function SharingTile({ label, size, isHovered, showClose, onRemove }: {
    label: string; size: AttachmentSize; isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className={`${tileBase(size)} flex flex-col items-start justify-between ${TILE_DIMS[size].pad}`} style={fileFillStyle}>
            {isHovered && <HoverOverlay />}
            {/* Top zone: 24px leading web icon, left-aligned */}
            <div className="relative z-[1] shrink-0 flex items-center justify-center" style={{ width: 24, height: 24 }}>
                <Icon size={22} style={{ color: 'var(--sys-color-accent-fixed)' }}>public</Icon>
            </div>
            {/* Bottom zone: label — fixed 34px height, left-aligned, 2-line ellipsis */}
            <div className="relative z-[1] flex flex-col justify-end min-w-full overflow-hidden" style={{ height: 34 }}>
                <span className="line-clamp-2 break-all" style={{ fontSize: 13, lineHeight: '17px', color: ON_SURFACE, fontFamily: 'Google Sans Flex', fontWeight: 400 }}>
                    {label}
                </span>
            </div>
            {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Shopping tile ─────────────────────────────────────────────────────────────
//
//  Figma "Shopping" desktop tile (node 19159:10481). A full-bleed product image
//  fills the tile (same anatomy as ImageTile) — NOT a circular avatar. A bottom
//  gradient text scrim carries the product name (white, bottom-left), matching the
//  AvatarTile label treatment for full-bleed image tiles. Hover reveals the darken
//  overlay + close button. Removable.
function ShoppingTile({ previewUrl, label, size, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; size: AttachmentSize; isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className={`${tileBase(size)} flex flex-col justify-end ${TILE_DIMS[size].pad}`}
            style={previewUrl
                ? { backgroundImage: `url(${previewUrl})`, backgroundSize: 'cover', backgroundPosition: 'center', boxShadow: ELEVATION_1_SHADOW }
                : { backgroundColor: ON_SURFACE_LOW, boxShadow: ELEVATION_1_SHADOW }}>
            {/* Bottom text scrim: transparent → fixed-black, 37px tall — keeps the
                product name legible over the image (same as AvatarTile). */}
            <div className="absolute bottom-0 left-0 right-0 pointer-events-none" style={{ height: 37, backgroundImage: `linear-gradient(to bottom, transparent, ${FIXED_BLACK})` }} />
            {isHovered && <HoverOverlay />}
            <div className="relative z-[1] flex flex-col justify-end overflow-hidden">
                <span className="truncate" style={{ fontSize: 13, lineHeight: '17px', fontFamily: 'Google Sans Flex', fontWeight: 400, color: FIXED_WHITE }}>
                    {label}
                </span>
            </div>
            {showClose && onRemove && isHovered && <TileRemoveButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CHIP VARIANT  (48px pills, node 27470:8091 — Chips / Input)
// ═══════════════════════════════════════════════════════════════════════════════
//
//  File default:   rgba(0,0,0,0.08) bg, padding 4px 12px, gap 4px, hug width
//                  24px file icon + label text (13px) + close button
//  File loading:   same but progress_activity spinner instead of icon
//  File error:     #FFDEEC bg, error icon + label in #DE2D29
//  Image default:  112×48px fixed, cover image, paddingRight 14px, close right
//  Image loading:  same + scrim + centered spinner (no close)
//  Image error:    112×48px fixed, #FFDEEC bg, left 80px: broken_image in #DE2D29
//  Video default:  108×48px fixed, cover image, 0.2 black scrim, left 80px timecode white 13px weight-520

// Chip variant: inline (no absolute positioning — sits in the flex row)
function ChipCloseButton({ onRemove, label }: { onRemove: () => void; label: string }) {
    return <AttachmentsCloseButton onRemove={onRemove} label={label} />;
}

function FileChip({ label, chipStyle, isHovered, showClose, onRemove }: {
    label: string; chipStyle: AttachmentCardStyle;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    const isError   = chipStyle === 'error';
    const isLoading = chipStyle === 'loading';
    const iconGlyph = isError ? 'error' : isLoading ? 'progress_activity' : 'picture_as_pdf';
    const iconColor = isError ? ERROR_COLOR : ON_SURFACE;
    const textColor = isError ? ERROR_COLOR : ON_SURFACE;

    return (
        <div className={`relative inline-flex items-center gap-1 h-12 rounded-full overflow-hidden flex-shrink-0`}
            style={{ padding: '4px 12px', backgroundColor: isError ? ERROR_BG : ON_SURFACE_LOW }}>
            {isHovered && !isError && <HoverOverlay rounded />}
            <Icon className={`text-[24px] flex-shrink-0 ${isLoading ? 'animate-spin' : ''}`} style={{ color: iconColor }}>{iconGlyph}</Icon>
            {/* Label: Body M (15px/20px) per Figma "Attachment Chips" spec (node 27784:7207) */}
            <span className="body-medium max-w-[180px] truncate" style={{ color: textColor }}>
                {label}
            </span>
            {showClose && onRemove && <ChipCloseButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Product chip (YouTube / Maps / NotebookLM / Docs / Slides / Sheets) ───────
//
//  Figma "Attachment Chips" rows (node 27470:8091). Same pill anatomy as FileChip
//  — rgba(0,0,0,0.08) bg, 4px 12px padding, 4px gap, hug width — but leads with a
//  20×20 brand/product icon instead of the generic file glyph.
function ProductChip({ productType, label, isHovered, showClose, onRemove }: {
    productType: ProductType; label: string;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className="relative inline-flex items-center gap-1 h-12 rounded-full overflow-hidden flex-shrink-0"
            style={{ padding: '4px 12px', backgroundColor: ON_SURFACE_LOW }}>
            {isHovered && <HoverOverlay rounded />}
            {/* 20×20 leading product icon */}
            <div className="relative z-[1] shrink-0 flex items-center justify-center" style={{ width: 20, height: 20 }}>
                {PRODUCT_LEADING_ICON[productType]}
            </div>
            {/* Label: Body M (15px/20px) per Figma "Attachment Chips" spec (node 27784:7207) */}
            <span className="body-medium relative z-[1] max-w-[180px] truncate" style={{ color: ON_SURFACE }}>
                {label}
            </span>
            {showClose && onRemove && <ChipCloseButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Screen-share (inactive) chip ──────────────────────────────────────────────
//
//  Figma "Share screen (inactive)" (node 28874:11859). Same pill anatomy as
//  ProductChip but OUTLINED (1.5px on-surface-low border) and leading a 24px
//  `present_to_all` glyph. No close button (inactive).
function ScreenShareChip({ label, isHovered }: { label: string; isHovered: boolean }) {
    return (
        <div className="relative inline-flex items-center gap-1 h-12 rounded-full overflow-hidden flex-shrink-0"
            style={{ padding: '4px 12px', backgroundColor: ON_SURFACE_LOW, border: `1.5px solid ${ON_SURFACE_LOW}` }}>
            {isHovered && <HoverOverlay rounded />}
            <Icon className="relative z-[1] text-[24px] flex-shrink-0" style={{ color: ON_SURFACE }}>present_to_all</Icon>
            {/* Label: Body M (15px/20px) per Figma "Attachment Chips" spec */}
            <span className="body-medium relative z-[1] max-w-[180px] truncate" style={{ color: ON_SURFACE }}>
                {label}
            </span>
        </div>
    );
}

// ─── Sharing (active) chip ─────────────────────────────────────────────────────
//
//  Figma "Sharing (active)" (node 28926:24869). Same pill anatomy as ProductChip
//  but leads with a 24px Chrome logo. Removable.
function SharingChip({ label, isHovered, showClose, onRemove }: {
    label: string; isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className="relative inline-flex items-center gap-1 h-12 rounded-full overflow-hidden flex-shrink-0"
            style={{ padding: '4px 12px', backgroundColor: ON_SURFACE_LOW }}>
            {isHovered && <HoverOverlay rounded />}
            {/* 24×24 leading web icon */}
            <div className="relative z-[1] shrink-0 flex items-center justify-center" style={{ width: 24, height: 24 }}>
                <Icon size={22} style={{ color: 'var(--sys-color-accent-fixed)' }}>public</Icon>
            </div>
            {/* Label: Body M (15px/20px) per Figma "Attachment Chips" spec */}
            <span className="body-medium relative z-[1] max-w-[180px] truncate" style={{ color: ON_SURFACE }}>
                {label}
            </span>
            {showClose && onRemove && <ChipCloseButton onRemove={onRemove} label={label} />}
        </div>
    );
}

// ─── Shopping chip ─────────────────────────────────────────────────────────────
//
//  Figma "Shopping" (node 35204:18470). Pill leading a 40px circular media avatar
//  (the product image, `previewUrl`). Asymmetric padding: pl 4px / pr 14px, py 8px.
//  Removable.
function ShoppingChip({ previewUrl, label, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    return (
        <div className="relative inline-flex items-center gap-1 h-12 rounded-full overflow-hidden flex-shrink-0"
            style={{ paddingLeft: 4, paddingRight: 14, paddingTop: 8, paddingBottom: 8, backgroundColor: ON_SURFACE_LOW }}>
            {isHovered && <HoverOverlay rounded />}
            {/* 40px circular media avatar */}
            <div className="relative z-[1] shrink-0 rounded-full overflow-hidden"
                style={{ width: 40, height: 40,
                    backgroundImage: previewUrl ? `url(${previewUrl})` : undefined,
                    backgroundSize: 'cover', backgroundPosition: 'center',
                    backgroundColor: previewUrl ? undefined : ON_SURFACE_LOW }} />
            {/* Label: Body M (15px/20px) per Figma "Attachment Chips" spec */}
            <span className="body-medium relative z-[1] max-w-[180px] truncate" style={{ color: ON_SURFACE }}>
                {label}
            </span>
            {showClose && onRemove && <ChipCloseButton onRemove={onRemove} label={label} />}
        </div>
    );
}

function ImageChip({ previewUrl, label, chipStyle, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; chipStyle: AttachmentCardStyle;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    const isError   = chipStyle === 'error';
    const isLoading = chipStyle === 'loading';

    if (isError) {
        return (
            <div className="relative inline-flex items-center overflow-hidden rounded-full flex-shrink-0"
                style={{ width: 112, height: 48, backgroundColor: ERROR_BG }}>
                {/* Icon container: 80px wide, 12px L/R padding — broken_image LEFT-aligned
                    within the zone, matching the leading-icon convention of other chips
                    (Figma node 27666:6913 — flex items-center px-[12px], no justify). */}
                <div className="flex items-center" style={{ width: 80, height: 48, paddingLeft: 12, paddingRight: 12 }}>
                    <Icon className="text-[24px]" style={{ color: ERROR_COLOR }}>broken_image</Icon>
                </div>
                {showClose && onRemove && (
                    <div className="flex items-center justify-center" style={{ width: 32, paddingRight: 14 }}>
                        <ChipCloseButton onRemove={onRemove} label={label} />
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="relative inline-flex items-center justify-end overflow-hidden rounded-full flex-shrink-0"
            style={{
                width: 112, height: 48, paddingRight: 14,
                backgroundImage: previewUrl ? `url(${previewUrl})` : undefined,
                backgroundSize: 'cover', backgroundPosition: 'center',
                backgroundColor: previewUrl ? undefined : ON_SURFACE_LOW,
            }}>
            {isHovered && !isLoading && <HoverOverlay />}
            {isLoading && (
                <>
                    <HoverOverlay />
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <Icon className="text-[24px] animate-spin" style={{ color: previewUrl ? FIXED_WHITE : ON_SURFACE }}>progress_activity</Icon>
                    </div>
                </>
            )}
            {showClose && onRemove && !isLoading && (
                <div className="relative z-10 flex items-center justify-center flex-shrink-0" style={{ width: 20, height: 20 }}>
                    <ChipCloseButton onRemove={onRemove} label={label} />
                </div>
            )}
        </div>
    );
}

function VideoChip({ previewUrl, label, duration, chipStyle, isHovered, showClose, onRemove }: {
    previewUrl?: string; label: string; duration?: string; chipStyle: AttachmentCardStyle;
    isHovered: boolean; showClose: boolean; onRemove?: () => void;
}) {
    const isLoading = chipStyle === 'loading';
    return (
        // Figma: w-108px, pr-8px outer → [80px timecode container px-12px][20px close container]
        <div className="relative inline-flex items-center overflow-hidden rounded-full flex-shrink-0"
            style={{
                width: 108, height: 48,
                paddingRight: 8,
                backgroundImage: previewUrl ? `url(${previewUrl})` : undefined,
                backgroundSize: 'cover', backgroundPosition: 'center',
                backgroundColor: previewUrl ? undefined : VIDEO_PLACEHOLDER,
            }}>
            {/* 0.2 fixed-black scrim always present on video chips */}
            <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: SCRIM_20 }} />
            {isHovered && !isLoading && <HoverOverlay />}
            {isLoading && (
                <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
                    <Icon className="text-[24px] animate-spin" style={{ color: FIXED_WHITE }}>progress_activity</Icon>
                </div>
            )}
            {/* Timecode zone: 80px wide, 12px left/right padding — timecode left-aligned within zone */}
            {!isLoading && (
                <div className="relative z-10 flex items-center overflow-hidden flex-shrink-0" style={{ width: 80, height: 48, paddingLeft: 12, paddingRight: 12 }}>
                    <span className="whitespace-nowrap" style={{ fontSize: 13, lineHeight: '17px', fontFamily: 'Google Sans Flex', fontWeight: 520, color: FIXED_WHITE }}>
                        {duration ?? ''}
                    </span>
                </div>
            )}
            {/* Close button: 20px centered container (pr-8px is on the outer chip, not here) */}
            {showClose && onRemove && !isLoading && (
                <div className="relative z-10 flex items-center justify-center flex-shrink-0" style={{ width: 20, height: 48 }}>
                    <ChipCloseButton onRemove={onRemove} label={label} />
                </div>
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════════
// Main export
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * AttachmentCard — UI kit attachment component with two main variants:
 *
 *   variant="tile" (default)
 *     Square, 20px border radius. Two sizes via the `size` prop:
 *       size="desktop" (default) — 112×112px, 12px padding
 *         Figma "Attachment Tiles Desktop" — frame 14930:38488.
 *       size="mobile" — 88×88px, 8px padding
 *         Figma "Tiles (Prompt)" — component set 14930:38487.
 *     Used in the prompt input.
 *
 *   variant="chip"
 *     48px tall pill, hug width.
 *     Figma "Chips (Input)" — component set 27470:8091.
 *     Used in the desktop text input area.
 *
 * The tile/chip variants support image / file / video types × default / loading
 * / error styles. Product attachments (youtube / maps / notebooklm / docs /
 * slides / sheets / chrome) are supported in BOTH variants: a dim file-style
 * tile or a pill chip, each leading with a brand icon. The screen-share family
 * (`screenshare` — outlined, no close; `sharing` — Chrome logo + close) and
 * `shopping` (40px media avatar + close) are also supported in BOTH variants.
 * The `avatar` photo tile is tile-only.
 */
export const AttachmentCard: React.FC<AttachmentCardProps> = ({
    variant = 'tile',
    size = 'desktop',
    type,
    label = 'File',
    typeLabel = 'File',
    previewUrl,
    duration,
    style: attachStyle = 'default',
    forceHover,
    forceFocus,
    onRemove,
    removable,
    className = '',
}) => {
    const [internalHovered, setInternalHovered] = useState(false);
    // Focus visually builds on hover (overlay + revealed close button) and adds
    // the focus-indicator ring on top — so a forced focus also forces hover.
    const isHovered  = forceFocus ?? forceHover ?? internalHovered;
    const showClose  = removable ?? !!onRemove;
    // Focus ring radius keeps the floated ring concentric with the element:
    // chips stay fully-rounded; tiles are 20px radius + 4px outset = 24px.
    const focusRingRadius = variant === 'chip' ? 'rounded-full' : 'rounded-large-max';

    const tileProps = { tileStyle: attachStyle, size, isHovered, showClose, onRemove, label };
    const chipProps = { chipStyle: attachStyle, isHovered, showClose, onRemove, label };

    return (
        <div className={`relative inline-block cursor-default ${className}`}
            onMouseEnter={() => setInternalHovered(true)}
            onMouseLeave={() => setInternalHovered(false)}>

            {variant === 'tile' && type === 'file'  && <FileTile  typeLabel={typeLabel} {...tileProps} />}
            {variant === 'tile' && type === 'image' && <ImageTile previewUrl={previewUrl} {...tileProps} />}
            {variant === 'tile' && type === 'video' && <VideoTile previewUrl={previewUrl} duration={duration} {...tileProps} />}

            {/* Product tiles share the file-tile anatomy with a leading brand icon */}
            {variant === 'tile' && isProductType(type) && (
                <ProductTile productType={type} label={label} size={size} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}
            {variant === 'tile' && type === 'avatar' && (
                <AvatarTile previewUrl={previewUrl} label={label} size={size} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}
            {/* Screen-share / sharing / shopping tiles (file-tile anatomy variants) */}
            {variant === 'tile' && type === 'screenshare' && (
                <ScreenShareTile label={label} size={size} isHovered={isHovered} />
            )}
            {variant === 'tile' && type === 'sharing' && (
                <SharingTile label={label} size={size} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}
            {variant === 'tile' && type === 'shopping' && (
                <ShoppingTile previewUrl={previewUrl} label={label} size={size} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}

            {variant === 'chip' && type === 'file'  && <FileChip  {...chipProps} />}
            {variant === 'chip' && type === 'image' && <ImageChip previewUrl={previewUrl} {...chipProps} />}
            {variant === 'chip' && type === 'video' && <VideoChip previewUrl={previewUrl} duration={duration} {...chipProps} />}

            {/* Product chips share the file-chip pill anatomy with a leading brand icon */}
            {variant === 'chip' && isProductType(type) && (
                <ProductChip productType={type} label={label} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}
            {/* Screen-share / sharing / shopping chips (bespoke pill anatomies) */}
            {variant === 'chip' && type === 'screenshare' && (
                <ScreenShareChip label={label} isHovered={isHovered} />
            )}
            {variant === 'chip' && type === 'sharing' && (
                <SharingChip label={label} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}
            {variant === 'chip' && type === 'shopping' && (
                <ShoppingChip previewUrl={previewUrl} label={label} isHovered={isHovered} showClose={showClose} onRemove={onRemove} />
            )}

            {/* Focus indicator ring — drawn last so it sits above the element edge */}
            {forceFocus && <FocusRing radius={focusRingRadius} />}
        </div>
    );
};
