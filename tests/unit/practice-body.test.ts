import {describe, expect, it} from 'vitest';
import {bodyParts, plainText, questionImageUrl} from '@/lib/practice/body';

describe('question text parts (spec §13.2)', () => {
  it('keeps plain text whole', () => {
    expect(bodyParts('State true or false.')).toEqual([
      {kind: 'text', text: 'State true or false.'},
    ]);
  });

  it('marks code spans and diagrams, in order', () => {
    expect(bodyParts('The `<form>` tag ![Form](form.png) sends `GET`.')).toEqual([
      {kind: 'text', text: 'The '},
      {kind: 'code', text: '<form>'},
      {kind: 'text', text: ' tag '},
      {kind: 'image', alt: 'Form', name: 'form.png'},
      {kind: 'text', text: ' sends '},
      {kind: 'code', text: 'GET'},
      {kind: 'text', text: '.'},
    ]);
  });

  it('leaves a lone backtick as text', () => {
    expect(bodyParts('Press ` then Enter')).toEqual([{kind: 'text', text: 'Press ` then Enter'}]);
  });

  it('serves a diagram from the question’s own image route', () => {
    expect(questionImageUrl('q1', 'a b.png')).toBe('/api/questions/q1/image/a%20b.png');
  });

  it('reads as one plain line', () => {
    expect(plainText('Use `alt+p`\n ![x](y.png) here')).toBe('Use alt+p here');
  });
});
