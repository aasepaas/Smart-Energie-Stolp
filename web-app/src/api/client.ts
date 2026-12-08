// API client (component 'API client' in C4 3.1): the only way to the Frontend API.
//
// Demo version: there is no login form yet. The client logs in once with the demo
// account from .env.local (VITE_DEMO_EMAIL, VITE_DEMO_PASSWORD), keeps the access token
// in memory and adds it to every request. On a 401 (expired token) it logs in again
// once. The Authentication component replaces this with a real login later.

import { texts } from '../texts'
import type {
  Advice,
  Appliance,
  ApplianceUpdate,
  CommunityForecastBucket,
  LatestForecastDay,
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

let token: string | null = null
let pendingLogin: Promise<string> | null = null

/** Forget the token (used by the tests). */
export function resetSession(): void {
  token = null
  pendingLogin = null
}

async function login(): Promise<string> {
  const email = import.meta.env.VITE_DEMO_EMAIL
  const password = import.meta.env.VITE_DEMO_PASSWORD
  if (!email || !password) throw new ApiError(0, texts.errors.noDemoAccount)
  const response = await send(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (response.status === 401) throw new ApiError(401, texts.errors.loginFailed)
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response))
  const body = (await response.json()) as { access_token: string }
  return body.access_token
}

/** One login at a time, shared by all requests that need a token. */
function accessToken(): Promise<string> {
  if (token) return Promise.resolve(token)
  pendingLogin ??= login()
    .then((value) => (token = value))
    .finally(() => (pendingLogin = null))
  return pendingLogin
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const bearer = await accessToken()
    const response = await send(`${BASE}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${bearer}` },
    })
    if (response.status === 401 && attempt === 0) {
      token = null // expired: log in again and retry once
      continue
    }
    if (!response.ok) throw new ApiError(response.status, await errorMessage(response))
    return (response.status === 204 ? undefined : await response.json()) as T
  }
}

// ---------- Requests as a participant (with their own token) ----------

export interface ParticipantLogin {
  access_token: string
  user: { id: string; role: string; participant_id: string | null }
}

/** Real login of a participant; null when the e-mail address or password is wrong. */
export async function loginAs(email: string, password: string): Promise<ParticipantLogin | null> {
  const response = await send(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (response.status === 401 || response.status === 422) return null
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response))
  return (await response.json()) as ParticipantLogin
}

/** A participant's reaction to an advice: they plan to follow it, or not (null withdraws). */
export async function giveFeedback(participantToken: string, adviceId: string,
  feedback: 'accepted' | 'rejected' | null): Promise<Advice> {
  const response = await send(`${BASE}/advice/${encodeURIComponent(adviceId)}/feedback`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${participantToken}` },
    body: JSON.stringify({ feedback }),
  })
  if (response.status === 401) throw new ApiError(401, texts.participantPage.sessionExpired)
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response))
  return (await response.json()) as Advice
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

  /** Advice of one participant, or of all participants (administrator) without participantId. */
  advice(participantId: string | undefined, startDate: string, endDate: string) {
    const query = new URLSearchParams({
      start_date: startDate, end_date: endDate, ...(participantId ? { participant_id: participantId } : {}),
    })
    return request<Advice[]>(`/advice?${query}`)
  },
}
