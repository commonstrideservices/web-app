import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/features/admin/directory') {
      return next(new URL('../src/features/admin/directory.ts', import.meta.url).href, context)
    }
    if (context.parentURL?.includes('/src/features/crm/') && ['../directory', './model', './company-fields'].includes(specifier)) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  },
})
const { contactQuerySchema } = await import('../src/features/crm/directory.ts').finally(() => hooks.deregister())
const { directoryUrl } = await import('../src/features/admin/directory.ts')

test('No Company selection survives URL parsing and pagination', () => {
  const query = contactQuerySchema.parse({ company: 'none', q: 'estate' })
  assert.equal(query.company, 'none')
  const url = new URL(directoryUrl('/admin/contacts', query, { page: 2 }), 'https://directory.local')
  const restored = contactQuerySchema.parse(Object.fromEntries(url.searchParams))
  assert.equal(restored.company, 'none')
  assert.equal(restored.q, 'estate')
  assert.equal(restored.page, 2)
})

test('existing company IDs still work and clearing restores all companies', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  assert.equal(contactQuerySchema.parse({ company: id }).company, id)
  assert.equal(contactQuerySchema.parse({ company: '' }).company, undefined)
  assert.equal(contactQuerySchema.parse({ company: 'invalid' }).company, undefined)
})
