import { GithubChannels } from '../../shared/github'
import { chromeBridgeStatus } from '../chromeBridge/runtime'
import { chromeBridge } from '../chromeBridge/state'
import { loadConfig } from '../config'
import type { FetchLike } from './deviceFlow'
import { GithubLogin, githubClientId } from './githubLogin'

/**
 * Liga a sessão de login ao app de verdade: fetch global, ponte do Chrome só
 * com "Permitir controle do Chrome" ligado e a extensão conectada, e o evento
 * para a tela. Fora daqui o login não conhece Electron (testável sozinho).
 */
export function createGithubLogin(send: (channel: string, payload: unknown) => void): GithubLogin {
  return new GithubLogin({
    clientId: () => githubClientId(),
    fetchFn: ((url, init) => fetch(url, init)) as FetchLike,
    autoBridge: () => (loadConfig().chromeControlEnabled === true && chromeBridgeStatus().connected ? chromeBridge() : null),
    emit: (state) => send(GithubChannels.loginChanged, state)
  })
}
