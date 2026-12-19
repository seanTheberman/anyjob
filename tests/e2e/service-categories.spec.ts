import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { bundledCatalogue, activeCatalogue } from '../../src/lib/service-catalogue/model';

function loadEnv() {
  for (const line of fs.readFileSync('.env.local','utf8').split(/\r?\n/)) {
    const match=line.match(/^([A-Z0-9_]+)=(.*)$/);
    if(match && !process.env[match[1]]) process.env[match[1]]=match[2].replace(/^["']|["']$/g,'');
  }
}

test('admin adds a category and subcategory; customer booking sees both', async ({page}) => {
  test.setTimeout(120000);
  loadEnv();
  const catalogue=structuredClone(bundledCatalogue);
  let savedCategory:any, savedService:any;
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.stack || e.message));
  await page.route('**/api/service-catalogue',r=>r.fulfill({json:activeCatalogue(catalogue)}));
  await page.route('**/api/admin/service-categories',async r=>{
    if(r.request().method()==='GET') return r.fulfill({json:catalogue});
    const body=r.request().postDataJSON();
    const item={...body,id:body.id || `qa-${body.slug}`,updated_at:new Date().toISOString()};
    if(body.kind==='category') {savedCategory=item;catalogue.categories.push(item);catalogue.subcategories[item.slug]=[];}
    else {savedService=item;catalogue.subcategories[item.category_slug].push(item);}
    return r.fulfill({json:{item,message:body.kind==='category'?'Category saved.':'Subcategory saved.'}});
  });
  await page.goto('/admin-login');
  await page.getByLabel('Admin email').fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel('Password',{exact:true}).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole('button',{name:'Enter admin console'}).click();
  await expect(page).toHaveURL(/\/admin$/, {timeout:45000});
  await page.goto('/admin/service-categories');
  await page.getByRole('button',{name:'Add category',exact:true}).click();
  await page.getByLabel('Category name',{exact:true}).fill('Photography');
  await page.getByRole('button',{name:'Camera',exact:true}).click();
  await expect(page.getByLabel('URL reference')).toHaveValue('photography');
  await page.getByRole('button',{name:'Save category',exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Category saved.');
  expect(savedCategory.icon).toBe('camera');
  expect(savedCategory.supports_online).toBe(false);
  await expect(page.getByRole('button',{name:/Photography 0 subcategories/})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Add subcategory',exact:true}).click();
  await page.getByLabel('Subcategory name',{exact:true}).fill('Wedding photography');
  await page.getByRole('button',{name:'Heart',exact:true}).click();
  await page.getByRole('button',{name:'Save subcategory',exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Subcategory saved.');
  expect(savedService.icon).toBe('heart');
  expect(savedService.category_slug).toBe('photography');
  await page.getByRole('button',{name:'Edit Wedding photography',exact:true}).click();
  await expect(page.getByRole('button',{name:'Heart',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByLabel('Subcategory name',{exact:true})).toHaveValue('Wedding photography');
  await expect(page.getByText('Photography',{exact:true}).last()).toBeVisible();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:`output/service-categories/${test.info().project.name}-admin.png`,fullPage:true});
  await page.route('**/api/questions?**',r=>r.fulfill({json:{questions:[]}}));
  await page.goto('/questionnaire?category=photography');
  await expect(page.getByRole('checkbox',{name:/Wedding photography/})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:/Wedding photography/}).locator('svg.lucide-heart')).toBeVisible();
  await page.getByRole('checkbox',{name:/Wedding photography/}).click();
  await page.getByRole('button',{name:/Continue/}).click();
  await expect(page.getByRole('heading',{name:'A few more details',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Online',exact:true})).toHaveCount(0);
  await page.screenshot({path:`output/service-categories/${test.info().project.name}-booking.png`,fullPage:true});
  expect(errors).toEqual([]);
});
