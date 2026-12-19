import {describe, expect, it} from 'vitest';
import {matcher} from '@/lib/search/highlight';

describe('search highlighting', () => {
  it('matches each word of two letters or more, any case', () => {
    expect('Cookies in PHP'.split(matcher('php cookie')!)).toEqual([
      '',
      'Cookie',
      's in ',
      'PHP',
      '',
    ]);
  });

  it('takes regex characters literally', () => {
    expect('the <form> tag'.split(matcher('<form>')!)).toEqual(['the ', '<form>', ' tag']);
    expect(matcher('a')).toBeNull();
    expect(matcher('  ')).toBeNull();
  });
});
