import { Coffee } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BUY_ME_A_COFFEE_URL } from '@/lib/links'

interface SupportButtonProps {
  className?: string
}

export function SupportButton({ className }: SupportButtonProps) {
  const href = BUY_ME_A_COFFEE_URL.trim()
  if (!href) return null

  return (
    <Button asChild variant="secondary" size="sm" className={className}>
      <a href={href} target="_blank" rel="noopener noreferrer">
        <Coffee className="h-3.5 w-3.5 text-[var(--color-signal)]" />
        <span>Buy me a coffee</span>
      </a>
    </Button>
  )
}
