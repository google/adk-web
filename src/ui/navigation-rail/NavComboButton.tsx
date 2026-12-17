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

import React from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface NavComboButtonProps {
  /** Whether the nav rail is expanded (shows label and secondary button) */
  isExpanded: boolean;
  /** Whether this button is currently selected/active */
  selected: boolean;
  /** The leading icon or element */
  icon: React.ReactNode;
  /** Label text shown when expanded */
  label?: string;
  /** Click handler for the primary (left) button */
  onClick: () => void;
  /** Click handler for the secondary (right) button */
  onSecondaryClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Icon name for the secondary button */
  secondaryIcon?: string;
  /** Style variant */
  variant?: 'default' | 'project';
  /** Custom background color for the selected state (used by project variant) */
  customSelectedBgColor?: string;
  /** Custom background color for the default (unselected) state */
  customBgColor?: string;
  /** Tooltip text shown when collapsed */
  tooltip?: string;
}

export const NavComboButton: React.FC<NavComboButtonProps> = ({
  isExpanded,
  selected,
  icon,
  label,
  onClick,
  onSecondaryClick,
  secondaryIcon = 'expand_more',
  variant = 'default',
  customSelectedBgColor,
  customBgColor,
  tooltip,
}) => {
  const isProject = variant === 'project';

  const [isPrimaryHovered, setIsPrimaryHovered] = React.useState(false);
  const [isSecondaryHovered, setIsSecondaryHovered] = React.useState(false);

  // When either button is hovered, both should show the hover state
  const isHovered = isPrimaryHovered || isSecondaryHovered;

  // Delay showing the secondary button content until after the nav expand animation
  const [showSecondary, setShowSecondary] = React.useState(isExpanded);
  const [wasExpanded, setWasExpanded] = React.useState(isExpanded);
  if (wasExpanded !== isExpanded) {
    setWasExpanded(isExpanded);
    if (!isExpanded) setShowSecondary(false);
  }
  React.useEffect(() => {
    if (!isExpanded) return;
    const timer = setTimeout(() => setShowSecondary(true), 100);
    return () => clearTimeout(timer);
  }, [isExpanded]);

  const bgStyle = isProject
    ? selected && customSelectedBgColor
      ? { backgroundColor: customSelectedBgColor }
      : customBgColor
        ? { backgroundColor: customBgColor }
        : undefined
    : undefined;

  const primaryClasses = cn(
    "relative flex items-center min-w-0 cursor-pointer focus:outline-none transition-none duration-0 bg-transparent text-current",
    isExpanded ? "flex-1 h-[40px]" : "w-[40px] h-[40px] shrink-0 justify-center overflow-hidden"
  );

  const secondaryClasses = cn(
    "relative flex items-center justify-center w-[40px] h-[40px] shrink-0 cursor-pointer focus:outline-none transition-none duration-0 bg-transparent text-current",
    // The row wrapper already carries the 8% hover layer; pressing the trailing half adds one more step.
    "active:bg-ui-state-hover"
  );

  const iconWrapperClasses = cn(
    "shrink-0 flex items-center pointer-events-none",
    isExpanded ? "h-10 pl-[10px] max-w-[40px]" : "w-10 h-10 justify-center",
    "text-ui-on-surface"
  );

  const renderSizedIcon = (icon: React.ReactNode) => {
    if (!icon || !React.isValidElement<{ className?: string, style?: React.CSSProperties }>(icon)) return icon as any;
    
    const isMaterialIcon = icon.type === Icon;
    
    if (isMaterialIcon) {
        // Size only — <Icon> derives the stroke weight from the 20px size.
        return React.cloneElement(icon, {
            className: cn(icon.props.className, 'text-[20px]'),
        });
    } else if (typeof icon.type === 'string' && (icon.type === 'div' || icon.type === 'span')) {
      return icon as any;
    } else {
        const existingClasses = icon.props.className?.split(' ').filter(c => !c.startsWith('w-') && !c.startsWith('h-')) || [];
        return React.cloneElement(icon, { className: cn(...existingClasses, '!w-[20px]', '!h-[20px]') });
    }
  };

  // Apply filled-icon class to Material Symbol icons when selected
  const filledIcon = (selected && React.isValidElement<{ className?: string, children?: any }>(icon) && icon.type === Icon)
    ? (typeof icon.props.children === 'string' && icon.props.children.includes('outline'))
      ? icon
      : React.cloneElement(icon, { className: cn(icon.props.className, 'filled-icon') })
    : icon;

  const primaryButtonContent = (
    <button
      className={primaryClasses}
      style={{
        // figma-round: 20px on the 40px button is half its height, a capsule end.
        borderRadius: isExpanded ? '20px 0 0 20px' : '9999px',
      }}
      onMouseEnter={() => setIsPrimaryHovered(true)}
      onMouseLeave={() => setIsPrimaryHovered(false)}
      onClick={onClick}
    >
      <div className="flex items-center gap-2 pl-0 w-full">
        <div className={iconWrapperClasses}>
          {renderSizedIcon(filledIcon)}
        </div>
        {isExpanded && <span className="body-small-emphasized truncate pr-[8px]">{label}</span>}
      </div>
    </button>
  );

  return (
    <div
      className={cn(
        "flex items-center h-[40px] w-full transition-none duration-0 rounded-full",
        isExpanded ? "" : "justify-start",
        "hover:bg-[var(--sys-color-state-hover)]",
        selected
          ? isProject
            ? "text-ui-on-surface-variant"
            : "bg-ui-surface-dim text-ui-on-surface"
          : isProject
            ? "text-ui-on-surface-variant"
            : "text-ui-on-surface"
      )}
      style={{
        // figma-round: 20px on the 40px row is half its height, a capsule.
        borderRadius: isExpanded ? '20px' : '9999px',
        padding: isExpanded ? '0 4px 0 0' : '0',
        ...bgStyle,
        ...(isHovered && bgStyle && !isProject ? { filter: 'brightness(0.92)' } : {}),
      }}
    >
      {!isExpanded && (tooltip || label) ? (
        <Tooltip content={tooltip || label} placement="right">
          {primaryButtonContent}
        </Tooltip>
      ) : primaryButtonContent}
      {showSecondary && onSecondaryClick && (
        <button
          className={secondaryClasses}
          style={{
            borderRadius: '9999px',
            marginRight: '2px',
          }}
          onMouseEnter={() => setIsSecondaryHovered(true)}
          onMouseLeave={() => setIsSecondaryHovered(false)}
          onClick={onSecondaryClick}
        >
          <Icon size={20}>{secondaryIcon}</Icon>
        </button>
      )}
    </div>
  );
};
