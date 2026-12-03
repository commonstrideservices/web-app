import Link from 'next/link'
import { Plus, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { directoryUrl } from '@/features/admin/directory'

export function CrmDirectoryActions({ section, from, company }: {
  section: 'companies' | 'contacts'
  from: string
  company?: string
}) {
  return <div className="flex flex-wrap items-center gap-2">
    <Button asChild variant="outline" size="lg">
      <Link href={directoryUrl('/admin/crm/import', { from })}><Upload aria-hidden="true" /> Bulk upload</Link>
    </Button>
    <Button asChild size="lg">
      <Link href={directoryUrl('/admin/' + section + '/new', { from, company })}>
        <Plus aria-hidden="true" /> {section === 'companies' ? 'Add company' : 'Add contact'}
      </Link>
    </Button>
  </div>
}
