// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MERGE_CONFLICT_MESSAGE, mergeConflictReminder, newMergeConflictState, noteMergeConflictTurn } from './mergeConflictHint'

const bash = (command: string): { command: string } => ({ command })

describe('lembrete do conflito no git', () => {
  it('merge com conflito (resposta do Bash ou erro do PowerShell) traz a regra de juntar os dois lados', () => {
    const s = newMergeConflictState()
    const out = { stdout: 'Auto-merging src/App.tsx\nCONFLICT (content): Merge conflict in src/App.tsx\nAutomatic merge failed; fix conflicts and then commit the result.', stderr: '' }
    expect(mergeConflictReminder(s, 'Bash', bash('git merge origin/homol'), out)).toBe(MERGE_CONFLICT_MESSAGE)
    expect(MERGE_CONFLICT_MESSAGE).toMatch(/AskUserQuestion/)

    const ps = newMergeConflictState()
    expect(mergeConflictReminder(ps, 'PowerShell', bash('git pull'), 'Exit code 1\nCONFLICT (add/add): Merge conflict in a.css')).toBe(MERGE_CONFLICT_MESSAGE)
  })

  it('ficar com um lado inteiro também lembra, mesmo sem conflito na saída', () => {
    for (const cmd of ['git checkout --theirs src/App.tsx', 'git merge -X ours origin/homol', 'git merge -s ours x', 'git restore --ours .', 'git merge --strategy-option=theirs x']) {
      expect(mergeConflictReminder(newMergeConflictState(), 'Bash', bash(cmd), ''), cmd).toBe(MERGE_CONFLICT_MESSAGE)
    }
  })

  it('fica quieto fora do git, sem conflito, em outra ferramenta e depois do 1º lembrete do turno', () => {
    const s = newMergeConflictState()
    expect(mergeConflictReminder(s, 'Bash', bash('git merge origin/homol'), 'Fast-forward')).toBeNull()
    expect(mergeConflictReminder(s, 'Bash', bash('grep -r "CONFLICT (" docs'), 'CONFLICT (content)')).toBeNull()
    expect(mergeConflictReminder(s, 'Read', { file_path: 'x' }, 'CONFLICT (content)')).toBeNull()
    expect(mergeConflictReminder(s, 'Bash', bash('git status'), 'Unmerged paths:\n  both modified: a.ts')).toBe(MERGE_CONFLICT_MESSAGE)
    expect(mergeConflictReminder(s, 'Bash', bash('git status'), 'Unmerged paths:\n  both modified: a.ts')).toBeNull()
    noteMergeConflictTurn(s)
    expect(mergeConflictReminder(s, 'Bash', bash('git status'), 'both modified: a.ts')).toBe(MERGE_CONFLICT_MESSAGE)
  })
})
