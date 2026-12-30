create unique index if not exists intelligence_entities_lei_uq
on private.intelligence_entities(entity_type, (identifiers->>'lei'))
where identifiers ? 'lei';
