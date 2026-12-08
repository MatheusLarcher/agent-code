"""Teste do monitor de cache. Rodar: python -I scripts/test_cache_monitor.py"""
import importlib.util
import json
import os
import tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('cache_monitor', os.path.join(AQUI, 'cache-monitor.py'))
cm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cm)


def uso(lido, escrito, entrada=2, saida=10):
    return {'input_tokens': entrada, 'cache_read_input_tokens': lido,
            'cache_creation_input_tokens': escrito, 'output_tokens': saida}


def assistente(usage, ts, model='claude-opus-5-5'):
    return {'type': 'assistant', 'timestamp': ts, 'message': {'model': model, 'usage': usage}}


def usuario(conteudo, ts):
    return {'type': 'user', 'timestamp': ts, 'message': {'content': conteudo}}


def escrever(linhas):
    f = tempfile.NamedTemporaryFile('w', suffix='.jsonl', delete=False, encoding='utf-8')
    for linha in linhas:
        f.write(json.dumps(linha) + '\n')
    f.close()
    return f.name


def test_resumo_por_mensagem():
    caminho = escrever([
        usuario('primeira mensagem', '2026-12-08T10:00:00Z'),
        assistente(uso(0, 5000), '2026-12-08T10:00:01Z'),
        assistente(uso(0, 5000), '2026-12-08T10:00:01Z'),  # mesma chamada repetida por bloco
        usuario([{'type': 'tool_result', 'content': 'ok'}], '2026-12-08T10:00:02Z'),  # nao e mensagem do usuario
        assistente(uso(5000, 300), '2026-12-08T10:00:03Z'),
        usuario([{'type': 'text', 'text': 'segunda mensagem'}], '2026-12-08T10:05:00Z'),
        assistente(uso(5300, 200), '2026-12-08T10:05:01Z'),
    ])
    try:
        r = cm.resumo_por_mensagem(caminho)
    finally:
        os.unlink(caminho)
    assert r['pedidos'] == 3, r
    assert r['mensagens'] == 2, r
    assert r['pedidos_por_mensagem'] == 1.5, r
    assert r['lido_por_mensagem'] == 5150, r  # (0 + 5000 + 5300) / 2
    assert r['escrito_primeiro'] == 5000, r
    assert r['primeiro_ts'] == '2026-12-08T10:00:01Z', r


def test_resumo_sem_mensagem_do_usuario_nao_divide_por_zero():
    caminho = escrever([assistente(uso(0, 100), '2026-12-08T10:00:01Z')])
    try:
        r = cm.resumo_por_mensagem(caminho)
    finally:
        os.unlink(caminho)
    assert r['mensagens'] == 0 and r['pedidos_por_mensagem'] == 0 and r['lido_por_mensagem'] == 0, r


def test_resumo_geral_filtra_sessoes_curtas():
    pasta = tempfile.mkdtemp()
    ajudante = [usuario('titulo', '2026-12-08T10:00:00Z'), assistente(uso(0, 900), '2026-12-08T10:00:01Z')]
    conversa = [
        usuario('oi', '2026-12-08T11:00:00Z'),
        assistente(uso(0, 5000), '2026-12-08T11:00:01Z'),
        assistente(uso(5000, 100), '2026-12-08T11:00:02Z'),
        assistente(uso(5100, 100), '2026-12-08T11:00:03Z'),
    ]
    for nome, linhas in (('a.jsonl', ajudante), ('b.jsonl', conversa)):
        with open(os.path.join(pasta, nome), 'w', encoding='utf-8') as f:
            f.write(''.join(json.dumps(x) + '\n' for x in linhas))
    antes = list(cm.RAIZES)
    cm.RAIZES[:] = [pasta]
    try:
        todas = cm.resumo_geral(100)
        so_conversas = cm.resumo_geral(100, minimo=2)
    finally:
        cm.RAIZES[:] = antes
    assert 'conversas=2' in todas, todas
    assert 'conversas=1' in so_conversas and 'pedidos por mensagem: 3.0' in so_conversas, so_conversas


def test_resumo_traz_totais_e_o_equivalente_de_custo():
    caminho = escrever([
        usuario('uma mensagem', '2026-12-08T10:00:00Z'),
        assistente(uso(0, 5000, saida=10), '2026-12-08T10:00:01Z'),
        assistente(uso(5000, 300, saida=20), '2026-12-08T10:00:02Z'),
    ])
    try:
        r = cm.resumo_por_mensagem(caminho)
    finally:
        os.unlink(caminho)
    assert r['saida_por_mensagem'] == 30, r
    # entrada + 0,1*lido + 1,25*escrito + 5*saida, por pedido:
    # (2 + 0 + 6250 + 50) + (2 + 500 + 375 + 100) = 7279
    assert r['equivalente_por_mensagem'] == 7279, r
    assert r['modelo'] == 'claude-opus-5-5', r


