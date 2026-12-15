import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { texts } from '../texts'
import { api, ApiError, changePassword, login, logout, refreshSession, request, resetSession,
  setSessionListener } from './client'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const user = { id: 'u', email: 'p02@example.org', role: 'participant', participant_id: 'p', must_change_password: false }
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  resetSession()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function calls(): string[] {
  return fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)
}

function authHeader(call: number): string | undefined {
  return (fetchMock.mock.calls[call][1]?.headers as Record<string, string> | undefined)?.Authorization
}

describe('login and session', () => {
  it('logs in and sends the token with every request', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { access_token: 'tok', user }))
      .mockResolvedValueOnce(json(200, []))
    await expect(login('p02@example.org', 'secret')).resolves.toMatchObject({ user })
    await request('/uploads')
    expect(calls()).toEqual(['POST /v1/auth/login', 'GET /v1/uploads'])
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ email: 'p02@example.org', password: 'secret' })
    expect(authHeader(1)).toBe('Bearer tok')
  })

  it('explains a wrong password and too many attempts', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { detail: 'Invalid email or password' }))
    await expect(login('a@b.nl', 'x')).rejects.toThrow(texts.login.wrong)
    fetchMock.mockResolvedValueOnce(json(429, { detail: 'Too many failed attempts' }))
    await expect(login('a@b.nl', 'x')).rejects.toThrow(texts.login.tooMany)
  })

  it('refreshes an expired token once with the cookie and retries', async () => {
    const listener = vi.fn()
    setSessionListener(listener)
    fetchMock
      .mockResolvedValueOnce(json(401, { detail: 'Token expired' }))
      .mockResolvedValueOnce(json(200, { access_token: 'new', user }))
      .mockResolvedValueOnce(json(200, { ok: true }))
    await expect(request('/uploads')).resolves.toEqual({ ok: true })
    expect(calls()).toEqual(['GET /v1/uploads', 'POST /v1/auth/refresh', 'GET /v1/uploads'])
    expect(authHeader(2)).toBe('Bearer new')
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ access_token: 'new' }))
  })

  it('ends the session when the refresh fails too', async () => {
    const listener = vi.fn()
    setSessionListener(listener)
    fetchMock
      .mockResolvedValueOnce(json(401, { detail: 'Token expired' }))
      .mockResolvedValueOnce(json(401, { detail: 'Refresh token missing' }))
    await expect(request('/uploads')).rejects.toThrow(texts.errors.sessionEnded)
    expect(listener).toHaveBeenCalledWith(null)
  })

  it('restores a session after a reload, or reports none', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { access_token: 'tok', user }))
    await expect(refreshSession()).resolves.toMatchObject({ user })
    fetchMock.mockResolvedValueOnce(json(401, {}))
    await expect(refreshSession()).resolves.toBeNull()
  })

  it('logs out on the server and forgets the token', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { access_token: 'tok', user }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(401, {}))
    await login('p02@example.org', 'secret')
    await logout()
    await expect(request('/uploads')).rejects.toBeInstanceOf(ApiError)
    expect(authHeader(2)).toBeUndefined()
  })

  it('changes the password and keeps the new token', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { access_token: 'changed', user }))
      .mockResolvedValueOnce(json(200, []))
    await changePassword('old password!', 'a new password')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)))
      .toEqual({ current_password: 'old password!', new_password: 'a new password' })
    await request('/uploads')
    expect(authHeader(1)).toBe('Bearer changed')
  })
})

describe('errors', () => {
  it('turns API errors into a readable message', async () => {
    fetchMock.mockResolvedValueOnce(json(409, { detail: 'This file was imported before' }))
    const error = await request('/uploads', { method: 'POST' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(409)
  })

  it('reports an unreachable API', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(request('/uploads')).rejects.toThrow(texts.errors.unreachable)
    fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }))
    await expect(request('/uploads')).rejects.toThrow(texts.errors.unreachable)
  })
})

describe('api', () => {
  it('asks for simultaneity per day with UTC timestamps', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { summary: {}, rows: [] }))
    await api.simultaneity(new Date('2026-03-15T23:00:00Z'), new Date('2026-04-12T22:00:00Z'))
    const url = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost')
    expect(url.pathname).toBe('/v1/simultaneity')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      start: '2026-03-15T23:00:00.000Z', end: '2026-04-12T22:00:00.000Z', bucket: 'day',
    })
  })

  it('uploads the file as multipart form data', async () => {
    fetchMock.mockResolvedValueOnce(json(202, { import_id: 'abc', status: 'running', file_name: 'a.csv' }))
    const file = new File(['meter_reference\n'], 'a.csv', { type: 'text/csv' })
    await expect(api.upload(file)).resolves.toMatchObject({ import_id: 'abc' })
    expect(((fetchMock.mock.calls[0][1]?.body as FormData).get('file') as File).name).toBe('a.csv')
  })

  it('sends feedback on advice', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { id: 'a1', feedback: 'accepted' }))
    await api.giveFeedback('a1', 'accepted')
    expect(calls()).toEqual(['PUT /v1/advice/a1/feedback'])
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ feedback: 'accepted' })
  })
})
