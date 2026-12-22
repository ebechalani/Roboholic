import type { Metadata } from 'next';
import { Fredoka } from 'next/font/google';

// The round letters of the games. The font is served by this site and not by
// Google.
const festive = Fredoka({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-festive', display: 'swap' });

export const metadata: Metadata = {
  title: 'Christmas Camp',
  description: 'Christmas games for ages 4 to 15: decorate the tree, code the reindeer, quiz show, escape room and more.',
  // A laptop in Arabic or French offers to translate the page, or does it at once. That rewrites the page under a running game, which then stops with an error.
  other: { google: 'notranslate' },
};

export default function ChristmasLayout({ children }: { children: React.ReactNode }) {
  return (
    <div translate="no" className={`notranslate ${festive.variable}`}>
      {children}
    </div>
  );
}
