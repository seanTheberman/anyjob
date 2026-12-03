type ShiftPostForAmount = {
  work_type?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  business_preferred_hourly_rate?: number | string | null;
  business_preferred_day_rate?: number | string | null;
};

type ShiftApplicationForAmount = {
  proposed_hourly_rate?: number | string | null;
  proposed_day_rate?: number | string | null;
};

function numeric(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function calculateShiftHours(post: ShiftPostForAmount) {
  if (!post.starts_at || !post.ends_at) return null;
  const start = new Date(post.starts_at).getTime();
  const end = new Date(post.ends_at).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return Math.max(1, Math.round(((end - start) / 3_600_000) * 10) / 10);
}

export function calculateShiftAgreedAmount(post: ShiftPostForAmount, application: ShiftApplicationForAmount) {
  const dayRate = numeric(application.proposed_day_rate) ?? numeric(post.business_preferred_day_rate);
  if (dayRate) return dayRate;

  const hourlyRate = numeric(application.proposed_hourly_rate) ?? numeric(post.business_preferred_hourly_rate);
  const hours = calculateShiftHours(post);
  if (hourlyRate === null || hours === null) return null;
  return Math.round(hourlyRate * hours * 100) / 100;
}
