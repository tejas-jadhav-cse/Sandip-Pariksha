import {describe, expect, it} from 'vitest';
import type {OutlineItem} from '@/lib/roadmaps/outline';
import {conceptPlaces, placeKey} from '@/lib/search/roadmap-place';

const item = (label: string, x: number, children: OutlineItem[] = []): OutlineItem => ({
  id: label,
  label,
  level: children.length ? 1 : 2,
  x,
  y: 10,
  w: 100,
  h: 20,
  children,
});

describe('a concept’s place on its roadmap', () => {
  it('compares names as the syllabus seed does', () => {
    expect(placeKey('3.2  Events in  JavaScript ')).toBe('events in javascript');
    expect(placeKey('5.1–5.3 PHP basics')).toBe('php basics');
  });

  it('links each concept the roadmap names to its spot, and skips the rest', () => {
    const outline = [
      item('3.1 Events', 1, [item('onclick event', 2), item('onload event', 3)]),
      item('3.2 Objects', 4, [item('Onclick Event', 5)]),
    ];
    expect(
      conceptPlaces('r1', outline, [
        {code: 'SCI-3.1.1', name: 'onclick event'},
        {code: 'SCI-3.1.2', name: 'Onload event'},
        {code: 'SCI-3.9.9', name: 'Renamed concept'},
      ]),
    ).toEqual({
      'SCI-3.1.1': '/s/roadmap/r1?x=2&y=10&w=100&h=20',
      'SCI-3.1.2': '/s/roadmap/r1?x=3&y=10&w=100&h=20',
    });
  });
});
