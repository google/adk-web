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

import React, { useState, useId, useRef, useLayoutEffect, useEffect, ChangeEvent, KeyboardEvent, FocusEvent, forwardRef, useImperativeHandle, useCallback } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { SelectPopup } from '../menu/SelectPopup.tsx';
import { useSelect, type SelectOption } from '../../sdk/react/useSelect.ts';
import { mergeProps } from '../../sdk/react/mergeProps.ts';
import { useDrag } from '../../sdk/react/useDrag.ts';
import { useInputBackgroundContext } from '../inputs/InputBackgroundContext.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/** What a `MenuItem` child of a text field with options carries. */
interface OptionChildProps {
  headline?: React.ReactNode;
  supportingText?: React.ReactNode;
  leadingSymbol?: string;
  selected?: boolean;
  disabled?: boolean;
  onClick?: (event?: React.MouseEvent<HTMLButtonElement>) => void;
  children?: React.ReactNode;
}

/** The `MenuItem` children of a text field with options, in order (through fragments and wrappers). */
function optionChildren(nodes: React.ReactNode): React.ReactElement<OptionChildProps>[] {
  const found: React.ReactElement<OptionChildProps>[] = [];
  React.Children.forEach(nodes, (child) => {
    if (!React.isValidElement<OptionChildProps>(child)) return;
    if ((child.type as { displayName?: string }).displayName === 'MenuItem') found.push(child);
    else if (child.props.children) found.push(...optionChildren(child.props.children));
  });
  return found;
}

interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement | HTMLTextAreaElement>, 'onChange' | 'value'> {
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  label: string;
  supportingText?: string;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  children?: React.ReactNode;
  isError?: boolean;
  disabled?: boolean;
  /**
   * Force the focused ("active") visual state without requiring real DOM focus.
   * Useful for documenting/demoing the focused appearance, or driving it
   * programmatically. Real focus still applies the same styling.
   */
  active?: boolean;
  variant?: 'outlined' | 'filled' | 'filled-tonal' | 'filled-minimal' | 'compact';
  noLabel?: boolean;
  /**
   * When true, the label floats fully above the field (clearing the filled/
   * outlined box entirely) once focused or filled, instead of shrinking to a
   * small caption pinned inside the box. Before that, the label still sits
   * centered in the box like a placeholder. Requires extra top space, which
   * this component reserves automatically.
   */
  labelFloatsAbove?: boolean;
  /**
   * Keep the label in its floated position (pinned to the top border) at all
   * times, rather than only once the field has a value, focus, or a
   * placeholder.
   *
   * Needed for a tall `multiline` box: at rest an unfloated label is centered
   * vertically, which strands it in the middle of a five-row textarea. Opting
   * in gives such a field a persistent title without having to invent a
   * placeholder purely to force the float.
   */
  labelAlwaysFloat?: boolean;
  multiline?: boolean;
  autoGrow?: boolean;
  labelBgClass?: string;
  containerClassName?: string;
  inputClassName?: string;
  rows?: number;
  density?: 'standard' | 'medium';
  pill?: boolean;
  background?: 'on-white' | 'on-surface-lighter' | 'on-surface-darker';
  interactiveReadOnly?: boolean;
  /**
   * Non-editable text rendered in ghosted (placeholder-style) color
   * immediately after the current value — e.g. an email domain suffix like
   * "@agents.goog" appended after a user-editable handle. Only the value
   * itself is ever part of the input's real content/selection; the suffix is
   * purely visual and ignored by onChange. Single-line fields only.
   */
  suffixText?: string;
}

