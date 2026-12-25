import { NextRequest, NextResponse } from 'next/server';
import { CATEGORIES, SUPPORTED_LANGUAGES, searchCategories } from '@/lib/categories';

import { readServiceCatalogue } from "@/lib/service-catalogue/server";
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const query = searchParams.get('q') || '';
  // Default to English; other languages are used only when passed explicitly by the UI
  const requestedLanguage = searchParams.get('lang')?.toLowerCase();
  const language = SUPPORTED_LANGUAGES.some(({ code }) => code === requestedLanguage)
    ? requestedLanguage!
    : 'en';

  if (!query.trim()) {
    return NextResponse.json({ results: [] });
  }

  try {
    // Default language is English; other languages are used only when requested via the lang param
    const catalogue = await readServiceCatalogue();
    const categories = catalogue.categories.map(category => {
      const legacy = CATEGORIES.find(c => c.slug === category.slug);
      return {...category, countries:["IE"], translations:{...legacy?.translations,en:category.name}, keywords:legacy?.keywords || {en:[]}, subcategories:(catalogue.subcategories[category.slug] || []).map(s => ({...s,translations:{en:s.name}}))};
    });
    const results = searchCategories(query, language, categories);
    
    return NextResponse.json({ 
      results: results.slice(0, 20).map((result) => ({
        type: "category" as const,
        slug: result.slug,
        name: result.name,
        color: result.color,
      }))
    });
  } catch (error) {
    console.error('Search error:', error);
    return NextResponse.json({ results: [] });
  }
}
