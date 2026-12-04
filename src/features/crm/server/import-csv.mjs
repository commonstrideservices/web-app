import 'server-only'

import { parse } from 'csv-parse/sync'
import { contactIdentity, nameKey, websiteDomain } from './import-plan.mjs'

const companyHeaders = ['company_key', 'name', 'website', 'city', 'region', 'country', 'relationship', 'notes']
const contactHeaders = ['source_row', 'company_key', 'name', 'job_title', 'email', 'phone', 'linked_in', 'affiliation', 'tag']

export class ImportInputError extends Error {}

function readCsv(content, filename, expectedHeaders, maxRows = Infinity, allowEmpty = false, optionalHeaders = []) {
  try {
    let hasHeaders = false
    const records = parse(content, {
      bom: true,
      skip_empty_lines: true,
      columns(headers) {
        const normalized = headers.map((header) => header === 'Niche' && expectedHeaders.includes('Tag') ? 'Tag' : header)
        if (new Set(normalized).size !== normalized.length ||
            normalized.some((header) => !expectedHeaders.includes(header)) ||
            expectedHeaders.some((key) => !optionalHeaders.includes(key) && !normalized.includes(key))) {
          throw new ImportInputError(filename + ' has unexpected column names.')
        }
        hasHeaders = true
        return normalized
      },
    })
    if (records.length > maxRows) throw new ImportInputError(filename + ' has more than ' + maxRows.toLocaleString('en-PH') + ' data rows.')
    if (!records.length && (!allowEmpty || !hasHeaders)) throw new ImportInputError(filename + ' has no data rows.')
    return records
  } catch (error) {
    if (error instanceof ImportInputError) throw error
    throw new ImportInputError(filename + ' contains malformed CSV near line ' + (error.lines ?? '?') + '.')
  }
}

function parseFields(schema, row, label) {
  const values = Object.fromEntries(Object.keys(schema.shape).map((key) => [key, row[key] ?? '']))
  const result = schema.safeParse(values)
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ')
    throw new ImportInputError(label + ' has invalid fields (' + fields + ').')
  }
  return result.data
}

/** @returns {import('../import-format').CrmImportBatch} */
export function readPreparedBatch(companyCsv, contactCsv, settings) {
  const companyRows = readCsv(companyCsv, 'companies.csv', companyHeaders, settings.maxRows, true)
  const contactRows = readCsv(contactCsv, 'contacts.csv', contactHeaders, settings.maxRows, false, ['tag'])
  return readBatchRows(companyRows, contactRows, settings)
}

function readBatchRows(companyRows, contactRows, { companyFormSchema, contactFormSchema }) {
  const companyKeys = new Set()
  const companyNames = new Set()
  const sourceRows = new Set()
  const contactKeys = new Set()

  const batchCompanies = companyRows.map((row, index) => {
    const record = index + 2
    const label = 'companies.csv record ' + record
    const key = row.company_key.trim()
    if (!key || companyKeys.has(key)) throw new ImportInputError(label + ' has a missing or repeated company_key.')
    const fields = parseFields(companyFormSchema, row, label)
    const name = nameKey(fields.name)
    if (companyNames.has(name)) throw new ImportInputError(label + ' repeats a normalized company name.')
    companyNames.add(name)
    companyKeys.add(key)
    return { key, record, ...fields }
  })

  const batchContacts = contactRows.map((row, index) => {
    const sourceRow = row.source_row.trim()
    if (!/^[1-9]\d*$/u.test(sourceRow) || sourceRows.has(sourceRow)) {
      throw new ImportInputError('contacts.csv record ' + (index + 2) + ' has a missing or repeated source_row.')
    }
    sourceRows.add(sourceRow)
    const label = 'Contact from source row ' + sourceRow
    const companyKey = row.company_key.trim()
    if (companyKey && !companyKeys.has(companyKey)) throw new ImportInputError(label + ' refers to an unknown company_key.')
    const fields = parseFields(contactFormSchema, {
      ...row,
      companyId: companyKey ? '00000000-0000-4000-8000-000000000000' : '',
      jobTitle: row.job_title,
      linkedIn: row.linked_in,
    }, label)
    const { name, profile, email } = contactIdentity(fields)
    const identifiers = [profile && ['profile', profile], email && ['email', email]].filter(Boolean)
    for (const identifier of identifiers.length ? identifiers : [['name', name]]) {
      const key = JSON.stringify([companyKey, ...identifier])
      if (contactKeys.has(key)) throw new ImportInputError(label + ' repeats a contact identifier within the company.')
      contactKeys.add(key)
    }
    return { companyKey, sourceRow, ...fields }
  })

  return { companies: batchCompanies, contacts: batchContacts }
}

function cleanText(value) {
  return value.normalize('NFC')
    .replace(/[\u0000-\u0008\u000E-\u001F\u007F-\u009F\u200B\uFEFF\u202A-\u202E\u2066-\u2069]/gu, '')
    .replace(/\s+/gu, ' ').trim()
}

function cleanName(value) {
  return cleanText(value).replace(/(?<=\p{L})_+(?=\p{L})/gu, ' ')
}

function addGroup(groups, key, value) {
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(value)
}

function structuredLocation(value, countries, normalizeCountry) {
  const parts = value.split(',').map((part) => part.trim())
  if (parts.length !== 3 || parts.some((part) => !part) ||
      /\b(?:metro|metropolitan|metroplex|greater|bay area)\b/i.test(parts[0])) return {}
  const [city, region, inputCountry] = parts
  const country = normalizeCountry(inputCountry)
  return countries.has(country) ? { city, region, country } : {}
}

