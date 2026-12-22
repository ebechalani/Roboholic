import { describe, expect, it } from 'vitest';
import { lock, lockBytes, pack, unlock, unlockBytes, unpack } from '@/components/christmas/tv/line';
import { fit } from '@/components/christmas/tv/mirror';

const key = (n: number) => btoa(String.fromCharCode(...Array.from({ length: 16 }, (_, i) => i * n)));

describe('What goes from a tablet to a TV', () => {
  const picture = JSON.stringify({ page: ['Joyeux Noël 🎄', 'x'.repeat(100_000)] });

  it('comes out as it went in, and small', async () => {
    const packed = await pack(picture);
    expect(packed.length).toBeLessThan(1000);
    expect(await unpack(packed)).toBe(picture);
    expect(await unpack(await unlockBytes(key(3), await lockBytes(key(3), packed)))).toBe(picture);
    // A tablet that cannot pack sends the text itself.
    expect(await unpack(new TextEncoder().encode(picture))).toBe(picture);
  });

  it('can only be read with the key of the board, and every time it looks different', async () => {
    const call = '{"type":"offer"}';
    const hidden = await lock(key(3), call);
    expect(hidden).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(hidden).not.toBe(await lock(key(3), call));
    expect(await unlock(key(3), hidden)).toBe(call);
    await expect(unlock(key(5), hidden)).rejects.toThrow();
  });

  it('may not grow without end when it is unpacked', async () => {
    const bomb = await pack('x'.repeat(5_000_000));
    expect(bomb.length).toBeLessThan(10_000);
    await expect(unpack(bomb)).rejects.toThrow('too big');
  });
});

describe('The picture in its tile', () => {
  it('fills the tile with the part that is worth looking at, and stands in the middle', () => {
    // 400 × 300 of a tablet, twice as large in a tile of 1000 × 600: 100 pixels stay free on the left and on the right.
    const { transform, clipPath } = fit({ w: 1024, h: 768, view: [100, 50, 400, 300] }, 1000, 600);
    expect(transform).toBe('translate(-100.0px, -100.0px) scale(2.0000)');
    expect(clipPath).toBe('inset(50px 524px 418px 100px)');
  });
});
