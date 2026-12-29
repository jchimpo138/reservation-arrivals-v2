import { COMMON_COMMENTS, hasComment, toggleComment } from './common-comments';

describe('common comments', () => {
  it('adds common comments as sentences and removes them without touching other text', () => {
    const [seat, stroller] = COMMON_COMMENTS;
    expect(toggleComment('', seat)).toBe('Child car seat.');

    const both = toggleComment(toggleComment('Gate code is 4412', seat), stroller);
    expect(both).toBe('Gate code is 4412. Child car seat. Traveling with a stroller.');
    expect(toggleComment(both, seat)).toBe('Gate code is 4412. Traveling with a stroller.');
    expect(toggleComment('Child car seat', seat)).toBe('');
  });

  it("leaves a guest's own sentence alone when it only starts like a common comment", () => {
    const [seat] = COMMON_COMMENTS;
    const own = 'Child car seat needed.';
    expect(hasComment(own, seat)).toBe(false);

    const both = toggleComment(own, seat);
    expect(both).toBe('Child car seat needed. Child car seat.');
    expect(hasComment(both, seat)).toBe(true);
    expect(toggleComment(both, seat)).toBe(own);

    expect(toggleComment('Gate code is 4412\nChild car seat!', seat)).toBe('Gate code is 4412');
  });
});
