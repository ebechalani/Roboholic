import ChristmasHub from '@/components/christmas/ChristmasHub';

/**
 * /christmas — the Christmas camp's games. PUBLIC (see AppGate): camp children
 * have no accounts, and nothing here asks for a name. Only a group that goes on
 * the live TV sends something: its animal, its game and its stars.
 */
export default function ChristmasPage() {
  return <ChristmasHub />;
}
