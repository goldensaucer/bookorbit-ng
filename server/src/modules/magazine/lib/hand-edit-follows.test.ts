import { HandEditFollows } from './hand-edit-follows';

interface Held {
  release: () => void;
  fail: (error: Error) => void;
  pass: () => Promise<string>;
}

function held(name: string, order: string[]): Held {
  let release!: () => void;
  let fail!: (error: Error) => void;
  const gate = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  return {
    release,
    fail,
    pass: async () => {
      order.push(`${name} begins`);
      await gate;
      order.push(`${name} ends`);
      return name;
    },
  };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('HandEditFollows', () => {
  it("runs a library's passes one at a time, in the order they were asked for", async () => {
    const follows = new HandEditFollows();
    const order: string[] = [];
    const [first, second] = [held('first', order), held('second', order)];

    const ran = [follows.run(1, [5], first.pass), follows.run(1, [5], second.pass)];
    await settle();
    expect(order).toEqual(['first begins']);

    second.release();
    await settle();
    expect(order).toEqual(['first begins']);

    first.release();
    await expect(Promise.all(ran)).resolves.toEqual(['first', 'second']);
    expect(order).toEqual(['first begins', 'first ends', 'second begins', 'second ends']);
  });

  it("does not hold one library's pass behind another's", async () => {
    const follows = new HandEditFollows();
    const order: string[] = [];
    const [slow, other] = [held('slow', order), held('other', order)];

    const waiting = follows.run(1, [5], slow.pass);
    other.release();
    await expect(follows.run(2, [6], other.pass)).resolves.toBe('other');
    expect(order).toEqual(['slow begins', 'other begins', 'other ends']);

    slow.release();
    await waiting;
  });

  it('gives a failed pass to whoever asked for it, and runs the next all the same', async () => {
    const follows = new HandEditFollows();
    const order: string[] = [];
    const [broken, next] = [held('broken', order), held('next', order)];

    const failed = follows.run(1, [5], broken.pass);
    const ran = follows.run(1, [5], next.pass);
    broken.fail(new Error('library folder offline'));
    next.release();

    await expect(failed).rejects.toThrow('library folder offline');
    await expect(ran).resolves.toBe('next');
    await settle();
    expect(follows.isFollowing(5)).toBe(false);
  });

  it('says a series is being followed while a pass for it waits or runs, and no longer once all are done', async () => {
    const follows = new HandEditFollows();
    const order: string[] = [];
    const [first, second] = [held('first', order), held('second', order)];
    expect(follows.isFollowing(5)).toBe(false);

    const ran = [follows.run(1, [5, 6], first.pass), follows.run(1, [5], second.pass)];
    expect(follows.isFollowing(5)).toBe(true);
    expect(follows.isFollowing(6)).toBe(true);
    expect(follows.isFollowing(7)).toBe(false);

    first.release();
    await ran[0];
    await settle();
    expect(follows.isFollowing(6)).toBe(false);
    expect(follows.isFollowing(5)).toBe(true);

    second.release();
    await ran[1];
    await settle();
    expect(follows.isFollowing(5)).toBe(false);
  });
});
