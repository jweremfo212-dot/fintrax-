-- Stable SEC registrant identity for cross-source company entity matching.
create unique index if not exists intelligence_entities_cik_uq
on private.intelligence_entities(entity_type, (identifiers->>'cik'))
where identifiers ? 'cik';
