// API client (component 'API client' in C4 3.1): the only way to the Frontend API.
//
// Every request carries the access token of the logged in user (kept in memory only,
// see src/auth). On a 401 the client asks for a new access token once with the
// HttpOnly refresh cookie (POST /v1/auth/refresh) and retries; when that fails too, the
// session is over and the app shows the login screen.

import { texts } from '../texts'
import type {
  Advice,
  Appliance,
  ApplianceUpdate,
  CommunityForecastBucket,
  LatestForecastDay,
  MeterQuality,
  NewUserAccount,
  UserAccount,
  Forecast,
  ImportRecord,
  Meter,
  NewAppliance,
  EnergyPrice,
  Participant,
  ParticipantReading,
  SavingsResponse,
  Tariffs,
  SimultaneityResponse,
  UploadAccepted,
} from './types'

const BASE = '/v1'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface CurrentUser {
  id: string
  email: string
  role: 'participant' | 'viewer' | 'administrator' | 'superadmin'
  participant_id: string | null
  must_change_password: boolean
}

export interface TokenResponse {
  access_token: string
  user: CurrentUser
}

let token: string | null = null
let pendingRefresh: Promise<TokenResponse | null> | null = null
let onSessionChange: (session: TokenResponse | null) => void = () => {}

/** The auth module listens here: a refreshed or ended session updates the app. */
export function setSessionListener(listener: (session: TokenResponse | null) => void): void {
  onSessionChange = listener
}

export function setAccessToken(value: string | null): void {
  token = value
}

/** Forget the token (logout, and the tests). */
export function resetSession(): void {
  token = null
  pendingRefresh = null
}

/** POST /auth/login. Wrong e-mail or password: 401; too many attempts: 429. */
export async function login(email: string, password: string): Promise<TokenResponse> {
  const response = await send(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (response.status === 401 || response.status === 422) throw new ApiError(401, texts.login.wrong)
  if (response.status === 429) throw new ApiError(429, texts.login.tooMany)
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response))
  const session = (await response.json()) as TokenResponse
  token = session.access_token
  return session
}

/** A new access token from the refresh cookie; null when there is no valid session. */
export function refreshSession(): Promise<TokenResponse | null> {
  pendingRefresh ??= send(`${BASE}/auth/refresh`, { method: 'POST' })
    .then(async (response) => {
      if (!response.ok) return null
      const session = (await response.json()) as TokenResponse
      token = session.access_token
      return session
    })
    .catch(() => null)
    .finally(() => (pendingRefresh = null))
  return pendingRefresh
}

export async function logout(): Promise<void> {
  token = null
  await send(`${BASE}/auth/logout`, { method: 'POST' }).catch(() => undefined)
}

