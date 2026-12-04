alter table app_private.contacts
  add column tag text
  check (tag is null or (tag = btrim(tag) and length(tag) between 1 and 100));
