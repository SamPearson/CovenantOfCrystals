import type { UiApi } from './test-registry'

declare global {
  interface Window {
    __ui?: UiApi
  }
}

export {}
