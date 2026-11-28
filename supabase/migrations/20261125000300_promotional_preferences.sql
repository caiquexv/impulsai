begin;

create function restaurant_internal.valid_promotional_preferences(preferences jsonb) returns boolean
language plpgsql immutable strict set search_path = '' as $$
declare
  modalities jsonb := preferences->'allowedBenefitTypes';
  details jsonb := preferences->'additionalDetails';
  other_description jsonb := preferences->'otherDescription';
  -- Mesmos caracteres em branco tratados por String.trim() no contrato Zod.
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
  if jsonb_typeof(preferences) <> 'object'
    or not (preferences ?& array['status', 'allowedBenefitTypes', 'additionalDetails', 'otherDescription'])
    or (preferences - array['status', 'allowedBenefitTypes', 'additionalDetails', 'otherDescription']) <> '{}'::jsonb
    or jsonb_typeof(modalities) <> 'array'
  then return false; end if;

  case preferences->>'status'
    when 'NONE', 'UNDEFINED' then
      return modalities = '[]'::jsonb and details = 'null'::jsonb and other_description = 'null'::jsonb;
    when 'DEFINED' then
      if jsonb_array_length(modalities) not between 1 and 7
        or not (modalities <@ '["DISCOUNT", "COURTESY", "TWO_FOR_ONE", "COMPANION", "RETENTION", "COMBO", "OTHER"]'::jsonb)
        or jsonb_array_length(modalities) <> (select count(distinct value) from jsonb_array_elements(modalities))
      then return false; end if;

      if details <> 'null'::jsonb and (
        jsonb_typeof(details) <> 'string' or length(preferences->>'additionalDetails') > 500
        or btrim(preferences->>'additionalDetails', whitespace) = ''
      ) then return false; end if;

      if modalities ? 'OTHER' then
        return jsonb_typeof(other_description) = 'string'
          and length(preferences->>'otherDescription') <= 500
          and btrim(preferences->>'otherDescription', whitespace) <> '';
      end if;
      return other_description = 'null'::jsonb;
    else return false;
  end case;
end;
$$;

-- SQL NULL preserva perfis anteriores sem inferir modalidades a partir de benefits.
alter table public.restaurants add column promotional_preferences jsonb,
  add constraint restaurants_promotional_preferences_check
  check (promotional_preferences is null or restaurant_internal.valid_promotional_preferences(promotional_preferences));

grant insert (promotional_preferences), update (promotional_preferences) on public.restaurants to authenticated;

commit;
