import type { ReloginResult } from '@shared/claudeAccounts'
import type { ToastType } from '../ui/UiProvider'

/** Abre o login de uma conta que já está na lista e conta o resultado ao usuário. */
export async function reloginWithNotice(
  notify: (tipo: ToastType, msg: string) => void,
  accountId: string,
  email?: string | null
): Promise<void> {
  notify('aviso', `Abrindo o navegador: entre com ${email ? `a conta ${email}` : 'essa conta Claude'}.`)
  const result = await window.api
    .claudeAccountsRelogin(accountId)
    .catch((): ReloginResult => ({ ok: false, reason: 'failed' }))
  if (result.ok) notify('sucesso', 'Login renovado.')
  else if (result.reason === 'wrong-account') {
    notify('erro', `Você entrou com ${result.got}, mas esta conta é ${result.expected}. Nada mudou. Troque de conta no navegador e tente de novo.`)
  } else if (result.reason === 'busy') {
    notify('aviso', 'Já existe um login em andamento. Termine-o no navegador e tente de novo.')
  } else notify('erro', 'O login não foi concluído. Tente de novo.')
}
