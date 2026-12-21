/**
 * Public project & support links.
 *
 * The header button and footer link for Buy Me a Coffee are hidden when
 * BUY_ME_A_COFFEE_URL is empty.
 */
export const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/ebero'

export const GITHUB_REPO_URL = 'https://github.com/ebero3D/EasyGamut'

export const LIVE_SITE_URL = 'https://ebero3d.github.io/EasyGamut/'

/** Address suggestions go to (also used for the mailto: fallback). */
export const SUGGESTION_EMAIL = 'easygamut@gmail.com'

/**
 * FormSubmit endpoint for the suggestion form. The first submission sends a
 * one-time activation email to this address; nothing is delivered until it is
 * confirmed. FormSubmit then offers a random alias that can replace the
 * address here so it is not visible in the page source.
 */
export const SUGGESTION_ENDPOINT =
  'https://formsubmit.co/ajax/easygamut@gmail.com'
