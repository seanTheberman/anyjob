-- Sitewide default language is English. The buyers table inherited a French default
-- from the original template and no UI ever set this column explicitly.
ALTER TABLE public.buyers ALTER COLUMN preferred_language SET DEFAULT 'en';

UPDATE public.buyers
SET preferred_language = 'en'
WHERE preferred_language IS NULL OR preferred_language = 'fr';
