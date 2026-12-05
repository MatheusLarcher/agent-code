import { z } from 'zod'
import { GithubChannels, type GithubLoginState, type GithubStatus } from '../../shared/github'
import type { GithubLogin } from './githubLogin'

export interface GithubIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  login: GithubLogin
}
const noArgs = z.tuple([])
const offline = (): GithubStatus => ({ configured: false, connected: false, autoAvailable: false })
const invalid = (): GithubLoginState => ({ phase: 'error', message: 'Pedido de conexão inválido.' })
/** Sem argumentos, token ou exceções na fronteira com a tela. */
export function registerGithubIpc({ ipcMain, login }: GithubIpcDeps): void {
  ipcMain.handle(GithubChannels.status, async (_e, ...args): Promise<GithubStatus> =>
    noArgs.safeParse(args).success ? login.status().catch(offline) : offline())
  ipcMain.handle(GithubChannels.loginStart, async (_e, ...args): Promise<GithubLoginState> =>
    noArgs.safeParse(args).success
      ? login.start().catch(() => ({ phase: 'error', message: 'Não deu para começar a conexão com o GitHub.' })) : invalid())
  ipcMain.handle(GithubChannels.loginCancel, (_e, ...args): void => {
    if (noArgs.safeParse(args).success) login.cancel()
  })
  ipcMain.handle(GithubChannels.loginState, (_e, ...args): GithubLoginState =>
    noArgs.safeParse(args).success ? login.current() : invalid())
  ipcMain.handle(GithubChannels.disconnect, async (_e, ...args): Promise<GithubStatus> =>
    noArgs.safeParse(args).success ? login.disconnect().catch(offline) : offline())
}
