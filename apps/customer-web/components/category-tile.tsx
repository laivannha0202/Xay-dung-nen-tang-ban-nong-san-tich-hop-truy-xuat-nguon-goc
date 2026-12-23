import Link from 'next/link'
import Image from 'next/image'
import { mediaUrl } from '@/lib/config'
import { Icon } from '@agrimarket/ui'

/** Aisle tile: round photo, name under it — the supermarket "shop by department" row. */
export function CategoryTile({
  href,
  name,
  image,
  count,
}: {
  href: string
  name: string
  image: string | null
  count: number
}) {
  return (
    <Link href={href} className="group flex min-w-0 flex-col items-center gap-1 rounded-[var(--radius-card)] text-center hover:bg-ink-100 sm:gap-2 sm:p-2">
      <span className="relative grid aspect-square w-full max-w-[60px] place-items-center overflow-hidden rounded-full bg-ink-100 ring-1 ring-ink-200 sm:max-w-28">
        {image ? (
          <Image
            fill
            sizes="(min-width: 640px) 112px, 60px"
            unoptimized={!image.startsWith('/images/')}
            src={mediaUrl(image) ?? ''}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
          />
        ) : (
          <Icon name="leaf" className="h-7 w-7 text-ink-400" />
        )}
      </span>
      <span className="min-h-[30px] text-xs leading-tight font-semibold text-ink-900 group-hover:text-brand-700 sm:min-h-0 sm:text-[13px]">{name}</span>
      <span className="text-[11.5px] text-ink-500">{count} sản phẩm</span>
    </Link>
  )
}
