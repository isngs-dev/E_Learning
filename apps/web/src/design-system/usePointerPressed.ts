import { useSyncExternalStore } from 'react';

/*
 * Whether a mouse, touch or pen press is in progress anywhere in the page. Field errors use it
 * to keep their space while a press that blurred the field (and so cleared the error) is still
 * held, so the control under the pointer does not move before the press is released.
 */

let pressed = false;
const listeners = new Set<() => void>();

function setPressed(value: boolean) {
  if (pressed === value) return;
  pressed = value;
  for (const listener of listeners) listener();
}

function onPointerDown() {
  setPressed(true);
}

function onPointerUp() {
  // Released on the next task: the browser dispatches the click from the same pointer-up, and
  // the layout must not move until the click (and React Aria's press) has been handled.
  setTimeout(() => {
    setPressed(false);
  }, 0);
}

function listen(add: boolean) {
  const method = add ? 'addEventListener' : 'removeEventListener';
  window[method]('pointerdown', onPointerDown, true);
  window[method]('pointerup', onPointerUp, true);
  window[method]('pointercancel', onPointerUp, true);
  // Not captured: element blurs (which clear the error mid-press) do not bubble to the window,
  // so this only fires when the window itself loses focus and the release may never arrive.
  window[method]('blur', onPointerUp);
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) listen(true);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    listen(false);
    pressed = false;
  };
}

function unsubscribed() {
  return () => undefined;
}

const getSnapshot = () => pressed;
const getServerSnapshot = () => false;

/** Tracks pointer presses only while `enabled`, so idle fields add no global listeners. */
export function usePointerPressed(enabled: boolean): boolean {
  return useSyncExternalStore(enabled ? subscribe : unsubscribed, getSnapshot, getServerSnapshot);
}
