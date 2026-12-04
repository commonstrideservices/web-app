import 'server-only'

import { getDatabase } from '@/lib/db/server'
import { countrySuggestions, normalizeCountry } from '../company-fields'
import { contactCsvHeaders, uploadFileError, type CrmImportResult } from '../import-format'
import { companyFormSchema, contactFormSchema } from '../model'
import { ImportInputError, readContactCsv, readPreparedBatch } from './import-csv.mjs'
import { importBatch } from './import-store.mjs'

const settings = { companyFormSchema, contactFormSchema, countrySuggestions, normalizeCountry, maxRows: 2000 }

async function uploadBatch(files: File[]) {
  if (files.length === 1) return readContactCsv(await files[0].text(), contactCsvHeaders, settings)

  const companies = files.find((file) => file.name.toLowerCase() === 'companies.csv')
  const contacts = files.find((file) => file.name.toLowerCase() === 'contacts.csv')
  if (!companies || !contacts) throw new ImportInputError('For a prepared batch, select companies.csv and contacts.csv together.')
  const [companyCsv, contactCsv] = await Promise.all([companies.text(), contacts.text()])
  return readPreparedBatch(companyCsv, contactCsv, settings)
}

export async function runCrmUpload(form: FormData, staffId: string, apply: boolean): Promise<CrmImportResult> {
  if (!(form instanceof FormData)) return { status: 'error', message: 'Choose CSV files to upload.' }
  const files = form.getAll('files')
  if (!files.every((file) => file instanceof File)) return { status: 'error', message: 'Choose CSV files to upload.' }
  const message = uploadFileError(files)
  if (message) return { status: 'error', message }

  try {
    const batch = await uploadBatch(files)
    const plan = await getDatabase().transaction(
      (transaction) => importBatch(transaction, batch, apply, staffId),
      apply ? undefined : { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
    return {
      status: apply && !plan.conflicts.length ? 'applied' : 'preview',
      companiesAdded: plan.companies.length,
      companiesUpdated: plan.companyUpdates.length,
      companiesMatched: plan.companiesReused,
      contactsAdded: plan.contacts.length,
      contactsUpdated: plan.contactTagUpdates.length,
      contactsMatched: plan.contactsReused,
      companiesWithNotes: batch.companies.filter((company) => Boolean(company.notes)).length,
      conflicts: plan.conflicts.slice(0, 15),
      conflictCount: plan.conflicts.length,
    }
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof ImportInputError ? error.message : 'The import could not be completed. Try again or contact your administrator.',
    }
  }
}
