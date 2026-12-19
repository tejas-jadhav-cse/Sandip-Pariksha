import {Text} from '@astryxdesign/core/Text';
import {matcher} from '@/lib/search/highlight';

/**
 * A search result's text with the searched words picked out (spec §12.2's
 * "highlighted name"). Built from pieces — the matches as semibold Astryx
 * Text, the rest as plain strings — never as HTML, so nothing a teacher
 * typed into a question or a poster can become markup.
 */
export function Highlight({text, query}: {text: string; query: string}) {
  const pattern = matcher(query);
  if (!pattern) return text;
  return (
    <>
      {text.split(pattern).map((part, index) =>
        // split() with one capturing group puts each match at an odd index.
        index % 2 === 1 ? (
          <Text key={index} weight="semibold" color="primary">
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </>
  );
}
