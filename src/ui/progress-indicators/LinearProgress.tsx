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

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface LinearProgressProps extends React.HTMLAttributes<HTMLDivElement> {
    /**
     * The value of the progress indicator, from 0 to 1.
     * If not provided, the indicator will be in an indeterminate state.
     */
    value?: number;
    /**
     * The thickness of the progress bar in pixels.
     * @default 4
     */
    thickness?: number;
    /**
     * Classes for the active (filled) track. Overrides the default `bg-primary`.
     * Use a design token utility (e.g. `bg-ui-accent-fixed`) rather than a raw color.
     */
    activeClassName?: string;
    /**
     * Classes for the inactive (background) track. Overrides the default `bg-[#C2E7FF]`.
     * Use a design token utility (e.g. `bg-ui-accent-container`) rather than a raw color.
     */
    trackClassName?: string;
}

/**
 * A linear progress indicator that represents determinate or indeterminate progress.
 * https://m3.material.io/components/progress-indicators/overview
 */
export const LinearProgress: React.FC<LinearProgressProps> = ({
    value,
    thickness = 4,
    className,
    activeClassName,
    trackClassName,
    ...props
}) => {
    const isDeterminate = value !== undefined;
    const clampedValue = isDeterminate ? Math.max(0, Math.min(1, value)) : 0;

    return (
        <div
            role="progressbar"
            aria-valuenow={isDeterminate ? clampedValue * 100 : undefined}
            aria-valuemin={isDeterminate ? 0 : undefined}
            aria-valuemax={isDeterminate ? 100 : undefined}
            aria-busy={!isDeterminate}
            className={cn(
                'relative w-full overflow-hidden rounded-full',
                className
            )}
            style={{ height: `${thickness}px` }}
            {...props}
        >
            {isDeterminate ? (
                <div className="w-full h-full flex items-center">
                    {/* Active Track */}
                    <div
                        className={cn(
                            'h-full transition-all duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] rounded-full',
                            activeClassName ?? 'bg-primary'
                        )}
                        style={{ width: `${clampedValue * 100}%` }}
                    />
                    {/* Gap */}
                    {clampedValue > 0 && clampedValue < 1 && (
                        <div style={{ width: '4px' }} className="h-full flex-shrink-0" />
                    )}
                    {/* Inactive Track */}
                    {clampedValue < 1 && (
                        <div
                            className={cn(
                                'h-full flex-1 transition-all duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] rounded-full',
                                trackClassName ?? 'bg-ui-accent-container'
                            )}
                        />
                    )}
                </div>
            ) : (
                <div className="absolute inset-0 bg-primary/20">
                    <div className="linear-progress-bar linear-progress-bar-1" />
                    <div className="linear-progress-bar linear-progress-bar-2" />
                </div>
            )}
        </div>
    );
};