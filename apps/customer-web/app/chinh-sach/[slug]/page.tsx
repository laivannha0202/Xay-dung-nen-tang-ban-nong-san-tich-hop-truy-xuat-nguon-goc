import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Icon, PageHeader } from '@agrimarket/ui'
import { POLICIES, POLICY_SLUGS } from '@/lib/policies'
import { getStoreInfo, storeContactEntries } from '@/lib/store-info'

export function generateStaticParams() {
  return POLICY_SLUGS.map((slug) => ({ slug }))
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const policy = POLICIES[slug]
  if (!policy) notFound()
  const contact = slug === 'lien-he' ? await getStoreInfo() : null

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={policy.title}
        description={policy.intro}
        breadcrumb={
          <>
            <Link href="/" className="hover:underline">Trang chủ</Link> / {policy.title}
          </>
        }
      />
      {slug === 'lien-he' ? (
        <section className="card-pad">
          {contact ? (
            <>
              <h2 className="font-semibold text-ink-900">{contact.store.legal_name || contact.store.name}</h2>
              <dl className="mt-3 space-y-2 text-sm">
                {storeContactEntries(contact.store).map((entry) => (
                  <div key={entry.label} className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="text-ink-500">{entry.label}</dt>
                    <dd className="text-ink-900">{entry.value}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <p className="text-sm text-ink-600">Chưa lấy được thông tin liên hệ. Vui lòng thử lại sau.</p>
          )}
        </section>
      ) : (
        <div className="space-y-3">
          {policy.sections.map((s) => (
            <section key={s.h} className="card-pad">
              <h2 className="flex items-center gap-2 font-semibold text-ink-900">
                <Icon name="check" className="h-4 w-4 text-brand-600" /> {s.h}
              </h2>
              <p className="mt-1 text-sm text-ink-600">{s.p}</p>
            </section>
          ))}
        </div>
      )}
      <div className="card-pad flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-600">Còn thắc mắc? Gửi khiếu nại trong mục Tài khoản để được xử lý theo đúng lô hàng.</p>
        <Link href="/tai-khoan/khieu-nai" className="btn-secondary btn-sm">Gửi khiếu nại</Link>
      </div>
    </div>
  )
}
