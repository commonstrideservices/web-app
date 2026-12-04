'use client'

import { useRef, useState, useTransition, type DragEvent } from 'react'
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { AdminFeedback } from '@/features/admin/components/admin-status'
import { cn } from '@/lib/utils'
import { CrmServerAction } from '../crm-server-action'
import { contactCsvHeaders, uploadFileError, type CrmImportResult } from '../import-format'

const template = 'data:text/csv;charset=utf-8,' + encodeURIComponent(contactCsvHeaders.join(',') + '\r\n')

type SelectedCsv = { file: File; kind: 'combined' | 'companies.csv' | 'contacts.csv' }

async function identifyCsv(file: File): Promise<SelectedCsv> {
  const filename = file.name.toLowerCase()
  if (filename === 'companies.csv' || filename === 'contacts.csv') {
    const [line] = (await file.slice(0, 1024).text()).split(/[\r\n]/u, 1)
    const headers = line.split(',').map((field) => field.trim().replace(/^"|"$/gu, ''))
    if (!contactCsvHeaders.filter((header) => header !== 'Tag').every((header) => headers.includes(header))) return { file, kind: filename }
  }
  return { file, kind: 'combined' }
}

function ImportSummary({ result }: { result: Exclude<CrmImportResult, { status: 'error' }> }) {
  const applied = result.status === 'applied'
  const metrics = [
    { label: applied ? 'Companies added' : 'Companies to add', value: result.companiesAdded },
    { label: applied ? 'Contacts added' : 'Contacts to add', value: result.contactsAdded },
    { label: applied ? 'Contact tags updated' : 'Contact tags to update', value: result.contactsUpdated },
    { label: applied ? 'Companies updated' : 'Companies to update', value: result.companiesUpdated },
    { label: 'Existing companies matched', value: result.companiesMatched },
    { label: 'Existing contacts matched', value: result.contactsMatched },
    { label: 'Companies with notes in the file', value: result.companiesWithNotes },
  ]
  const hasChanges = result.companiesAdded + result.companiesUpdated + result.contactsAdded + result.contactsUpdated > 0

  return <div className="grid gap-4">
    {result.conflictCount ? <AdminFeedback tone="warning">
      <p>Resolve {result.conflictCount} {result.conflictCount === 1 ? 'match' : 'matches'} before importing.</p>
      <ul className="mt-2 list-disc space-y-1 ps-4">
        {result.conflicts.map((conflict) => <li key={conflict}>{conflict}</li>)}
      </ul>
      {result.conflictCount > result.conflicts.length &&
        <p className="mt-2">{result.conflictCount - result.conflicts.length} additional matches need review.</p>}
    </AdminFeedback> : <AdminFeedback tone={applied ? 'success' : 'info'}>
      {applied ? 'Import complete.' : hasChanges ? 'Preview ready. Check the counts before importing.' : 'These records are already in the CRM.'}
    </AdminFeedback>}
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {metrics.map(({ label, value }) => <div key={label} className="grid min-w-0 content-start gap-1 rounded-md border border-border px-3 py-2">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="text-2xl font-semibold tabular-nums">{value.toLocaleString('en-PH')}</dd>
      </div>)}
    </dl>
  </div>
}

