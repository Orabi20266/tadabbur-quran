import { useCallback, useEffect, useRef, useState } from 'react';

export const MIN_FIT_FONT = 10;

/**
 * Scale a complete mushaf page so it fits the space between the reader header
 * and the fixed bottom bar. The page's words reflow as the font size shrinks,
 * so we measure and adjust a few times until height and width both fit.
 *
 * When fitting is off (the reader zoomed in manually), the requested font size
 * is returned as-is and the page scrolls normally.
 */
export function usePageFit(
  enabled: boolean,
  baseFontSize: number,
  fitKey: string,
) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLElement | null>(null);
  const [fontSize, setFontSize] = useState(baseFontSize);

  const measure = useCallback(() => {
    const wrap = wrapRef.current;
    const content = contentRef.current;
    if (!wrap || !content) return;
    if (!enabled) {
      setFontSize(baseFontSize);
      return;
    }
    const availableW = wrap.clientWidth;
    const availableH = wrap.clientHeight;
    if (availableW <= 0 || availableH <= 0) return;

    let size = baseFontSize;
    content.style.fontSize = `${size}px`;
    for (let pass = 0; pass < 6; pass += 1) {
      const ratioH = availableH / Math.max(1, content.scrollHeight);
      const ratioW = availableW / Math.max(1, content.scrollWidth);
      const ratio = Math.min(ratioH, ratioW, 1);
      if (ratio >= 0.985) break;
      const next = Math.max(MIN_FIT_FONT, Math.floor(size * Math.min(ratio, 0.97)));
      if (next >= size) break;
      size = next;
      content.style.fontSize = `${size}px`;
    }
    setFontSize(size);
  }, [enabled, baseFontSize]);

  useEffect(() => {
    const id = requestAnimationFrame(measure);
    // Re-measure after fonts/layout settle (important on first mobile paint).
    const t = window.setTimeout(measure, 120);
    void document.fonts?.ready?.then(() => measure());
    return () => {
      cancelAnimationFrame(id);
      window.clearTimeout(t);
    };
  }, [measure, fitKey]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(onResize);
      observer.observe(wrap);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [measure]);

  return { wrapRef, contentRef, fontSize };
}
