-- Preserve question IDs and all existing answer snapshots.
update public.service_questions
set field_type = 'text', placeholder = coalesce(nullif(placeholder,''), 'Ground floor or 2B')
where category_slug = 'demenagement' and field_type = 'number'
  and (id in ('6085329f-8a94-40f8-814a-1d7dc5b66f6c', '8b045129-0816-41a8-bfc8-6d4f38399917')
    or question_key in ('pickup_floor','dropoff_floor','drop_off_floor','delivery_floor')
    or lower(trim(label)) in ('pickup floor','delivery floor','drop-off floor','dropoff floor','drop off floor'));