export function CrmUploadForm() {
  const picker = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<SelectedCsv[]>([])
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [result, setResult] = useState<CrmImportResult>()
  const [operation, setOperation] = useState<'preview' | 'apply'>('preview')
  const [pending, startTransition] = useTransition()
  const busy = pending || reading
  const missingFile = files.length === 1 && files[0].kind !== 'combined'
    ? (files[0].kind === 'companies.csv' ? 'contacts.csv' : 'companies.csv')
    : null

  async function selectFiles(next: File[]) {
    if (busy || !next.length) return
    const error = uploadFileError(next)
    if (error) {
      setResult({ status: 'error', message: error })
      return
    }
    setReading(true)
    try {
      const incoming = await Promise.all(next.map(identifyCsv))
      const [first, second] = incoming
      if (second && (first.kind === 'combined' || second.kind === 'combined' || first.kind === second.kind)) {
        setResult({ status: 'error', message: 'Choose one combined CSV or add one companies.csv and one contacts.csv.' })
        return
      }
      const selected = !second && first.kind !== 'combined'
        ? [...files.filter(({ kind }) => kind !== 'combined' && kind !== first.kind), first]
        : incoming
      const sizeError = uploadFileError(selected.map(({ file }) => file))
      if (!sizeError) setFiles(selected)
      setResult(sizeError ? { status: 'error', message: sizeError } : undefined)
    } catch {
      setResult({ status: 'error', message: 'The selected files could not be read. Choose them again.' })
    } finally {
      setReading(false)
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    selectFiles(Array.from(event.dataTransfer.files))
  }

  function submit(mode: 'preview' | 'apply') {
    const form = new FormData()
    for (const { file } of files) form.append('files', file)
    setOperation(mode)
    startTransition(async () => {
      try {
        const action = mode === 'preview' ? CrmServerAction.previewImport : CrmServerAction.applyImport
        setResult(await action(form))
      } catch {
        setResult({ status: 'error', message: 'The upload request failed. Try again.' })
      }
    })
  }

  const canApply = result?.status === 'preview' && !result.conflictCount &&
    result.companiesAdded + result.companiesUpdated + result.contactsAdded + result.contactsUpdated > 0

  return <Card className="gap-5 px-4 py-4 sm:px-6 sm:py-6">
    <section aria-labelledby="csv-format-title" className="grid gap-3">
      <div className="grid gap-1">
        <h2 id="csv-format-title" className="font-heading text-lg font-semibold">CSV format</h2>
        <p className="text-sm leading-6 text-muted-foreground">Use a header row and one row per contact.</p>
      </div>
      <Button asChild variant="outline" className="w-fit">
        <a href={template} download="company-contact-template.csv"><Download aria-hidden="true" /> Download CSV template</a>
      </Button>
      <details className="text-sm leading-6 text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring">Format requirements</summary>
        <p className="mt-2">
          Full name is required. Company name, job title, location, domain, LinkedIn, work email, phone, and tag are optional.
          Leave the company name blank to import a contact without a company.
          When providing a location, use City, State or Region, and Country for a structured location.
          Use Tag (or Niche) for a contact label such as Real Estate. Existing CSVs without this column still work.
        </p>
        <p className="mt-2">
          For a prepared batch, add <strong>companies.csv</strong> and <strong>contacts.csv</strong> in either order.
          You can choose them one at a time.
          Leave company_key blank for contacts without a company; companies.csv can contain just its header row.
          Prepared contacts.csv files can include an optional tag column.
          The upload limit is 750 KB total.
        </p>
      </details>
    </section>

    <form className="grid min-w-0 gap-4" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault()
      if (files.length && !busy && !missingFile) submit('preview')
    }}>
      <div
        className={cn('grid min-w-0 justify-items-center gap-3 rounded-lg border border-dashed border-input bg-muted/30 px-4 py-4 text-center sm:py-6',
          dragging && 'border-foreground bg-accent')}
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
          if (!busy) setDragging(true)
        }}
        onDragLeave={(event) => {
          const next = event.relatedTarget
          if (!(next instanceof Node) || !event.currentTarget.contains(next)) setDragging(false)
        }}
        onDrop={drop}
      >
        <Upload aria-hidden="true" className="hidden size-6 text-muted-foreground sm:block" />
        <p className="text-sm font-medium">Drop CSV files here</p>
        <input ref={picker} type="file" accept=".csv,text/csv" multiple hidden disabled={busy}
          onChange={(event) => {
            selectFiles(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }} />
        <Button type="button" variant="outline" size="lg" disabled={busy} onClick={() => picker.current?.click()}>
          {missingFile ? 'Add ' + missingFile : 'Choose files'}
        </Button>
      </div>

      <div className="grid gap-2 empty:hidden" aria-live="polite">
        {files.map(({ file, kind }) => <div key={kind}
          className="flex min-w-0 items-center gap-2 rounded-md border border-border py-1 ps-3 pe-1 text-sm">
          <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 wrap-anywhere">{file.name}</span>
          <Button type="button" variant="ghost" size="icon-sm" disabled={busy} aria-label={'Remove ' + file.name}
            onClick={() => {
              setFiles(files.filter((entry) => entry.kind !== kind))
              setResult(undefined)
            }}>
            <X aria-hidden="true" />
          </Button>
        </div>)}
      </div>

      {result?.status === 'error' && <AdminFeedback tone="error">{result.message}</AdminFeedback>}
      {result && result.status !== 'error' && <ImportSummary result={result} />}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="lg" className="px-3 sm:px-5" variant={canApply ? 'outline' : 'default'}
          disabled={!files.length || busy || Boolean(missingFile)}>
          {pending && operation === 'preview' ? 'Checking…' : 'Preview import'}
        </Button>
        {canApply && <Button type="button" size="lg" className="px-3 sm:px-5" disabled={busy} onClick={() => submit('apply')}>
          {pending && operation === 'apply' ? 'Importing…' : 'Import records'}
        </Button>}
      </div>
    </form>
  </Card>
}
