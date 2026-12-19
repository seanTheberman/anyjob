alter table public.service_subcategories add column icon text
  check (icon is null or icon ~ '^[a-z][a-z0-9-]{0,63}$');

-- Replace only the original placeholder icons on seeded categories.
update public.service_categories as c set icon = seed.icon
from (values
  ('featured', 'star'), ('furniture-assembly', 'sofa'), ('mounting', 'drill'),
  ('shopping-delivery', 'shopping-bag'), ('ikea-services', 'armchair'),
  ('holidays', 'gift'), ('personal-assistant', 'users'), ('baby-prep', 'heart'),
  ('online-tasks', 'laptop'), ('office', 'briefcase'), ('contactless', 'package')
) as seed(slug, icon)
where c.slug = seed.slug and c.icon = 'sparkles';
