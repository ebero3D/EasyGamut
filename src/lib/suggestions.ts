import {
  SUGGESTION_EMAIL,
  SUGGESTION_ENDPOINT,
  WEB3FORMS_ACCESS_KEY,
} from '@/lib/links'

const HISTORY_KEY = 'easygamut.suggestions.sent'

/** Seconds the dialog must be open before sending (bots submit instantly). */
export const MIN_FILL_SECONDS = 5
/** Minimum gap between suggestions from the same browser. */
export const COOLDOWN_MINUTES = 10
/** Maximum suggestions per browser in a rolling 24 hours. */
export const DAILY_LIMIT = 3

export const MIN_MESSAGE_CHARS = 10
export const MAX_MESSAGE_CHARS = 2000
const MAX_LINKS = 2

/** Give up on the delivery service after this long. */
const SEND_TIMEOUT_MS = 15000

const DAY_MS = 24 * 60 * 60 * 1000

const SUGGESTION_SUBJECT = 'EasyGamut suggestion'

/** mailto: link that sends the same suggestion without the web service. */
export function suggestionMailto(message: string): string {
  const params = new URLSearchParams({
    subject: SUGGESTION_SUBJECT,
    body: message.trim(),
  })
  return `mailto:${SUGGESTION_EMAIL}?${params.toString().replace(/\+/g, '%20')}`
}

/** Gmail web compose link — works when no desktop mail app handles mailto:. */
export function suggestionGmailUrl(message: string): string {
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: SUGGESTION_EMAIL,
    su: SUGGESTION_SUBJECT,
    body: message.trim(),
  })
  return `https://mail.google.com/mail/?${params.toString()}`
}

function readHistory(now: number): number[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(list)) return []
    return list.filter(
      (t): t is number => typeof t === 'number' && now - t < DAY_MS,
    )
  } catch {
    return []
  }
}

function recordSent(now: number) {
  try {
    const list = [...readHistory(now), now]
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list))
  } catch {
    /* storage unavailable — rate limit is best-effort */
  }
}

/** Returns a user-facing reason sending is blocked right now, or null. */
export function rateLimitReason(now = Date.now()): string | null {
  const history = readHistory(now)
  if (history.length >= DAILY_LIMIT) {
    const nextMs = history[0] + DAY_MS - now
    const hours = Math.max(1, Math.ceil(nextMs / (60 * 60 * 1000)))
    return `Thanks for all the ideas! You can send more in about ${hours} hour${hours === 1 ? '' : 's'}.`
  }
  const last = history[history.length - 1]
  if (last != null) {
    const waitMs = last + COOLDOWN_MINUTES * 60 * 1000 - now
    if (waitMs > 0) {
      const mins = Math.ceil(waitMs / 60000)
      return `Please wait ${mins} minute${mins === 1 ? '' : 's'} before sending another suggestion.`
    }
  }
  return null
}

export interface SuggestionInput {
  message: string
  email: string
  /** Hidden honeypot — real visitors never fill it in. */
  honeypot: string
  openedAt: number
}

/** Returns a user-facing validation error, or null when the input is sendable. */
export function validateSuggestion(
  input: SuggestionInput,
  now = Date.now(),
): string | null {
  const message = input.message.trim()
  if (message.length < MIN_MESSAGE_CHARS) {
    return `Please write at least ${MIN_MESSAGE_CHARS} characters.`
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return `Please keep it under ${MAX_MESSAGE_CHARS} characters.`
  }
  const links = message.match(/https?:\/\/|www\./gi)?.length ?? 0
  if (links > MAX_LINKS) {
    return `Please include at most ${MAX_LINKS} links.`
  }
  const email = input.email.trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'That email address does not look right (or leave it blank).'
  }
  if ((now - input.openedAt) / 1000 < MIN_FILL_SECONDS) {
    return 'That was fast! Give it a few more seconds, then send again.'
  }
  return rateLimitReason(now)
}

export async function sendSuggestion(input: SuggestionInput): Promise<void> {
  const now = Date.now()
  // Pretend success for bots that filled the honeypot so they do not retry.
  if (input.honeypot.trim()) {
    recordSent(now)
    return
  }
  const accessKey = WEB3FORMS_ACCESS_KEY.trim()
  if (!accessKey) {
    throw new Error('Online sending is not set up yet.')
  }
  const email = input.email.trim()
  let res: Response
  try {
    res = await fetch(SUGGESTION_ENDPOINT, {
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      method: 'POST',
      headers: { Accept: 'application/json' },
      // Form-encoded (not JSON): a simple request with no CORS preflight,
      // which Web3Forms' firewall accepts more reliably.
      body: new URLSearchParams({
        access_key: accessKey,
        subject: SUGGESTION_SUBJECT,
        from_name: 'EasyGamut website',
        message: input.message.trim(),
        ...(email ? { email, replyto: email } : {}),
        page: window.location.href,
      }),
    })
  } catch {
    throw new Error(
      'The suggestion service is not responding right now.',
    )
  }
  const data: { success?: string | boolean; message?: string } = await res
    .json()
    .catch(() => ({}))
  if (!res.ok || String(data.success) === 'false') {
    throw new Error(
      data.message || 'Could not send right now. Please try again later.',
    )
  }
  recordSent(now)
}
