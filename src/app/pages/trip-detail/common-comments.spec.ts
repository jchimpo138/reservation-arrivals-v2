import { COMMON_COMMENTS, toggleComment } from './common-comments';

describe('common comments', () => {
  it('adds common comments as sentences and removes them without touching other text', () => {
    const [seat, stroller] = COMMON_COMMENTS;
    expect(toggleComment('', seat)).toBe('Child car seat needed.');

    const both = toggleComment(toggleComment('Gate code is 4412', seat), stroller);
    expect(both).toBe('Gate code is 4412. Child car seat needed. Traveling with a stroller.');
    expect(toggleComment(both, seat)).toBe('Gate code is 4412. Traveling with a stroller.');
    expect(toggleComment('Child car seat needed', seat)).toBe('');
  });
});
