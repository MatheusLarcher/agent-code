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


def assistente(usage, ts):
    return {'type': 'assistant', 'timestamp': ts, 'message': {'model': 'claude-opus-5-5', 'usage': usage}}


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


if __name__ == '__main__':
    test_resumo_geral_filtra_sessoes_curtas()
    test_resumo_por_mensagem()
    test_resumo_sem_mensagem_do_usuario_nao_divide_por_zero()
    print('ok: 3 testes')
