/**
 * Credits shown on the About page and the sidebar's About pop-up. Kept apart
 * from lib/branding.ts (which reads settings on the server) so client
 * components can import them. Constants, not settings: renaming the product
 * never changes them.
 */
export const CREATOR = 'Tejas Jadhav';
export const CREATOR_LINKEDIN = 'https://www.linkedin.com/in/jadhavtejas/';
/** The people who made the roadmap posters. */
export const ROADMAP_CREDITS = ['Tejas Jadhav', 'Sai Kannadkar'] as const;
