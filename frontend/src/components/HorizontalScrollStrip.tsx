import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface HorizontalScrollStripProps {
  children: React.ReactNode;
  ariaLabel: string;
  className?: string;
  itemGapClass?: string;
}

/**
 * Smooth, responsive horizontal card rail with desktop navigation arrows
 * and native touch swipe on mobile/tablet without causing page-level overflow.
 */
export const HorizontalScrollStrip: React.FC<HorizontalScrollStripProps> = ({
  children,
  ariaLabel,
  className = '',
  itemGapClass = 'gap-4',
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [updateScrollState, children]);

  const scrollByAmount = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction === 'left' ? -step : step, behavior: 'smooth' });
  };

  return (
    <div className={`relative group ${className}`}>
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByAmount('left')}
          aria-label={`Scroll ${ariaLabel} left`}
          className="absolute -left-2 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A] shadow-sm transition hover:border-[#0F7A55] hover:text-[#0F7A55] md:inline-flex"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}

      <div
        ref={scrollRef}
        onScroll={updateScrollState}
        role="region"
        aria-label={ariaLabel}
        className={`no-scrollbar flex snap-x snap-mandatory overflow-x-auto scroll-smooth pb-1 ${itemGapClass}`}
      >
        {children}
      </div>

      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByAmount('right')}
          aria-label={`Scroll ${ariaLabel} right`}
          className="absolute -right-2 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A] shadow-sm transition hover:border-[#0F7A55] hover:text-[#0F7A55] md:inline-flex"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};
