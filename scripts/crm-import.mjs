import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { connectDatabase } from '../src/lib/db/connection.mjs'
import { ImportInputError, readPreparedBatch } from '../src/features/crm/server/import-csv.mjs'
import { importBatch } from '../src/features/crm/server/import-store.mjs'

const usage = 'npm run crm:import -- --directory PATH [--validate-only | --apply]'

export async function loadBatch(directory) {
  // Node's TypeScript support needs the explicit extension for the app model's local import.
  const model = new URL('../src/features/crm/model.ts', import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const withExtension = context.parentURL === model.href && specifier === './company-fields'
        ? './company-fields.ts' : specifier
      return next(withExtension, context)
    },
  })
  const { companyFormSchema, contactFormSchema } = await import(model.href).finally(() => hooks.deregister())
  const [companyCsv, contactCsv] = await Promise.all(['companies.csv', 'contacts.csv'].map(async (file) => {
    try {
      return await readFile(join(directory, file), 'utf8')
    } catch {
      throw new ImportInputError('Could not read ' + file + ' from the import directory.')
    }
  }))
  return readPreparedBatch(companyCsv, contactCsv, { companyFormSchema, contactFormSchema })
}

export { importBatch }

async function main() {
  let options
  try {
    options = parseArgs({ options: {
      directory: { type: 'string' }, apply: { type: 'boolean' },
      'validate-only': { type: 'boolean' }, help: { type: 'boolean' },
    } }).values
  } catch {
    throw new ImportInputError(usage)
  }
  if (options.help) {
    console.log(usage + '\nThe default is a read-only dry run against DATABASE_URL.')
    return
  }
  if (!options.directory || (options.apply && options['validate-only'])) throw new ImportInputError(usage)
  const batch = await loadBatch(options.directory)
  if (options['validate-only']) {
    console.log(JSON.stringify({ mode: 'validation', companies: batch.companies.length, contacts: batch.contacts.length }, null, 2))
    return
  }

  const connection = process.env.DATABASE_URL ?? ''
  const url = URL.canParse(connection) ? new URL(connection) : null
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new ImportInputError('Set DATABASE_URL to the intended Postgres database.')
  }
  const database = connectDatabase(url)
  try {
    const plan = await database.transaction(
      (transaction) => importBatch(transaction, batch, options.apply),
      options.apply ? undefined : { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
    console.log(JSON.stringify({
      mode: options.apply ? (plan.conflicts.length ? 'blocked' : 'applied') : 'dry run',
      companiesToInsert: plan.companies.length, companiesReused: plan.companiesReused,
      companiesToUpdate: plan.companyUpdates.length, contactsToInsert: plan.contacts.length,
      contactsReused: plan.contactsReused, conflicts: plan.conflicts,
      contactTagsToUpdate: plan.contactTagUpdates.length,
    }, null, 2))
    if (plan.conflicts.length) process.exitCode = 1
  } finally {
    await database.$client.end({ timeout: 1 })
  }
}

if (import.meta.main) main().catch((error) => {
  if (error instanceof ImportInputError) {
    console.error(error.message)
  } else {
    const code = error.cause?.code ?? error.code
    console.error('Import failed' + (code ? ' (' + code + ')' : '') + '. Check the database connection and the CRM migrations.')
  }
  process.exitCode = 1
})
