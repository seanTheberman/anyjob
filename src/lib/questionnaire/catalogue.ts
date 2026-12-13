import catalogue from "./service-catalogue.json";
export type Category = {id:string;slug:string;name:string;color:string;icon?:string};
export type Subcategory = {id:string;slug:string;name:string;category_id:string};
export const CATEGORIES: Category[] = catalogue.categories;
export const SUBCATEGORIES: Record<string, Subcategory[]> = catalogue.subcategories;
export const SERVICE_LINKS: Record<string, {category:string;subcategory:string}> = catalogue.serviceLinks;
export const CATEGORY_ALIASES: Record<string,string> = catalogue.categoryAliases;