def test_filtrar_projeto_ignora_caixa_e_so_olha_a_pasta_da_conversa():
    base = tempfile.mkdtemp()
    caminhos = []
    for pasta in ('C--projects-Agent-Code', 'C--projects-outro', 'C--projects-agent-code-para-original'):
        os.makedirs(os.path.join(base, pasta))
        caminhos.append(os.path.join(base, pasta, 'x.jsonl'))
    # o texto 'agent-code' aparece no caminho da raiz mas isso nao conta: so a pasta do projeto
    achados = cm.filtrar_projeto([os.path.join(base, 'agent-code-raiz', c.split(os.sep)[-2], 'x.jsonl') for c in caminhos], 'agent-code')
    assert [os.path.basename(os.path.dirname(a)) for a in achados] == ['C--projects-Agent-Code', 'C--projects-agent-code-para-original'], achados
    assert cm.filtrar_projeto(caminhos, '') == caminhos


def test_resumo_geral_filtra_por_modelo_e_por_projeto():
    base = tempfile.mkdtemp()
    def conversa(pasta, nome, model):
        os.makedirs(os.path.join(base, pasta), exist_ok=True)
        linhas = [usuario('oi', '2026-12-08T11:00:00Z'),
                  assistente(uso(0, 5000), '2026-12-08T11:00:01Z', model),
                  assistente(uso(5000, 100), '2026-12-08T11:00:02Z', model)]
        with open(os.path.join(base, pasta, nome), 'w', encoding='utf-8') as f:
            for x in linhas:
                f.write(json.dumps(x) + chr(10))
    conversa('C--projects-agent-code', 'a.jsonl', 'claude-opus-5-5')
    conversa('C--projects-agent-code', 'b.jsonl', 'claude-haiku-5-5')
    conversa('C--projects-outro', 'c.jsonl', 'claude-opus-5-5')
    antes = list(cm.RAIZES)
    cm.RAIZES[:] = [base]
    try:
        tudo = cm.resumo_geral(100, minimo=2)
        so_opus = cm.resumo_geral(100, minimo=2, modelo='opus')
        so_projeto = cm.resumo_geral(100, minimo=2, projeto='agent-code')
        ambos = cm.resumo_geral(100, minimo=2, projeto='agent-code', modelo='opus')
    finally:
        cm.RAIZES[:] = antes
    assert 'conversas=3' in tudo, tudo
    assert 'conversas=2' in so_opus, so_opus
    assert 'conversas=2' in so_projeto, so_projeto
    assert 'conversas=1' in ambos, ambos


def test_raizes_da_origem():
    assert cm.raizes_da_origem('app') == cm.RAIZES_APP
    assert cm.raizes_da_origem('cli') == [cm.RAIZ_CLI]
    assert cm.raizes_da_origem('todas') == cm.RAIZES_APP + [cm.RAIZ_CLI]


def test_resumo_so_das_primeiras_mensagens():
    caminho = escrever([
        usuario('m1', '2026-12-08T10:00:00Z'),
        assistente(uso(0, 5000), '2026-12-08T10:00:01Z'),
        usuario('m2', '2026-12-08T10:01:00Z'),
        assistente(uso(5000, 300), '2026-12-08T10:01:01Z'),
        usuario('m3', '2026-12-08T10:02:00Z'),
        assistente(uso(5300, 200), '2026-12-08T10:02:01Z'),
    ])
    try:
        corte = cm.resumo_por_mensagem(caminho, limite=2)
        inteiro = cm.resumo_por_mensagem(caminho)
    finally:
        os.unlink(caminho)
    assert (corte['mensagens'], corte['pedidos']) == (2, 2), corte
    assert corte['lido_por_mensagem'] == 2500, corte  # (0 + 5000) / 2
    assert (inteiro['mensagens'], inteiro['pedidos']) == (3, 3), inteiro


def test_resumo_geral_aceita_primeiras_mensagens():
    base = tempfile.mkdtemp()
    linhas = [usuario('a', '2026-12-08T11:00:00Z'), assistente(uso(0, 100), '2026-12-08T11:00:01Z'),
              usuario('b', '2026-12-08T11:01:00Z'), assistente(uso(100, 100), '2026-12-08T11:01:01Z'),
              usuario('c', '2026-12-08T11:02:00Z'), assistente(uso(200, 100), '2026-12-08T11:02:01Z')]
    with open(os.path.join(base, 'x.jsonl'), 'w', encoding='utf-8') as f:
        for x in linhas:
            f.write(json.dumps(x) + chr(10))
    antes = list(cm.RAIZES)
    cm.RAIZES[:] = [base]
    try:
        r = cm.resumo_geral(100, minimo=2, primeiras=2)
    finally:
        cm.RAIZES[:] = antes
    assert 'mensagens=2' in r and 'pedidos=2' in r, r


if __name__ == '__main__':
    test_resumo_geral_filtra_sessoes_curtas()
    test_resumo_traz_totais_e_o_equivalente_de_custo()
    test_filtrar_projeto_ignora_caixa_e_so_olha_a_pasta_da_conversa()
    test_resumo_geral_filtra_por_modelo_e_por_projeto()
    test_raizes_da_origem()
    test_resumo_so_das_primeiras_mensagens()
    test_resumo_geral_aceita_primeiras_mensagens()
    test_resumo_por_mensagem()
    test_resumo_sem_mensagem_do_usuario_nao_divide_por_zero()
    print('ok: 9 testes')
