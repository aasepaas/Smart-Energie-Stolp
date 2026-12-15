// Account management: who can log in, with which role. An administrator manages
// participant and viewer accounts; a superadmin also administrator accounts (the
// Frontend API checks this again). New accounts and resets get a temporary password
// that the user changes at the next login.

import { useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import type { CurrentUser } from '../../api/client'
import type { Participant, Role, UserAccount } from '../../api/types'
import { assignableRoles, canManage } from '../../auth/roles'
import { errorText } from '../../errors'
import { texts } from '../../texts'
import { temporaryPassword } from './password'

interface Props {
  me: CurrentUser
  accounts: UserAccount[]
  participants: Participant[]
  onChanged: () => void
}

export function Accounts({ me, accounts, participants, onChanged }: Props) {
  const t = texts.accountsPage
  const [editing, setEditing] = useState<string | null>(null)
  const names = new Map(participants.map((p) => [p.id, p.name]))
  return (
    <>
      <NewAccount me={me} accounts={accounts} participants={participants} onCreated={onChanged} />

      <section aria-labelledby="accounts-title">
        <h2 id="accounts-title">{t.listTitle}</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{t.columns.email}</th>
                <th scope="col">{t.columns.role}</th>
                <th scope="col">{t.columns.participant}</th>
                <th scope="col">{t.columns.status}</th>
                <th scope="col"><span className="visually-hidden">{t.edit}</span></th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <AccountRows key={account.id} me={me} account={account} participants={participants}
                  participantName={account.participant_id ? names.get(account.participant_id) ?? null : null}
                  open={editing === account.id}
                  onToggle={() => setEditing(editing === account.id ? null : account.id)}
                  onChanged={onChanged} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function NewAccount({ me, accounts, participants, onCreated }: {
  me: CurrentUser
  accounts: UserAccount[]
  participants: Participant[]
  onCreated: () => void
}) {
  const t = texts.accountsPage
  const roles = assignableRoles(me.role)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>(roles[0] ?? 'participant')
  const [participantId, setParticipantId] = useState('')
  const [password, setPassword] = useState(() => temporaryPassword())
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const withAccount = new Set(accounts.map((a) => a.participant_id).filter(Boolean))

  async function create(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const created = await api.createUser({
        email: email.trim().toLowerCase(), password, role,
        participant_id: role === 'participant' ? participantId || null : null,
      })
      setStatus({ ok: true, text: t.created(created.email, password) })
      setEmail('')
      setParticipantId('')
      setPassword(temporaryPassword())
      onCreated()
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="new-account-title">
      <h2 id="new-account-title">{t.newTitle}</h2>
      <form className="account-form" onSubmit={create}>
        <label>
          <span className="field-label">{t.email}</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          <span className="field-label">{t.role}</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => <option key={r} value={r}>{texts.roles[r]}</option>)}
          </select>
          <span className="help">{t.roleHelp[role]}</span>
        </label>
        {role === 'participant' && (
          <label>
            <span className="field-label">{t.participant}</span>
            <select required value={participantId} onChange={(e) => setParticipantId(e.target.value)}>
              <option value="">{t.chooseParticipant}</option>
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{withAccount.has(p.id) ? ` (${t.participantHasAccount})` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span className="field-label">{t.tempPassword}</span>
          <span className="inline-field">
            <input type="text" className="mono" required minLength={12} value={password}
              onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="secondary" onClick={() => setPassword(temporaryPassword())}>
              {t.generate}
            </button>
          </span>
        </label>
        <div>
          <button type="submit" disabled={busy || !email.trim() || (role === 'participant' && !participantId)}>
            {t.create}
          </button>
        </div>
      </form>
      {status && (
        <p className={status.ok ? 'status status-done' : 'status status-error'} role="status">{status.text}</p>
      )}
    </section>
  )
}

function AccountRows({ me, account, participants, participantName, open, onToggle, onChanged }: {
  me: CurrentUser
  account: UserAccount
  participants: Participant[]
  participantName: string | null
  open: boolean
  onToggle: () => void
  onChanged: () => void
}) {
  const t = texts.accountsPage
  const own = account.id === me.id
  const manageable = canManage(me.role, account.role)
  return (
    <>
      <tr>
        <td>{account.email} {own && <span className="muted">{t.you}</span>}</td>
        <td>{texts.roles[account.role]}</td>
        <td>{participantName ?? '–'}</td>
        <td>{account.must_change_password
          ? <span className="badge badge-running">{t.mustChange}</span>
          : <span className="badge badge-succeeded">{t.active}</span>}</td>
        <td className="number">
          <button type="button" className="link-button" aria-expanded={open} onClick={onToggle}>
            {open ? t.close : t.edit}
          </button>
        </td>
      </tr>
      {open && (
        <tr className="edit-row">
          <td colSpan={5}>
            {own && me.role !== 'superadmin'
              ? <p className="muted">{t.ownAccount}</p>
              : manageable
                ? <EditAccount me={me} account={account} participants={participants} own={own} onChanged={onChanged} />
                : <p className="muted">{t.notYours}</p>}
          </td>
        </tr>
      )}
    </>
  )
}

function EditAccount({ me, account, participants, own, onChanged }: {
  me: CurrentUser
  account: UserAccount
  participants: Participant[]
  own: boolean
  onChanged: () => void
}) {
  const t = texts.accountsPage
  const [email, setEmail] = useState(account.email)
  const [role, setRole] = useState<Role>(account.role)
  const [participantId, setParticipantId] = useState(account.participant_id ?? '')
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  async function run(action: () => Promise<unknown>, text: string) {
    try {
      await action()
      setStatus({ ok: true, text })
      onChanged()
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) })
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    run(() => api.updateUser(account.id, {
      email: email.trim().toLowerCase(),
      ...(own ? {} : { role, participant_id: role === 'participant' ? participantId || null : null }),
    }), t.saved)
  }

  function resetPassword() {
    const password = temporaryPassword()
    run(() => api.updateUser(account.id, { password }), t.reset(password))
  }

  function remove() {
    if (window.confirm(t.confirmDelete(account.email))) run(() => api.deleteUser(account.id), '')
  }

  return (
    <form className="account-form" onSubmit={save}>
      <label>
        <span className="field-label">{t.email}</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        <span className="field-label">{t.role}</span>
        <select value={role} disabled={own} onChange={(e) => setRole(e.target.value as Role)}>
          {assignableRoles(me.role).map((r) => <option key={r} value={r}>{texts.roles[r]}</option>)}
        </select>
      </label>
      {role === 'participant' && (
        <label>
          <span className="field-label">{t.participant}</span>
          <select required value={participantId} disabled={own} onChange={(e) => setParticipantId(e.target.value)}>
            <option value="">{t.chooseParticipant}</option>
            {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <div className="form-actions">
        <button type="submit">{t.save}</button>
        {!own && <button type="button" className="secondary" onClick={resetPassword}>{t.resetPassword}</button>}
        {!own && <button type="button" className="secondary danger" onClick={remove}>{t.remove}</button>}
      </div>
      {own && <p className="muted small">{t.ownAccount}</p>}
      {status && status.text && (
        <p className={status.ok ? 'status status-done' : 'status status-error'} role="status">{status.text}</p>
      )}
    </form>
  )
}
