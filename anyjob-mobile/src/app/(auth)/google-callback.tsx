import { useEffect, useState } from "react";
import { useLocalSearchParams, useRouter, Link } from "expo-router";
import { Text } from "react-native";
import { Screen } from "@/components/ui";
import { completeGoogleCode, isGoogleSessionInFlight } from "@/lib/google-auth";
export default function GoogleCallback() {
  const {code,error}=useLocalSearchParams<{code?:string;error?:string}>();const router=useRouter();const [message,setMessage]=useState("Completing Google sign-in…");
  useEffect(()=>{if(isGoogleSessionInFlight())return;if(error||!code){setMessage('Google sign-in was not completed. Please try again.');return;}void completeGoogleCode(code).then(()=>router.replace('/(app)')).catch(e=>setMessage(e.message));},[code,error,router]);
  return <Screen><Text>{message}</Text><Link href="/(auth)/sign-in">Back to sign in</Link></Screen>;
}
