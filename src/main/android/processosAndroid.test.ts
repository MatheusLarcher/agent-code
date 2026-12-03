import { describe, expect, it } from 'vitest'
import { killTreePlan, unzipFailureMessage } from './processosAndroid'

describe('processos das ferramentas do Android por sistema', () => {
  it('Windows: taskkill /T /F (como antes); Linux: o grupo inteiro (pid negativo); Mac: só o filho', () => {
    expect(killTreePlan(321, 'win32')).toEqual({ kind: 'taskkill', args: ['/pid', '321', '/T', '/F'] })
    expect(killTreePlan(321, 'linux')).toEqual({ kind: 'grupo', pid: -321 })
    expect(killTreePlan(321, 'darwin')).toEqual({ kind: 'filho' })
  })

  it('sem o programa unzip: diz o que instalar; outra falha: a mensagem de antes', () => {
    expect(unzipFailureMessage('/t/a.zip', 'Error: spawn unzip ENOENT', 'linux')).toMatch(/sudo apt install unzip/)
    expect(unzipFailureMessage('/t/a.zip', 'End-of-central-directory signature not found', 'linux')).toBe(
      'Falha ao extrair /t/a.zip: End-of-central-directory signature not found'
    )
    expect(unzipFailureMessage('C:\\a.zip', 'erro', 'win32')).toBe('Falha ao extrair C:\\a.zip: erro')
  })
})
