drop index if exists private.intelligence_entities_type_name_uq;
create index if not exists intelligence_entities_type_name_idx
on private.intelligence_entities(entity_type, lower(canonical_name));
