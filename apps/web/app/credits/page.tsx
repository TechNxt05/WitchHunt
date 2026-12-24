import type { Metadata } from 'next';
import { Page, PageTitle } from '@/components/ui';

export const metadata: Metadata = { title: 'Credits' };

const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const OFL = 'https://openfontlicense.org/';
const SOURCES = [
  ['Villagers, clothing, animation, buildings, trees and props', 'Quaternius', 'https://quaternius.com/', 'CC0 1.0', CC0, 'Universal Base Characters, Modular Character Outfits: Fantasy, Universal Animation Library 1 and 2, Medieval Village MegaKit, Stylized Nature MegaKit, Fantasy Props MegaKit. Combined, recoloured and compressed for this game.'],
  ['Ground and wood textures', 'Poly Haven', 'https://polyhaven.com/', 'CC0 1.0', CC0, 'Brown Mud Leaves 01, Cobblestone Floor 04, Wood Table 001.'],
  ['IM Fell Double Pica', 'Igino Marini', 'https://iginomarini.com/fell/', 'SIL Open Font License', OFL, 'The Fell Types are digitally reproduced by Igino Marini.'],
  ['Alegreya Sans', 'Juan Pablo del Peral, Huerta Tipográfica', 'https://www.huertatipografica.com/', 'SIL Open Font License', OFL, 'Used for all reading text.'],
  ['Software', 'three.js, React Three Fiber, drei, Next.js, Socket.IO, Lucide', 'https://threejs.org/', 'Open source (MIT, ISC)', 'https://opensource.org/licenses', 'The 3D stage, the pages, live play and the icons.'],
];

export default function CreditsPage() {
  return (
    <Page>
      <PageTitle lead="Witches is built from work that people gave away freely. Thank you to all of them.">Credits</PageTitle>
      <ul className="divide-y divide-bone/15 border-y border-bone/15">
        {SOURCES.map(([what, who, url, license, licenseUrl, detail]) => (
          <li key={what} className="py-5">
            <h2 className="font-display text-2xl leading-tight">{what}</h2>
            <p className="mt-1">
              <a className="link" href={url} rel="noreferrer" target="_blank">{who}</a>, <a className="link" href={licenseUrl} rel="noreferrer" target="_blank">{license}</a>
            </p>
            <p className="mt-1 text-bone-dim">{detail}</p>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-bone-dim">The witch hats, horns, wings, black cat, powder keg, gallows, bonfire, cards, portraits and every sound were made for this game.</p>
    </Page>
  );
}
