# Sincronização em paralelo: banco deste PC + nuvem

Relatório da funcionalidade entregue na 0.1.209 (30/11/2026).

## O problema

Até a 0.1.208 o app usava **um banco por vez**. Em Configurações › Dados, ligar a
nuvem era uma *troca*: escolhia-se qual lado manter, o outro virava backup e o
app reiniciava. Os dois lados nunca se juntavam. Na prática:

- quem ligava a nuvem "perdia" da tela as conversas deste PC (ficavam guardadas,
  mas fora de vista) — foi o susto das pastas que sumiram;
- usar a nuvem deixava o app dependente da internet e mais lento a cada gravação;
- dois PCs só conversavam se os dois usassem a nuvem como banco principal.

O pedido: **os dois bancos em paralelo, sincronizando**.

## O que mudou para quem usa

Em **Configurações › Dados** apareceu o interruptor **"Sincronizar com a nuvem"**
(abaixo de "Usar PostgreSQL na nuvem"). Com ele ligado:

- o app **continua no banco deste PC** — rápido e funcionando sem internet;
- **o que muda aqui vai para a nuvem** uns 10 segundos depois;
- **o que outro PC mandou para a nuvem chega aqui** ao abrir o app, a cada
  10 minutos, ou na hora com o botão **"Sincronizar agora"**;
- **na primeira vez os dois lados se juntam**: o que só a nuvem tem desce, o que só
  este PC tem sobe;
- quando os dois mudam **a mesma coisa**, fica **a versão mais recente**;
- **o que é apagado não volta** do outro lado;
- abaixo do interruptor aparece a situação: "Em dia às 18:05 — 3 enviado(s)…",
  "Sincronizando…" ou o erro, que se resolve sozinho na rodada seguinte.

Para ligar é preciso ter a conexão da nuvem salva (host, usuário, senha). Não é
preciso trocar de banco nem reiniciar o app.

### O que sincroniza e o que não

| Vai junto | Fica só neste PC (de propósito) |
|---|---|
| Conversas e o histórico do agente (sessões) | Voz, caminhos das pastas, ponte do celular, chaves e segredos |
| Quadro do PO (cartões, eventos, prints) | Tarefas agendadas — rodariam nos dois PCs ao mesmo tempo |
| Memórias registradas no banco | Filas de trabalho (mensagens esperando envio, propostas de memória) |
| Tarefas do agente (passos, entregas, eventos) | Consumo de tokens — somar os dois lados dobraria a conta |
| Projetos e preferências globais | Histórico de contexto (o "raio-x" de cada turno) |

## Como funciona por dentro

Código em `src/main/persistence/cloudSync/`:

| Arquivo | Papel |
|---|---|
| `syncTables.ts` | A lista do que sincroniza, em ordem (pai antes de filho), e o registro dos apagados |
| `syncPlan.ts` | A regra de quem vence — pura, sem banco |
| `syncRun.ts` | Uma rodada: compara cada tabela e copia/apaga nos dois sentidos |
| `cloudSync.ts` | O serviço: quando rodar, as conexões, o estado para a tela |
| `src/renderer/src/ui/CloudSyncRow.tsx` | O interruptor e a linha de situação |

### Uma rodada, passo a passo

1. **Resumo por grupo.** Para cada tabela, cada lado diz, por grupo (por exemplo,
   por conversa): quantas linhas tem e quando mudou a mais nova (em microssegundos).
   É uma consulta barata.
2. **Só o que diverge é lido.** Grupos com o mesmo resumo nos dois lados são
   pulados. Nos que diferem, cada lado lista suas chaves com o "quando mudou" e as
   remoções anotadas.
3. **Plano.** Para cada chave vale o acontecimento mais recente: uma gravação de
   qualquer lado ou uma remoção de qualquer lado (empate fica com a remoção).
4. **Aplicação.** Copia em lotes de 100 linhas, e o destino só aceita se a linha
   que chega for mais nova que a dele. Um lote recusado é refeito linha a linha,
   para uma linha ruim não segurar as outras; a recusada tenta de novo na rodada seguinte.

