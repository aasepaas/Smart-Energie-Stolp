// Tab "Accounts" of the administrator area.

import { useCallback, useEffect, useState } from 'react'
import { api } from '../../../api/client'
import type { Participant, UserAccount } from '../../../api/types'
import { useAuth } from '../../../auth/AuthProvider'
import { errorText } from '../../../errors'
import { Accounts } from '../../../features/accounts/Accounts'
import { texts } from '../../../texts'
import { PageTitle } from '../../PageTitle'

export function AccountsPage() {
  const { user } = useAuth()
  const [data, setData] = useState<{ accounts: UserAccount[]; participants: Participant[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [accounts, participants] = await Promise.all([api.users(), api.participants()])
      setData({ accounts, participants })
      setError(null)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <main>
      <PageTitle title={texts.accountsPage.title} intro={texts.accountsPage.intro} />
      {error && <p className="banner" role="alert">{error}</p>}
      {!data || !user ? (
        !error && <p>{texts.common.loading}</p>
      ) : (
        <Accounts me={user} accounts={data.accounts} participants={data.participants} onChanged={load} />
      )}
    </main>
  )
}