function cleanPhone(value) {
  const digits = value.replace(/\D/g, '')
  if (!/^\+?[\d(). -]+$/u.test(value) || digits.length < 7 || digits.length > 15) return ''
  return value.startsWith('+') ? '+' + digits : digits
}

/** @returns {import('../import-format').CrmImportBatch} */
export function readContactCsv(csv, headers, settings) {
  const { companyFormSchema, contactFormSchema, countrySuggestions, normalizeCountry } = settings
  const expectedHeaders = headers.includes('Tag') ? headers : [...headers, 'Tag']
  const source = readCsv(csv, 'The upload', expectedHeaders, settings.maxRows, false, ['Tag'])
  const byCompany = new Map()
  const namesByDomain = new Map()
  const countryNames = new Set(countrySuggestions)

  for (const [index, record] of source.entries()) {
    const sourceRow = String(index + 2)
    const [companyName, fullName, jobTitle, location, domain, linkedIn, email, phone] =
      headers.filter((header) => header !== 'Tag').map((header) => cleanText(record[header] ?? ''))
    if (!expectedHeaders.some((header) => record[header]?.trim())) continue
    const prefix = 'CSV row ' + sourceRow
    const name = cleanName(companyName)
    const companyKey = nameKey(name)
    let contactName = cleanName(fullName)
    if (!contactName) {
      throw new ImportInputError(prefix + ' needs a full name.')
    }
    const notes = []
    if (/(?:<[^>]*>|\/[a-z]+>|[\uFFFD])/iu.test(contactName)) {
      const firstSegment = contactName.split(',')[0].trim()
      if (!/^[\p{L}\p{M}.'’\-]+(?: [\p{L}\p{M}.'’\-]+)+$/u.test(firstSegment)) {
        throw new ImportInputError(prefix + ' needs a clear full name.')
      }
      contactName = firstSegment
      notes.push(prefix + ' — Confirm cleaned name for ' + contactName + '. Original full name: ' + fullName)
    }

    const url = companyFormSchema.shape.website.safeParse(domain)
    const website = url.success && companyName ? url.data ?? '' : ''
    const host = websiteDomain(website)
    if (host) {
      if (!namesByDomain.has(host)) namesByDomain.set(host, new Map())
      namesByDomain.get(host).set(companyKey, name)
    }
    const workEmail = contactFormSchema.shape.email.safeParse(email)
    const profile = contactFormSchema.shape.linkedIn.safeParse(linkedIn)
    const mobile = phone ? cleanPhone(phone) : ''
    const valuesToReview = [
      [domain && (!url.success || !companyName), 'Company domain', domain],
      [!workEmail.success, 'Work email', email],
      [!profile.success, 'LinkedIn profile', linkedIn],
      [phone && !mobile, 'Mobile phone number', phone],
    ]
    for (const [needsReview, label, value] of valuesToReview) {
      if (needsReview) notes.push(prefix + ' — ' + contactName + ' — Review ' + label + ': ' + value)
    }
    addGroup(byCompany, companyKey, {
      name, host, website, location, notes,
      contact: {
        source_row: sourceRow, company_key: companyKey, name: contactName, job_title: jobTitle,
        tag: cleanText(record.Tag ?? ''),
        email: workEmail.success ? workEmail.data ?? '' : '',
        phone: mobile, linked_in: profile.success ? profile.data ?? '' : '', affiliation: 'unknown',
      },
    })
  }

  if (!byCompany.size) throw new ImportInputError('The upload has no contact rows.')
  const companies = []
  const contacts = []
  for (const [companyKey, members] of byCompany) {
    const domains = new Map()
    const locations = new Map()
    const emails = new Map()
    const notes = members.flatMap((row) => row.notes)
    for (const row of members) {
      if (row.host && !domains.has(row.host)) domains.set(row.host, row.website)
      if (row.location) addGroup(locations, nameKey(row.location), row)
      if (row.contact.email) addGroup(emails, row.contact.email, row.contact)
      contacts.push(row.contact)
    }
    if (!companyKey) {
      for (const row of members) {
        row.contact.notes = [
          row.location ? 'Location from CSV: ' + row.location : '',
          ...row.notes,
        ].filter(Boolean).join('\n')
      }
      continue
    }
    const [website = '', ...alternates] = domains.values()
    if (alternates.length) notes.push('Alternate company websites from the CSV: ' + alternates.join(', '))
    for (const [host, url] of domains) {
      const others = [...namesByDomain.get(host)].filter(([key]) => key !== companyKey).map(([, name]) => name)
      if (others.length) notes.push('Website ' + url + ' also appears under ' + others.join(', ') + ' in the CSV.')
    }

    const sourceLocation = locations.size === 1 ? locations.values().next().value[0].location : ''
    const location = sourceLocation ? structuredLocation(sourceLocation, countryNames, normalizeCountry) : {}
    if (locations.size && !location.city) {
      notes.push('Company location from the CSV needs verification.')
      for (const members of locations.values()) {
        notes.push(members[0].location + ' (CSV rows ' + members.map((row) => row.contact.source_row).join(', ') + ')')
      }
    }
    for (const [email, sameEmail] of emails) {
      if (sameEmail.length < 2) continue
      const labels = sameEmail.map((contact) => contact.name + ' (CSV row ' + contact.source_row +
        (contact.linked_in ? ', ' + contact.linked_in : '') + ')')
      notes.push('Confirm shared work email ' + email + ' for ' + labels.join(' and ') + '.')
      for (const contact of sameEmail) contact.email = ''
    }
    companies.push({
      company_key: companyKey, name: members[0].name, website, ...location,
      relationship: 'unclassified', notes: notes.join('\n'),
    })
  }
  return readBatchRows(companies, contacts, settings)
}

