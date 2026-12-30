export type ServiceQuestion = {
  excluded_subcategory_slugs?: string[];
  id: string; category_slug: string; subcategory_slug: string | null; question_key: string; label: string;
  field_type: "text" | "textarea" | "number" | "select" | "toggle";
  placeholder: string | null; options: string[] | null; required: boolean; display_order: number; is_active: boolean;
};
// Older catalogues used numeric inputs. Match moving floor fields only, never
// counts such as "Number of floors". Free text uses the private answer store.
function isMovingFloor(question: ServiceQuestion) {
  if (question.category_slug !== "demenagement") return false;
  return ["6085329f-8a94-40f8-814a-1d7dc5b66f6c", "8b045129-0816-41a8-bfc8-6d4f38399917"].includes(question.id)
    || /^(pickup|dropoff|drop_off|delivery)_floor$/.test(question.question_key)
    || /^(pickup|drop[- ]?off|delivery) floor$/i.test(question.label.trim());
}

export function normalizeFloorQuestion(question: ServiceQuestion): ServiceQuestion {
  return question.field_type === "number" && isMovingFloor(question) ? { ...question, field_type: "text", placeholder: "Ground floor or 2B" } : question;
}

export function validateAnswers(questions: ServiceQuestion[], input: unknown) {
  const answers = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const snapshot: { questionId: string; label: string; answer: string | boolean; private: boolean }[] = [];
  for (const original of questions) {
    const question = normalizeFloorQuestion(original);
    const raw = answers[question.id];
    if (raw === undefined || raw === null || raw === "") { if (question.required) return { error: `Please answer: ${question.label}`, snapshot: [] }; continue; }
    if (question.field_type === "toggle") {
      if (typeof raw !== "boolean") return { error: `Choose yes or no: ${question.label}`, snapshot: [] };
      snapshot.push({ questionId: question.id, label: question.label, answer: raw, private: false }); continue;
    }
    const answer = typeof raw === "string" ? raw.trim()
      : typeof raw === "number" && Number.isFinite(raw) && question.field_type === "text" && isMovingFloor(question) ? String(raw) : "";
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
  return questions.filter(question => services.some(service => questionAppliesToService(question, service))).map(normalizeFloorQuestion);
}
