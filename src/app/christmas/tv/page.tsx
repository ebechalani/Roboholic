import type { Metadata } from 'next';
import TvBoard from '@/components/christmas/tv/TvBoard';

export const metadata: Metadata = { title: 'Christmas Camp Live' };

/**
 * /christmas/tv — the live TV of a section. PUBLIC (see AppGate), so a TV needs
 * no account. It shows animals, stars and games, never a name.
 */
export default function ChristmasTvPage() {
  return (
    <>
      {/* The browser of an older TV shows half of it or nothing at all, and says no word. This runs before anything else. */}
      <p id="too-old" suppressHydrationWarning style={{ display: 'none', position: 'fixed', top: 0, left: 0, width: '100%', zIndex: 99, padding: '2vh', textAlign: 'center', fontSize: '4vh', background: '#fff', color: '#14213D' }}>
        This browser is too old for the live TV. Connect a laptop with a cable and open this page there.
      </p>
      <script dangerouslySetInnerHTML={{ __html: "if(!(window.CSS&&CSS.supports&&CSS.supports('aspect-ratio','1')&&window.RTCPeerConnection&&window.CompressionStream))document.getElementById('too-old').style.display='block'" }} />
      <TvBoard />
    </>
  );
}
