// Response shapes of the Frontend API (see services/frontend-api/README.md).

export interface SimultaneityBucket {
  ts: string
  total_to_grid_kwh: number
  total_from_grid_kwh: number
  shared_kwh: number
  simultaneity: number | null
  meter_count: number
  quarter_count: number
}

export interface SimultaneityTotals {
  total_to_grid_kwh: number
  total_from_grid_kwh: number
  shared_kwh: number
  simultaneity: number | null
  quarter_count: number
}

export interface SimultaneityResponse {
  summary: SimultaneityTotals
  rows: SimultaneityBucket[]
}

export type ImportStatus = 'running' | 'succeeded' | 'failed'

export interface ImportRecord {
  id: string
  file_name: string
  status: ImportStatus
  period_start: string | null
  period_end: string | null
  row_count: number | null
  new_meter_count: number | null
  error_message: string | null
  started_at: string
}

export interface UploadAccepted {
  import_id: string
  status: string
  file_name: string
}

export type ApplianceCategory =
  | 'transport'
  | 'heat_pump'
  | 'air_conditioning'
  | 'washing_machine'
  | 'dishwasher'
  | 'tumble_dryer'
  | 'water_heater'
  | 'other'

export interface Participant {
  id: string
  name: string
  meter_references: string[]
}

export interface Meter {
  meter_reference: string
  participant_id: string | null
  last_reading_at: string | null
}

export interface Appliance {
  id: string
  participant_id: string
  category: ApplianceCategory
  name: string // what the participant calls it; unique per participant
  power_kw: number
  earliest_start: string // HH:MM:SS, local time
  latest_end: string
  min_run_minutes: number
}

export interface ComfortLimits {
  power_kw: number
  earliest_start: string
  latest_end: string
  min_run_minutes: number
}

export interface NewAppliance extends ComfortLimits {
  participant_id: string
  category: ApplianceCategory
  name: string
}

/** Fields of an appliance that can change; only an administrator may change the name. */
export type ApplianceUpdate = Partial<ComfortLimits> & { name?: string }

export interface ParticipantReading {
  participant_id: string
  ts: string
  to_grid_kwh: number
  from_grid_kwh: number
  shared_kwh: number | null
  quarter_count: number
}

export interface Forecast {
  participant_id: string
  ts: string
  run_date: string
  to_grid_p10: number | null
  to_grid_p50: number | null
  to_grid_p90: number | null
  from_grid_p10: number | null
  from_grid_p50: number | null
  from_grid_p90: number | null
  model_version: string
}

export interface Advice {
  id: string
  participant_id: string
  advice_date: string
  rank: number
  appliance_category: ApplianceCategory
  appliance_id: string | null // null when the appliance was deleted
  appliance_name: string | null
  suggested_start: string
  suggested_end: string
  impact: 'high' | 'medium' | 'low'
  expected_shared_kwh: number
  feedback: 'accepted' | 'rejected' | null
  measured_effect_kwh: number | null
}

export interface EnergyPrice {
  ts: string
  price_eur_per_kwh: number
}

export interface Savings {
  shared_kwh: number
  cost_dynamic_eur: number
  cost_stolp_eur: number
  saving_eur: number
}

export interface Tariffs {
  stolp_eur_per_kwh: number
  dynamic_surcharge_eur_per_kwh: number
}

export interface SavingsResponse {
  tariffs: Tariffs
  participant: Savings | null
  community: Savings
  quarters_without_price: number
}

export interface LatestForecastDay {
  day: string | null // yyyy-mm-dd, local day of the most recent forecast
}

/** Expected values for the whole community: the sum of all participants' P50. */
export interface CommunityForecastBucket {
  ts: string
  to_grid_kwh: number
  from_grid_kwh: number
  surplus_kwh: number
  participant_count: number
}

export interface Gap {
  start: string // first missing quarter
  end: string // end of the last missing quarter
  quarters: number
}

export interface MeterQuality {
  meter_reference: string
  participant_name: string | null
  first_reading: string
  last_reading: string
  expected_quarters: number
  present_quarters: number
  missing_quarters: number
  completeness: number
  gaps: Gap[]
}

export type Role = 'participant' | 'viewer' | 'administrator' | 'superadmin'

export interface UserAccount {
  id: string
  email: string
  role: Role
  participant_id: string | null
  must_change_password: boolean
}

export interface NewUserAccount {
  email: string
  password: string
  role: Role
  participant_id: string | null
  must_change_password?: boolean
}