Não há "marca d'água" nem relógio compartilhado: a rodada sempre compara o
estado real dos dois lados. Por isso rodar de novo é sempre seguro, e uma
gravação que terminou atrasada nunca é perdida.

### Detalhes que evitam estrago

- **Revisão do app nunca anda para trás.** As conversas têm um número de revisão
  que o app usa para não sobrescrever versão nova com velha. No conflito, a
  sincronização grava `maior(local, nuvem) + 1`.
- **Números de sequência ficam com o destino.** Colunas numeradas automaticamente
  (o `ordinal` dos eventos) não são copiadas: cada banco numera as suas.
- **Apagados anotados por gatilho.** Cada tabela sincronizada ganha um gatilho
  que anota a chave apagada em `agent_code_sync_tombstones`. As anotações de mais
  de 60 dias são podadas. Isso é criado só nos bancos que sincronizam (fora das
  migrations), então o app sem sincronização não carrega nada disso.
- **Schema diferente entre os lados.** Copia só as colunas que os dois lados têm;
  tabela que um lado ainda não tem é pulada.
- **A tela atualiza sozinha.** O que chega da nuvem passa pelo mesmo aviso de
  mudança que o app já usava entre PCs, então a conversa recebida aparece sem
  recarregar.

### Quando roda

- ao abrir o app (quando o banco local fica pronto);
- 10 segundos depois de uma mudança neste PC (junta uma rajada de gravações);
- a cada 10 minutos, para buscar o que outro PC mandou;
- no botão "Sincronizar agora".

Não roda mais vezes de propósito: cada consulta acorda o servidor da nuvem, e no
Neon isso conta horas de uso do plano.

## Testes e medições

- **Regra de quem vence** (`syncPlan.test.ts`, 6 testes): junta os dois lados;
  vence a mais nova; empate não mexe; apagado some do outro lado; mexido depois de
  apagado volta; empate entre gravação e remoção fica com a remoção.
- **PostgreSQL de verdade** (`syncRun.live.test.ts`, 4 testes, dois bancos num
  servidor descartável com as migrations do app): junta conversas dos dois lados;
  a segunda rodada não mexe em nada; a edição mais nova vence e a revisão não
  volta; sessão do agente e eventos com sequência atravessam; o apagado some do
  outro lado e não volta.
- **Ensaio com dados reais**: cópia do banco da Homol enviada para um banco vazio,
  simulando a primeira subida para a nuvem.

  | | Resultado |
  |---|---|
  | 1ª rodada | 20.938 linhas copiadas em 9,2 s, nenhuma recusada |
  | 2ª rodada | nada a fazer, 21 ms |
  | Conferência | 22 conversas, 19.292 trechos de sessão, 270 cartões, 193 memórias e 1 tarefa iguais nos dois lados |

  Pela internet até a nuvem a primeira subida leva mais (o volume é o mesmo; o
  tempo depende da conexão). As rodadas seguintes só leem resumos.

## Limites conhecidos

- **A mesma conversa ao mesmo tempo em dois PCs** não é protegida: a trava de
  "conversa em uso" é de cada banco. Se os dois PCs respondem na mesma conversa
  no mesmo minuto, um trecho de um deles pode se perder. Usar uma conversa por vez.
- **Até 10 minutos de atraso** para ver o que outro PC fez, salvo "Sincronizar
  agora". Se precisar de tempo real, o próximo passo é ouvir a nuvem (LISTEN)
  em vez de perguntar de tempos em tempos.
- **Linha que sempre é recusada** (por exemplo, a mesma memória criada nos dois
  lados com identificadores diferentes) é tentada toda rodada e aparece como
  "recusado" na situação.
- **PC desligado por mais de 60 dias** pode trazer de volta algo que foi apagado
  nesse período (as anotações de apagado são podadas aos 60 dias).

## Segurança

- A senha da nuvem continua cifrada no PC (como antes) e nunca vai para a tela.
- A sincronização usa a mesma conexão salva em "Usar PostgreSQL na nuvem".
- Antes de ligar, troque a senha do banco da nuvem se ela já foi exposta.
