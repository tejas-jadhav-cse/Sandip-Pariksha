/**
 * A question's text as the bank stores it (spec §13.2): plain text with
 * `inline code` spans, and diagrams as `![alt](file-name.png)`. Split into
 * parts so a screen can draw code as code and a diagram as a picture, without
 * ever putting the text into the page as HTML. Pure.
 */

export type BodyPart =
  | {kind: 'text'; text: string}
  | {kind: 'code'; text: string}
  | {kind: 'image'; alt: string; name: string};

const PATTERN = /!\[([^\]]*)\]\(([^)\s]+)\)|`([^`]+)`/g;

export function bodyParts(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let last = 0;
  for (const match of body.matchAll(PATTERN)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({kind: 'text', text: body.slice(last, at)});
    if (match[2] !== undefined) {
      parts.push({kind: 'image', alt: match[1] ?? '', name: match[2]});
    } else {
      parts.push({kind: 'code', text: match[3] ?? ''});
    }
    last = at + match[0].length;
  }
  if (last < body.length) parts.push({kind: 'text', text: body.slice(last)});
  return parts;
}

/**
 * Where a diagram is served from: the question's own image route, which
 * checks the student may see that question (app/api/questions/[id]/image).
 */
export function questionImageUrl(questionId: string, name: string): string {
  return `/api/questions/${encodeURIComponent(questionId)}/image/${encodeURIComponent(name)}`;
}

/** The same text with its markup taken out: for a one-line label. */
export function plainText(body: string): string {
  return bodyParts(body)
    .map((part) => (part.kind === 'image' ? '' : part.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
