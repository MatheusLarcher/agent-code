"""Monitor de cache do Claude: le as transcricoes locais (so leitura) e mostra,
por conversa, quanto cada pedido leu e escreveu no cache.

Uso:
  python scripts/cache-monitor.py              # ultimas 15 conversas
  python scripts/cache-monitor.py --n 40       # mais conversas
  python scripts/cache-monitor.py --watch      # atualiza a cada 30 s
  python scripts/cache-monitor.py --resumo --desde 2026-12-01   # medias por mensagem
  python scripts/cache-monitor.py --cli        # inclui o Claude Code de terminal

Cada pedido ao modelo aparece na transcricao repetido (uma linha por bloco),
com o mesmo usage. Por isso deduplicamos pedidos consecutivos com usage igual.

Leitura: cacheLer = tokens reaproveitados; cacheEscrever = tokens gravados
(cobrados mais caro). Um pedido que escreve muito num turno novo indica que o
prefixo mudou e o cache nao foi reaproveitado.
"""
import argparse
import glob
import json
import os
import time

HOME = os.environ.get('USERPROFILE') or os.path.expanduser('~')
APPDATA = os.environ.get('APPDATA') or os.path.join(HOME, 'AppData', 'Roaming')

# Transcricoes do Agent Code (contas do app, homol e desktop). Padrao do monitor.
RAIZES_APP = [
    os.path.join(APPDATA, 'agent-code-homol', 'agent-code-local', 'claude-accounts'),
    os.path.join(APPDATA, 'agent-code-desktop', 'agent-code-local', 'claude-accounts'),
]
# Claude Code de terminal (fora do app). Entra so com --cli.
RAIZ_CLI = os.path.join(HOME, '.claude', 'projects')
RAIZES = RAIZES_APP

# Limiar para marcar um turno: escrita acima disto, depois do 1o pedido, e alerta.
ALERTA_ESCRITA = 30_000


def pedidos_da_sessao(caminho):
    """Lista (modelo, entrada, lido, escrito, saida) por pedido, sem repeticao."""
    pedidos = []
    ultimo = None
    with open(caminho, encoding='utf-8', errors='ignore') as f:
        for linha in f:
            try:
                obj = json.loads(linha)
            except ValueError:
                continue
            msg = obj.get('message')
            uso = msg.get('usage') if isinstance(msg, dict) else None
            if obj.get('type') != 'assistant' or not uso:
                continue
            chave = (
                uso.get('input_tokens', 0),
                uso.get('cache_read_input_tokens', 0),
                uso.get('cache_creation_input_tokens', 0),
                uso.get('output_tokens', 0),
            )
            if chave == ultimo:
                continue
            ultimo = chave
            pedidos.append((msg.get('model', '?'), *chave))
    return pedidos


def eh_mensagem_do_usuario(obj):
    """Texto digitado pelo usuario; o retorno de ferramenta (tool_result) nao conta."""
    if obj.get('type') != 'user':
        return False
    conteudo = (obj.get('message') or {}).get('content')
    if isinstance(conteudo, str):
        return True
    return isinstance(conteudo, list) and any(
        isinstance(b, dict) and b.get('type') == 'text' for b in conteudo
    )


def resumo_por_mensagem(caminho):
    """Pedidos, mensagens do usuario e cache lido/escrito de uma conversa."""
    pedidos = []
    mensagens = 0
    primeiro_ts = ''
    ultimo = None
    with open(caminho, encoding='utf-8', errors='ignore') as f:
        for linha in f:
            try:
                obj = json.loads(linha)
            except ValueError:
                continue
            if eh_mensagem_do_usuario(obj):
                mensagens += 1
                continue
            msg = obj.get('message')
            uso = msg.get('usage') if isinstance(msg, dict) else None
            if obj.get('type') != 'assistant' or not uso:
                continue
            chave = (
                uso.get('cache_read_input_tokens', 0),
                uso.get('cache_creation_input_tokens', 0),
                uso.get('output_tokens', 0),
                uso.get('input_tokens', 0),
            )
            if chave == ultimo:  # mesma chamada repetida, uma linha por bloco
                continue
            ultimo = chave
            if not pedidos:
                primeiro_ts = obj.get('timestamp', '')
            pedidos.append(chave)
    lido = sum(p[0] for p in pedidos)
    return {
        'pedidos': len(pedidos),
        'mensagens': mensagens,
        'pedidos_por_mensagem': len(pedidos) / mensagens if mensagens else 0,
        'lido_por_mensagem': lido / mensagens if mensagens else 0,
        'escrito_primeiro': pedidos[0][1] if pedidos else 0,
        'primeiro_ts': primeiro_ts,
    }


