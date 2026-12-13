-- Translate the remaining original seed label without overwriting administrator edits.
update public.service_questions
set label = 'Do you need garden waste removed?', updated_at = now()
where id = 'ef67c5eb-0473-4055-9afe-9f35308949c5'
  and label = 'Évacuation des déchets verts ?';
