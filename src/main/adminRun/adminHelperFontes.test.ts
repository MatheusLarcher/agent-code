import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADMIN_HELPER_PATH, ADMIN_POLKIT_ACTION } from './adminRunLinux'

/**
 * As fontes do ajudante root e da ação polkit (resources/linux/admin). Não rodam
 * aqui (Windows, sem root): o teste prende as validações e o vínculo com as
 * constantes do app, para nenhuma delas sumir sem alguém ver.
 */
const pasta = path.resolve(__dirname, '../../../resources/linux/admin')
const helper = readFileSync(path.join(pasta, 'admin-helper'), 'utf8')
const policy = readFileSync(path.join(pasta, `${ADMIN_POLKIT_ACTION}.policy`), 'utf8')

describe('ajudante de administrador (fonte)', () => {
  it('é bash com LF (CRLF quebraria como root no Linux)', () => {
    expect(helper.startsWith('#!/bin/bash\n')).toBe(true)
    expect(helper).not.toContain('\r')
  })

  it('só roda como root vindo do pkexec, com PATH fixo', () => {
    expect(helper).toContain('[ "$(id -u)" = 0 ]')
    expect(helper).toMatch(/quem="\$\{PKEXEC_UID:-\}"/)
    expect(helper).toMatch(/^PATH=\/usr\/local\/sbin:/m)
  })

  it('run: absoluto, sem link, arquivo comum, dono = quem chamou, conferido pelo descritor aberto', () => {
    expect(helper).toContain('[[ "$script" == /* ]]')
    expect(helper).toContain('[ ! -L "$script" ]')
    expect(helper).toContain('[ -f "$script" ]')
    expect(helper).toContain('[ "${antes##*:}" = "$quem" ]')
    expect(helper).toContain('[ "$antes" = "$depois" ]')
    expect(helper).toContain('/bin/bash /dev/fd/3')
  })

  it('enable/disable: uid numérico, só o próprio usuário, nunca o root', () => {
    expect(helper).toContain('[[ "$uid" =~ ^[0-9]+$ ]]')
    expect(helper).toContain('[ "$uid" = "$quem" ]')
    expect(helper).toContain('[ "$uid" != 0 ]')
  })

  it('a regra libera só esta ação, só este usuário, só sessão local e ativa', () => {
    expect(helper).toContain(`readonly ACAO='${ADMIN_POLKIT_ACTION}'`)
    expect(helper).toContain('action.id == "$ACAO" && subject.user == "$nome" && subject.local && subject.active')
  })
})

describe('ação polkit (fonte)', () => {
  it('mesmo id e caminho do app; padrão: senha de administrador toda vez, nada para sessão inativa ou remota', () => {
    expect(policy).toContain(`<action id="${ADMIN_POLKIT_ACTION}">`)
    expect(policy).toContain(`<annotate key="org.freedesktop.policykit.exec.path">${ADMIN_HELPER_PATH}</annotate>`)
    expect(policy).toContain('<allow_any>no</allow_any>')
    expect(policy).toContain('<allow_inactive>no</allow_inactive>')
    expect(policy).toContain('<allow_active>auth_admin</allow_active>')
  })
})
