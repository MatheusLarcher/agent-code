import './skillCatalog.css'
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { SKILL_CATEGORIES, type AppConfig, type SkillCatalogConfig, type SkillTier, type SkillTierRow } from '@shared/ipc'
import { ipcErrorMessage } from '../ipcError'
import { SkillRepetidas } from './SkillRepetidas'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  /** Grava só o campo alterado (o patchConfig do SettingsModal). */
  patchConfig: (patch: { skillCatalog: Partial<SkillCatalogConfig> }) => Promise<void>
}

/** Nível pelo que acontece com a skill, não pelo nome técnico. */
const TIER_LABEL: Record<SkillTier, string> = { high: 'Inteira no pedido', medium: 'Na lista', low: 'Guardada' }
const fold = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const CATEGORIA_MAX = 40

type Escolha = { tier: SkillTier; category: string }

/**
 * Aba Skills: o interruptor do catálogo em níveis (desligado = como antes) e as skills agrupadas por
 * categoria, com o nível de cada uma. Categorias novas são criadas aqui e ficam no banco, com o resto
 * das configurações. Regra (pedido do usuário, 02/12): toda categoria mantém pelo menos uma skill
 * fora de "Guardada", para nenhum tipo de trabalho ficar sem skill na lista.
 */
export function SkillCatalogSection({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const [rows, setRows] = useState<SkillTierRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [novaCategoria, setNovaCategoria] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)

  // `leitura` sobe depois de juntar skills repetidas: a lista relê o disco.
  const [leitura, setLeitura] = useState(0)
  useEffect(() => {
    let alive = true
    window.api
      .skillTierList()
      .then((list) => alive && setRows(list))
      .catch((e) => alive && setError(ipcErrorMessage(e, 'erro desconhecido')))
    return () => {
      alive = false
    }
  }, [leitura])

  const overrides = cfg.skillCatalog.overrides
  const criadas = cfg.skillCatalog.categorias ?? []
  const current = (row: SkillTierRow): Escolha => overrides[row.name] ?? { tier: row.defaultTier, category: row.defaultCategory }

  // De fábrica primeiro, depois as criadas (mesmo vazias, para receber skills) e as que algum ajuste antigo usa.
  const categorias = useMemo(() => {
    const usadas = (rows ?? []).map((r) => current(r).category)
    return [...new Set<string>([...SKILL_CATEGORIES, ...criadas, ...usadas])]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, criadas, overrides])

  const grupos = useMemo(() => {
    const q = fold(filter.trim())
    const visiveis = (rows ?? []).filter((r) => !q || fold(r.name).includes(q) || fold(current(r).category).includes(q))
    return categorias
      .map((categoria) => ({ categoria, skills: visiveis.filter((r) => current(r).category === categoria) }))
      .filter((g) => g.skills.length > 0 || (!q && criadas.includes(g.categoria)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, categorias, overrides])

  const setTiered = (tiered: boolean): void => {
    setCfg((c) => ({ ...c, skillCatalog: { ...c.skillCatalog, tiered } }))
    void patchConfig({ skillCatalog: { tiered } })
  }

  /** Skills da categoria que continuam na lista (fora de "Guardada"). */
  const naLista = (categoria: string, sem?: string): number =>
    (rows ?? []).filter((r) => r.name !== sem && current(r).category === categoria && current(r).tier !== 'low').length

  // Ajuste igual ao padrão do índice sai do mapa: "voltar ao padrão" é só escolher o padrão.
  const choose = (row: SkillTierRow, next: Escolha): void => {
    const antes = current(row)
    const saiDaLista = antes.tier !== 'low' && (next.tier === 'low' || next.category !== antes.category)
    if (saiDaLista && naLista(antes.category, row.name) === 0) {
      setAviso(`${antes.category} precisa de pelo menos uma skill na lista. Ponha outra na lista antes de tirar ${row.name}.`)
      return
    }
    setAviso(null)
    const mapa = { ...overrides }
    if (next.tier === row.defaultTier && next.category === row.defaultCategory) delete mapa[row.name]
    else mapa[row.name] = next
    setCfg((c) => ({ ...c, skillCatalog: { ...c.skillCatalog, overrides: mapa } }))
    void patchConfig({ skillCatalog: { overrides: mapa } })
  }

  const criarCategoria = (): void => {
    const nome = novaCategoria.trim().slice(0, CATEGORIA_MAX)
    if (!nome) return
    if (categorias.some((c) => fold(c) === fold(nome))) {
      setAviso(`A categoria ${nome} já existe.`)
      return
    }
    const lista = [...criadas, nome]
    setAviso(null)
    setNovaCategoria('')
    setCfg((c) => ({ ...c, skillCatalog: { ...c.skillCatalog, categorias: lista } }))
    void patchConfig({ skillCatalog: { categorias: lista } })
  }

  return (
    <>
      <section className={`settings-section settings-switch-section ${cfg.skillCatalog.tiered ? 'on' : ''}`}>
        <label className="settings-switch-row">
          <span className="settings-switch-text">
            <strong>Catálogo de skills em níveis</strong>
            <span className="settings-desc">
              Em vez de mandar todas as skills ao modelo em todo pedido: as de nível alto vão inteiras no prompt, as de
              nível médio como hoje e as de nível baixo só o nome, por categoria — o agente acha a de nível baixo por uma busca e lê o SKILL.md. Liga
              também as skills da curadoria do ECC. Desligado, tudo fica como antes. Vale para as conversas novas.
            </span>
          </span>
          <input className="switch-input" type="checkbox" checked={cfg.skillCatalog.tiered} onChange={(e) => setTiered(e.target.checked)} />
          <span className="switch-visual" aria-hidden="true" />
        </label>
      </section>

      <SkillRepetidas onMudou={() => setLeitura((n) => n + 1)} />

      <section className="settings-section">
        <div className="settings-row">
          <span>
            <strong>Skills por categoria</strong>
            <span className="settings-desc">
              &quot;Na lista&quot; vai ao agente a cada mensagem; &quot;Guardada&quot; fica instalada e é achada quando alguém pede.
              Cada categoria mantém pelo menos uma na lista. Skill nova entra na lista até você classificar.
            </span>
          </span>
          <input className="settings-input" type="search" placeholder="Filtrar skills" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <form
          className="skill-cat-nova"
          onSubmit={(e) => {
            e.preventDefault()
            criarCategoria()
          }}
        >
          <input
            className="settings-input"
            aria-label="Nome da nova categoria"
            placeholder="Nova categoria (ex.: Revisão de código)"
            maxLength={CATEGORIA_MAX}
            value={novaCategoria}
            onChange={(e) => setNovaCategoria(e.target.value)}
          />
          <button type="submit" className="btn ghost" disabled={!novaCategoria.trim()}>
            Criar categoria
          </button>
        </form>
        {aviso && (
          <span className="settings-warn" role="alert">
            {aviso}
          </span>
        )}
        {error && <span className="settings-warn" role="alert">Não foi possível listar as skills: {error}</span>}
        {!rows && !error && <span className="settings-hint">Lendo as skills…</span>}
        {rows &&
          grupos.map(({ categoria, skills }) => {
            const ativas = skills.filter((r) => current(r).tier !== 'low').length
            return (
              <div className="skill-cat" key={categoria}>
                <h4 className="skill-cat-head">
                  <span>{categoria}</span>
                  <small>
                    {skills.length === 0 ? 'nenhuma skill ainda' : `${ativas} na lista · ${skills.length - ativas} guardada${skills.length - ativas === 1 ? '' : 's'}`}
                  </small>
                </h4>
                {skills.length > 0 && (
                  <table className="skill-tier-table">
                    <tbody>
                      {skills.map((row) => {
                        const value = current(row)
                        return (
                          <tr key={row.name} aria-label={row.name}>
                            <td title={row.description}>
                              <code>{row.name}</code>
                              {row.fromEcc && <span className="skill-tier-badge">ECC</span>}
                              {overrides[row.name] && <span className="skill-tier-badge on">ajustada</span>}
                            </td>
                            <td>
                              <select
                                className="settings-input"
                                aria-label={`Nível de ${row.name}`}
                                value={value.tier}
                                onChange={(e) => choose(row, { ...value, tier: e.target.value as SkillTier })}
                              >
                                {(['high', 'medium', 'low'] as SkillTier[]).map((t) => (
                                  <option key={t} value={t}>
                                    {TIER_LABEL[t]}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <select
                                className="settings-input"
                                aria-label={`Categoria de ${row.name}`}
                                value={value.category}
                                onChange={(e) => choose(row, { ...value, category: e.target.value })}
                              >
                                {categorias.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )
          })}
      </section>
    </>
  )
}
