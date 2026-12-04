import { randomUUID } from 'node:crypto'

export function nameKey(value) {
  return value?.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase() ?? ''
}

function url(value) {
  return value && URL.canParse(value) ? new URL(value) : null
}

export function websiteDomain(value) {
  return url(value)?.hostname.replace(/^www\./i, '') ?? ''
}

function profileKey(value) {
  const profile = url(value)
  return profile ? profile.pathname.replace(/\/+$/u, '').toLowerCase() : ''
}

export function contactIdentity(contact) {
  return {
    name: nameKey(contact.name),
    email: contact.email?.trim().toLowerCase() ?? '',
    profile: profileKey(contact.linkedIn ?? contact.metadata?.socials?.linkedIn),
  }
}

function groupBy(records, key) {
  const groups = new Map()
  for (const record of records) {
    const group = key(record)
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(record)
  }
  return groups
}

function matchingCompany(incoming, existing) {
  if (existing.length < 2) return existing[0]
  const host = websiteDomain(incoming.website)
  const matches = host ? existing.filter((company) => websiteDomain(company.website) === host) : []
  return matches.length === 1 ? matches[0] : null
}

function companyValues(incoming, existing) {
  const metadata = { ...existing?.metadata }
  const sourceLocation = [incoming.city, incoming.region, incoming.country]
  const currentLocation = [metadata.city, metadata.region, existing?.country]
  const locationDiffers = sourceLocation.some((value, index) =>
    value && currentLocation[index] && nameKey(value) !== nameKey(currentLocation[index]))

  const notes = [metadata.notes].filter(Boolean)
  const includeNote = (note) => {
    if (note && !notes.some((entry) => entry.includes(note))) notes.push(note)
  }
  includeNote(incoming.notes)
  if (locationDiffers) {
    includeNote('Conflicting company location from CSV: ' + sourceLocation.filter(Boolean).join(', ') + '.')
  } else {
    if (!metadata.city && incoming.city) metadata.city = incoming.city
    if (!metadata.region && incoming.region) metadata.region = incoming.region
  }
  if (existing?.website && incoming.website && websiteDomain(existing.website) !== websiteDomain(incoming.website)) {
    includeNote('Alternate company website from CSV: ' + incoming.website)
  }
  if (notes.length) metadata.notes = notes.join('\n\n')

  return {
    website: existing?.website || incoming.website || null,
    country: existing?.country || (!locationDiffers && incoming.country) || null,
    metadata,
  }
}

function matchingContact(incoming, existing) {
  const { name, profile, email } = contactIdentity(incoming)
  const profiles = existing.filter((row) => profile && row.identity.profile === profile)
  const emails = existing.filter((row) => email && row.identity.email === email)
  if (profiles.length > 1 || emails.length > 1) return null
  const [byProfile] = profiles
  const [byEmail] = emails

  if (byProfile) return byEmail && byEmail.id !== byProfile.id ? null : byProfile
  if (byEmail) {
    const differentProfile = profile && byEmail.identity.profile && byEmail.identity.profile !== profile
    return byEmail.identity.name === name && !differentProfile ? byEmail : null
  }

  const names = existing.filter(({ identity }) => identity.name === name &&
    !(profile && identity.profile && identity.profile !== profile) &&
    !(email && identity.email && identity.email !== email))
  if (!names.length) return undefined
  // A contact without a profile or email can be matched by a unique company/name pair.
  if (!profile && !email && names.length === 1) return names[0]
  return null
}

export function planImport(batch, existingCompanies, existingContacts) {
  const plan = { companies: [], companyUpdates: [], contacts: [], contactTagUpdates: [], companiesReused: 0, contactsReused: 0, conflicts: [] }
  const companiesByName = groupBy(existingCompanies, (company) => nameKey(company.name))
  const contactsByCompany = groupBy(existingContacts.map((row) => ({ ...row, identity: contactIdentity(row) })), (row) => row.company_id)
  const selectedCompanies = new Map()
  const matchedContacts = new Set()

  for (const company of batch.companies) {
    const existing = matchingCompany(company, companiesByName.get(nameKey(company.name)) ?? [])
    if (existing === null) {
      plan.conflicts.push('companies.csv record ' + company.record + ' matches multiple existing companies.')
      continue
    }
    const values = companyValues(company, existing)
    const id = existing?.id ?? randomUUID()
    selectedCompanies.set(company.key, id)
    if (values.metadata.notes?.length > 5000) {
      plan.conflicts.push('companies.csv record ' + company.record + ' would exceed the CRM notes limit.')
    }
    if (existing) {
      plan.companiesReused++
      if (existing.website !== values.website || existing.country !== values.country ||
          existing.metadata.city !== values.metadata.city || existing.metadata.region !== values.metadata.region ||
          existing.metadata.notes !== values.metadata.notes) {
        plan.companyUpdates.push({ id, ...values })
      }
    } else {
      plan.companies.push({ id, name: company.name, relationship: company.relationship, ...values })
    }
  }

  for (const contact of batch.contacts) {
    const companyId = contact.companyKey ? selectedCompanies.get(contact.companyKey) : null
    if (companyId === undefined) continue
    const existing = matchingContact(contact, contactsByCompany.get(companyId) ?? [])
    if (existing === null || (existing && matchedContacts.has(existing.id))) {
      plan.conflicts.push('Contact from source row ' + contact.sourceRow + ' has an ambiguous existing match.')
      continue
    }
    if (existing) {
      matchedContacts.add(existing.id)
      plan.contactsReused++
      if (contact.tag && !existing.tag) plan.contactTagUpdates.push({ id: existing.id, tag: contact.tag })
    } else {
      const metadata = {}
      if (contact.jobTitle) metadata.jobTitle = contact.jobTitle
      if (contact.phone) metadata.phone = contact.phone
      if (contact.notes) metadata.notes = contact.notes
      if (contact.linkedIn) metadata.socials = { linkedIn: contact.linkedIn }
      plan.contacts.push({
        company_id: companyId, name: contact.name, email: contact.email ?? null,
        tag: contact.tag ?? null,
        affiliation: contact.affiliation, metadata,
      })
    }
  }
  return plan
}
