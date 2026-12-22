create function peliss.project_fields(document jsonb, shape jsonb)
returns jsonb language plpgsql immutable strict set search_path = '' as $$
declare
   projected jsonb;
begin
   if document = 'null'::jsonb then
      return document;
   end if;
   case jsonb_typeof(shape)
      when 'object' then
         if jsonb_typeof(document) <> 'object' then return null; end if;
         select coalesce(jsonb_object_agg(field.key, field.value), '{}'::jsonb)
         into projected
         from (
            select entry.key, peliss.project_fields(document -> entry.key, entry.value) as value
            from jsonb_each(shape) as entry
         ) as field
         where field.value is not null;
      when 'array' then
         if jsonb_typeof(document) <> 'array' then return null; end if;
         select coalesce(jsonb_agg(element.value order by element.position), '[]'::jsonb)
         into projected
         from (
            select peliss.project_fields(item.value, shape -> 0) as value, item.position
            from jsonb_array_elements(document) with ordinality as item(value, position)
         ) as element
         where element.value is not null;
      else
         if jsonb_typeof(document) = shape #>> '{}' then return document; end if;
         return null;
   end case;
   return projected;
end;
$$;

comment on function peliss.project_fields(jsonb, jsonb) is
   'Projects a JSON value using the supplied object fields, array element shape and scalar types.';
revoke all on function peliss.project_fields(jsonb, jsonb) from public, anon;
grant execute on function peliss.project_fields(jsonb, jsonb) to authenticated;

create function peliss.interaction_payload(item text, payload jsonb)
returns jsonb language sql immutable strict set search_path = '' as $$
   select case
      when payload = 'null'::jsonb then payload
      when item like 'collection:%' then 'true'::jsonb
      when item like 'title:%' then peliss.project_fields(payload, '{
         "favorite":"boolean", "pending":"boolean", "liked":"boolean", "watching":"boolean",
         "updated":"number", "tmdbRating":"number",
         "viewing":{
            "date":"string", "undatedRewatches":"number", "rewatches":["string"],
            "categories":["string"], "review":"string", "saved":"number",
            "ratingLocalOnly":"boolean", "rating":"number", "ratings":["number"]
         },
         "progress":{
            "season":"number", "episode":"number", "completed":"boolean", "watches":"number",
            "rating":"number", "saved":"number", "ratingLocalOnly":"boolean",
            "history":[{"season":"number", "episode":"number", "completed":"boolean", "watches":"number", "date":"string"}]
         }
      }'::jsonb)
      when item like 'pick:%' and jsonb_typeof(payload) = 'string'
         and payload #>> '{}' ~ '^[0-9]+$' then payload
      when item in ('movieTier', 'seriesTier') and jsonb_typeof(payload) = 'array' then
         case when not exists (
            select 1 from jsonb_array_elements(payload) as id(value)
            where jsonb_typeof(id.value) <> 'string'
               or (id.value #>> '{}') !~ (case when item = 'seriesTier' then '^tv:[0-9]+$' else '^[0-9]+$' end)
         ) then payload end
   end;
$$;

comment on function peliss.interaction_payload(text, jsonb) is
   'Returns the allowed personal interaction fields or identifiers for a sync record, preserving deletions.';
revoke all on function peliss.interaction_payload(text, jsonb) from public, anon;
grant execute on function peliss.interaction_payload(text, jsonb) to authenticated;

lock table peliss.records in share row exclusive mode;

update peliss.records
set payload = peliss.interaction_payload(item, payload)
where payload is distinct from peliss.interaction_payload(item, payload);

alter table peliss.records
   add constraint records_interactions_only
   check (payload is not distinct from peliss.interaction_payload(item, payload));
