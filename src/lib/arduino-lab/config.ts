/**
 * Where the lab finds its compile service (the separate, secret-free Vercel
 * project in `compiler/`). Set NEXT_PUBLIC_ARDUINO_COMPILER_URL to override;
 * an empty value means "upload is not set up yet" and the UI says so.
 */
export const COMPILER_URL: string = (process.env.NEXT_PUBLIC_ARDUINO_COMPILER_URL ?? '').replace(/\/+$/, '');

/** True when a compile service address is configured. */
export const hasCompiler = (): boolean => COMPILER_URL.length > 0;