def resumo_geral(n, desde='', minimo=1):
    """Totais do app: as medias que o antes/depois do plano compara."""
    conversas = []
    for caminho in sessoes(n):
        if os.path.basename(caminho).startswith('agent-'):  # subagente: contexto proprio
            continue
        r = resumo_por_mensagem(caminho)
        if r['mensagens'] and r['pedidos'] >= minimo and r['primeiro_ts'][:10] >= desde:
            conversas.append(r)
    if not conversas:
        return 'Nenhuma conversa com mensagens no periodo.'
    pedidos = sum(c['pedidos'] for c in conversas)
    mensagens = sum(c['mensagens'] for c in conversas)
    lido = sum(c['lido_por_mensagem'] * c['mensagens'] for c in conversas)
    escritos = sorted(c['escrito_primeiro'] for c in conversas)
    return '\n'.join([
        f'conversas={len(conversas)}  pedidos={pedidos}  mensagens={mensagens}',
        f'pedidos por mensagem: {pedidos / mensagens:.1f}',
        f'lido por mensagem:    {lido / mensagens:,.0f}',
        f'escrito no 1o pedido (mediana): {escritos[len(escritos) // 2]:,}',
    ])


def sessoes(n):
    arquivos = []
    for raiz in RAIZES:
        arquivos += glob.glob(os.path.join(raiz, '**', '*.jsonl'), recursive=True)
    # Arquivo pode sumir entre o glob e o stat (conversa apagada): cai fora.
    datados = []
    for caminho in arquivos:
        try:
            datados.append((os.path.getmtime(caminho), caminho))
        except OSError:
            continue
    datados.sort(reverse=True)
    return [caminho for _, caminho in datados[:n]]


def relatorio(n):
    linhas = []
    for caminho in sessoes(n):
        pedidos = pedidos_da_sessao(caminho)
        if len(pedidos) < 2:
            continue
        nome = os.path.basename(caminho)[:8]
        linhas.append(f'\nconversa {nome}  pedidos={len(pedidos)}  modelo={pedidos[0][0][:20]}')
        for i, (_, entrada, lido, escrito, saida) in enumerate(pedidos[:6], 1):
            alerta = '  <-- escreveu muito' if i > 1 and escrito >= ALERTA_ESCRITA else ''
            linhas.append(
                f'  #{i}  lido={lido:>9,}  escrito={escrito:>9,}  saida={saida:>6,}{alerta}'
            )
    return '\n'.join(linhas) if linhas else 'Nenhuma conversa com 2 ou mais pedidos.'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--n', type=int, default=15, help='quantos arquivos recentes olhar')
    ap.add_argument('--watch', action='store_true', help='repete a cada 30 s')
    ap.add_argument('--cli', action='store_true', help='inclui o Claude Code de terminal')
    ap.add_argument('--resumo', action='store_true', help='medias por mensagem (antes/depois)')
    ap.add_argument('--desde', default='', help='so conversas a partir de AAAA-MM-DD (com --resumo)')
    ap.add_argument('--minimo', type=int, default=1, help='so conversas com N+ pedidos (tira ajudantes de 1 pedido; com --resumo)')
    args = ap.parse_args()
    if args.cli:
        RAIZES[:] = RAIZES_APP + [RAIZ_CLI]
    if args.resumo:
        print(resumo_geral(100000, args.desde, args.minimo))
        return
    if not args.watch:
        print(relatorio(args.n))
        return
    while True:
        os.system('cls' if os.name == 'nt' else 'clear')
        print(time.strftime('%H:%M:%S'), '- Ctrl+C para sair')
        print(relatorio(args.n))
        time.sleep(30)


if __name__ == '__main__':
    main()