export const TextField = forwardRef<HTMLInputElement | HTMLTextAreaElement, TextFieldProps>(({
  value,
  onChange,
  label,
  supportingText,
  leadingIcon,
  trailingIcon,
  children,
  isError = false,
  disabled = false,
  active = false,
  className,
  variant = 'filled-minimal',
  noLabel = false,
  labelFloatsAbove = false,
  labelAlwaysFloat = false,
  multiline = false,
  autoGrow = true,
  labelBgClass,
  containerClassName,
  inputClassName,
  rows,
  density = 'standard',
  pill = false,
  background: propBackground,
  interactiveReadOnly = false,
  suffixText,
  ...props
}, ref) => {
  const contextBackground = useInputBackgroundContext();
  const background = propBackground || (contextBackground as any) || 'on-white';

  const id = useId();
  const [isFocused, setIsFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // The box the options hang from, at its width (state, so the select places its popup once the box mounts).
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const setContainer = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
    setBox(el);
  }, []);
  const localRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => localRef.current!);

  // Auto-sizing logic for multiline text fields
  const resize = () => {
    if (multiline && autoGrow && localRef.current) {
      const textarea = localRef.current;
      textarea.style.height = 'auto'; // First reset to auto to allow shrinking
      textarea.style.height = `${textarea.scrollHeight}px`; // Then set to scrollHeight
    }
  };

  // Resize synchronously on value change to prevent flicker
  useLayoutEffect(() => {
    resize();
  }, [value, multiline, autoGrow]);

  // Resize asynchronously on mount to handle initial layout and font loading issues
  useEffect(() => {
    const textarea = localRef.current;
    if (multiline && autoGrow && textarea) {
      let cancelled = false;
      let rafId: number | null = null;
      // A small delay with requestAnimationFrame often ensures layout is stable
      const handleResize = () => {
        if (cancelled) return;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (!cancelled) resize();
        });
      };

      // Resize after fonts are loaded
      void document.fonts.ready.then(handleResize);

      // Also use a ResizeObserver for robustness against container width changes
      const observer = new ResizeObserver(handleResize);
      observer.observe(textarea);

      // Final fallback on window load, just in case
      window.addEventListener('load', handleResize);

      return () => {
        cancelled = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        observer.disconnect();
        window.removeEventListener('load', handleResize);
      };
    }
  }, [multiline, autoGrow]); // Only run this setup once

  // A text field with options: `MenuItem` children are the options of a select (`useSelect`). The input is the
  // combobox (read-only) and keeps focus while the arrows move the highlight; the popup is the kit menu's surface and
  // rows at the box's width (`SelectPopup`). A pick runs the option's `onClick`. The option that is `selected`, or else
  // the one whose headline is the field's value, is checked.
  const isMenu = React.Children.count(children) > 0;
  const optionItems = isMenu ? optionChildren(children) : [];
  const options: SelectOption[] = optionItems.map((item, index) => ({
    value: String(index),
    label: typeof item.props.headline === 'string' ? item.props.headline : '',
    supporting: typeof item.props.supportingText === 'string' ? item.props.supportingText : undefined,
    icon: item.props.leadingSymbol,
    disabled: !!item.props.disabled,
  }));
  const selectedIndex = (() => {
    const picked = optionItems.findIndex((item) => item.props.selected);
    return picked >= 0 ? picked : optionItems.findIndex((item) => value != null && item.props.headline === value);
  })();
  const select = useSelect<string>({
    id,
    options,
    value: selectedIndex >= 0 ? String(selectedIndex) : null,
    onValueChange: (next) => {
      if (typeof next === 'string') optionItems[Number(next)]?.props.onClick?.();
    },
    disabled: disabled || !isMenu,
    anchor: box,
    matchWidth: true,
  });
  const isMenuOpen = isMenu && select.open;

  const [localValue, setLocalValue] = useState(props.defaultValue || '');
  const hasValue = (value != null && value !== '') || (value === undefined && localValue !== '');
  const _isFocused = isFocused || isMenuOpen || active;

  const isOutlined = variant === 'outlined' || variant === 'compact';
  const isFilled = variant === 'filled';
  const isFilledMinimal = variant === 'filled-minimal';
  // UI kit "filled" style: a rounded surface-dim fill with a full border that
  // only appears on focus (accent-fixed) or error, and no bottom underline.
  const isFilledTonal = variant === 'filled-tonal';
  const isCompact = variant === 'compact' || density === 'medium';

  // Corner radius for the outlined family. The standard outlined field uses a
  // 12px (rounded-medium token) radius per the UI kit spec; the smaller
  // compact variant keeps its 8px radius.
  const outlinedRadiusClass = variant === 'compact' ? 'rounded-small' : 'rounded-medium';

  const finalNoLabel = noLabel || isCompact;
  const finalDensity = isCompact ? 'medium' : density;

  // The outlined and filled-tonal (UI kit) variants use Body M text; the
  // legacy filled / filled-minimal variants keep Body L. Compact is Body M.
  const defaultTextClass = (isCompact || isOutlined || isFilledTonal) ? 'body-medium' : 'body-large';
  const finalInputClassName = cn(defaultTextClass, 'text-ui-on-surface', inputClassName);

  const isLabelFloating =
    !finalNoLabel && !!label && (hasValue || _isFocused || !!props.placeholder || labelAlwaysFloat);
  const useAboveLabel = labelFloatsAbove && !finalNoLabel && !!label;
  // The "above" label needs room to float into above the box; reserve it via
  // top padding on the outer wrapper (mirrors the box's own vertical rhythm).
  const aboveLabelTopPad = finalDensity === 'medium' ? 'pt-5' : 'pt-6';
  const aboveLabelRestTop = finalDensity === 'medium' ? 'top-[44px]' : 'top-[52px]';
  
  const handleFocus = (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setIsFocused(true);
    props.onFocus?.(e as any);
  };

  const handleBlur = (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setIsFocused(false);
    props.onBlur?.(e as any);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    // Escape ends a composition first; only a plain Escape leaves the field.
    // A text field with options keeps focus on Escape: it closes the options (the select's keys run after this).
    if (e.key === 'Escape' && !isComposing(e) && !isMenu) {
      (e.currentTarget as HTMLElement).blur();
    }
    props.onKeyDown?.(e as any);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (value === undefined) {
      setLocalValue(e.target.value);
    }
      onChange?.(e);
  };
  
  // --- Style Computations ---
  const labelColor = disabled ? 'text-ui-state-disabled-label' : isError ? 'text-ui-error' : _isFocused ? 'text-[color:var(--sys-color-accent-fixed)]' : 'text-ui-on-surface-variant';
  const supportingTextColor = disabled ? 'text-ui-state-disabled-label' : isError ? 'text-ui-error' : 'text-ui-on-surface-variant';
  const iconColor = disabled ? 'text-ui-state-disabled-label' : 'text-ui-on-surface-variant';

  // Styles for Outlined Variant
  const isReadOnly = props.readOnly && !interactiveReadOnly;
  // Outlined uses the subtle on-surface-low border at rest; the filled-tonal
  // variant has no border at rest (transparent). Error uses the UI kit error
  // color (#DE2D29); focus uses the UI kit accent-fixed color (#3186FF).
  // Borders are 1px, thickening to 2px only for the focused error state.
  const restBorderColor = isFilledTonal ? 'border-transparent' : 'border-ui-on-surface-low';
  const outlinedBorderColor = (disabled || isReadOnly) ? restBorderColor : isError ? 'border-ui-error' : _isFocused ? 'border-[var(--sys-color-accent-fixed)]' : restBorderColor;
  const outlinedBorderWidth = isError && _isFocused && !disabled && !isReadOnly ? 'border-2' : 'border';

  // Styles for Filled Variants
  const filledBgColor = (disabled || isReadOnly)
    ? (isReadOnly ? 'bg-ui-surface-dim' : 'bg-ui-state-disabled')
    : background === 'on-white'
      ? 'bg-ui-surface-dim'
      : background === 'on-surface-lighter'
        ? cn('bg-ui-surface-dim hover:bg-ui-surface-bright transition-colors', isFocused && 'bg-ui-surface-bright')
        : 'bg-ui-surface-bright';
  const filledUnderlineColor = (disabled || isReadOnly) ? 'border-transparent' : isError ? 'border-ui-error' : 'border-ui-on-surface-variant';
  const filledUnderlineWidth = (_isFocused || isError) && !disabled && !isReadOnly ? 'border-b-2' : 'border-b';
  // Filled-minimal has no background/underline change on focus (per design
  // feedback) — instead it gets the same accent-fixed blue focus ring/border
  // the Outlined variant uses, so focus is still clearly indicated.
  const filledMinimalBorderColor = (disabled || isReadOnly)
    ? 'border-transparent'
    : isError
      ? 'border-ui-error'
      : _isFocused
        ? 'border-[var(--sys-color-accent-fixed)]'
        : 'border-transparent';

  const finalTrailingIcon = isMenu 
    ? (
      <Icon
        className={cn('transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]', isMenuOpen && 'rotate-180')}
        size={20}
      >
        keyboard_arrow_down
      </Icon>
    )
    : trailingIcon;

  const processedTrailingIcon = React.Children.map(finalTrailingIcon, child => {
    if (isCompact && React.isValidElement(child)) {
      if ((child.type as any).displayName === 'IconButton') {
        return React.cloneElement(child, { size: 'xsmall' } as any);
      }
      if ((child.type as any).displayName === 'Icon') {
        return React.cloneElement(child, { size: 'small' } as any);
      }
    }
    return child;
  });
  
  // --- Scrollbar Logic (for multiline, fixed-height text fields) ---
  const isScrollable = multiline && !autoGrow;
  const hitAreaRef = useRef<HTMLDivElement>(null);
  const scrollTimeoutRef = useRef<number | undefined>(undefined);
  const isInitialMount = useRef(true);

  const [isDragging, setIsDragging] = useState(false);
  const [isScrollbarVisible, setIsScrollbarVisible] = useState(false);

  const updateScrollbar = useCallback(() => {
    if (!isScrollable || !localRef.current || !hitAreaRef.current) return false;

    const { scrollTop, scrollHeight, clientHeight } = localRef.current;
    const hitAreaEl = hitAreaRef.current;
    
    const hasScroll = scrollHeight > clientHeight;
    const PADDING = 8;

    if (hasScroll) {
      const thumbHeight = Math.max((clientHeight / scrollHeight) * clientHeight, 20);
      const hitAreaHeight = thumbHeight + PADDING * 2;
      const scrollableDist = clientHeight - hitAreaHeight;
      const scrollRatio = scrollHeight > clientHeight ? scrollTop / (scrollHeight - clientHeight) : 0;
      const hitAreaY = scrollRatio * scrollableDist;

      hitAreaEl.style.height = `${hitAreaHeight}px`;
      hitAreaEl.style.transform = `translateY(${hitAreaY}px)`;
    }
    
    hitAreaEl.style.display = hasScroll ? 'block' : 'none';
    return hasScroll;
  }, [isScrollable]);

  const showAndSetHideTimer = useCallback(() => {
    if (!updateScrollbar() || isInitialMount.current) return;

    setIsScrollbarVisible(true);
    clearTimeout(scrollTimeoutRef.current);

    scrollTimeoutRef.current = window.setTimeout(() => {
      if (!isDragging) setIsScrollbarVisible(false);
    }, 1500);
  }, [isDragging, updateScrollbar]);

  // The thumb's drag runs on the SDK drag session (`useDrag`): it follows the pointer wherever it goes and ends on release
  // or cancel, with no listener of our own on the document.
  const thumbDrag = useDrag({
    threshold: 0,
    // A press that moves is a drag; one that never moves leaves nothing held.
    onStart: () => {
      setIsDragging(true);
    },
    onMove: ({ movementY }) => {
      const contentEl = localRef.current;
      if (!contentEl) return;
      const scrollRatio = contentEl.scrollHeight / contentEl.clientHeight;
      contentEl.scrollTop += movementY * scrollRatio;
    },
    onEnd: () => {
      setIsDragging(false);
      showAndSetHideTimer();
    },
  });

  useEffect(() => {
    const contentEl = localRef.current;
    if (contentEl && isScrollable) {
      const resizeObserver = new ResizeObserver(updateScrollbar);
      resizeObserver.observe(contentEl);
      
      contentEl.addEventListener('scroll', showAndSetHideTimer, { passive: true });
      updateScrollbar();

      const timer = setTimeout(() => { isInitialMount.current = false; }, 500);

      return () => {
        resizeObserver.disconnect();
        contentEl.removeEventListener('scroll', showAndSetHideTimer);
        clearTimeout(scrollTimeoutRef.current);
        clearTimeout(timer);
      };
    }
  }, [isScrollable, showAndSetHideTimer, updateScrollbar]);
  
  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // The drag session reads the press first (it refuses a prevented one); then the press stays off the text.
    thumbDrag.dragProps.onPointerDown(e);
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(scrollTimeoutRef.current);
    setIsScrollbarVisible(true);
  };
  
  const handleThumbMouseEnter = () => clearTimeout(scrollTimeoutRef.current);

  const handleThumbMouseLeave = () => {
    if (!isDragging) showAndSetHideTimer();
  };

  const inputClasses = cn(
    'block w-full bg-transparent outline-none transition-colors placeholder:text-ui-on-surface-variant',
    !multiline && 'truncate',
    'disabled:text-ui-state-disabled-label caret-[color:var(--sys-color-accent-fixed)]',
    leadingIcon ? (pill ? 'pl-[48px]' : 'pl-[44px]') : (pill ? 'pl-[24px]' : 'pl-[16px]'),
    // Adjust right padding for scrollbar and icon
    finalTrailingIcon
      ? (isCompact
        ? (isScrollable ? 'pr-[52px]' : (pill ? 'pr-[44px]' : 'pr-[36px]'))
        : (isScrollable ? 'pr-[68px]' : (pill ? 'pr-[56px]' : 'pr-[52px]')))
      : (isScrollable ? 'pr-[16px]' : (pill ? 'pr-[24px]' : 'pr-[16px]')),
    isScrollable && 'custom-scrollbar-content'
  );
  
  const InputComponent = multiline ? 'textarea' : 'input';
  // The visible label's id: it names the options' listbox.
  const labelId = !finalNoLabel && label ? `${id}-label` : undefined;
  // The select's trigger props on the input (a text field with options): our key handler runs first, then the select's.
  const triggerProps = isMenu
    ? (mergeProps(select.triggerProps({ type: props.type ?? 'text', 'aria-labelledby': labelId }), { onKeyDown: handleKeyDown }) as Record<string, unknown>)
    : null;
  const { ref: triggerRef, id: _triggerId, ...optionProps } = (triggerProps ?? {}) as {
    ref?: (el: HTMLElement | null) => void;
    id?: string;
    onKeyDown?: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  } & Record<string, unknown>;
  void _triggerId;
  // The input is both the field's own ref and, with options, the select's trigger.
  const setInput = useCallback(
    (el: (HTMLInputElement & HTMLTextAreaElement) | null) => {
      localRef.current = el;
      triggerRef?.(el);
    },
    [triggerRef],
  );

  // Shared between the real <input>/<textarea> and the ghosted suffix overlay
  // (see `suffixText`) so the overlay's text lines up pixel-for-pixel with
  // the real field's typography, padding, and box model.
  const fieldClasses = cn(
    inputClasses,
    finalInputClassName,
    (isOutlined || isFilledTonal) && (pill ? 'rounded-full' : outlinedRadiusClass),
    isFilled && (pill ? 'rounded-full' : (multiline ? 'rounded-small' : 'rounded-t-small')),
    isFilledMinimal && (pill ? 'rounded-full' : 'rounded-small'),
    multiline ? cn(
      'resize-none',
      !autoGrow && 'h-full',
      isLabelFloating && !useAboveLabel && (isFilled || isFilledMinimal) ? 'pt-[24px] pb-[8px]' : 'py-4'
    ) : (
        finalDensity === 'medium'
        ? 'h-full py-2 flex items-center'
        : isOutlined
          ? 'h-full py-4'
          : isLabelFloating && !useAboveLabel
            ? (hasValue ? 'pt-[23px] pb-[8px]' : 'pt-[24px] pb-[7px]')
            : 'py-4'
    )
  );
  const suffixValueText = value !== undefined ? String(value) : String(localValue);
  const showSuffix = !!suffixText && !multiline;

  return (
    <div className={cn("w-full", useAboveLabel && cn('relative', aboveLabelTopPad), className)}>
      {useAboveLabel && (
        <label
          id={labelId}
          htmlFor={id}
          className={cn(
            'absolute z-10 pointer-events-none origin-top-left transition-all duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] truncate max-w-[calc(100%-24px)]',
            labelColor,
            // Once the label floats above the box it always aligns to the
            // field's left padding edge (left-[16px]); a leading icon must not
            // push it right, so it lines up with a field that has no leading
            // icon. At rest it sits in the placeholder position, indented past
            // the leading icon to line up with where the input text begins.
            isLabelFloating ? 'left-[16px]' : (leadingIcon ? 'left-[44px]' : 'left-[16px]'),
            isLabelFloating ? cn('top-0', 'body-small') : cn(aboveLabelRestTop, '-translate-y-1/2', 'body-large')
          )}
        >
          {label}
          {props.required && <span className="text-ui-error ml-[2px]">*</span>}
        </label>
      )}
      <div
        ref={setContainer}
        onClick={
          isMenu
            ? (e) => {
                // A press on the box outside the input opens or closes the options as the input's own press does.
                if (e.target === localRef.current || disabled) return;
                if (select.open) select.close();
                else {
                  localRef.current?.focus({ preventScroll: true });
                  select.openWith('pointer');
                }
              }
            : undefined
        }
        className={cn(
          "relative transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
          !multiline && (finalDensity === 'medium' ? "h-[40px]" : "h-[56px]"),
          multiline && !autoGrow && "h-full",
          (isFilled || isFilledMinimal) && filledBgColor,
          isFilledTonal && "bg-ui-surface-dim",
          isFilled && !pill && (multiline ? "rounded-small overflow-hidden" : "rounded-t-small"),
          isFilledMinimal && !pill && "rounded-small overflow-hidden",
          isFilledMinimal && pill && "overflow-hidden",
          pill ? "rounded-full" : ((isOutlined || isFilledTonal) ? outlinedRadiusClass : (!isFilled && "rounded-small")),
          isMenu && !disabled && "cursor-pointer",
          containerClassName
        )}
      >
        {/* Border for Outlined and filled-tonal variants */}
        {(isOutlined || isFilledTonal) && (
          <div className={cn(
            'absolute inset-0 border pointer-events-none transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
            pill ? 'rounded-full' : outlinedRadiusClass,
            outlinedBorderColor,
            outlinedBorderWidth,
            isScrollable && 'overflow-hidden'
          )}></div>
        )}

        {/* Leading Icon */}
        {leadingIcon && (
          <div
            className={cn(
              "absolute flex items-center justify-center pointer-events-none",
              pill ? "left-[16px]" : "left-[12px]",
              finalDensity === 'medium' ? "top-[8px]" : "top-[16px]",
              iconColor
            )}
            style={{ width: '24px', height: '24px' }}
          >
            {leadingIcon}
          </div>
        )}

        {/* Label */}
        {!finalNoLabel && !useAboveLabel && (
          <label
            id={labelId}
            htmlFor={id}
            className={cn(
              'absolute pointer-events-none origin-top-left transition-all duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] truncate',
              labelColor,
              isLabelFloating
                ? cn('body-small', isOutlined ? 'top-[-6px]' : 'top-[8px]', 'max-w-[calc(100%-24px)]')
                : 'body-large top-1/2 -translate-y-1/2',
              isLabelFloating
                ? (leadingIcon
                  ? 'left-[44px]'
                    : 'left-[16px]')
                : (leadingIcon ? 'left-[44px]' : 'left-[16px]'),
              !isLabelFloating && (finalTrailingIcon ? 'right-[40px]' : 'right-[16px]'),
              isLabelFloating && isOutlined && cn(labelBgClass || 'bg-ui-surface-bright', 'px-1 -translate-x-1'),
            )}
          >
            {label}
            {props.required && <span className="text-ui-error ml-[2px]">*</span>}
          </label>
        )}
        
        <InputComponent
          {...props}
          {...optionProps}
          ref={setInput}
          id={id}
          value={value}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={optionProps.onKeyDown ?? handleKeyDown}
          disabled={disabled}
          placeholder={props.placeholder || (finalNoLabel ? label : '')}
          readOnly={isMenu}
          rows={multiline ? (rows || 1) : undefined}
          className={fieldClasses}
        />

        {/* Ghosted suffix (e.g. "@agents.goog") — an invisible mirror of the
            current value reserves the exact width the real text occupies, so
            the visible suffix picks up immediately after it. It's purely
            decorative: not part of the input's value, not selectable, and
            ignored by assistive tech. */}
        {showSuffix && (
          <div
            aria-hidden="true"
            // A single-line <input> vertically centers its text within the
            // content box, but a block <div> top-aligns it — so the ghosted
            // mirror must center its text the same way, or the visible suffix
            // sits a couple pixels above the real value. `flex items-center`
            // matches the input's native centering across every density/label
            // padding combination.
            className={cn(fieldClasses, 'absolute inset-0 pointer-events-none select-none flex items-center')}
          >
            <span className="invisible">{suffixValueText}</span>
            {/* Muted, so the fixed part reads as a hint rather than as typed
                input. `text-outline` resolved to rgb(31,31,31) — near-black and
                indistinguishable from the real value, which defeated the point
                of a ghosted suffix. The lumi token is rgba(0,0,0,.55) and still
                clears WCAG AA against the field (4.74:1). */}
            <span className="text-ui-on-surface-variant">{suffixText}</span>
          </div>
        )}

        {/* Trailing Icon */}
        {finalTrailingIcon && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className={cn(
              "absolute",
              pill ? "right-[16px]" : "right-[12px]",
              multiline ? "top-[8px]" : "top-0 h-full flex items-center",
              iconColor
            )}
          >
            {processedTrailingIcon}
          </div>
        )}
        
        {/* Custom Scrollbar for multiline, fixed-height */}
        {isScrollable && (
          <div
            ref={hitAreaRef}
            onPointerDown={handleThumbPointerDown}
            onMouseEnter={handleThumbMouseEnter}
            onMouseLeave={handleThumbMouseLeave}
            className={cn(
              'group absolute z-10 cursor-pointer flex',
              'transition-opacity duration-150',
              isScrollbarVisible ? 'opacity-100' : 'opacity-0 pointer-events-none',
              'top-0 w-[12px] py-2 flex-col items-end h-full',
              finalTrailingIcon ? (isCompact ? 'right-[36px]' : 'right-[52px]') : 'right-[1px]'
            )}
          >
            <div
              className={cn(
                'rounded-full transition-colors duration-150',
                'bg-ui-on-surface-low group-hover:bg-ui-on-surface-variant',
                isDragging && '!bg-ui-on-surface-variant',
                'w-[8px] h-full'
              )}
            />
          </div>
        )}

        {/* Underline for Filled variant only */}
        {isFilled && !multiline && (
          <div className={cn(
            "absolute bottom-0 left-0 right-0 pointer-events-none transition-all duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
            filledUnderlineColor,
            filledUnderlineWidth
          )}></div>
        )}

        {isFilledMinimal && (
          <div className={cn(
            'absolute inset-0 border-2 pointer-events-none transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
            pill ? 'rounded-full' : 'rounded-small',
            filledMinimalBorderColor
          )}></div>
        )}
      </div>

      {supportingText !== undefined && (
        <p className={cn("pt-1 px-[16px] body-small font-medium min-h-[16px]", supportingTextColor)}>
          {supportingText || ' '}
        </p>
      )}

      {isMenu && <SelectPopup select={select} id={id} label={label} labelledBy={labelId} options={options} />}
    </div>
  );
});
TextField.displayName = 'TextField';
