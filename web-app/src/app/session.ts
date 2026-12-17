// The participant area: which participant is shown and which day counts as today.
//
// A participant sees their own data (from their login). An administrator can look along
// with a participant ("Bekijk het scherm van deze deelnemer"); that participant is
// remembered in this browser tab. sessionStorage can be unavailable, so access is
// wrapped and falls back to memory.

import { createContext, useContext } from 'react'
import type { Participant } from '../api/types'

const PREVIEW_KEY = 'ses-preview-participant'
let previewInMemory: string | null = null

export function loadPreview(): string | null {
  try {
    return sessionStorage.getItem(PREVIEW_KEY) ?? previewInMemory
  } catch {
    return previewInMemory
  }
}

export function savePreview(participantId: string | null): void {
  previewInMemory = participantId
  try {
    if (participantId) sessionStorage.setItem(PREVIEW_KEY, participantId)
    else sessionStorage.removeItem(PREVIEW_KEY)
  } catch {
    // not available: the memory copy is used
  }
}

export interface ParticipantContextValue {
  participant: Participant
  today: string // yyyy-mm-dd: the day the screen pretends it is, after the forecast run
  setToday: (day: string) => void
  canRespond: boolean // only the participant themselves can react to advice
}

export const ParticipantContext = createContext<ParticipantContextValue | null>(null)

export function useParticipant(): ParticipantContextValue {
  const value = useContext(ParticipantContext)
  if (!value) throw new Error('useParticipant outside ParticipantLayout')
  return value
}
