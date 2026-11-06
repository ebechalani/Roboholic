/**
 * Tailwind class strings shared by the pieces of the lab's shell, so that
 * every button and field looks and focuses the same way.
 */

/** A visible focus ring for anything a keyboard can reach. */
export const FOCUS =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1';

/** Shape shared by the buttons of the top bar and the dialogs. */
export const BUTTON = `inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;

/** A quiet white button. */
export const BUTTON_PLAIN = `${BUTTON} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50`;

/** A square button that shows only an icon (it must carry an aria-label). */
export const BUTTON_ICON = `inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;

/** The blue button of a dialog's main choice. */
export const BUTTON_PRIMARY = `${BUTTON} bg-[#2563EB] text-white hover:bg-blue-700`;

/** A button for something that cannot be taken back. */
export const BUTTON_DANGER = `${BUTTON} border-2 border-red-200 bg-white text-red-600 hover:bg-red-50`;

/** A text field or drop-down. */
export const FIELD = `h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-900 disabled:bg-gray-50 disabled:text-gray-400 ${FOCUS}`;

/** The small bold caption above a field. */
export const FIELD_LABEL = 'mb-1 block text-xs font-bold text-gray-600';

/** The dark-blue gradient of the Upload button. */
export const UPLOAD_GRADIENT = 'linear-gradient(135deg, #0F2044, #2563EB)';
