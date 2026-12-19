'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {CommandPalette, CommandPaletteInput} from '@astryxdesign/core/CommandPalette';
import {Stack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {SearchSource, SearchableItem} from '@astryxdesign/core/Typeahead';
import {useIsPhone} from '@/components/useIsPhone';
import type {PaletteHit} from '@/lib/analytics/palette-search';
import {Highlight} from './Highlight';
import styles from './SearchPalette.module.css';

/**
 * The student search pop-up (v2 §1.2), on Astryx's CommandPalette.
 *
 * Opened by the Home search bar, by Ctrl/Cmd+K, or by `/` anywhere in the
 * student app that is not a text field. Results arrive as the student types,
 * 150 ms after the last key, in the owner's order: roadmaps, concepts,
 * questions, papers. The palette itself does ↑/↓, Enter and Esc.
 *
 * Recent searches live in this browser's localStorage and nowhere else; the
 * server never learns what was searched for beyond answering it.
 *
 * A request that fails says so, with Try again, rather than "Nothing found":
 * a lab PC that lost the network is not a syllabus without the word.
 */

export const OPEN_SEARCH_EVENT = 'lms:open-search';
const RECENT_KEY = 'lms.recentSearches';
const RECENT_MAX = 6;
const DEBOUNCE_MS = 150;

interface PaletteItem extends SearchableItem<{group: string}> {
  href: string;
  detail: string;
  query?: string;
}

export function openSearchPalette(): void {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

export function SearchPalette() {
  const t = useTranslations('palette');
  const router = useRouter();
  const isPhone = useIsPhone();
  const [isOpen, setIsOpen] = useState(false);
  // The last search failed (not "found nothing"); bumping `attempt` makes a
  // new source, which the open palette runs again for the shown query.
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [shownQuery, setShownQuery] = useState('');
  const lastQuery = useRef('');
  const items = useRef(new Map<string, PaletteItem>());

  useEffect(() => {
    const open = () => setIsOpen(true);
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsOpen(true);
        return;
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (isTyping(event.target)) return;
        event.preventDefault();
        setIsOpen(true);
      }
    };
    window.addEventListener(OPEN_SEARCH_EVENT, open);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(OPEN_SEARCH_EVENT, open);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const groupLabel = useCallback((group: PaletteHit['group']) => t(`group.${group}`), [t]);

  const source = useMemo<SearchSource<PaletteItem>>(() => {
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const remember = (list: PaletteItem[]) => {
      for (const item of list) items.current.set(item.id, item);
      return list;
    };

    return {
      bootstrap: () => {
        lastQuery.current = '';
        setShownQuery('');
        setHasFailed(false);
        return remember(
          readRecent().map((query) => ({
            id: `recent:${query}`,
            label: query,
            detail: '',
            query,
            href: `/s/search?q=${encodeURIComponent(query)}`,
            auxiliaryData: {group: t('recent')},
          })),
        );
      },
      search: (raw: string) => {
        const query = raw.trim();
        lastQuery.current = query;
        setShownQuery(query);
        if (timer) clearTimeout(timer);
        controller?.abort();
        if (query.length < 2) return [];

        const current = new AbortController();
        controller = current;
        return new Promise<PaletteItem[]>((resolve) => {
          timer = setTimeout(async () => {
            try {
              const response = await fetch(`/api/s/search?q=${encodeURIComponent(query)}`, {
                signal: current.signal,
              });
              if (!response.ok) throw new Error(`search ${response.status}`);
              const {hits} = (await response.json()) as {hits: PaletteHit[]};
              setHasFailed(false);
              const found: PaletteItem[] = hits.map((hit) => ({
                id: hit.id,
                label: hit.label,
                detail: hit.detail,
                href: hit.href,
                auxiliaryData: {group: groupLabel(hit.group)},
              }));
              found.push({
                id: `all:${query}`,
                label: t('seeAll', {query}),
                detail: '',
                href: `/s/search?q=${encodeURIComponent(query)}`,
              });
              resolve(remember(found));
            } catch (error) {
              // A newer keystroke aborted this one: not a failure.
              if (!(error instanceof DOMException && error.name === 'AbortError')) {
                setHasFailed(true);
              }
              resolve([]);
            }
          }, DEBOUNCE_MS);
        });
      },
      cancel: () => {
        if (timer) clearTimeout(timer);
        controller?.abort();
      },
    };
    // `attempt` is a dependency on purpose: Try again makes a new source,
    // which the open palette runs again for the query on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupLabel, t, attempt]);

  const onSelect = (id: string) => {
    const item = items.current.get(id);
    if (!item) return;
    const query = item.query ?? lastQuery.current;
    if (query.length >= 2) saveRecent(query);
    router.push(item.href);
  };

  return (
    <CommandPalette<PaletteItem>
      className={styles.palette}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      searchSource={source}
      label={t('label')}
      width={isPhone ? '100vw' : 640}
      maxHeight={isPhone ? '100dvh' : 520}
      onValueChange={onSelect}
      value=""
      input={<CommandPaletteInput placeholder={t('placeholder')} label={t('label')} />}
      emptySearchText={
        hasFailed ? (
          <VStack gap={3} hAlign="center" role="alert">
            <Text color="secondary">{t('failed')}</Text>
            <Button
              variant="secondary"
              label={t('retry')}
              onClick={() => setAttempt((count) => count + 1)}
            />
          </VStack>
        ) : (
          t('empty')
        )
      }
      emptyBootstrapText={t('typeToSearch')}
      renderItem={(item) => (
        <Stack gap={0} className={styles.item}>
          <Text weight={item.id.startsWith('all:') ? 'semibold' : 'medium'} maxLines={1}>
            {item.id.startsWith('all:') || item.query ? (
              item.label
            ) : (
              <Highlight text={item.label} query={shownQuery} />
            )}
          </Text>
          {item.detail ? (
            <Text type="supporting" color="secondary" maxLines={1}>
              {item.detail}
            </Text>
          ) : null}
        </Stack>
      )}
    />
  );
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function readRecent(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === 'string').slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

function saveRecent(query: string): void {
  try {
    const next = [query, ...readRecent().filter((entry) => entry !== query)].slice(0, RECENT_MAX);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full store: recent searches are a convenience.
  }
}
