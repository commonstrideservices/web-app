import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { readContactCsv, readPreparedBatch } from '../src/features/crm/server/import-csv.mjs'
import { planImport } from '../src/features/crm/server/import-plan.mjs'

const model = new URL('../src/features/crm/model.ts', import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL === model.href && specifier === './company-fields'
      ? './company-fields.ts' : specifier, context)
  },
})
const { companyFormSchema, contactFormSchema } = await import(model.href).finally(() => hooks.deregister())
const { countrySuggestions, normalizeCountry } = await import('../src/features/crm/company-fields.ts')
const settings = { companyFormSchema, contactFormSchema, countrySuggestions, normalizeCountry, maxRows: 2000 }
const headers = ['Company Name', 'Full Name', 'Job Title', 'Location', 'Company Domain', 'LinkedIn Profile', 'Work Email', 'Mobile Phone Number']
const companies = 'company_key,name,website,city,region,country,relationship,notes\n'
const contacts = 'source_row,company_key,name,job_title,email,phone,linked_in,affiliation\n'
const companylessCsv = headers.join(',') + '\n,Alex Rivera,Designer,Singapore,,,alex@example.com,\n'

test('blank company names import contacts without creating a placeholder company', () => {
  const batch = readContactCsv(companylessCsv, headers, settings)
  const plan = planImport(batch, [], [])
  assert.equal(batch.companies.length, 0)
  assert.equal(plan.companies.length, 0)
  assert.equal(plan.contacts.length, 1)
  assert.equal(plan.contacts[0].company_id, null)
  assert.equal(plan.contacts[0].email, 'alex@example.com')
})

test('mixed uploads assign only contacts with a company', () => {
  const batch = readContactCsv(companylessCsv + 'Acme,Sam Lee,Engineer,Singapore,,,sam@example.com,\n', headers, settings)
  const plan = planImport(batch, [], [])
  assert.equal(plan.companies.length, 1)
  assert.equal(plan.companies[0].name, 'Acme')
  assert.equal(plan.contacts.length, 2)
  assert.equal(plan.contacts[0].company_id, null)
  assert.equal(plan.contacts[1].company_id, plan.companies[0].id)
})

test('repeated companyless uploads reuse the existing unassigned contact', () => {
  const batch = readContactCsv(companylessCsv, headers, settings)
  const plan = planImport(batch, [], [{
    id: 'existing-contact', company_id: null, name: 'Alex Rivera', email: 'alex@example.com', metadata: { notes: 'Staff note' },
  }])
  assert.equal(plan.contacts.length, 0)
  assert.equal(plan.contactsReused, 1)
  assert.deepEqual(plan.conflicts, [])
})

test('companyless uploads do not match contacts belonging to a company', () => {
  const batch = readContactCsv(companylessCsv, headers, settings)
  const plan = planImport(batch, [], [{
    id: 'other-contact', company_id: 'other-company', name: 'Alex Rivera', email: 'alex@example.com', metadata: {},
  }])
  assert.equal(plan.contacts.length, 1)
  assert.equal(plan.contacts[0].company_id, null)
  assert.equal(plan.contactsReused, 0)
})

test('ambiguous companyless matches block the import', () => {
  const batch = readContactCsv(companylessCsv, headers, settings)
  const existing = ['first', 'second'].map((id) => ({ id, company_id: null, name: 'Alex Rivera', email: 'alex@example.com', metadata: {} }))
  const plan = planImport(batch, [], existing)
  assert.equal(plan.contacts.length, 0)
  assert.equal(plan.conflicts.length, 1)
})

test('prepared batches allow blank company keys with a header-only companies file', () => {
  const batch = readPreparedBatch(companies, contacts + '2,,Alex Rivera,Designer,alex@example.com,,,unknown\n', settings)
  const plan = planImport(batch, [], [])
  assert.equal(plan.companies.length, 0)
  assert.equal(plan.contacts.length, 1)
  assert.equal(plan.contacts[0].company_id, null)
})

test('prepared batches reject nonblank company keys that are missing from companies.csv', () => {
  assert.throws(() => readPreparedBatch(companies, contacts + '2,missing,Alex Rivera,Designer,alex@example.com,,,unknown\n', settings), /unknown company_key/)
})

test('duplicate companyless identifiers within a file are rejected', () => {
  assert.throws(() => readContactCsv(companylessCsv + ',Alex Rivera,Designer,Singapore,,,alex@example.com,\n', headers, settings), /repeats a contact identifier/)
})

