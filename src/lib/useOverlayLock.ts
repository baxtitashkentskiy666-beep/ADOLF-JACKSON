import {useEffect, useLayoutEffect, useRef} from 'react';

let lockCount = 0;
let savedScrollY = 0;
let prevHtmlOverflow = '';
let prevHtmlScrollBehavior = '';
let prevBodyOverflow = '';
let prevBodyPaddingRight = '';

interface EscapeEntry {
  id: symbol;
  getHandler: () => () => void;
}

const escapeStack: EscapeEntry[] = [];
let keydownBound = false;

function onGlobalKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || escapeStack.length === 0) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  event.preventDefault();
  event.stopPropagation();
  top.getHandler()();
}

function bindGlobalEscape() {
  if (typeof document === 'undefined' || keydownBound) return;
  document.addEventListener('keydown', onGlobalKeyDown, true);
  keydownBound = true;
}

function unbindGlobalEscapeIfEmpty() {
  if (typeof document === 'undefined' || !keydownBound || escapeStack.length > 0) return;
  document.removeEventListener('keydown', onGlobalKeyDown, true);
  keydownBound = false;
}

export function useScrollLock(active: boolean) {
  useLayoutEffect(() => {
    if (!active || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const html = document.documentElement;
    const body = document.body;

    if (lockCount === 0) {
      savedScrollY = window.scrollY || window.pageYOffset || 0;
      const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);
      prevHtmlOverflow = html.style.overflow;
      prevHtmlScrollBehavior = html.style.scrollBehavior;
      prevBodyOverflow = body.style.overflow;
      prevBodyPaddingRight = body.style.paddingRight;

      const computedPaddingRight =
        Number.parseFloat(window.getComputedStyle(body).paddingRight || '0') || 0;

      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';

      if (scrollbarWidth > 0) {
        body.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;
        html.style.setProperty('--scrollbar-compensation', `${scrollbarWidth}px`);
      }
    }

    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        html.style.scrollBehavior = 'auto';
        html.style.overflow = prevHtmlOverflow;
        body.style.overflow = prevBodyOverflow;
        body.style.paddingRight = prevBodyPaddingRight;
        html.style.removeProperty('--scrollbar-compensation');

        const currentY = window.scrollY || window.pageYOffset || 0;
        if (Math.abs(currentY - savedScrollY) > 1) {
          window.scrollTo(0, savedScrollY);
        }
        html.style.scrollBehavior = prevHtmlScrollBehavior;
      }
    };
  }, [active]);
}

export function useEscapeKey(active: boolean, handler: () => void) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active || typeof document === 'undefined') return;

    const id = Symbol('escape-overlay');
    escapeStack.push({
      id,
      getHandler: () => handlerRef.current,
    });
    bindGlobalEscape();

    return () => {
      const idx = escapeStack.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        escapeStack.splice(idx, 1);
      }
      unbindGlobalEscapeIfEmpty();
    };
  }, [active]);
}
