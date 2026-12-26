create or replace function peliss.interaction_payload(item text, payload jsonb)
returns jsonb language sql immutable strict set search_path = '' as $$
   select case
      when payload = 'null'::jsonb then payload
      when item like 'collection:%' then 'true'::jsonb
      when item like 'title:%' then peliss.project_fields(payload, '{
         "favorite":"boolean", "pending":"boolean", "liked":"boolean", "watching":"boolean",
         "updated":"number", "tmdbRating":"number",
         "viewing":{
            "date":"string", "firstViewing":"boolean",
            "undatedRewatches":"number", "rewatches":["string"],
            "categories":["string"], "review":"string", "saved":"number",
            "ratingLocalOnly":"boolean", "rating":"number", "ratings":["number"]
         },
         "progress":{
            "season":"number", "episode":"number", "completed":"boolean", "watches":"number",
            "firstViewing":"boolean", "rating":"number", "saved":"number", "ratingLocalOnly":"boolean",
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
