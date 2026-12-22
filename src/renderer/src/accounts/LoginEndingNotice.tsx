import { useEffect, useState } from 'react'
import type { ClaudeAccountView } from '@shared/claudeAccounts'
import { accountDisplayName, loginEnding } from './accountUsageView'
import './loginEndingNotice.css'

const CHECK_MS = 10 * 60_000
/** "Lembrar amanhã": o aviso daquela conta volta depois disso. */
const SNOOZE_MS = 24 * 3_600_000

/**
 * Avisa, até 3 dias antes, que o login de uma conta Claude vai acabar, com o
 * botão que o renova. Some enquanto o login está aberto no navegador (o painel
 * "Entrar no Claude" ocupa o mesmo canto).
 */
export function LoginEndingNotice({ accounts, onRenew }: {
  accounts: ClaudeAccountView[]
  onRenew: (account: ClaudeAccountView) => Promise<void>
}): JSX.Element | null {
  const [now, setNow] = useState(() => Date.now())
  const [snoozed, setSnoozed] = useState<Record<string, number>>({})
  const [renewing, setRenewing] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CHECK_MS)
    return () => clearInterval(timer)
  }, [])

  const ending = accounts
    .map((account, index) => ({ account, name: accountDisplayName(account, index), when: loginEnding(account, now) }))
    .filter(({ account, when }) => when && (snoozed[account.id] ?? 0) <= now)
  if (renewing || ending.length === 0) return null

  const renew = (account: ClaudeAccountView): void => {
    setRenewing(true)
    void onRenew(account).finally(() => setRenewing(false))
  }
  const snooze = (): void => {
    const until = Date.now() + SNOOZE_MS
    setSnoozed((prev) => ({ ...prev, ...Object.fromEntries(ending.map(({ account }) => [account.id, until])) }))
  }

  return (
    <section className="login-ending" role="status" aria-label="Login do Claude perto de vencer">
      {ending.map(({ account, name, when }) => (
        <div className="login-ending-row" key={account.id}>
          <p>
            <strong>O login da conta {name} {when}</strong>
            {account.email && account.email !== name && <span>{account.email}</span>}
          </p>
          <button type="button" className="btn primary" onClick={() => renew(account)}>Renovar agora</button>
        </div>
      ))}
      <div className="login-ending-foot">
        <span>O navegador abre para você entrar de novo.</span>
        <button type="button" className="btn ghost" onClick={snooze}>Lembrar amanhã</button>
      </div>
    </section>
  )
}
