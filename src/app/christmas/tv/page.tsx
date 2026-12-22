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
      {/* The browser of an older TV shows half of it or nothing at all, and says no word. This runs before anything else. (Not on a phone: that only gives stars.) */}
      <p id="too-old" suppressHydrationWarning style={{ display: 'none', position: 'fixed', top: 0, left: 0, width: '100%', zIndex: 99, padding: '2vh', textAlign: 'center', fontSize: '4vh', background: '#fff', color: '#14213D' }}>
        This browser is old. The live TV works best in a new Chrome or Edge on a laptop with a cable. Tap here to close this.
      </p>
      <script dangerouslySetInnerHTML={{ __html: "(function(p){p.onclick=function(){p.style.display='none'};if(window.innerWidth>=640&&!(window.CSS&&CSS.supports&&CSS.supports('aspect-ratio','1')&&window.RTCPeerConnection&&window.CompressionStream))p.style.display='block'})(document.getElementById('too-old'))" }} />
      <TvBoard />
    </>
  );
}
