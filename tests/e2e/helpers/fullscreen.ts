import type {BrowserContext} from '@playwright/test';

/**
 * Pretends this browser is in full screen, the way a lab PC is once the
 * student pressed "Enter full screen" in the lobby.
 *
 * Headless Chromium does not reliably grant the Fullscreen API, and since
 * Phase 2 G1 the exam screen hides a live paper until the browser is in full
 * screen. Specs that are about something else (the live flow, the control
 * room) start their students here instead of fighting the browser.
 */
export async function emulateFullscreen(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    Object.defineProperty(Document.prototype, 'fullscreenElement', {
      configurable: true,
      get() {
        return document.documentElement;
      },
    });
    Element.prototype.requestFullscreen = function () {
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
  });
}
