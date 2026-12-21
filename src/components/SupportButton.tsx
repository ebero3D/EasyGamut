import { Coffee } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BUY_ME_A_COFFEE_URL } from '@/lib/links'
import { cn } from '@/lib/utils'

interface SupportButtonProps {
  className?: string
}

export function SupportButton({ className }: SupportButtonProps) {
  const href = BUY_ME_A_COFFEE_URL.trim()
  if (!href) return null

  return (
    <Button
      asChild
      className={cn(
        'h-10 rounded-full bg-gradient-to-r from-[#ff3ea3] to-[#ff6ad5] px-5 text-sm font-bold text-white shadow-[0_0_20px_rgba(255,62,163,0.55)] transition hover:-translate-y-0.5 hover:shadow-[0_0_28px_rgba(255,106,213,0.8)]',
        className,
      )}
    >
      <a href={href} target="_blank" rel="noopener noreferrer">
        <Coffee className="h-4 w-4" />
        <span>Buy me a coffee</span>
      </a>
    </Button>
  )
}
