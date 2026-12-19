import {expect,test} from '@playwright/test';
import {bundledCatalogue} from '../../src/lib/service-catalogue/model';

test('footer Other and Beauty links; multiple services and questions survive Back',async({page})=>{
 test.setTimeout(90000);
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/api/service-catalogue',route=>route.fulfill({json:bundledCatalogue}));
 let questionServices:string[]=[];
 await page.route('**/api/questions?**',route=>{
  questionServices=new URL(route.request().url()).searchParams.getAll('subcategory_slug');
  return route.fulfill({json:{questions:[{id:'people',category_slug:'beauty',subcategory_slug:null,label:'How many people?',field_type:'number',required:true},{id:'makeup',category_slug:'beauty',subcategory_slug:'makeup',label:'Preferred look',field_type:'text',required:false}]}});
 });
 await page.goto('/');
 const footer=page.getByRole('contentinfo');
 await expect(footer.getByRole('link',{name:'Other',exact:true})).toHaveAttribute('href','/questionnaire?category=custom');
 await expect(footer.getByRole('link',{name:'Beauty',exact:true})).toHaveAttribute('href','/search?cat=beauty');
 await footer.getByRole('link',{name:'Other',exact:true}).click();
 await expect(page).toHaveURL(/category=custom/);
 await page.goto('/questionnaire?category=beauty');
 const makeup=page.getByRole('checkbox',{name:'Makeup',exact:true}), nails=page.getByRole('checkbox',{name:'Manicure',exact:true});
 const next=page.getByRole('button',{name:/Continue/});
 await expect(next).toBeDisabled();await makeup.click();await nails.click();
 await expect(makeup).toBeChecked();await expect(nails).toBeChecked();
 await makeup.click();await expect(makeup).not.toBeChecked();await expect(nails).toBeChecked();
 await nails.click();await expect(next).toBeDisabled();await makeup.click();await nails.click();
 await page.screenshot({path:`output/multiple-services/${test.info().project.name}-selection.png`,fullPage:true});
 await next.click();await expect(page.getByText('How many people?',{exact:false})).toBeVisible();
 expect(questionServices).toEqual(['makeup','manicure']);
 await expect(page.getByRole('button',{name:'Online',exact:true})).toHaveCount(0);
 await expect(page.getByText('Makeup — Preferred look',{exact:false})).toBeVisible();
 await expect(next).toBeDisabled();await page.getByRole('spinbutton').fill('2');await expect(next).toBeEnabled();
 await page.getByRole('button',{name:'Back',exact:true}).click();await expect(makeup).toBeChecked();await expect(nails).toBeChecked();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();expect(errors).toEqual([]);
});
