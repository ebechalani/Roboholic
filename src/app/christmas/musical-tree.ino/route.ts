import { CHRISTMAS_SKETCHES } from '@/lib/arduino-lab/examples/sketches';

/**
 * /christmas/musical-tree.ino — the program of the musical tree as a file for
 * the Arduino IDE. Open to everybody: the teens of the camp have no login. It
 * is the same text as the example in the Arduino Lab, so there is one version.
 */
export const dynamic = 'force-static';

export function GET(): Response {
  return new Response(CHRISTMAS_SKETCHES['musical-tree'], {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': 'attachment; filename="musical-tree.ino"',
    },
  });
}
