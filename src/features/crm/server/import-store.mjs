import 'server-only'

import { inArray, sql } from 'drizzle-orm'
import { companies, contacts } from '../../../lib/db/schema.ts'
import { nameKey, planImport } from './import-plan.mjs'

/** @param {string | null} [actorId] */
export async function importBatch(transaction, batch, apply, actorId = null) {
  await transaction.execute(sql`set local statement_timeout = '30s'`)
  if (apply) {
    await transaction.execute(sql`set local lock_timeout = '5s'`)
    await transaction.execute(sql`lock table ${companies}, ${contacts} in share row exclusive mode`)
  }

  const companyNames = new Set(batch.companies.map((company) => nameKey(company.name)))
  const existingCompanies = (await transaction.select({
    id: companies.id, name: companies.name, website: companies.website, country: companies.country, metadata: companies.metadata,
  }).from(companies)).filter((company) => companyNames.has(nameKey(company.name)))
  const existingContacts = existingCompanies.length ? await transaction.select({
    id: contacts.id, company_id: contacts.company_id, name: contacts.name, email: contacts.email, metadata: contacts.metadata,
  }).from(contacts).where(inArray(contacts.company_id, existingCompanies.map(({ id }) => id))) : []
  const plan = planImport(batch, existingCompanies, existingContacts)
  if (!apply || plan.conflicts.length) return plan

  for (let i = 0; i < plan.companies.length; i += 250) {
    await transaction.insert(companies).values(plan.companies.slice(i, i + 250).map((row) => ({ ...row, created_by: actorId, updated_by: actorId })))
  }
  if (plan.companyUpdates.length) {
    await transaction.execute(sql`
      update ${companies} as company
      set website = source.website, country = source.country, metadata = source.metadata,
        updated_at = clock_timestamp(), updated_by = ${actorId}
      from jsonb_to_recordset(${JSON.stringify(plan.companyUpdates)}::jsonb)
        as source(id uuid, website text, country text, metadata jsonb)
      where company.id = source.id
    `)
  }
  for (let i = 0; i < plan.contacts.length; i += 250) {
    await transaction.insert(contacts).values(plan.contacts.slice(i, i + 250).map((row) => ({ ...row, created_by: actorId, updated_by: actorId })))
  }
  return plan
}

