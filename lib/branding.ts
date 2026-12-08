import {getEnv} from './env';
import type {SlipBranding} from './pdf/slips';
import {getSetting} from './settings';

/**
 * What goes at the top of a printed slip (spec §13.6).
 *
 * The college name and app name are settings so the super admin can change
 * them without a deploy; the address comes from the environment because a slip
 * that names the wrong host is a slip nobody can sign in with.
 */
export async function slipBranding(): Promise<SlipBranding> {
  const [collegeName, appName] = await Promise.all([
    getSetting('branding.collegeName'),
    getSetting('branding.appName'),
  ]);

  return {
    collegeName,
    appName,
    website: getEnv()
      .APP_URL.replace(/^https?:\/\//, '')
      .replace(/\/$/, ''),
  };
}
