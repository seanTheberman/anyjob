export type ServiceQuestion = {
  excluded_subcategory_slugs?: string[];
  id: string; category_slug: string; subcategory_slug: string | null; question_key: string; label: string;
  field_type: "text" | "textarea" | "number" | "select" | "toggle";
  placeholder: string | null; options: string[] | null; required: boolean; display_order: number; is_active: boolean;
};
export function validateAnswers(questions: ServiceQuestion[], input: unknown) {
  const answers = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const snapshot: { questionId: string; label: string; answer: string | boolean; private: boolean }[] = [];
  for (const question of questions) {
    const raw = answers[question.id];
    if (raw === undefined || raw === null || raw === "") { if (question.required) return { error: `Please answer: ${question.label}`, snapshot: [] }; continue; }
    if (question.field_type === "toggle") {
      if (typeof raw !== "boolean") return { error: `Choose yes or no: ${question.label}`, snapshot: [] };
      snapshot.push({ questionId: question.id, label: question.label, answer: raw, private: false }); continue;
    }
    const answer = typeof raw === "string" ? raw.trim() : "";
    if (!answer || answer.length > 2000 || (question.field_type === "number" && (!Number.isFinite(Number(answer)) || Number(answer) < 0)) || (question.field_type === "select" && !question.options?.includes(answer))) return { error: `Check your answer: ${question.label}`, snapshot: [] };
    snapshot.push({ questionId: question.id, label: question.label, answer, private: ["text", "textarea"].includes(question.field_type) });
  }
  return { error: null, snapshot };
}

/** Physical services never ask customers to choose a remote option. */
export function supportsOnlineWork(category: string, service: string) {
  return category === "online-tasks" || ["virtual-assistant", "data-entry", "computer-help", "office-administration", "interior-design"].includes(service) || category === "cours-particuliers" || category === "custom" ||
    (category === "informatique" && ["depannage-pc", "cours-informatique", "other-informatique"].includes(service)) ||
    (category === "enfants" && service === "aide-devoirs");
}

export function questionAppliesToService(question: ServiceQuestion, service: string) {
  return (!question.subcategory_slug || question.subcategory_slug === service) && !question.excluded_subcategory_slugs?.includes(service);
}

export function questionsForServices(questions: ServiceQuestion[], services: string[]) {
  return questions.filter(question => services.some(service => questionAppliesToService(question, service)));
}
