import { useEffect, useRef } from 'react';

const surfaceSelector = '.pg-draft-sheet, .pg-draft-settings';
const interactiveSelector = 'a, button, input, select, textarea, label, [role="button"], [role="switch"], [contenteditable="true"]';

export function DraftCursor({ reducedMotion }: { reducedMotion?: boolean }) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const coordinatesRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const overlay = overlayRef.current;
    const coordinates = coordinatesRef.current;
    if (!overlay || !coordinates || reducedMotion) return;

    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let latest: PointerEvent | null = null;
    let surface: HTMLElement | null = null;

    const hide = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      latest = null;
      surface?.removeAttribute('data-draft-cursor');
      surface = null;
      overlay.hidden = true;
    };

    const render = () => {
      frame = 0;
      const event = latest;
      if (!event || !surface || !surface.isConnected) return hide();
      const bounds = surface.getBoundingClientRect();
      const x = Math.round(event.clientX - bounds.left);
      const y = Math.round(event.clientY - bounds.top);
      if (x < 0 || y < 0 || x > bounds.width || y > bounds.height) return hide();
      const labelX = Math.max(4, Math.min(x + 12, bounds.width - 96));
      const labelY = Math.max(4, Math.min(y + 12, bounds.height - 28));
      Object.assign(overlay.style, {
        left: `${bounds.left}px`,
        top: `${bounds.top}px`,
        width: `${bounds.width}px`,
        height: `${bounds.height}px`,
      });
      overlay.style.setProperty('--cursor-x', `${x}px`);
      overlay.style.setProperty('--cursor-y', `${y}px`);
      overlay.style.setProperty('--label-x', `${labelX}px`);
      overlay.style.setProperty('--label-y', `${labelY}px`);
      coordinates.textContent = `X:${String(x).padStart(3, '0')} Y:${String(y).padStart(3, '0')}`;
      surface.setAttribute('data-draft-cursor', 'true');
      overlay.hidden = false;
    };

    const onMove = (event: PointerEvent) => {
      const target = event.target;
      if (!finePointer.matches || motionPreference.matches || event.pointerType !== 'mouse' ||
          event.buttons !== 0 || !(target instanceof Element) || target.closest(interactiveSelector)) {
        return hide();
      }
      const nextSurface = target.closest<HTMLElement>(surfaceSelector);
      if (!nextSurface) return hide();
      if (surface !== nextSurface) {
        surface?.removeAttribute('data-draft-cursor');
        surface = nextSurface;
      }
      latest = event;
      if (!frame) frame = requestAnimationFrame(render);
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerdown', hide, { passive: true });
    document.addEventListener('pointerout', hideOnExit, { passive: true });
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    document.addEventListener('scroll', hide, { capture: true, passive: true });
    finePointer.addEventListener('change', hide);
    motionPreference.addEventListener('change', hide);

    function hideOnExit(event: PointerEvent) {
      if (!event.relatedTarget || event.relatedTarget instanceof HTMLIFrameElement) hide();
    }

    return () => {
      hide();
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('pointerout', hideOnExit);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
      document.removeEventListener('scroll', hide, true);
      finePointer.removeEventListener('change', hide);
      motionPreference.removeEventListener('change', hide);
    };
  }, [reducedMotion]);

  return (
    <div className="pg-cursor-overlay" ref={overlayRef} aria-hidden="true" hidden>
      <i className="pg-cursor-line-x" />
      <i className="pg-cursor-line-y" />
      <i className="pg-cursor-center" />
      <span ref={coordinatesRef} className="pg-cursor-coordinates" />
    </div>
  );
}
