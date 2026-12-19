import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {ResultRowView} from './types';

/**
 * A student's submitted papers as rows (Home's last five, My progress's whole
 * list): each row opens that paper's result page.
 *
 * Two lines rather than four table columns, so the score never wraps beside
 * the notes panel: the title over the date (and the kind, where the title
 * does not already say it), the score and its status at the end.
 */
export async function ResultList({rows}: {rows: ResultRowView[]}) {
  const t = await getTranslations('results');

  return (
    <List hasDividers>
      {rows.map((row) => (
        <ListItem
          key={row.id}
          href={`/s/result/${row.id}`}
          label={row.title}
          description={row.kind ? `${row.at} · ${t(`kind.${row.kind}`)}` : row.at}
          endContent={
            <HStack gap={2} vAlign="center">
              <Text weight="semibold" hasTabularNumbers>
                {row.score}
              </Text>
              {/* Status tones from lib/ui/status-tone: pending is yellow,
                  checked is green. */}
              <Badge
                variant={row.pending ? 'yellow' : 'green'}
                label={row.pending ? t('pending') : t('checked')}
              />
            </HStack>
          }
        />
      ))}
    </List>
  );
}
