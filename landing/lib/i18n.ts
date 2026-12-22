import type {Locale} from '@landing/lib/locale';
import en from '@landing/messages/en.json';
import mr from '@landing/messages/mr.json';

/** The landing page's strings (landing/messages, D-167). Server side only. */
export type Messages = typeof en;

const DICTIONARIES: Record<Locale, Messages> = {en, mr};

export function getMessages(locale: Locale): Messages {
  return DICTIONARIES[locale];
}
