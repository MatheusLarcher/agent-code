// Parte do ponta a ponta do suporte: "confiar neste PC". A confiança foi criada no começo
// do teste (Permitir + Confiar); aqui o mesmo técnico volta sem clique do cliente, o segredo
// errado cai na pergunta normal e o Desativar derruba a sessão e avisa o técnico.

/** Presença do relay: em quais dos códigos o exe conectado confia neste técnico. */
async function presenca(base, credencial, codigo) {
  const resposta = await fetch(`${base}/suporte/presenca`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: credencial.id, segredo: credencial.segredo, codigos: [codigo] })
  })
  return (await resposta.json()).online ?? []
}

export async function casoDaConfianca(ctx) {
  const { base, suporte, codigo, janela, exePid, parear, credencial, pcTecnico, campos, clicar, controle, ate, confere, ok, assinarEventos, conectar, textoDe } = ctx
  const naTela = (trecho, oQue) => ate(async () => (await campos(janela.id)).includes(trecho), oQue)

  confere((await presenca(base, credencial, codigo)).includes(codigo), 'a presença não achou o exe que confia neste técnico')

  // Segredo errado: a pergunta de sempre, e o cliente decide.
  const final = credencial.segredo.endsWith('A') ? 'B' : 'A'
  const errado = parear(codigo, { id: credencial.id, segredo: credencial.segredo.slice(0, -1) + final })
  await naTela('Permitir', 'o segredo errado cair na pergunta normal')
  confere(suporte.sessoes.size === 0, 'segredo errado abriu sessão')
  await clicar(janela.id, 'Recusar')
  confere((await errado).status === 403, 'a recusa ao segredo errado não chegou ao técnico')
  ok('segredo errado cai na pergunta normal do cliente')

  // Segredo certo: entra sem nenhum clique, só com o que o cliente marcou.
  const certo = await parear(codigo, credencial)
  confere(certo.status === 200, `o técnico de confiança não entrou sem clique (${certo.status})`)
  const { sessao, token } = await certo.json()
  const { eventos, parar } = await assinarEventos(sessao, token)
  await naTela('Suporte ativo', 'a janela mostrar a sessão que entrou sem perguntar')
  const aviso = await ate(async () => (await controle('list_windows')).find((item) => item.processId === exePid && item.title === 'Aviso do Agent Code Suporte'),
    'o aviso de canto aparecer')
  confere((await campos(aviso.id)).includes(`${pcTecnico} entrou neste computador`), 'o aviso de canto não diz quem entrou')
  const cliente = await conectar(sessao, token)
  const { recursos } = JSON.parse(textoDe(await cliente.callTool({ name: 'remoto_info', arguments: {} })))
  confere(recursos.tela === 'ligado' && recursos.comandos === 'ligado' && recursos.arquivos === 'ligado' && recursos.chrome === 'travado',
    `recursos de quem entrou sem perguntar: ${JSON.stringify(recursos)}`)
  confere((await campos(janela.id)).includes('último acesso hoje'), 'a faixa não mostra o último acesso')
  ok('com o segredo certo o técnico de confiança entra sem clique, só com os recursos marcados, e o cliente vê o aviso de canto')

  // Desativar: um clique, a sessão daquele PC cai e o técnico é avisado.
  await clicar(janela.id, `Desativar ${pcTecnico}`)
  await ate(() => eventos.some((evento) => evento.evento === 'confianca' && evento.confianca?.estado === 'desligada' && evento.confianca.pc === pcTecnico),
    'o aviso de confiança desligada')
  await ate(() => suporte.sessoes.size === 0, 'o Desativar derrubar a sessão')
  await ate(async () => !(await campos(janela.id)).includes('Acesso Sem Perguntar Ativo'), 'a faixa sumir')
  confere(!(await presenca(base, credencial, codigo)).includes(codigo), 'a presença ainda acha o exe depois do Desativar')
  parar()
  await cliente.close().catch(() => {})
  ok('Desativar derruba a sessão daquele PC, avisa o técnico e tira a faixa')

  const depois = parear(codigo, credencial)
  await naTela('Permitir', 'depois do Desativar o técnico voltar a pedir')
  await clicar(janela.id, 'Recusar')
  confere((await depois).status === 403, 'depois do Desativar o técnico entrou sem perguntar')
  ok('depois do Desativar o mesmo técnico volta a precisar do Permitir')
}
