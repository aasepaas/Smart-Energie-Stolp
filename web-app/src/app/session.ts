// Who is logged in, in this browser tab. Demo only: there is no login check yet.
// Two separate sessions: the administrator area and the participant area (an
// administrator can open a participant's screen without logging out of the admin area).
// sessionStorage can be unavailable (private mode, blocked storage), so every access is
// wrapped and falls back to memory (the session then lasts until the next reload).

import { createContext, useContext } from 'react'
import type { Participant } from '../api/types'

const PARTICIPANT_KEY = 'ses-demo-participant'
const ADMIN_KEY = 'ses-demo-admin'
const TOKEN_KEY = 'ses-participant-token'
const memory = new Map<string, string>()

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key) ?? memory.get(key) ?? null
  } catch {
    return memory.get(key) ?? null
  }
}

function write(key: string, value: string | null): void {
  if (value) memory.set(key, value)
  else memory.delete(key)
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    // not available: the memory copy is used
  }
}

export function loadSession(): string | null {
  return read(PARTICIPANT_KEY)
}

export function saveSession(participantId: string | null): void {
  write(PARTICIPANT_KEY, participantId)
}

/** The participant's own access token, after a real login (needed to react to advice). */
export function loadParticipantToken(): string | null {
  return read(TOKEN_KEY)
}

export function saveParticipantToken(token: string | null): void {
  write(TOKEN_KEY, token)
}

export function loadAdminSession(): boolean {
  return read(ADMIN_KEY) === 'yes'
}

export function saveAdminSession(loggedIn: boolean): void {
  write(ADMIN_KEY, loggedIn ? 'yes' : null)
}

/** Demo rule: the demo administrator account (VITE_DEMO_EMAIL) and addresses like
 * admin@... or beheerder@... open the administrator area; everything else a participant. */
export function isAdminEmail(email: string, adminEmail = import.meta.env.VITE_DEMO_EMAIL ?? ''): boolean {
  const normalized = email.trim().toLowerCase()
  const local = normalized.split('@')[0]
  return (adminEmail !== '' && normalized === adminEmail.trim().toLowerCase())
    || local === 'admin' || local.startsWith('beheer')
}

/** The participant for a login e-mail address: "p02@example.org" is P02, otherwise the
 * first participant with appliances (and so advice), otherwise the first participant. */
export function participantForEmail(email: string, participants: Participant[],
  withAppliances: Set<string>): Participant | null {
  const local = email.trim().toLowerCase().split('@')[0]
  return participants.find((p) => p.name.toLowerCase().split(' ')[0] === local)
    ?? participants.find((p) => withAppliances.has(p.id))
    ?? participants[0]
    ?? null
}

export interface ParticipantContextValue {
  participant: Participant
  today: string // yyyy-mm-dd: the day the screen pretends it is, after the forecast run
  setToday: (day: string) => void
}

export const ParticipantContext = createContext<ParticipantContextValue | null>(null)

export function useParticipant(): ParticipantContextValue {
  const value = useContext(ParticipantContext)
  if (!value) throw new Error('useParticipant outside ParticipantLayout')
  return value
}
