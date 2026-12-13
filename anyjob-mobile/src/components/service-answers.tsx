import { Text, View } from "react-native";
export type ServiceAnswer = {questionId:string;label:string;answer:string|boolean};
export function ServiceAnswers({mode,answers=[]}:{mode?:string;answers?:ServiceAnswer[]}) {
 return <View style={{gap:10,marginVertical:16}}><Text style={{fontWeight:"700"}}>Work location: {mode === "online" ? "Online" : "At a location"}</Text>{answers.map(a=><View key={a.questionId}><Text style={{fontWeight:"600"}}>{a.label}</Text><Text>{typeof a.answer === "boolean" ? a.answer ? "Yes" : "No" : a.answer}</Text></View>)}</View>;
}
