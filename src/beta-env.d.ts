/// <reference types="vite-plugin-pwa/client" />
// Replaced at build time by vite.config.ts define (true only for beta builds).
declare const __KAIO_BETA__: boolean;

declare module '*.jpg' {
  const src: string;
  export default src;
}

declare module '*.jpg?inline' {
  const src: string;
  export default src;
}
