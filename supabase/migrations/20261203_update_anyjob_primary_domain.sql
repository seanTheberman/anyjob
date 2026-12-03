update public.tenants
set primary_domain = 'www.anyjob.ie',
    app_url = 'https://www.anyjob.ie',
    updated_at = now()
where slug = 'default';
