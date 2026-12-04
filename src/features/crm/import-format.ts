import type { CompanyInput, ContactInput } from './model'

export const contactCsvHeaders = [
  'Company Name', 'Full Name', 'Job Title', 'Location', 'Company Domain',
  'LinkedIn Profile', 'Work Email', 'Mobile Phone Number', 'Tag',
] as const

export const uploadSizeLimit = 750 * 1024

export type CrmImportBatch = {
  companies: (CompanyInput & { key: string; record: number })[]
  contacts: (ContactInput & { companyKey: string; sourceRow: string })[]
}

export function uploadFileError(files: readonly File[]) {
  if (files.length < 1 || files.length > 2) return 'Choose one CSV or the matching companies.csv and contacts.csv files.'
  if (files.some((file) => !file.name.toLowerCase().endsWith('.csv') || !file.size)) return 'Choose a non-empty CSV file.'
  if (files.reduce((bytes, file) => bytes + file.size, 0) > uploadSizeLimit) return 'Choose CSV files totaling 750 KB or less.'
  return ''
}

export type CrmImportResult =
  | { status: 'error'; message: string }
  | {
    status: 'preview' | 'applied'
    companiesAdded: number
    companiesUpdated: number
    companiesMatched: number
    contactsAdded: number
    contactsUpdated: number
    contactsMatched: number
    companiesWithNotes: number
    conflicts: string[]
    conflictCount: number
  }

