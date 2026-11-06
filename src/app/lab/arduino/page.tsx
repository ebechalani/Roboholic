'use client';

import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';

/** Shown while the lab's code is being fetched. */
function LabLoading() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3" style={{ background: '#F8FAFF' }} role="status">
      <Loader2 className="animate-spin text-blue-600" size={30} aria-hidden="true" />
      <p className="text-sm font-semibold text-gray-500">Getting the Arduino Lab ready…</p>
    </div>
  );
}

// The editor, the canvas and the simulator all need the browser (window,
// localStorage, Web Audio, Web Serial), so the lab is never rendered on the server.
const ArduinoLab = dynamic(() => import('@/components/arduino-lab/ArduinoLab'), {
  ssr: false,
  loading: () => <LabLoading />,
});

/** /lab/arduino — the Arduino Lab, full screen, without the site's navbar and footer. */
export default function ArduinoLabPage() {
  return <ArduinoLab />;
}
