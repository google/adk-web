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

import React, { useEffect, useRef, useState } from 'react';

export interface DeferredSectionProps {
  /** Mount immediately without waiting for viewport intersection (e.g. above-the-fold sections). */
  readonly eager?: boolean;
  /** IntersectionObserver rootMargin so heavy below-the-fold blocks pre-mount right before entering view. */
  readonly rootMargin?: string;
  /** Optional placeholder while unmounted; defaults to an empty min-height reservation box. */
  readonly placeholder?: React.ReactNode;
  readonly minHeight?: number | string;
  readonly className?: string;
  readonly children: React.ReactNode | (() => React.ReactNode);
}

/**
 * Progressive mount wrapper for heavy below-the-fold sections and extension panels. Uses IntersectionObserver when
 * available to defer rendering until near the viewport, latching mounted once revealed so scrolling back never unmounts.
 */
export const DeferredSection: React.FC<DeferredSectionProps> = ({
  eager = false,
  rootMargin = '250px',
  placeholder,
  minHeight = 96,
  className,
  children,
}) => {
  const canObserve = typeof IntersectionObserver === 'function';
  const [visible, setVisible] = useState(() => eager || !canObserve);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (visible || eager || !canObserve) return;
    const node = hostRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible, eager, canObserve, rootMargin]);

  if (visible) {
    return <>{typeof children === 'function' ? children() : children}</>;
  }

  return (
    <div ref={hostRef} className={className} style={minHeight !== undefined ? { minHeight } : undefined}>
      {placeholder ?? null}
    </div>
  );
};
