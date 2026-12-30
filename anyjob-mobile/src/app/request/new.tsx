import { serviceIcons } from "@/lib/service-icons";
import { AddressDetailsFields, useAddressDetails } from '@/components/address-details-fields';
import { allowsOnline } from "@/lib/service-catalogue-model";
import { selectedServiceSlugs, serviceSelection, toggleServiceSelection } from "@/lib/service-selection";
import { useServiceCatalogue } from "@/hooks/use-service-catalogue";
import { ServiceFollowUp } from "@/components/service-follow-up";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import AsyncStorage from "@react-native-async-storage/async-storage";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  BadgeCheck,
  Baby,
  Camera,
  CalendarDays,
  Check,
  Clock3,
  GraduationCap,
  Hammer,
  HouseHeart,
  ImagePlus,
  Leaf,
  LocateFixed,
  MapPin,
  MonitorCog,
  PawPrint,
  ShieldCheck,
  Snowflake,
  Sparkles,
  SprayCan,
  Trash2,
  Truck,
  X,
} from "lucide-react-native";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Button, Card, Field, Header, Screen } from "@/components/ui";
import { api, jsonBody } from "@/lib/api";
import { useAppContent } from "@/lib/content";
import {
  BUDGET_OPTIONS,
  DURATION_OPTIONS,
  normalizeCategory,
  PEOPLE_OPTIONS,
  SERVICE_TYPES,
  URGENCY_OPTIONS,
} from "@/lib/questionnaire";
import { uploadWorkImage } from "@/lib/uploads";
import { useAuth } from "@/providers/auth-provider";
import { useAppTheme } from "@/providers/theme-provider";
import { useMarketLocation } from "@/providers/market-location-provider";

const TOTAL_STEPS = 10;
const PENDING_REQUEST_KEY = "anyjob-pending-request-draft";
const REQUEST_DRAFT_VERSION = 3;
const REQUEST_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STEP_COPY = [
  ["What service are you looking for?", "Choose a category to continue."],
  [
    "Specify your need",
    "Select all the services you need.",
  ],
  ["Online or at a location", "Choose how the work is delivered and answer the service questions."],
  ["Service and urgency", "Tell us how often and how soon you need help."],
  [
    "Describe the job",
    "Give providers enough detail to prepare a useful quote.",
  ],
  ["Choose a schedule", "Set your preferred date and time."],
  ["Add the location", "Your exact address stays private until booking."],
  ["Define the scope", "Set the expected effort, budget, and supplies."],
  ["Add work photos", "Photos are optional, but they help providers quote."],
  ["Review and submit", "Check the details before posting your job."],
] as const;

type Form = {
  fulfillment_mode: string;
  service_answers: Record<string,string|boolean>;
  questionnaire_version: number;
  request_visibility: "public" | "private";
  category_slug: string;
  subcategory_slug: string;
  subcategory_slugs?: string[];
  custom_tags: string[];
  tag_input: string;
  service_type: string;
  job_title: string;
  job_description: string;
  job_urgency: string;
  preferred_date: string;
  preferred_time_start: string;
  preferred_time_end: string;
  flexible_timing: boolean;
  address: string;
  city: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  coarse_latitude: number | null;
  coarse_longitude: number | null;
  location_accuracy_meters: number | null;
  coarse_location_label: string;
  location_token: string;
  estimated_duration_hours: number;
  number_of_people_needed: number;
  budget_range: string;
  materials_provided: boolean;
  equipment_needed: string;
  work_images: ImagePicker.ImagePickerAsset[];
};

type RequestRouteParams = {
  category?: string;
  subcategory?: string;
  custom_query?: string;
  providerId?: string;
  providerName?: string;
  serviceId?: string;
  packageTier?: string;
  resumeDraft?: string;
  copyFrom?: string;
  requestKey?: string;
};

type StoredRequestDraft = Partial<Form> & {
  version?: number;
  savedAt?: number;
  step?: number;
  contextKey?: string;
  params?: Record<string, string>;
};

type ChoiceProps = {
  title: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  icon?: React.ReactNode;
  compact?: boolean;
};

