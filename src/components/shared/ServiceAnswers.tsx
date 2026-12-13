export type ServiceAnswer = { questionId: string; label: string; answer: string | boolean };
export function ServiceAnswers({mode,answers=[]}:{mode?:string;answers?:ServiceAnswer[]}) {
  return <div className="my-4 space-y-3"><p className="font-semibold">Work location: {mode === "online" ? "Online" : "At a location"}</p>{answers.map(answer=><div key={answer.questionId}><p className="font-medium">{answer.label}</p><p className="whitespace-pre-wrap">{typeof answer.answer === "boolean" ? answer.answer ? "Yes" : "No" : answer.answer}</p></div>)}</div>;
}
