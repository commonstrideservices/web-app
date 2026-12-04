-- Contacts may be saved before a company is known or assigned.
alter table app_private.contacts alter column company_id drop not null;
