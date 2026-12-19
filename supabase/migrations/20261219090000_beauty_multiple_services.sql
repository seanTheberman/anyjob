-- Preserve the legacy primary service for older clients and existing integrations.
alter table public.service_inquiries add column if not exists subcategory_slugs text[] not null default '{}';
alter table public.service_inquiries add constraint service_inquiries_service_selection_size check (cardinality(subcategory_slugs) <= 64);

insert into public.service_categories(id,slug,name,color,icon,display_order,supports_online)
values('22','beauty','Beauty','#D946EF','sparkles',22,false) on conflict do nothing;
insert into public.service_subcategories(id,slug,name,category_id,category_slug,display_order,supports_online)
select seed.id,seed.slug,seed.name,parent.id,parent.slug,seed.display_order,false
from (values
('beauty-haircut-styling','haircut-styling','Haircut & styling',1),
('beauty-hair-colouring','hair-colouring','Hair colouring',2),
('beauty-blow-dry','blow-dry','Blow-dry',3),
('beauty-makeup','makeup','Makeup',4),
('beauty-bridal-hair-makeup','bridal-hair-makeup','Bridal hair & makeup',5),
('beauty-manicure','manicure','Manicure',6),
('beauty-pedicure','pedicure','Pedicure',7),
('beauty-gel-acrylic-nails','gel-acrylic-nails','Gel & acrylic nails',8),
('beauty-brows-lashes','brows-lashes','Brows & lashes',9),
('beauty-waxing-threading','waxing-threading','Waxing & threading',10),
('beauty-facials-skincare','facials-skincare','Facials & skincare',11),
('beauty-mens-grooming','mens-grooming','Men’s grooming',12)
) as seed(id,slug,name,display_order)
join public.service_categories parent on parent.slug='beauty'
on conflict do nothing;

insert into public.service_questions(category_slug,subcategory_slug,question_key,label,field_type,required,display_order,is_active)
values
 ('beauty',null,'beauty_people','How many people need the service?','number',true,10,true),
 ('beauty',null,'beauty_details','Tell us about the look or services you need','textarea',false,20,true),
 ('beauty',null,'beauty_products','Should the professional bring products and tools?','toggle',false,30,true)
on conflict do nothing;
