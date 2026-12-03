import type { Metadata } from 'next'
import type { SearchParams } from '@/features/admin/directory'
import { CrmUploadForm } from '@/features/crm/components/crm-upload-form'
import { RecordHeader } from '@/features/crm/components/record-details'
import { directoryReturn } from '@/features/crm/directory'
import { requireCrmAdministrator } from '@/features/crm/server/access'

export const metadata: Metadata = { title: 'Bulk upload' }

export default async function CrmImportPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [params] = await Promise.all([searchParams, requireCrmAdministrator()])
  const from = directoryReturn(params.from, '/admin/companies')
  const backLabel = from.startsWith('/admin/contacts') ? 'Back to contacts' : 'Back to companies'

  return <div className="grid max-w-3xl min-w-0 gap-5">
    <RecordHeader title="Bulk upload" from={from} backLabel={backLabel} />
    <CrmUploadForm />
  </div>
}
