/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_IQ_GATEWAY_URL?: string;
  readonly VITE_IQ_GATEWAY_FALLBACKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
