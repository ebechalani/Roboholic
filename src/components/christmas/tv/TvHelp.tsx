import { Tv } from 'lucide-react';
import { VERSUS } from '@/lib/christmas/challenge';
import { GAMES, gameById } from '@/lib/christmas/games';
import { SLOW_TIPS, STAR_RULES } from '@/lib/christmas/tv';

const CARD = 'rounded-2xl border border-gray-100 bg-white p-5 shadow-sm';

/** On the coach page: how every section gets its live TV. */
export function LiveTv() {
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-xl font-black text-gray-900">Every group live on the TV</h2>
      <div className={CARD}>
        <p className="text-gray-700">Each TV shows the groups side by side: the screen they play on, their result and their stars, live. A group is an animal, nobody types a name.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-gray-700">
          <li>
            Connect a laptop to the TV with a cable (the browser inside a TV is often too old). Open <strong>roboholic.vercel.app/christmas/tv</strong> in Chrome or Edge and press <strong>Start on this TV</strong>: the page fills the screen (if it does not, press F11). Charger in, lid open. No cable? In Chrome choose Cast in the menu and cast the tab.
          </li>
          <li>
            On the tablet of each group open the games, press <strong>Show us on the TV</strong>, type the number from the TV and choose an animal. Or scan the square on the TV. (An iPad needs iOS 13 or newer.)
          </li>
          <li>
            Press Start on every TV, and each section sees <strong>its own groups</strong>. Or type the number of the first TV on all the others, and every section sees <strong>all the groups</strong> (up to 12). Do the groups change rooms? Then use one number for all TVs, and their stars go with them. At 10, 25, 50 and more stars together, the whole room has a party.
          </li>
          <li>
            Give stars by hand for robots, paper games and good teamwork: tap a group on the TV where you pressed Start, or do it <strong>from your phone</strong>. Sign in there, open the same page and type the number. A group without a tablet gets its place with the button at the top right.
          </li>
          <li>
            <strong>All teams against each other:</strong> press the flag at the top right of the TV where you pressed Start, choose how hard it is and a game. Every tablet on that TV opens the game at the same moment, the TV
            shows who is in front, and the best three teams win 3, 2 and 1 stars. It works with {VERSUS.map((v) => gameById(v.game)!.title).join(', ')}.
          </li>
          <li>
            Wheel, bingo or quiz on the same TV? The controller at the top right opens them, and the groups stay.
          </li>
          <li>
            At the end the switch at the top right has <strong>the final show</strong> and then <strong>Finish for everybody</strong>, which deletes the board. Every day starts with a new number and no stars.
          </li>
        </ol>
        <p className="mt-3 text-sm leading-relaxed text-gray-700">
          <strong>Something looks wrong?</strong> Load the page of the TV or of the tablet again. Everything is back after a few seconds, with all its stars. A tablet that goes dark all the time: set its screen to stay on (iPad: Settings, Display &amp; Brightness, Auto-Lock, Never).
        </p>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          What leaves a tablet that is on the TV: its animal, its stars, its last result and pictures of the game. They stay on our server until the board is finished. To find each other in the Wi-Fi, the devices ask a server of Google or Cloudflare and exchange their network addresses, which are locked with a key and deleted with the board.
        </p>
        <a href="/christmas/tv" target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          <Tv size={16} aria-hidden="true" /> Open the live TV
        </a>
        <div className="mt-4 grid items-start gap-3 md:grid-cols-2">
          <details className="rounded-xl bg-gray-50 px-4">
            <summary className="min-h-[44px] cursor-pointer py-3 text-sm font-bold text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">How a game brings 1, 2 or 3 stars</summary>
            <ul className="space-y-1 pb-3 text-sm leading-relaxed text-gray-600">
              {GAMES.filter((g) => STAR_RULES[g.id]).map((g) => (
                <li key={g.id}>
                  <strong>{g.title}:</strong> {STAR_RULES[g.id]}
                </li>
              ))}
              <li>Of the other games only the best result counts, so a new game brings more than the same one again.</li>
            </ul>
          </details>
          <details className="rounded-xl bg-gray-50 px-4">
            <summary className="min-h-[44px] cursor-pointer py-3 text-sm font-bold text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">A turtle 🐢 on the TV: the picture comes only now and then</summary>
            <p className="text-sm text-gray-600">The tablet and the TV cannot reach each other directly. Results and stars still arrive.</p>
            <ul className="mt-1 list-disc space-y-1 pb-3 pl-5 text-sm leading-relaxed text-gray-600">
              {SLOW_TIPS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </section>
  );
}
