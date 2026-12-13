import * as WebBrowser from "expo-web-browser";
import { supabase } from "./supabase";

WebBrowser.maybeCompleteAuthSession();
const redirectTo = "anyjob://google-callback";
let sessionInFlight = false;
export const isGoogleSessionInFlight = () => sessionInFlight;
let lastExchange: {code:string; promise:Promise<void>} | null = null;
export function completeGoogleCode(code: string) {
  if (!code || code.length > 4096) return Promise.reject(new Error("Google sign-in returned an invalid code."));
  if (lastExchange?.code === code) return lastExchange.promise;
  const promise = (async()=>{const {error}=await supabase.auth.exchangeCodeForSession(code);if(error)throw new Error("Google sign-in could not be completed. Please try again.");})();
  lastExchange = {code,promise};
  return promise;
}
export async function signInWithGoogle() {
  const {data,error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo,skipBrowserRedirect:true,scopes:"email profile"}});
  if(error || !data.url)throw new Error("Google sign-in is currently unavailable. Please try again or use email sign-in.");
  sessionInFlight = true;
  try {
  const result=await WebBrowser.openAuthSessionAsync(data.url,redirectTo);
  if(result.type!=="success")return false;
  const url=new URL(result.url);
  if(url.protocol!=="anyjob:" || url.hostname!=="google-callback" || url.searchParams.has("error"))throw new Error("Google sign-in was not completed.");
  await completeGoogleCode(url.searchParams.get("code")||"");
  return true;
  } finally { sessionInFlight = false; }
}