for (const company of ['', 'Acme']) {
  for (const [jobTitle, location] of [['', 'Singapore'], ['Designer', ''], ['', '']]) {
    test(`imports with company "${company}", job title "${jobTitle}", and location "${location}"`, () => {
      const csv = headers.join(',') + `\n${company},Alex Rivera,${jobTitle},${location},,,alex@example.com,\n`
      const batch = readContactCsv(csv, headers, settings)
      const plan = planImport(batch, [], [])
      assert.equal(plan.contacts.length, 1)
      assert.equal(plan.contacts[0].metadata.jobTitle, jobTitle || undefined)
      if (!location) {
        assert.equal(plan.contacts[0].metadata.notes, undefined)
        assert.equal(batch.companies[0]?.notes, undefined)
      }
      assert.deepEqual(plan.conflicts, [])
    })
  }
}

test('bulk uploads still reject contacts without a full name', () => {
  const csv = headers.join(',') + '\n,,,,,,alex@example.com,\n'
  assert.throws(() => readContactCsv(csv, headers, settings), /full name/)
})

test('blank locations do not obscure a supplied company location', () => {
  const csv = headers.join(',') + '\nAcme,Alex Rivera,,,,,alex@example.com,\n' +
    'Acme,Sam Lee,,"Austin, Texas, United States",,,sam@example.com,\n'
  const batch = readContactCsv(csv, headers, settings)
  assert.equal(batch.companies[0].city, 'Austin')
  assert.equal(batch.companies[0].region, 'Texas')
  assert.equal(batch.companies[0].country, 'United States')
  assert.equal(batch.companies[0].notes, undefined)
})

for (const label of ['Tag', 'Niche']) {
  test(`imports ${label} into the contact tag`, () => {
    const csv = headers.join(',') + `,${label}\n,Alex Rivera,,,,,alex@example.com,, Real Estate \n`
    const batch = readContactCsv(csv, [...headers, 'Tag'], settings)
    const plan = planImport(batch, [], [])
    assert.equal(batch.contacts[0].tag, 'Real Estate')
    assert.equal(plan.contacts[0].tag, 'Real Estate')
  })
}

test('old CSVs without Tag remain valid with the new template', () => {
  const batch = readContactCsv(companylessCsv, [...headers, 'Tag'], settings)
  assert.equal(planImport(batch, [], []).contacts[0].tag, null)
})

test('blank and missing contact tags are optional; oversized tags are rejected', () => {
  assert.equal(contactFormSchema.shape.tag.parse('   '), undefined)
  assert.equal(contactFormSchema.shape.tag.parse(undefined), undefined)
  assert.equal(contactFormSchema.shape.tag.safeParse('a'.repeat(101)).success, false)
})

test('prepared contacts support an optional tag column', () => {
  const csv = contacts.trimEnd() + ',tag\n2,,Alex Rivera,,alex@example.com,,,unknown,Real Estate\n'
  const batch = readPreparedBatch(companies, csv, settings)
  assert.equal(planImport(batch, [], []).contacts[0].tag, 'Real Estate')
})

test('Tag and Niche cannot both be supplied for the same column', () => {
  const csv = headers.join(',') + ',Tag,Niche\n,Alex Rivera,,,,,alex@example.com,,One,Two\n'
  assert.throws(() => readContactCsv(csv, [...headers, 'Tag'], settings), /unexpected column names/)
})

for (const tag of [null, 'Staff tag', 'Real Estate']) {
  test(`repeat imports fill a missing tag and preserve existing tag "${tag}"`, () => {
    const batch = { companies: [], contacts: [{ companyKey: '', sourceRow: '2', name: 'Alex Rivera', email: 'alex@example.com', affiliation: 'unknown', tag: 'Real Estate' }] }
    const existing = { id: 'existing-contact', company_id: null, name: 'Alex Rivera', email: 'alex@example.com', tag, metadata: { notes: 'Staff note' } }
    const plan = planImport(batch, [], [existing])
    assert.equal(plan.contacts.length, 0)
    assert.equal(plan.contactsReused, 1)
    assert.deepEqual(plan.contactTagUpdates, tag ? [] : [{ id: 'existing-contact', tag: 'Real Estate' }])
    assert.deepEqual(existing.metadata, { notes: 'Staff note' })
  })
}
