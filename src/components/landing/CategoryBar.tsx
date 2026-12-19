"use client";

import { useServiceCatalogue } from "@/hooks/useServiceCatalogue";
import Link from "next/link";
import { Ellipsis } from "lucide-react";
import { CategoryIcon } from "@/components/shared/CategoryIcon";
import { CATEGORIES as GLOBAL_CATEGORIES, getUserLanguageAndCountry } from "@/lib/categories";
import { MAIN_SERVICE_CATEGORY_CONTENT } from "@/lib/mobile-content/service-categories";
import { useEffect, useMemo, useState } from "react";

export function CategoryBar() {
    const catalogue = useServiceCatalogue();
    // Keep the last shortcut for Others. New catalogue entries belong in discovery.
    const shortcuts = useMemo(() => MAIN_SERVICE_CATEGORY_CONTENT.flatMap(item => {
        if (item.key === "tutoring") return [];
        const shifts = item.key === "work_shifts";
        const category = shifts ? undefined : catalogue.categories.find(c => c.slug === item.webSlug);
        if (!shifts && !category) return [];
        return [{
            contentKey: item.key,
            slug: item.webSlug,
            defaultName: category?.name ?? item.defaultName,
            defaultIcon: category?.icon ?? item.defaultIcon,
            color: category?.color ?? "#60A5FA",
        }];
    }), [catalogue.categories]);

    const [language, setLanguage] = useState("en");
    const [isClient, setIsClient] = useState(false);
    const [content, setContent] = useState<Record<string, string>>({});

    useEffect(() => {
        setIsClient(true);
        const { language } = getUserLanguageAndCountry();
        setLanguage(language);
        const controller = new AbortController();
        fetch("/api/mobile/content", { signal: controller.signal })
            .then((response) => response.ok ? response.json() : null)
            .then((payload) => setContent(payload?.content || {}))
            .catch(() => undefined);

        // Listen for language changes
        const handleLangChange = (e: any) => {
            if (e.detail?.language) {
                setLanguage(e.detail.language);
            } else {
                const { language } = getUserLanguageAndCountry();
                setLanguage(language);
            }
        };
        window.addEventListener('storage', handleLangChange);
        window.addEventListener('languageChanged', handleLangChange);
        return () => {
            controller.abort();
            window.removeEventListener('storage', handleLangChange);
            window.removeEventListener('languageChanged', handleLangChange);
        };
    }, []);

    const getLocalizedName = ({ slug, contentKey, defaultName }: (typeof shortcuts)[number]) => {
        const configured = content[`home.services.${contentKey}.name`]?.trim();
        const legacyName = MAIN_SERVICE_CATEGORY_CONTENT.find(item => item.key === contentKey)?.defaultName;
        if (configured && configured !== legacyName) return configured;
        if (contentKey === "work_shifts") return "Work Shifts";
        const globalCat = GLOBAL_CATEGORIES.find(c => c.slug === slug);
        if (globalCat) {
            return language === "en" ? defaultName : globalCat.translations[language] || defaultName;
        }
        return defaultName;
    };

    const visibleCategories = useMemo(() => shortcuts
        .map((category, index) => ({
            ...category,
            order: Number(content[`home.services.${category.contentKey}.order`]) || index + 1,
        }))
        .filter((category) => content[`home.services.${category.contentKey}.enabled`]?.trim().toLowerCase() !== "false")
        .sort((left, right) => left.order - right.order), [content, shortcuts]);

    return (
        <section aria-label="Quick actions" className="relative -mt-10 sm:-mt-14 z-20 px-4 sm:px-6 lg:px-8">
            <div className="max-w-5xl mx-auto">
                <div className="bg-white dark:bg-gray-900 rounded-2xl sm:rounded-3xl shadow-xl shadow-black/5 dark:shadow-black/20 border border-gray-100 dark:border-gray-800 p-4 sm:p-6 lg:p-8">
                    <div className="grid grid-cols-5 lg:grid-cols-10 gap-y-3 gap-x-1 sm:gap-3">
                        {visibleCategories.map((cat) => (
                            <Link
                                key={cat.contentKey}
                                href={cat.contentKey === "work_shifts" ? "/questionnaire?work_type=shifts" : `/questionnaire?category=${cat.slug}`}
                                className="group flex min-w-0 flex-col items-center gap-1.5 sm:gap-2 py-2 sm:py-3 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800"
                            >
                                <div
                                    className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl flex items-center justify-center"
                                    style={{
                                        backgroundColor: `${cat.color}15`,
                                        color: cat.color,
                                    }}
                                >
                                    <CategoryIcon
                                        slug={cat.slug}
                                        iconName={cat.contentKey === "work_shifts" ? content["home.services.work_shifts.icon"] || cat.defaultIcon : cat.defaultIcon}
                                        className="w-5 h-5 sm:w-6 sm:h-6"
                                    />
                                </div>
                                <span className="max-w-full [overflow-wrap:anywhere] text-[10px] max-[360px]:text-[9px] sm:text-xs font-medium text-gray-600 dark:text-gray-400 group-hover:text-gray-900 dark:group-hover:text-white text-center leading-tight transition-colors">
                                    {isClient ? getLocalizedName(cat) : cat.defaultName}
                                </span>
                            </Link>
                        ))}
                        <Link
                            href="/questionnaire?category=custom&subcategory=custom-job"
                            className="group flex min-w-0 flex-col items-center gap-1.5 sm:gap-2 py-2 sm:py-3 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800"
                        >
                            <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl flex items-center justify-center bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-400">
                                <Ellipsis aria-hidden="true" className="w-5 h-5 sm:w-6 sm:h-6" />
                            </div>
                            <span className="text-[10px] sm:text-xs font-medium text-gray-600 dark:text-gray-400 group-hover:text-gray-900 dark:group-hover:text-white text-center leading-tight transition-colors">
                                Others
                            </span>
                        </Link>
                    </div>
                </div>
            </div>
        </section>
    );
}
