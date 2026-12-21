import { useEffect, useId, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  MAX_MESSAGE_CHARS,
  rateLimitReason,
  sendSuggestion,
  suggestionGmailUrl,
  suggestionMailto,
  validateSuggestion,
} from '@/lib/suggestions'
import { SUGGESTION_EMAIL } from '@/lib/links'

type Phase = 'edit' | 'sending' | 'sent'

interface SuggestionDialogProps {
  open: boolean
  onDismiss: () => void
}

export function SuggestionDialog({ open, onDismiss }: SuggestionDialogProps) {
  if (!open) return null
  return <SuggestionDialogBody onDismiss={onDismiss} />
}

function SuggestionDialogBody({ onDismiss }: { onDismiss: () => void }) {
  const titleId = useId()
  const [openedAt] = useState(() => Date.now())
  const [blocked] = useState(() => rateLimitReason())
  const [phase, setPhase] = useState<Phase>('edit')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [failedToSend, setFailedToSend] = useState(false)
  const [copied, setCopied] = useState(false)

  const copySuggestion = async () => {
    try {
      await navigator.clipboard.writeText(
        `To: ${SUGGESTION_EMAIL}\nSubject: EasyGamut suggestion\n\n${message.trim()}`,
      )
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const messageRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    messageRef.current?.focus()
  }, [])

  const submit = async () => {
    const input = { message, email, honeypot, openedAt }
    const problem = validateSuggestion(input)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setFailedToSend(false)
    setPhase('sending')
    try {
      await sendSuggestion(input)
      setPhase('sent')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send right now.')
      setFailedToSend(true)
      setPhase('edit')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && phase !== 'sending') onDismiss()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[min(92dvh,640px)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[var(--color-slate-line)] bg-[var(--color-slate-panel)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-slate-line)] px-4 py-3">
          <div>
            <h2 id={titleId} className="font-display text-lg font-bold text-white">
              Suggest a feature
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-fog)]">
              Ideas, bugs, or anything that would make EasyGamut better
            </p>
          </div>
          <button
            type="button"
            className="rounded-md p-1.5 text-[var(--color-fog)] hover:bg-[var(--color-slate-raised)] hover:text-[var(--color-mist)]"
            aria-label="Close"
            disabled={phase === 'sending'}
            onClick={onDismiss}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {phase === 'sent' ? (
            <p className="text-sm leading-relaxed text-[var(--color-mist)]">
              Thanks! Your suggestion was sent.
            </p>
          ) : blocked ? (
            <p className="text-sm leading-relaxed text-[var(--color-warn)]">
              {blocked}
            </p>
          ) : (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                void submit()
              }}
            >
              <div>
                <Label htmlFor="suggestion-message">Your suggestion</Label>
                <textarea
                  ref={messageRef}
                  id="suggestion-message"
                  className="mt-1 min-h-32 w-full resize-y rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)] px-3 py-2 text-sm text-[var(--color-mist)] placeholder:text-[var(--color-fog)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-signal)]"
                  maxLength={MAX_MESSAGE_CHARS}
                  placeholder="It would be great if EasyGamut could…"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <p className="mt-1 text-right text-[10px] text-[var(--color-fog)]">
                  {message.length}/{MAX_MESSAGE_CHARS}
                </p>
              </div>
              <div>
                <Label htmlFor="suggestion-email">Email (optional)</Label>
                <Input
                  id="suggestion-email"
                  type="email"
                  className="mt-1"
                  placeholder="Only if you'd like a reply"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label htmlFor="suggestion-website">Website</label>
                <input
                  id="suggestion-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>
              {error && (
                <p className="text-xs text-[var(--color-warn)]">{error}</p>
              )}
              {failedToSend && (
                <div className="rounded-md border border-[var(--color-slate-line)] bg-[var(--color-ink)]/60 p-2.5 text-xs text-[var(--color-mist)]">
                  <p className="mb-2">
                    You can email it instead to{' '}
                    <span className="select-all font-medium text-white">
                      {SUGGESTION_EMAIL}
                    </span>
                    :
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm">
                      <a
                        href={suggestionGmailUrl(message)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open in Gmail
                      </a>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => void copySuggestion()}
                    >
                      {copied ? 'Copied!' : 'Copy text'}
                    </Button>
                    <Button asChild size="sm" variant="ghost">
                      <a href={suggestionMailto(message)}>Other mail app</a>
                    </Button>
                  </div>
                </div>
              )}
              <button type="submit" className="hidden" />
            </form>
          )}
        </div>

        <div className="flex gap-2 border-t border-[var(--color-slate-line)] px-4 py-3">
          {phase === 'sent' || blocked ? (
            <Button className="flex-1" onClick={onDismiss}>
              Close
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                className="flex-1"
                disabled={phase === 'sending'}
                onClick={onDismiss}
              >
                Cancel
              </Button>
              <Button
                className="flex-1"
                disabled={phase === 'sending' || !message.trim()}
                onClick={() => void submit()}
              >
                {phase === 'sending' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Sending…
                  </>
                ) : (
                  'Send suggestion'
                )}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