/** Change your own password; returns the new session (must_change_password cleared). */
export async function changePassword(currentPassword: string, newPassword: string): Promise<TokenResponse> {
  const session = await request<TokenResponse>('/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  })
  token = session.access_token
  return session
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await send(`${BASE}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    })
    if (response.status === 401 && attempt === 0) {
      const session = await refreshSession() // expired: try the refresh cookie once
      onSessionChange(session)
      if (session) continue
      throw new ApiError(401, texts.errors.sessionEnded)
    }
    if (!response.ok) throw new ApiError(response.status, await errorMessage(response))
    return (response.status === 204 ? undefined : await response.json()) as T
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new ApiError(0, texts.errors.unreachable)
  }
}

async function errorMessage(response: Response): Promise<string> {
  if ([502, 503, 504].includes(response.status) && !response.headers.get('content-type')?.includes('json')) {
    return texts.errors.unreachable // the dev proxy cannot reach the Frontend API
  }
  try {
    const body = (await response.json()) as { detail?: unknown }
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) {
      return body.detail.map((item: { msg?: string }) => item.msg ?? String(item)).join('; ')
    }
  } catch {
    // not JSON
  }
  return texts.errors.generic(response.status)
}

// ---------- Endpoints used by the pages ----------

type Bucket = 'quarter' | 'hour' | 'day' | 'month'

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

function period(start: Date, end: Date, extra: Record<string, string> = {}): string {
  return new URLSearchParams({ start: start.toISOString(), end: end.toISOString(), ...extra }).toString()
}

export const api = {
  // Community
  simultaneity(start: Date, end: Date, bucket: Bucket = 'day') {
    return request<SimultaneityResponse>(`/simultaneity?${period(start, end, { bucket })}`)
  },

  prices(start: Date, end: Date) {
    return request<EnergyPrice[]>(`/prices?${period(start, end)}`)
  },

  /** Tariffs of the price indication (the settings, or the defaults). */
  tariffs() {
    return request<Tariffs>('/tariffs')
  },

  /** Create or replace a system setting (administrators only). */
  putSetting(key: string, value: unknown) {
    return request<{ key: string; value: unknown; updated_at: string }>(
      `/settings/${encodeURIComponent(key)}`, json('PUT', { value }))
  },

  /** Price indication; with participantId also for that participant. */
  savings(start: Date, end: Date, participantId?: string) {
    const extra: Record<string, string> = participantId ? { participant_id: participantId } : {}
    return request<SavingsResponse>(`/savings?${period(start, end, extra)}`)
  },

  /** Per meter: completeness and missing periods in [start, end) (administrators only). */
  dataQuality(start: Date, end: Date) {
    return request<MeterQuality[]>(`/data-quality?${period(start, end)}`)
  },

  imports(limit = 10) {
    return request<ImportRecord[]>(`/uploads?limit=${limit}`)
  },

  importStatus(importId: string) {
    return request<ImportRecord>(`/uploads/${encodeURIComponent(importId)}`)
  },

  upload(file: File) {
    const form = new FormData()
    form.append('file', file)
    return request<UploadAccepted>('/uploads', { method: 'POST', body: form })
  },

  // Participants and meters
  participants() {
    return request<Participant[]>('/participants')
  },

  createParticipant(name: string) {
    return request<Participant>('/participants', json('POST', { name }))
  },

  renameParticipant(id: string, name: string) {
    return request<Participant>(`/participants/${id}`, json('PATCH', { name }))
  },

  deleteParticipant(id: string) {
    return request<void>(`/participants/${id}`, { method: 'DELETE' })
  },

  meters(unlinkedOnly = false) {
    return request<Meter[]>(`/meters${unlinkedOnly ? '?unlinked=true' : ''}`)
  },

  linkMeter(meterReference: string, participantId: string | null) {
    return request<Meter>(`/meters/${encodeURIComponent(meterReference)}/participant`,
      json('PUT', { participant_id: participantId }))
  },

  // Appliances and comfort limits
  appliances(participantId?: string) {
    return request<Appliance[]>(`/appliances${participantId ? `?participant_id=${participantId}` : ''}`)
  },

  createAppliance(appliance: NewAppliance) {
    return request<Appliance>('/appliances', json('POST', appliance))
  },

  updateAppliance(id: string, changes: ApplianceUpdate) {
    return request<Appliance>(`/appliances/${id}`, json('PATCH', changes))
  },

  deleteAppliance(id: string) {
    return request<void>(`/appliances/${id}`, { method: 'DELETE' })
  },

  // Data of one participant
  /** Readings of one participant, or of all participants (administrator) without participantId. */
  readings(participantId: string | undefined, start: Date, end: Date, bucket: Bucket = 'quarter') {
    const extra: Record<string, string> = { bucket, ...(participantId ? { participant_id: participantId } : {}) }
    return request<ParticipantReading[]>(`/readings?${period(start, end, extra)}`)
  },

  /** Day of the most recent forecast: "the coming forecast". */
  latestForecastDay() {
    return request<LatestForecastDay>('/forecasts/latest-day')
  },

  /** Expected solar surplus of the whole community (totals only, also for participants). */
  communityForecast(start: Date, end: Date, bucket: Bucket = 'hour') {
    return request<CommunityForecastBucket[]>(`/forecasts/community?${period(start, end, { bucket })}`)
  },

  forecasts(participantId: string, start: Date, end: Date) {
    return request<Forecast[]>(`/forecasts?${period(start, end, { participant_id: participantId })}`)
  },

  /** A participant's reaction to an advice: they plan to follow it, or not (null withdraws). */
  giveFeedback(adviceId: string, feedback: 'accepted' | 'rejected' | null) {
    return request<Advice>(`/advice/${encodeURIComponent(adviceId)}/feedback`, json('PUT', { feedback }))
  },

  // Accounts (administrators; administrator and superadmin accounts only for a superadmin)
  users() {
    return request<UserAccount[]>('/users')
  },

  createUser(account: NewUserAccount) {
    return request<UserAccount>('/users', json('POST', account))
  },

  updateUser(id: string, changes: Partial<NewUserAccount>) {
    return request<UserAccount>(`/users/${id}`, json('PATCH', changes))
  },

  deleteUser(id: string) {
    return request<void>(`/users/${id}`, { method: 'DELETE' })
  },

  /** Advice of one participant, or of all participants (administrator) without participantId. */
  advice(participantId: string | undefined, startDate: string, endDate: string) {
    const query = new URLSearchParams({
      start_date: startDate, end_date: endDate, ...(participantId ? { participant_id: participantId } : {}),
    })
    return request<Advice[]>(`/advice?${query}`)
  },
}
