/// <reference types="vite/client" />

/** Desktop bridge exposed by electron/preload.cjs */
interface EasyGamutDesktop {
  isDesktop: true
  loadProfileSync: () => string | null
  saveProfileSync: (json: string) => boolean
  clearProfileSync: () => boolean
  saveProfile: (json: string) => Promise<boolean>
  loadProfile: () => Promise<string | null>
  clearProfile: () => Promise<boolean>
}

interface Window {
  easygamutDesktop?: EasyGamutDesktop
}
