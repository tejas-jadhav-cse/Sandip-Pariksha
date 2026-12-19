/**
 * One colour per status, everywhere (spec §5.4). Before this, the student roll
 * used muted pills while the live-exam list, the control room and the
 * dashboard used solid ones — so an ENDED exam was a solid green pill and a
 * LIVE one solid red.
 *
 * The tones are Astryx Badge variants. The palette names (`green`, `yellow`,
 * `red`, `blue`, `purple`) are the muted fills §5.4 asks for; `neutral` is
 * its gray. Every screen picks its badge colour from here, never inline.
 *
 * - green: published, checked, active, submitted
 * - yellow: pending, waiting, flagged, in the lobby, paused
 * - red: live, blocked, removed — needs attention now
 * - neutral: draft, absent, ended, archived — nothing to do
 * - blue: scheduled, new, Science
 * - purple: Commerce, marked for review
 */
export type StatusTone = 'green' | 'yellow' | 'red' | 'neutral' | 'blue' | 'purple' | 'orange';

export const LIVE_STATE_TONE = {
  DRAFT: 'neutral',
  SCHEDULED: 'blue',
  LOBBY: 'yellow',
  LIVE: 'red',
  PAUSED: 'yellow',
  ENDED: 'neutral',
} as const satisfies Record<string, StatusTone>;

export const PARTICIPANT_TONE = {
  IN_LOBBY: 'green',
  WRITING: 'green',
  DISCONNECTED: 'yellow',
  SUBMITTED: 'neutral',
  AUTO_SUBMITTED: 'yellow',
  REMOVED: 'red',
  ABSENT: 'neutral',
} as const satisfies Record<string, StatusTone>;

export const PUB_STATUS_TONE = {
  DRAFT: 'neutral',
  IN_REVIEW: 'yellow',
  PUBLISHED: 'green',
  ARCHIVED: 'neutral',
} as const satisfies Record<string, StatusTone>;

/** The course badge: Science info-muted, Commerce purple (spec §5.4). */
export function courseTone(streamCode: string): StatusTone {
  if (streamCode === 'SCI') return 'blue';
  if (streamCode === 'COM') return 'purple';
  return 'neutral';
}
