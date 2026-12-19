import { SERVICE_CATEGORY_CONTENT } from "./service-categories";

export type MobileContentType = "text" | "textarea" | "url";
export type MobileContentControl = "icon" | "toggle" | "number";

export type MobileContentDefinition = {
  key: string;
  section: string;
  label: string;
  defaultValue: string;
  description: string;
  type: MobileContentType;
  control?: MobileContentControl;
};

const entry = (
  key: string,
  section: string,
  label: string,
  defaultValue: string,
  description: string,
  type: MobileContentType = "text",
  control?: MobileContentControl,
): MobileContentDefinition => ({ key, section, label, defaultValue, description, type, control });

export const MOBILE_CONTENT_CATALOG: MobileContentDefinition[] = [
  entry("home.hero.kicker", "Home banner", "Banner eyebrow", "ANYJOB", "Short text above the main banner heading."),
  entry("home.hero.title", "Home banner", "Banner title", "Get things done, your way.", "Primary buyer home banner heading."),
  entry("home.hero.body", "Home banner", "Banner subtitle", "Trusted help for everyday tasks.", "Supporting buyer home banner copy.", "textarea"),
  entry("home.hero.search", "Home banner", "Search prompt", "What do you need help with?", "Placeholder in the banner job search control."),
  entry("home.hero.image_url", "Home banner", "Banner image URL", "", "Optional HTTPS image URL. Leave blank to use the bundled image.", "url"),
  entry("home.services.title", "Home sections", "Services heading", "Popular services", "Heading above service categories."),
  ...SERVICE_CATEGORY_CONTENT.flatMap((category, index) => [
    entry(`home.services.${category.key}.name`, "Popular services", `${category.defaultName} name`, category.defaultName, "Display name used for this service on both the website and mobile app."),
    ...(category.key === "work_shifts" ? [entry(`home.services.${category.key}.icon`, "Popular services", `${category.defaultName} icon`, category.defaultIcon, "Icon used for this service on both the website and mobile app.", "text", "icon")] : []),
    entry(`home.services.${category.key}.enabled`, "Popular services", `${category.defaultName} visible`, "true", "Show this service in the website and mobile popular-services lists.", "text", "toggle"),
    entry(`home.services.${category.key}.order`, "Popular services", `${category.defaultName} order`, String(index + 1), "Display order in the website and mobile popular-services lists.", "text", "number"),
  ]),
  entry("home.shifts.title", "Home sections", "Work shifts heading", "Work shifts", "Heading above the work-shifts callout."),
  entry("home.nearby.title", "Home sections", "Nearby heading", "Popular near you", "Heading above nearby service cards."),
  entry("home.activity.title", "Home sections", "Activity heading", "Your activity", "Heading above the latest request."),
  entry("home.providers.title", "Home sections", "Jobbers heading", "Recommended Jobbers", "Heading above recommended Jobbers."),
  entry("home.trust.title", "Home sections", "Trust heading", "Book with confidence", "Heading above trust information."),
  entry("home.cta.title", "Home call to action", "Call-to-action title", "Ready to get it sorted?", "Bottom home call-to-action heading."),
  entry("home.cta.body", "Home call to action", "Call-to-action subtitle", "Post once and compare local quotes.", "Bottom home call-to-action description.", "textarea"),
  ...Array.from({ length: 9 }, (_, index) => {
    const defaults = [
      ["Choose a service", "Start with the type of help you need."],
      ["Specify your need", "Choose the closest match so providers can quote accurately."],
      ["Service and urgency", "Tell us how often and how soon you need help."],
      ["Describe the job", "Give providers enough detail to prepare a useful quote."],
      ["Choose a schedule", "Set your preferred date and time."],
      ["Add the location", "Your exact address stays private until booking."],
      ["Define the scope", "Set the expected effort, budget, and supplies."],
      ["Add work photos", "Photos are optional, but they help providers quote."],
      ["Review and submit", "Check the request before sending it for approval."],
    ][index];
    const step = index + 1;
    return [
      entry(`request.step.${step}.title`, "Request steps", `Step ${step} title`, defaults[0], "Request wizard step heading."),
      entry(`request.step.${step}.subtitle`, "Request steps", `Step ${step} subtitle`, defaults[1], "Request wizard step supporting copy.", "textarea"),
    ];
  }).flat(),
  entry("request.service_type.title", "Request options", "Service type heading", "Service type", "Heading above service frequency choices."),
  ...[
    ["one_time", "One time", "One-off service"],
    ["recurring", "Regular", "Recurring service (weekly, monthly...)"],
    ["emergency", "Emergency", "Immediate need"],
    ["project", "Project", "Multi-day project"],
  ].flatMap(([key, label, description]) => [
    entry(`request.service_type.${key}.label`, "Request options", `${label} label`, label, "Service type choice label."),
    entry(`request.service_type.${key}.description`, "Request options", `${label} description`, description, "Service type choice supporting copy."),
  ]),
  entry("request.urgency.title", "Request options", "Urgency heading", "How soon do you need it?", "Heading above urgency choices."),
  ...[
    ["asap", "As soon as possible"],
    ["this_week", "This week"],
    ["this_month", "This month"],
    ["flexible", "Flexible"],
  ].map(([key, label]) => entry(`request.urgency.${key}.label`, "Request options", `${label} label`, label, "Urgency choice label.")),
  entry("request.schedule.date_label", "Request schedule", "Date field label", "Preferred date", "Date picker label."),
  entry("request.schedule.start_label", "Request schedule", "Start field label", "Start time", "Start time picker label."),
  entry("request.schedule.end_label", "Request schedule", "End field label", "End time", "End time picker label."),
  entry("request.schedule.flexible_title", "Request schedule", "Flexible timing title", "My timing is flexible", "Flexible timing toggle title."),
  entry("request.schedule.flexible_body", "Request schedule", "Flexible timing description", "Providers can suggest a nearby time.", "Flexible timing toggle supporting copy.", "textarea"),
  entry("request.action.back", "Request actions", "Back button", "Back", "Request wizard secondary action."),
  entry("request.action.continue", "Request actions", "Continue button", "Continue", "Request wizard primary action."),
  entry("request.action.submit", "Request actions", "Submit button", "Submit for approval", "Signed-in request submit action."),
  entry("explore.buyer.title", "Explore", "Buyer title", "Find a Jobber", "Buyer explore screen title."),
  entry("explore.buyer.subtitle", "Explore", "Buyer subtitle", "Search local Jobbers, compare reviews and find the right fit.", "Buyer explore screen supporting copy.", "textarea"),
  entry("explore.provider.title", "Explore", "Provider title", "Find work", "Provider explore screen title."),
  entry("explore.provider.subtitle", "Explore", "Provider subtitle", "Approved jobs with approximate buyer areas.", "Provider explore screen supporting copy.", "textarea"),
  entry("account.title", "Account", "Account title", "Account", "Account screen title."),
  entry("account.subtitle", "Account", "Account subtitle", "Your identity, preferences and marketplace settings.", "Signed-in account screen supporting copy.", "textarea"),
  entry("auth.sign_in.title", "Authentication", "Sign-in title", "Welcome back", "Sign-in screen heading."),
  entry("auth.sign_in.subtitle", "Authentication", "Sign-in subtitle", "Sign in with your AnyJob account.", "Sign-in screen supporting copy.", "textarea"),
  entry("auth.sign_in.success", "Authentication", "Registration success", "Account created. Check your email if verification is required, then sign in.", "Message shown after account registration.", "textarea"),
  entry("auth.sign_in.email_label", "Authentication", "Email label", "Email", "Sign-in email field label."),
  entry("auth.sign_in.password_label", "Authentication", "Password label", "Password", "Sign-in password field label."),
  entry("auth.sign_in.action", "Authentication", "Sign-in button", "Sign in", "Sign-in primary action."),
  entry("auth.sign_in.forgot_action", "Authentication", "Forgot-password link", "Forgot password?", "Sign-in forgot-password link."),
  entry("auth.sign_in.register_action", "Authentication", "Registration link", "Create an account", "Sign-in registration link."),
  entry("auth.forgot.title", "Authentication", "Forgot password title", "Reset password", "Forgot password screen heading."),
  entry("auth.forgot.subtitle", "Authentication", "Forgot password subtitle", "We will email a secure reset link to your account.", "Forgot password screen supporting copy.", "textarea"),
  entry("auth.forgot.email_label", "Authentication", "Reset email label", "Email", "Forgot-password email field label."),
  entry("auth.forgot.action", "Authentication", "Send reset link button", "Send reset link", "Forgot-password primary action."),
  entry("auth.forgot.back_action", "Authentication", "Back to sign in link", "Back to sign in", "Forgot-password return link."),
  entry("auth.reset.title", "Authentication", "New-password title", "Choose a new password", "Reset-password screen heading."),
  entry("auth.reset.subtitle", "Authentication", "New-password subtitle", "Use at least eight characters, then sign in with your new password.", "Reset-password screen supporting copy.", "textarea"),
  entry("auth.reset.password_label", "Authentication", "New password label", "New password", "New-password field label."),
  entry("auth.reset.confirm_label", "Authentication", "Confirm password label", "Confirm password", "Password confirmation field label."),
  entry("auth.reset.mismatch", "Authentication", "Password mismatch message", "Passwords do not match.", "Validation message shown when passwords differ."),
  entry("auth.reset.action", "Authentication", "Update password button", "Update password", "Reset-password primary action."),
  entry("auth.reset.back_action", "Authentication", "Reset return link", "Back to sign in", "Reset-password return link."),
  entry("auth.welcome.headline", "Welcome", "Welcome headline", "What do you need help with?", "Welcome-screen primary heading."),
  entry("auth.welcome.lead", "Welcome", "Welcome introduction", "Post a job, find the right Jobber, and get it done - or hire extra people for a work shift.", "Welcome-screen supporting copy.", "textarea"),
  ...[
    ["help", "Find trusted help", "Compare Jobbers, quotes, and genuine reviews."],
    ["work", "Find flexible work", "Service jobs, business shifts, and clear earnings."],
    ["trust", "Build marketplace trust", "One verified profile across every AnyJob role."],
  ].flatMap(([key, title, body]) => [
    entry(`auth.welcome.${key}.title`, "Welcome", `${title} title`, title, "Welcome benefit heading."),
    entry(`auth.welcome.${key}.body`, "Welcome", `${title} description`, body, "Welcome benefit supporting copy.", "textarea"),
  ]),
  entry("auth.welcome.sign_in_action", "Welcome", "Sign-in button", "Sign in", "Welcome-screen sign-in action."),
  entry("auth.welcome.register_action", "Welcome", "Create account button", "Create account", "Welcome-screen registration action."),
  entry("auth.register.title", "Registration", "Registration title", "Create your AnyJob account", "Registration screen heading."),
  entry("auth.register.subtitle", "Registration", "Registration subtitle", "Use the same account for web and mobile.", "Registration screen supporting copy.", "textarea"),
  entry("auth.register.buyer_tab", "Registration", "Buyer tab", "Hire services", "Buyer account mode label."),
  entry("auth.register.seller_tab", "Registration", "Seller tab", "Find work", "Seller account mode label."),
  entry("auth.register.terms", "Registration", "Terms acknowledgement", "By creating an account you accept AnyJob's terms and privacy policy.", "Registration terms acknowledgement.", "textarea"),
  entry("auth.register.buyer_action", "Registration", "Create customer button", "Create customer account", "Buyer registration action."),
  entry("auth.register.seller_action", "Registration", "Become a Jobber button", "Become a Jobber", "Seller registration action."),
  entry("auth.register.sign_in_action", "Registration", "Existing account link", "Already have an account? Sign in", "Registration return link."),
  entry("plans.title", "Plans", "Plans title", "Plans", "Plans screen heading."),
  entry("plans.subtitle", "Plans", "Plans subtitle", "Choose the marketplace access that fits your work.", "Plans screen supporting copy.", "textarea"),
  entry("plans.intro.title", "Plans", "Plans introduction title", "Simple monthly plans", "Plans introduction heading."),
  entry("plans.intro.body", "Plans", "Plans introduction body", "Upgrade or keep the free plan. Your active plan is always clearly marked.", "Plans introduction supporting copy.", "textarea"),
  entry("plans.current_badge", "Plans", "Current plan badge", "Current", "Badge shown on the active plan."),
  entry("plans.popular_badge", "Plans", "Popular plan badge", "Popular", "Badge shown on a featured plan."),
  entry("plans.free_label", "Plans", "Free price label", "Free", "Price label for free plans."),
  entry("plans.period_label", "Plans", "Billing period label", "/ month", "Monthly billing period label."),
  entry("plans.terms_title", "Plans", "Payment terms title", "Payment terms", "Heading above configured payment terms."),
  entry("plans.current_action", "Plans", "Current plan button", "Current plan", "Button label for the active plan."),
  entry("plans.included_action", "Plans", "Free plan button", "Included by default", "Button label for free plans."),
  entry("ui.error.generic.title", "Shared app states", "Generic error title", "Something went wrong", "Fallback title shown by shared mobile error states."),
];

export const MOBILE_CONTENT_KEYS = new Set(MOBILE_CONTENT_CATALOG.map((item) => item.key));

export const CUSTOM_MOBILE_CONTENT_KEY_PATTERN = /^ui\.(header|section|empty|action|field|row|loading|error)\.[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

export function isCustomMobileContentKey(key: string) {
  return CUSTOM_MOBILE_CONTENT_KEY_PATTERN.test(key);
}

export function customMobileContentDefinition(key: string): MobileContentDefinition {
  return {
    key,
    section: "Custom app copy",
    label: key.split(".").slice(2).join(" ").replaceAll("-", " "),
    defaultValue: "",
    description: "Custom copy consumed automatically by shared mobile UI components.",
    type: key.endsWith(".body") || key.endsWith(".subtitle") ? "textarea" : "text",
  };
}
