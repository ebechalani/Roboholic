import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GlowGradient, Pcb, Silk, mix } from '@/components/arduino-lab/parts/kit';

describe('part drawing kit', () => {
  it('renders the module board with its label strip', () => {
    const html = renderToStaticMarkup(
      <svg>
        <defs>
          <GlowGradient id="g" color="#ff0000" />
        </defs>
        <Pcb w={44} h={70} />
        <Silk x={22} y={20}>
          LED
        </Silk>
      </svg>,
    );
    expect(html).toContain('<rect');
    expect(html).toContain('radialGradient');
    expect(html).toContain('LED');
  });

  it('mixes colours', () => {
    expect(mix('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mix('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
