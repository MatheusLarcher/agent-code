import { describe, expect, it } from 'vitest'
import {
  buildDesktopCommand, desktopEntryDirs, linuxBrowserCommand, parseDesktopExec, splitExec, validDesktopId,
  type LinuxBrowserDeps
} from './linuxDesktopEntry'

const URL_ = 'file:///home/u/plano/mockup.html'

describe('desktop entry do navegador padrão (Linux)', () => {
  it('pastas do XDG: data home, data dirs (padrão /usr/local/share:/usr/share) e flatpak', () => {
    expect(desktopEntryDirs({}, '/home/u')).toEqual([
      '/home/u/.local/share/applications',
      '/usr/local/share/applications',
      '/usr/share/applications',
      '/var/lib/flatpak/exports/share/applications',
      '/home/u/.local/share/flatpak/exports/share/applications'
    ])
    expect(desktopEntryDirs({ XDG_DATA_HOME: '/d', XDG_DATA_DIRS: '/a:rel:/b' }, '/home/u').slice(0, 3)).toEqual([
      '/d/applications', '/a/applications', '/b/applications'
    ])
  })

  it('Exec= só do [Desktop Entry], não das ações', () => {
    const c = '[Desktop Entry]\nName=Firefox\nExec=firefox %u\n[Desktop Action new-window]\nExec=firefox --new-window %u\n'
    expect(parseDesktopExec(c)).toBe('firefox %u')
    expect(parseDesktopExec('[Desktop Action x]\nExec=y\n')).toBeNull()
  })

  it('divide com aspas e escapes da especificação', () => {
    expect(splitExec('"/opt/My Browser/b" --a "x\\"y" %U')).toEqual(['/opt/My Browser/b', '--a', 'x"y', '%U'])
    expect(splitExec('a  ""  b')).toEqual(['a', '', 'b'])
  })

  it('troca %u/%U/%f/%F pela url uma vez, apaga os outros códigos, sem código acrescenta no fim', () => {
    expect(buildDesktopCommand('/usr/bin/google-chrome-stable %U', URL_)).toEqual({ exe: '/usr/bin/google-chrome-stable', args: [URL_] })
    expect(buildDesktopCommand('firefox %u %i %c', URL_)).toEqual({ exe: 'firefox', args: [URL_] })
    expect(buildDesktopCommand('chromium --flag', URL_)).toEqual({ exe: 'chromium', args: ['--flag', URL_] })
    expect(buildDesktopCommand('flatpak run --file-forwarding org.mozilla.firefox @@u %u @@', URL_)?.args).toEqual([
      'run', '--file-forwarding', 'org.mozilla.firefox', '@@u', URL_, '@@'
    ])
    expect(buildDesktopCommand('   ', URL_)).toBeNull()
  })

  it('id do .desktop: só nome simples', () => {
    expect(validDesktopId('firefox.desktop\n')).toBe('firefox.desktop')
    expect(validDesktopId('../../etc/x.desktop')).toBeNull()
    expect(validDesktopId('a/b.desktop')).toBeNull()
    expect(validDesktopId('')).toBeNull()
  })

  it('acha o .desktop na primeira pasta que tem e monta o comando; sem padrão ou sem arquivo, null', async () => {
    const files: Record<string, string> = { '/usr/share/applications/firefox.desktop': '[Desktop Entry]\nExec=firefox %u\n' }
    const deps = (id: string | null): LinuxBrowserDeps => ({
      env: {},
      home: '/home/u',
      defaultBrowserId: async () => id,
      readFile: async (p) => {
        if (files[p] === undefined) throw new Error('ENOENT')
        return files[p]
      }
    })
    expect(await linuxBrowserCommand(URL_, deps('firefox.desktop'))).toEqual({ exe: 'firefox', args: [URL_] })
    expect(await linuxBrowserCommand(URL_, deps(null))).toBeNull()
    expect(await linuxBrowserCommand(URL_, deps('brave.desktop'))).toBeNull()
    expect(await linuxBrowserCommand(URL_, { ...deps('x'), defaultBrowserId: async () => { throw new Error('sem xdg-utils') } })).toBeNull()
  })
})
