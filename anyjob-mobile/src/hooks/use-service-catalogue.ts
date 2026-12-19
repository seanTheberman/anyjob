import { useEffect } from "react";
import { AppState } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { bundledCatalogue, type ServiceCatalogue } from "@/lib/service-catalogue-model";
export function useServiceCatalogue() {
  const query = useQuery({queryKey:["service-catalogue"],queryFn:() => api<ServiceCatalogue>("/api/service-catalogue"),staleTime:15000,refetchInterval:60000});
  const {refetch} = query;
  useEffect(() => {const subscription = AppState.addEventListener("change", state => {if(state === "active") void refetch();});return () => subscription.remove();}, [refetch]);
  const data = query.data || bundledCatalogue;
  return {...data,CATEGORIES:data.categories,SUBCATEGORIES:data.subcategories};
}
