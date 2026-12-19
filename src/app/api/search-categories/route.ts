import { NextRequest, NextResponse } from 'next/server';
import { CATEGORIES, searchCategories } from '@/lib/categories';

import { readServiceCatalogue } from "@/lib/service-catalogue/server";
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const query = searchParams.get('q') || '';
  const language = searchParams.get('lang') || undefined;

  if (!query.trim()) {
    return NextResponse.json({ results: [] });
  }

  try {
    // Use the search function with geolocation-based language detection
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
