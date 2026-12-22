import type { Metadata } from 'next';
import { Fredoka } from 'next/font/google';

// The round letters of the games. The font is served by this site, so a
// child's browser talks to nobody else.
const festive = Fredoka({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-festive', display: 'swap' });

export const metadata: Metadata = {
  title: 'Christmas Camp',
  description: 'Christmas games for ages 4 to 15: decorate the tree, code the reindeer, quiz show, escape room and more.',
};

export default function ChristmasLayout({ children }: { children: React.ReactNode }) {
  return <div className={festive.variable}>{children}</div>;
}