function meaningfulLength(value: string) {
  return value.replace(/[^a-zA-Z0-9]/g, "").length;
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const selected = new Date(`${value}T00:00:00`);
  if (Number.isNaN(selected.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const latest = new Date(today);
  latest.setDate(latest.getDate() + 90);
  return selected >= today && selected <= latest;
}

function formatPickerValue(date: Date, mode: "date" | "time") {
  if (mode === "time") {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function pickerDate(value: string, mode: "date" | "time") {
  const now = new Date();
  if (mode === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (mode === "time" && /^\d{2}:\d{2}$/.test(value)) {
    const [hours, minutes] = value.split(":").map(Number);
    now.setHours(hours, minutes, 0, 0);
  }
  return now;
}

function categoryIcon(slug: string, color: string, icon?: string | null) {
  const Icon = icon && serviceIcons[icon];
  if (Icon) return <Icon color={color} size={24} strokeWidth={2.2} />;
  const props = { color, size: 24, strokeWidth: 2.2 };
  switch (slug) {
    case "menage":
      return <SprayCan {...props} />;
    case "bricolage":
      return <Hammer {...props} />;
    case "jardinage":
      return <Leaf {...props} />;
    case "demenagement":
      return <Truck {...props} />;
    case "enfants":
      return <Baby {...props} />;
    case "animaux":
      return <PawPrint {...props} />;
    case "informatique":
      return <MonitorCog {...props} />;
    case "aide-domicile":
      return <HouseHeart {...props} />;
    case "cours-particuliers":
      return <GraduationCap {...props} />;
    case "hiver":
      return <Snowflake {...props} />;
    default:
      return <Sparkles {...props} />;
  }
}

function makeSessionId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function createInitialForm({
  category,
  subcategory,
  customQuery,
  requestVisibility = "public",
}: {
  category: string;
  subcategory: string;
  customQuery?: string;
  requestVisibility?: "public" | "private";
}): Form {
  const query = customQuery?.trim() || "";
  return {
    request_visibility: requestVisibility,
    category_slug: category,
    ...serviceSelection(subcategory ? [subcategory] : []),
    custom_tags: query ? [query] : [],
    tag_input: "",
    service_type: "",
    job_title: query,
    job_description: "",
    job_urgency: "",
    preferred_date: "",
    preferred_time_start: "",
    preferred_time_end: "",
    flexible_timing: false,
    address: "",
    fulfillment_mode: "", service_answers: {}, questionnaire_version: 1,
    city: "",
    postal_code: "",
    latitude: null,
    longitude: null,
    coarse_latitude: null,
    coarse_longitude: null,
    location_accuracy_meters: null,
    coarse_location_label: "",
    location_token: "",
    estimated_duration_hours: 0,
    number_of_people_needed: 1,
    budget_range: "",
    materials_provided: false,
    equipment_needed: "",
    work_images: [],
  };
}

function requestContextKey(
  params: RequestRouteParams,
  category: string,
) {
  return JSON.stringify({
    category,
    subcategory: params.subcategory || "",
    customQuery: params.custom_query?.trim() || "",
    providerId: params.providerId || "",
    serviceId: params.serviceId || "",
    packageTier: params.packageTier || "",
  });
}

function draftMatchesRoute(
  draft: StoredRequestDraft,
  params: RequestRouteParams,
  routeCategory: string,
) {
  const draftParams = draft.params || {};
  const draftCategory = normalizeCategory(
    draftParams.category || draft.category_slug || "",
  );
  if (!routeCategory || draftCategory !== routeCategory) return false;
  return (
    requestContextKey(draftParams, draftCategory) ===
    requestContextKey(params, routeCategory)
  );
}

function buildReturnTo(params: {
  category?: string;
  subcategory?: string;
  custom_query?: string;
  providerId?: string;
  providerName?: string;
  serviceId?: string;
  packageTier?: string;
  resumeDraft?: string;
  copyFrom?: string;
}) {
  const query = Object.entries(params)
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join("&");
  return `/request/new${query ? `?${query}` : ""}`;
}

export default function NewRequestScreen() {
  const catalogue = useServiceCatalogue();
  const {CATEGORIES, SUBCATEGORIES} = catalogue;
  const categoryName = (slug:string) => CATEGORIES.find(c => c.slug === slug)?.name || (slug === "custom" ? "Custom job request" : slug);
  const subcategoryName = (category:string, slug:string) => SUBCATEGORIES[category]?.find(s => s.slug === slug)?.name || (slug.startsWith("other-") ? "Other" : slug);

  const router = useRouter();
  const client = useQueryClient();
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const { copy } = useAppContent();
  const params = useLocalSearchParams<RequestRouteParams>();
  const routeParams = useMemo<RequestRouteParams>(
    () => ({
      category: params.category,
      subcategory: params.subcategory,
      custom_query: params.custom_query,
      providerId: params.providerId,
      providerName: params.providerName,
      serviceId: params.serviceId,
      packageTier: params.packageTier,
      resumeDraft: params.resumeDraft,
      requestKey: params.requestKey,
      copyFrom: params.copyFrom,
    }),
    [
      params.category,
      params.custom_query,
      params.packageTier,
      params.providerId,
      params.providerName,
      params.resumeDraft,
      params.requestKey,
      params.copyFrom,
      params.serviceId,
      params.subcategory,
    ],
  );
  const requestedCategory = normalizeCategory(params.category);
  const initialCategory =
    requestedCategory === "custom" ||
    /^[a-z0-9-]{1,80}$/.test(requestedCategory)
      ? requestedCategory
      : "";
  const initialSubcategory =
    params.subcategory || (initialCategory === "custom" ? "custom-job" : "");
  const initialStep = initialCategory ? 2 : 1;
  const initialForm = useMemo(
    () =>
      createInitialForm({
        category: initialCategory,
        subcategory: initialSubcategory,
        customQuery: params.custom_query,
        requestVisibility: params.providerId ? "private" : "public",
      }),
    [initialCategory, initialSubcategory, params.custom_query, params.providerId],
  );
  const [step, setStep] = useState(initialStep);
  const [followUpValid, setFollowUpValid] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [discardConfirmVisible, setDiscardConfirmVisible] = useState(false);
  const [locating, setLocating] = useState(false);
  const [pickingImages, setPickingImages] = useState(false);
  const marketLocation = useMarketLocation();
  const propertyAddress = useAddressDetails(marketLocation.location);
  const submissionKey = useRef<string | null>(null);
  const [form, setForm] = useState<Form>(initialForm);

  useEffect(() => {
    if (!draftReady || !marketLocation.location || !marketLocation.token) return;
    const location = { ...marketLocation.location, ...propertyAddress.details };
    setForm((current) => ({
      ...current,
      city: location.city,
      postal_code: location.postalCode,
      coarse_latitude: location.coarseLatitude,
      coarse_longitude: location.coarseLongitude,
      location_accuracy_meters: location.accuracyMeters,
      coarse_location_label: [location.city, location.postalCode ? `${location.postalCode.slice(0, 3)} area` : ""].filter(Boolean).join(", "),
      location_token: marketLocation.token,
    }));
  }, [draftReady, marketLocation.location, marketLocation.token, propertyAddress.details.city, propertyAddress.details.postalCode]);

  useEffect(() => {
    let cancelled = false;
    setDraftReady(false);
    setRestoredDraft(false);

    const hydrateDraft = async () => {
      let draft: StoredRequestDraft | null = null;
      try {
        const value = await AsyncStorage.getItem(PENDING_REQUEST_KEY);
        draft = value ? (JSON.parse(value) as StoredRequestDraft) : null;
      } catch {
        await AsyncStorage.removeItem(PENDING_REQUEST_KEY).catch(() => undefined);
      }
      if (cancelled) return;
      if (routeParams.copyFrom) {
        try {
          const result=await api<{draft:Partial<Form>}>(`/api/jobs/${encodeURIComponent(routeParams.copyFrom)}/copy`);
          if(cancelled)return;
          setForm({...initialForm,...result.draft,...serviceSelection(selectedServiceSlugs(result.draft)),service_answers:{},work_images:[],preferred_date:"",request_visibility:"public"});
          setStep(2); setDraftReady(true); return;
        } catch(error) {
          if(cancelled)return;
          Alert.alert("Could not copy job", error instanceof Error?error.message:"Please retry from the original job.");
          setDraftReady(true); return;
        }
      }

      const expired = Boolean(
        draft?.savedAt && Date.now() - draft.savedAt > REQUEST_DRAFT_MAX_AGE_MS,
      );
      const shouldResume = Boolean(
        draft &&
          !expired &&
          routeParams.resumeDraft === "1" &&
          draftMatchesRoute(draft, routeParams, initialCategory),
      );

      if (shouldResume && draft) {
        setForm({ ...initialForm, ...draft, ...serviceSelection(selectedServiceSlugs(draft)), work_images: [] });
        setStep(draft.version !== REQUEST_DRAFT_VERSION ? Math.min(3, Math.max(1, draft.step || 1)) : Math.min(TOTAL_STEPS, Math.max(1, draft.step || 1)));
        setRestoredDraft(true);
      } else {
        setForm(initialForm);
        setStep(initialStep);
        if (draft) {
          await AsyncStorage.removeItem(PENDING_REQUEST_KEY).catch(
            () => undefined,
          );
        }
      }
      if (!cancelled) {
        setDraftReady(true);
      }
    };

    void hydrateDraft();
    return () => {
      cancelled = true;
    };
  }, [initialCategory, initialForm, initialStep, routeParams]);

  const setText = (key: keyof Form) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const selectCategory = (category: string, subcategory = "") => {
    setStep(2);
    setForm((current) => {
      if (current.category_slug === category) return current;
      return {
        ...createInitialForm({
          category,
          subcategory,
          requestVisibility: current.request_visibility,
        }),
        city: current.city,
        postal_code: current.postal_code,
        coarse_latitude: current.coarse_latitude,
        coarse_longitude: current.coarse_longitude,
        location_accuracy_meters: current.location_accuracy_meters,
        coarse_location_label: current.coarse_location_label,
        location_token: current.location_token,
      };
    });
    setRestoredDraft(false);
    void AsyncStorage.removeItem(PENDING_REQUEST_KEY).catch(() => undefined);
  };
  const selectedBudget = BUDGET_OPTIONS.find(
    (option) => option.value === form.budget_range,
  );
  const areaLabel = useMemo(
    () =>
      form.coarse_location_label ||
      [
        form.city,
        form.postal_code ? `${form.postal_code.slice(0, 3)} area` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    [form.city, form.coarse_location_label, form.postal_code],
  );

  const locateCurrentArea = async () => {
    setLocating(true);
    try {
      const location = await marketLocation.refresh();
      if (!location) throw new Error(marketLocation.error || "Location could not be verified.");
      setForm((current) => ({
        ...current,
        city: location.city,
        postal_code: location.postalCode,
        coarse_latitude: location.coarseLatitude,
        coarse_longitude: location.coarseLongitude,
        location_accuracy_meters: location.accuracyMeters,
        coarse_location_label: [
          location.city,
          location.postalCode ? `${location.postalCode.slice(0, 3)} area` : "",
        ]
          .filter(Boolean)
          .join(", "),
      }));
    } catch (error) {
      Alert.alert(
        "Could not find your location",
        error instanceof Error
          ? error.message
          : "Enable approximate location and try again.",
      );
    } finally {
      setLocating(false);
    }
  };

  const chooseImages = async (camera = false) => {
    setPickingImages(true);
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert(
            "Camera access needed",
            "Allow camera access to take a work photo.",
          );
          return;
        }
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ["images"],
            quality: 0.85,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            allowsMultipleSelection: true,
            selectionLimit: Math.max(1, 6 - form.work_images.length),
            quality: 0.85,
          });
      if (!result.canceled) {
        setForm((current) => ({
          ...current,
          work_images: [...current.work_images, ...result.assets].slice(0, 6),
        }));
      }
    } finally {
      setPickingImages(false);
    }
  };

  const addCustomTag = () => {
    const tag = form.tag_input.trim();
    if (!tag || form.custom_tags.includes(tag) || form.custom_tags.length >= 8)
      return;
    setForm((current) => ({
      ...current,
      custom_tags: [...current.custom_tags, tag],
      tag_input: "",
    }));
  };

  const validationMessage = () => {
    if (step === 1 && !form.category_slug) return "Choose a service category.";
    if (step === 2 && (form.category_slug === "custom" ? !form.custom_tags.length : !selectedServiceSlugs(form).length))
      return "Choose a service or add at least one custom job tag.";
    if (step === 3 && !followUpValid) return "Choose online or at-location and complete the service questions.";
    if (step === 4 && (!form.service_type || !form.job_urgency))
      return "Choose both the service type and urgency.";
    if (step === 5 && meaningfulLength(form.job_title) < 3)
      return "Enter a clear job title of at least 3 characters.";
    if (step === 5 && meaningfulLength(form.job_description) < 10)
      return "Describe the work in at least 10 meaningful characters.";
    if (step === 6 && !isValidDate(form.preferred_date))
      return "Choose a valid date within the next 90 days using YYYY-MM-DD.";
    if (step === 7 && ((form.fulfillment_mode !== "online" && !form.address.trim()) || !form.city.trim() || !form.location_token))
      return "Enter the service address and verify your marketplace location.";
    if (step === 8 && form.estimated_duration_hours === 0)
      return "Choose the estimated duration.";
    if (step === 8 && !form.budget_range) return "Choose a budget range.";
    return null;
  };

  const goNext = () => {
    const error = validationMessage();
    if (error) {
      Alert.alert("Complete this step", error);
      return;
    }
    setStep((current) => Math.min(TOTAL_STEPS, current + 1));
  };

  const goBack = () => {
    if (step > 1) {
      setStep((current) => current - 1);
      return;
    }
    router.replace("/(app)");
  };

  const discardDraft = async () => {
    setDiscardConfirmVisible(false);
    setForm(initialForm);
    submissionKey.current = null;
    setStep(initialStep);
    setRestoredDraft(false);
    await AsyncStorage.removeItem(PENDING_REQUEST_KEY).catch(() => undefined);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      let sessionId = await AsyncStorage.getItem("inquiry_session_id");
      if (!sessionId) {
        sessionId = makeSessionId();
        await AsyncStorage.setItem("inquiry_session_id", sessionId);
      }
      const result = await api<{ inquiry: { id: string; status: string } }>(
        "/api/mobile/requests",
        {
          method: "POST",
          ...jsonBody({
            ...form,
            addressDetails: propertyAddress.details,
            work_image_count: form.work_images.length,
            work_images: undefined,
            tag_input: undefined,
            submission_key: submissionKey.current ??= makeSessionId() + "-" + makeSessionId(),
            session_id: sessionId,
            preferredProviderId: params.providerId || null,
            preferredServiceId: params.serviceId || null,
            preferredPackageTier: params.packageTier || null,
          }),
        },
      );
      let failedUploads = 0;
      for (const image of form.work_images) {
        try {
          await uploadWorkImage(image, result.inquiry.id);
        } catch {
          failedUploads += 1;
        }
      }
      await api("/api/kyc/buyer-pending", {
        method: "POST",
        ...jsonBody({ jobId: result.inquiry.id }),
      }).catch(() => undefined);
      await AsyncStorage.setItem("last_inquiry_id", result.inquiry.id).catch(() => undefined);
      return { ...result, failedUploads };
    },
    onSuccess: async (result) => {
      await AsyncStorage.removeItem(PENDING_REQUEST_KEY).catch(() => undefined);
      void client.invalidateQueries({ queryKey: ["requests"] });
      const live = result.inquiry.status === "submitted";
      if (live) {
        void client.invalidateQueries({queryKey:["jobs"]});
        void client.invalidateQueries({queryKey:["tasks"]});
      }
      router.replace(`/requests/${result.inquiry.id}`);
      Alert.alert(
        form.request_visibility === "private" ? "Requirements sent" : live ? "Job is live" : "Request submitted",
        result.failedUploads
          ? "Your request was submitted, but one or more photos could not be uploaded."
          : form.request_visibility === "private"
            ? `${params.providerName || "The provider"} will review your requirements. Payment becomes available only after they accept and send a quote.`
            : live ? "Eligible providers can now quote." : "AnyJob will review it before providers can quote.",
      );
    },
    onError: (error: Error) => Alert.alert("Could not submit", error.message),
  });

  const submit = () => {
    if (!user) {
      const saveAndContinue = async () => {
        const storedParams = {
          category: form.category_slug,
          subcategory: form.subcategory_slug,
          custom_query: routeParams.custom_query || "",
          providerId: routeParams.providerId || "",
          providerName: routeParams.providerName || "",
          serviceId: routeParams.serviceId || "",
          packageTier: routeParams.packageTier || "",
        };
        await AsyncStorage.setItem(
          PENDING_REQUEST_KEY,
          JSON.stringify({
            ...form,
            version: REQUEST_DRAFT_VERSION,
            savedAt: Date.now(),
            contextKey: requestContextKey(storedParams, form.category_slug),
            work_images: [],
            step,
            params: storedParams,
          }),
        );
        const returnTo = buildReturnTo({
          ...storedParams,
          resumeDraft: "1",
        });
        Alert.alert(
          "Create your account",
          "Your request is saved. Sign in or create a buyer account to submit it.",
        );
        router.push({
          pathname: "/(auth)/register",
          params: { redirectTo: returnTo },
        });
      };
      void saveAndContinue();
      return;
    }
    mutation.mutate();
  };

  const renderStep = () => {
    switch (step) {
      case 1:
        return (
          <View style={styles.grid}>
            {CATEGORIES.map((category) => (
              <Choice
                key={category.slug}
                compact
                title={category.name}
                icon={categoryIcon(category.slug, category.color, category.icon)}
                selected={form.category_slug === category.slug}
                onPress={() => selectCategory(category.slug)}
              />
            ))}
            <View style={styles.fullWidth}>
              <Choice
                title="Create custom job"
                description="Use this when your task does not match a listed service."
                icon={<Sparkles color={colors.brand} size={24} />}
                selected={form.category_slug === "custom"}
                onPress={() => selectCategory("custom", "custom-job")}
              />
            </View>
          </View>
        );
      case 2:
        if (form.category_slug === "custom") {
          return (
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                Tag your custom job
              </Text>
              <Text style={[styles.helper, { color: colors.muted }]}>
                Add up to 8 short tags that describe the work.
              </Text>
              <View style={styles.tagInputRow}>
                <View style={styles.tagField}>
                  <Field
                    label="Custom job tag"
                    value={form.tag_input}
                    onChangeText={setText("tag_input")}
                    onSubmitEditing={addCustomTag}
                  />
                </View>
                <Button
                  title="Add"
                  variant="secondary"
                  onPress={addCustomTag}
                />
              </View>
              <View style={styles.tags}>
                {form.custom_tags.map((tag) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${tag}`}
                    key={tag}
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        custom_tags: current.custom_tags.filter(
                          (item) => item !== tag,
                        ),
                      }))
                    }
                    style={[styles.tag, { backgroundColor: colors.soft }]}
                  >
                    <Text style={[styles.tagText, { color: colors.ink }]}>
                      {tag}
                    </Text>
                    <X color={colors.muted} size={14} />
                  </Pressable>
                ))}
              </View>
            </Card>
          );
        }
        return (
          <View style={styles.choiceList}>
            <Text style={{color:colors.muted}}>Select all the services you need.</Text>
            {(SUBCATEGORIES[form.category_slug] || []).map((subcategory) => (
              <Choice
                key={subcategory.slug}
                title={subcategory.name}
                icon={subcategory.icon ? categoryIcon(form.category_slug, colors.brand, subcategory.icon) : undefined}
                selected={selectedServiceSlugs(form).includes(subcategory.slug)}
                onPress={() =>
                  setForm((current) => ({
                    ...current,
                    ...toggleServiceSelection(current, subcategory.slug),
                    service_answers:{}, fulfillment_mode:"",
                  }))
                }
              />
            ))}
            <Choice
              title="Other"
              description="Describe another service in this category."
              selected={selectedServiceSlugs(form).includes(`other-${form.category_slug}`)}
              onPress={() =>
                setForm((current) => ({
                  ...current,
                  ...toggleServiceSelection(current, `other-${form.category_slug}`),
                  service_answers:{}, fulfillment_mode:"",
                }))
              }
            />
          </View>
        );
      case 3:
        return <ServiceFollowUp category={form.category_slug} subcategory={form.subcategory_slug} subcategories={selectedServiceSlugs(form)} mode={form.fulfillment_mode} answers={form.service_answers} onMode={value=>setForm(p=>({...p,fulfillment_mode:value}))} onAnswers={value=>setForm(p=>({...p,service_answers:value}))} onValidity={setFollowUpValid}/>;
      case 4:
        return (
          <View style={styles.sectionStack}>
            <OptionSection title={copy("request.service_type.title", "Service type")}>
              {SERVICE_TYPES.map((option) => (
                <Choice
                  key={option.value}
                  title={copy(`request.service_type.${option.value}.label`, option.label)}
                  description={copy(`request.service_type.${option.value}.description`, option.description)}
                  selected={form.service_type === option.value}
                  onPress={() =>
                    setForm((current) => ({
                      ...current,
                      service_type: option.value,
                    }))
                  }
                />
              ))}
            </OptionSection>
            <OptionSection title={copy("request.urgency.title", "How soon do you need it?")}>
              <View style={styles.grid}>
                {URGENCY_OPTIONS.map((option) => (
                  <Choice
                    key={option.value}
                    compact
                    title={copy(`request.urgency.${option.value}.label`, option.label)}
                    selected={form.job_urgency === option.value}
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        job_urgency: option.value,
                      }))
                    }
                  />
                ))}
              </View>
            </OptionSection>
          </View>
        );
      case 5:
        return (
          <Card>
            <Field
              label="Job title"
              placeholder="e.g. Assemble two wardrobes"
              value={form.job_title}
              onChangeText={setText("job_title")}
              maxLength={120}
            />
            <Field
              label="Job description"
              placeholder="Explain the work, access, condition, and expected result"
              value={form.job_description}
              onChangeText={setText("job_description")}
              multiline
              maxLength={3000}
            />
            <Text style={[styles.counter, { color: colors.subtle }]}>
              {form.job_description.length}/3000
            </Text>
          </Card>
        );
      case 6:
        return (
          <Card>
            <SchedulePickerField
              label={copy("request.schedule.date_label", "Preferred date")}
              placeholder="Choose a date"
              value={form.preferred_date}
              mode="date"
              onChange={setText("preferred_date")}
            />
            <View style={styles.twoColumns}>
              <View style={styles.column}>
                <SchedulePickerField
                  label={copy("request.schedule.start_label", "Start time")}
                  placeholder="Choose time"
                  value={form.preferred_time_start}
                  mode="time"
                  onChange={setText("preferred_time_start")}
                />
              </View>
              <View style={styles.column}>
                <SchedulePickerField
                  label={copy("request.schedule.end_label", "End time")}
                  placeholder="Choose time"
                  value={form.preferred_time_end}
                  mode="time"
                  onChange={setText("preferred_time_end")}
                />
              </View>
            </View>
            <ToggleRow
              title={copy("request.schedule.flexible_title", "My timing is flexible")}
              subtitle={copy("request.schedule.flexible_body", "Providers can suggest a nearby time.")}
              value={form.flexible_timing}
              onValueChange={(value) =>
                setForm((current) => ({ ...current, flexible_timing: value }))
              }
            />
          </Card>
        );
      case 7:
        return (
          <View style={styles.sectionStack}>
            <Card>
              <View style={styles.locationIntro}>
                <View
                  style={[
                    styles.iconTile,
                    { backgroundColor: colors.infoSoft },
                  ]}
                >
                  <MapPin color={colors.info} size={22} />
                </View>
                <View style={styles.flex}>
                  <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                    Service location
                  </Text>
                  <Text style={[styles.helper, { color: colors.muted }]}>
                    Sellers see only the coarse area before booking.
                  </Text>
                </View>
              </View>
              <Button
                title={
                  marketLocation.needsSettings
                    ? "Open location settings"
                    : locating
                      ? "Finding location..."
                      : "Use current location"
                }
                variant="secondary"
                loading={locating}
                icon={<LocateFixed color={colors.ink} size={18} />}
                onPress={() => {
                  if (marketLocation.needsSettings) void marketLocation.openSettings();
                  else void locateCurrentArea();
                }}
              />
              {form.fulfillment_mode === "online" ? <Text>No street address is required for an online task.</Text> : <AddressDetailsFields address={form.address} onAddressChange={setText("address")} {...propertyAddress} />}
              <Field
                label="Country"
                value={marketLocation.location?.country || "Waiting for location"}
                editable={false}
              />
              {marketLocation.error ? <Text style={[styles.helper, { color: colors.danger }]}>{marketLocation.error}</Text> : null}
            </Card>
            {areaLabel ? (
              <View
                style={[
                  styles.privacyNotice,
                  { backgroundColor: colors.successSoft },
                ]}
              >
                <ShieldCheck color={colors.success} size={19} />
                <Text style={[styles.privacyText, { color: colors.success }]}>
                  Seller view before booking: {areaLabel}
                </Text>
              </View>
            ) : null}
          </View>
        );
      case 8:
        return (
          <View style={styles.sectionStack}>
            <OptionSection title="Estimated duration">
              <View style={styles.grid}>
                {DURATION_OPTIONS.map((option) => (
                  <Choice
                    key={option.value}
                    compact
                    title={option.label}
                    selected={form.estimated_duration_hours === option.value}
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        estimated_duration_hours: option.value,
                      }))
                    }
                  />
                ))}
              </View>
            </OptionSection>
            <OptionSection title="People needed">
              <View style={styles.grid}>
                {PEOPLE_OPTIONS.map((option) => (
                  <Choice
                    key={option.value}
                    compact
                    title={option.label}
                    selected={form.number_of_people_needed === option.value}
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        number_of_people_needed: option.value,
                      }))
                    }
                  />
                ))}
              </View>
            </OptionSection>
            <OptionSection title="Budget range">
              <View style={styles.grid}>
                {BUDGET_OPTIONS.map((option) => (
                  <Choice
                    key={option.value}
                    compact
                    title={option.label}
                    selected={form.budget_range === option.value}
                    onPress={() =>
                      setForm((current) => ({
                        ...current,
                        budget_range: option.value,
                      }))
                    }
                  />
                ))}
              </View>
            </OptionSection>
            <Card>
              <ToggleRow
                title="I will provide materials"
                subtitle="Turn this on when materials are already available."
                value={form.materials_provided}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    materials_provided: value,
                  }))
                }
              />
              <Field
                label="Equipment needed"
                placeholder="Optional tools or equipment"
                value={form.equipment_needed}
                onChangeText={setText("equipment_needed")}
              />
            </Card>
          </View>
        );
      case 9:
        return (
          <Card>
            <View style={styles.locationIntro}>
              <View style={[styles.iconTile, { backgroundColor: colors.soft }]}>
                <ImagePlus color={colors.brand} size={22} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.sectionTitle, { color: colors.ink }]}>
                  Work images
                </Text>
                <Text style={[styles.helper, { color: colors.muted }]}>
                  Up to 6 JPG, PNG, WebP, or GIF images.
                </Text>
              </View>
            </View>
            <View style={styles.twoColumns}>
              <View style={styles.column}>
                <Button
                  title="Choose photos"
                  variant="secondary"
                  loading={pickingImages}
                  icon={<ImagePlus color={colors.ink} size={18} />}
                  onPress={() => void chooseImages(false)}
                />
              </View>
              <View style={styles.column}>
                <Button
                  title="Take photo"
                  variant="secondary"
                  loading={pickingImages}
                  icon={<Camera color={colors.ink} size={18} />}
                  onPress={() => void chooseImages(true)}
                />
              </View>
            </View>
            {form.work_images.length ? (
              <View style={styles.imageGrid}>
                {form.work_images.map((asset, index) => (
                  <View key={`${asset.uri}-${index}`} style={styles.imageWrap}>
                    <Image
                      alt={`Selected work photo ${index + 1}`}
                      source={{ uri: asset.uri }}
                      style={styles.image}
                      contentFit="cover"
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove photo ${index + 1}`}
                      onPress={() =>
                        setForm((current) => ({
                          ...current,
                          work_images: current.work_images.filter(
                            (_, imageIndex) => imageIndex !== index,
                          ),
                        }))
                      }
                      style={[
                        styles.removeImage,
                        { backgroundColor: colors.elevated },
                      ]}
                    >
                      <Trash2 color={colors.danger} size={16} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : (
              <View style={[styles.emptyImages, { borderColor: colors.line }]}>
                <ImagePlus color={colors.subtle} size={30} />
                <Text style={[styles.helper, { color: colors.muted }]}>
                  No photos selected
                </Text>
              </View>
            )}
          </Card>
        );
      case 10:
        return (
          <View style={styles.sectionStack}>
            {params.providerName ? (
              <View
                style={[
                  styles.selectedProvider,
                  { backgroundColor: colors.successSoft },
                ]}
              >
                <BadgeCheck color={colors.success} size={21} />
                <View style={styles.flex}>
                  <Text
                    style={[styles.selectedLabel, { color: colors.success }]}
                  >
                    SELECTED PROVIDER
                  </Text>
                  <Text style={[styles.selectedName, { color: colors.ink }]}>
                    {params.providerName}
                  </Text>
                </View>
              </View>
            ) : null}
            {params.providerId ? (
              <OptionSection title="Who should receive this request?">
                <View style={styles.choiceList}>
                  <Choice
                    title={`Send only to ${params.providerName || "this provider"}`}
                    description="Private. The provider reviews your requirements and sends a quote before you can pay."
                    selected={form.request_visibility === "private"}
                    onPress={() =>
                      setForm((current) => ({ ...current, request_visibility: "private" }))
                    }
                  />
                  <Choice
                    title="Post publicly"
                    description="Other eligible providers in your country can also view the job and send quotes."
                    selected={form.request_visibility === "public"}
                    onPress={() =>
                      setForm((current) => ({ ...current, request_visibility: "public" }))
                    }
                  />
                </View>
              </OptionSection>
            ) : null}
            <Card>
              <ReviewRow
                label="Service"
                value={`${categoryName(form.category_slug)} · ${selectedServiceSlugs(form).map(slug => subcategoryName(form.category_slug, slug)).join(", ")}`}
              />
              <ReviewRow label="Job" value={form.job_title} />
              <ReviewRow
                label="Schedule"
                value={`${form.preferred_date}${form.preferred_time_start ? ` · ${form.preferred_time_start}` : ""}`}
              />
              <ReviewRow
                label="Location"
                value={form.fulfillment_mode === "online" ? "Online" : [form.city, form.postal_code].filter(Boolean).join(", ")}
              />
              <ReviewRow
                label="Scope"
                value={`${DURATION_OPTIONS.find((option) => option.value === form.estimated_duration_hours)?.label} · ${PEOPLE_OPTIONS.find((option) => option.value === form.number_of_people_needed)?.label}`}
              />
              <ReviewRow label="Budget" value={selectedBudget?.label || ""} />
              <ReviewRow
                label="Work photos"
                value={`${form.work_images.length} attached`}
              />
            </Card>
            <View
              style={[
                styles.accountNotice,
                { backgroundColor: colors.infoSoft },
              ]}
            >
              <BadgeCheck color={colors.info} size={20} />
              <View style={styles.flex}>
                <Text style={[styles.accountTitle, { color: colors.ink }]}>
                  {user
                    ? `Submitting as ${user.displayName || "your account"}`
                    : "Create an account to submit"}
                </Text>
                <Text style={[styles.helper, { color: colors.muted }]}>
                  {user?.email ||
                    "Your draft is saved while you sign in or create a buyer account."}
                </Text>
              </View>
            </View>
          </View>
        );
      default:
        return null;
    }
  };

  return (
    <Screen>
      <Header title="Post a task" onBack={goBack} />
      {restoredDraft ? (
        <View
          style={[
            styles.draftNotice,
            { backgroundColor: colors.infoSoft, borderColor: colors.info },
          ]}
        >
          <View style={styles.flex}>
            <Text style={[styles.draftTitle, { color: colors.ink }]}>Draft restored</Text>
            <Text style={[styles.draftBody, { color: colors.muted }]}>
              Continue your saved {categoryName(form.category_slug).toLowerCase()} task or start fresh.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Discard saved task draft"
            onPress={() => setDiscardConfirmVisible(true)}
            style={({ pressed }) => [
              styles.discardDraft,
              { borderColor: colors.danger },
              pressed && styles.pressed,
            ]}
          >
            <Trash2 color={colors.danger} size={16} />
            <Text style={[styles.discardDraftText, { color: colors.danger }]}>Discard draft</Text>
          </Pressable>
        </View>
      ) : null}
      <Modal
        animationType="fade"
        transparent
        visible={discardConfirmVisible}
        onRequestClose={() => setDiscardConfirmVisible(false)}
      >
        <View style={styles.confirmOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Keep saved draft"
            onPress={() => setDiscardConfirmVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.confirmCard,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <View
              style={[
                styles.confirmIcon,
                { backgroundColor: colors.soft },
              ]}
            >
              <Trash2 color={colors.danger} size={22} />
            </View>
            <Text style={[styles.confirmTitle, { color: colors.ink }]}>Discard saved draft?</Text>
            <Text style={[styles.confirmBody, { color: colors.muted }]}>
              This clears every saved answer and starts a new task from step 1.
            </Text>
            <View style={styles.confirmActions}>
              <View style={styles.actionColumn}>
                <Button
                  title="Keep draft"
                  variant="secondary"
                  onPress={() => setDiscardConfirmVisible(false)}
                />
              </View>
              <View style={styles.actionColumn}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Confirm discard draft"
                  onPress={() => void discardDraft()}
                  style={({ pressed }) => [
                    styles.confirmDiscard,
                    { backgroundColor: colors.danger },
                    pressed && styles.pressed,
                  ]}
                >
                  <Trash2 color="white" size={17} />
                  <Text style={styles.confirmDiscardText}>Discard</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>
      <View style={styles.progressHeader}>
        <Text style={[styles.stepLabel, { color: colors.brand }]}>
          STEP {step} OF {TOTAL_STEPS}
        </Text>
        <Text style={[styles.progressCount, { color: colors.muted }]}>
          {Math.round((step / TOTAL_STEPS) * 100)}%
        </Text>
      </View>
      <View
        style={[styles.progressTrack, { backgroundColor: colors.softStrong }]}
      >
        <View
          style={[
            styles.progressFill,
            {
              backgroundColor: colors.brand,
              width: `${(step / TOTAL_STEPS) * 100}%`,
            },
          ]}
        />
      </View>
      <View style={styles.stepIntro}>
        <Text style={[styles.stepTitle, { color: colors.ink }]}>
          {step === 3 && !selectedServiceSlugs(form).every(slug => allowsOnline(catalogue,form.category_slug,slug)) ? "A few more details" : copy(`request.step.${step === 3 ? "followup" : step > 3 ? step - 1 : step}.title`, STEP_COPY[step - 1][0])}
        </Text>
        <Text style={[styles.stepSubtitle, { color: colors.muted }]}>
          {step === 3 && !selectedServiceSlugs(form).every(slug => allowsOnline(catalogue,form.category_slug,slug)) ? "Tell us more about the work at your location." : copy(`request.step.${step === 3 ? "followup" : step > 3 ? step - 1 : step}.subtitle`, STEP_COPY[step - 1][1])}
        </Text>
      </View>
      {params.providerName && step !== 10 ? (
        <View
          style={[
            styles.selectedProvider,
            { backgroundColor: colors.successSoft },
          ]}
        >
          <BadgeCheck color={colors.success} size={21} />
          <View style={styles.flex}>
            <Text style={[styles.selectedLabel, { color: colors.success }]}>
              SELECTED PROVIDER
            </Text>
            <Text style={[styles.selectedName, { color: colors.ink }]}>
              {params.providerName}
            </Text>
          </View>
        </View>
      ) : null}
      {renderStep()}
      <View style={styles.actions}>
        <View style={styles.actionColumn}>
          <Button
            title={step === 1 ? "Back to home" : copy("request.action.back", "Back")}
            variant="secondary"
            onPress={goBack}
          />
        </View>
        {step > 1 && <View style={styles.actionColumn}>
          <Button
            title={
              step === TOTAL_STEPS && !user
                ? "Create account to submit"
                : step === TOTAL_STEPS
                  ? form.request_visibility === "private"
                    ? "Send requirements"
                    : copy("request.action.submit", "Post job")
                  : copy("request.action.continue", "Continue")
            }
            loading={mutation.isPending}
            icon={
              step === TOTAL_STEPS ? (
                <Check color="white" size={19} />
              ) : undefined
            }
            onPress={step === TOTAL_STEPS ? submit : goNext}
          />
        </View>}
      </View>
    </Screen>
  );
}

function SchedulePickerField({
  label,
  placeholder,
  value,
  mode,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  mode: "date" | "time";
  onChange: (value: string) => void;
}) {
  const { colors, isDark } = useAppTheme();
  const [visible, setVisible] = useState(false);
  const [draft, setDraft] = useState(() => pickerDate(value, mode));
  const Icon = mode === "date" ? CalendarDays : Clock3;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const latest = new Date(today);
  latest.setDate(latest.getDate() + 90);

  const open = () => {
    setDraft(pickerDate(value, mode));
    setVisible(true);
  };

  const picker = (
    <DateTimePicker
      value={draft}
      mode={mode}
      display={Platform.OS === "ios" ? (mode === "date" ? "inline" : "spinner") : "default"}
      minimumDate={mode === "date" ? today : undefined}
      maximumDate={mode === "date" ? latest : undefined}
      minuteInterval={5}
      is24Hour
      themeVariant={isDark ? "dark" : "light"}
      accentColor={colors.brand}
      onChange={(event, selected) => {
        if (Platform.OS === "android") {
          setVisible(false);
          if (event.type === "set" && selected) {
            onChange(formatPickerValue(selected, mode));
          }
          return;
        }
        if (selected) setDraft(selected);
      }}
    />
  );

  return (
    <View style={styles.scheduleField}>
      <Text style={[styles.scheduleLabel, { color: colors.ink }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || placeholder}`}
        onPress={open}
        style={({ pressed }) => [
          styles.scheduleControl,
          { backgroundColor: colors.soft, borderColor: colors.line },
          pressed && styles.pressed,
        ]}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.78}
          style={[
            styles.scheduleValue,
            { color: value ? colors.ink : colors.subtle },
          ]}
        >
          {value || placeholder}
        </Text>
        <Icon color={colors.brand} size={19} />
      </Pressable>
      {Platform.OS === "android" && visible ? picker : null}
      {Platform.OS === "ios" ? (
        <Modal
          animationType="fade"
          transparent
          visible={visible}
          onRequestClose={() => setVisible(false)}
        >
          <View style={styles.pickerModal}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close picker"
              onPress={() => setVisible(false)}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.pickerSheet,
                { backgroundColor: colors.surface, borderColor: colors.line },
              ]}
            >
              <View style={styles.pickerHeader}>
                <Pressable onPress={() => setVisible(false)}>
                  <Text style={[styles.pickerAction, { color: colors.muted }]}>Cancel</Text>
                </Pressable>
                <Text style={[styles.pickerTitle, { color: colors.ink }]}>{label}</Text>
                <Pressable
                  onPress={() => {
                    onChange(formatPickerValue(draft, mode));
                    setVisible(false);
                  }}
                >
                  <Text style={[styles.pickerAction, { color: colors.brand }]}>Done</Text>
                </Pressable>
              </View>
              {picker}
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

function Choice({
  title,
  description,
  selected,
  onPress,
  icon,
  compact,
}: ChoiceProps) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        compact && styles.choiceCompact,
        {
          backgroundColor: selected ? colors.infoSoft : colors.surface,
          borderColor: selected ? colors.brand : colors.line,
        },
        pressed && styles.pressed,
      ]}
    >
      {icon ? (
        <View style={[styles.choiceIcon, { backgroundColor: colors.soft }]}>
          {icon}
        </View>
      ) : null}
      <View style={[styles.choiceCopy, compact && styles.choiceCopyCompact]}>
        <Text
          numberOfLines={compact ? 3 : undefined}
          adjustsFontSizeToFit={compact}
          minimumFontScale={0.72}
          style={[styles.choiceTitle, { color: colors.ink }]}
        >
          {title}
        </Text>
        {description ? (
          <Text style={[styles.choiceDescription, { color: colors.muted }]}>
            {description}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.choiceCheck,
          {
            borderColor: selected ? colors.brand : colors.line,
            backgroundColor: selected ? colors.brand : colors.surface,
          },
        ]}
      >
        {selected ? <Check color="white" size={14} strokeWidth={3} /> : null}
      </View>
    </Pressable>
  );
}

function OptionSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.optionSection}>
      <Text style={[styles.optionTitle, { color: colors.ink }]}>{title}</Text>
      {children}
    </View>
  );
}

function ToggleRow({
  title,
  subtitle,
  value,
  onValueChange,
}: {
  title: string;
  subtitle: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex}>
        <Text style={[styles.toggleTitle, { color: colors.ink }]}>{title}</Text>
        <Text style={[styles.helper, { color: colors.muted }]}>{subtitle}</Text>
      </View>
      <Switch
        accessibilityLabel={title}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.softStrong, true: colors.brand }}
        thumbColor={colors.surface}
      />
    </View>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.reviewRow, { borderBottomColor: colors.line }]}>
      <Text style={[styles.reviewLabel, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.reviewValue, { color: colors.ink }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.76 },
  draftNotice: {
    minHeight: 70,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  draftTitle: { fontSize: 14, fontWeight: "900" },
  draftBody: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  discardDraft: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  discardDraftText: { fontSize: 12, fontWeight: "900" },
  confirmOverlay: {
    flex: 1,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.52)",
  },
  confirmCard: {
    width: "100%",
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    alignItems: "center",
  },
  confirmIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  confirmTitle: { fontSize: 20, fontWeight: "900", textAlign: "center" },
  confirmBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
  },
  confirmActions: {
    width: "100%",
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  confirmDiscard: {
    minHeight: 50,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  confirmDiscardText: { color: "white", fontSize: 14, fontWeight: "900" },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stepLabel: { fontSize: 11, fontWeight: "900" },
  progressCount: { fontSize: 12, fontWeight: "800" },
  progressTrack: { height: 5, borderRadius: 3, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 3 },
  stepIntro: { gap: 5, marginBottom: 4 },
  stepTitle: { fontSize: 26, fontWeight: "900" },
  stepSubtitle: { fontSize: 14, lineHeight: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  fullWidth: { width: "100%" },
  choiceList: { gap: 10 },
  choice: {
    minHeight: 72,
    width: "100%",
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  choiceCompact: {
    width: "48.4%",
    minHeight: 100,
    alignItems: "flex-start",
    flexDirection: "column",
    paddingRight: 42,
  },
  choiceIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceCopy: { flex: 1, minWidth: 0, gap: 3 },
  choiceCopyCompact: { width: "100%", paddingTop: 1 },
  choiceTitle: { fontSize: 14, fontWeight: "900", lineHeight: 18 },
  choiceDescription: { fontSize: 12, lineHeight: 17 },
  choiceCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    position: "absolute",
    right: 11,
    top: 11,
  },
  sectionStack: { gap: 18 },
  optionSection: { gap: 10 },
  optionTitle: { fontSize: 17, fontWeight: "900" },
  sectionTitle: { fontSize: 18, fontWeight: "900" },
  helper: { fontSize: 13, lineHeight: 18 },
  counter: {
    alignSelf: "flex-end",
    fontSize: 11,
    fontWeight: "700",
    marginTop: -8,
  },
  scheduleField: { gap: 7 },
  scheduleLabel: { fontSize: 14, fontWeight: "800" },
  scheduleControl: {
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  scheduleValue: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "700" },
  pickerModal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.42)",
  },
  pickerSheet: {
    borderTopWidth: 1,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 28,
  },
  pickerHeader: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  pickerTitle: { flex: 1, textAlign: "center", fontSize: 15, fontWeight: "900" },
  pickerAction: { minWidth: 52, fontSize: 14, fontWeight: "900" },
  twoColumns: { flexDirection: "row", gap: 10 },
  column: { flex: 1, minWidth: 0 },
  toggleRow: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  toggleTitle: { fontSize: 14, fontWeight: "900", marginBottom: 2 },
  locationIntro: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  privacyNotice: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  privacyText: { flex: 1, fontSize: 12.5, lineHeight: 17, fontWeight: "800" },
  tagInputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  tagField: { flex: 1, minWidth: 0 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: {
    minHeight: 34,
    borderRadius: 17,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tagText: { fontSize: 12, fontWeight: "800" },
  emptyImages: {
    height: 150,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  imageGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  imageWrap: { width: "47.8%", aspectRatio: 1.25, position: "relative" },
  image: { width: "100%", height: "100%", borderRadius: 12 },
  removeImage: {
    position: "absolute",
    top: 7,
    right: 7,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedProvider: {
    minHeight: 58,
    borderRadius: 14,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  selectedLabel: { fontSize: 9.5, fontWeight: "900" },
  selectedName: { fontSize: 14, fontWeight: "900", marginTop: 2 },
  reviewRow: {
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  reviewLabel: { fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  reviewValue: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  accountNotice: {
    minHeight: 64,
    borderRadius: 14,
    padding: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  accountTitle: { fontSize: 14, fontWeight: "900" },
  actions: { flexDirection: "row", gap: 10, paddingTop: 4, paddingBottom: 24 },
  actionColumn: { flex: 1, minWidth: 0 },
});
