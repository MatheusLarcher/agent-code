"""Modelo de escolha + cascata (P63): treina e mede, 0 tokens. O modelo dá a chance de cada uma das
8 candidatas; decide sozinho quando tem certeza e manda ao Sonnet só a dúvida. As respostas do
Sonnet já salvas (avaliar-ia-candidatas.ts, prompt v3, top 8) entram como o que ele responderia.

A base vem de exportar-escolha.ts — as MESMAS características que o app calcula (escolhaModelo.ts).
Teste honesto (81 pedidos é pouco): dobras por pedido, limites da cascata escolhidos só nos pedidos
de treino de cada dobra, repetido com sementes diferentes.

  python scripts/arvore/cascata.py --base <base-escolha.csv> --casos <casos-d68.json> \
      --sonnet <res-v3-top8-sonnet.json> [--repeticoes 5] [--exportar <modeloEscolha.json> --peso-ia 0.10]
      [--extra <extra.csv>]   # decisões da IA no uso real (registro-para-treino.mjs): entram SÓ no treino

Portão do modelo destilado (CHECKLIST 2): os exemplos extras nunca entram no teste — a nota é sempre
nos 81 pedidos conferidos pelo Erick. O modelo novo só vai para o app se ganhar do atual aqui.
"""
import argparse, csv, json, statistics
from datetime import date

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

MAX = 3
ap = argparse.ArgumentParser()
for a in ('base', 'casos', 'sonnet'):
    ap.add_argument('--' + a, required=True)
ap.add_argument('--repeticoes', type=int, default=5)
ap.add_argument('--exportar')
ap.add_argument('--peso-ia', type=float, default=0.10)
ap.add_argument('--extra')
o = ap.parse_args()

gab = {c['id']: c for c in json.load(open(o.casos))['casos']}
son = json.load(open(o.sonnet))['porCaso']
linhas = list(csv.DictReader(open(o.base)))
NOMES = [k for k in linhas[0] if k not in ('caso', 'memoria')]

casos, X, y = [], [], []
for cid in dict.fromkeys(l['caso'] for l in linhas):
    g = gab[cid]
    esp, acc = g['esperadas'], g.get('aceitaveis', [])
    ls = [l for l in linhas if l['caso'] == cid]
    idx = []
    for l in ls:
        X.append([float(l[k]) for k in NOMES]); y.append(1 if l['memoria'] in esp or l['memoria'] in acc else 0); idx.append(len(X) - 1)
    u = son[cid]['uso']
    casos.append({'id': cid, 'esp': esp, 'acc': acc, 'ids': [l['memoria'] for l in ls], 'linhas': idx, 'sonnet': son[cid]['escolhidas'],
                  'tokens': sum(u.get(k, 0) for k in ('input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'))})
X, y = np.array(X), np.array(y)

# Exemplos extras (decisões da IA no uso real): rótulo = a IA escolheu. Só treino, nunca teste.
Xe, ye = np.empty((0, len(NOMES))), np.empty(0)
if o.extra:
    ex = list(csv.DictReader(open(o.extra)))
    if ex:
        assert [k for k in ex[0] if k not in ('caso', 'memoria', 'rotulo')] == NOMES, 'extra com outras características'
        Xe, ye = np.array([[float(l[k]) for k in NOMES] for l in ex]), np.array([int(l['rotulo']) for l in ex])
    print(f'extra: {len(ye)} exemplos do uso real ({int(ye.sum())} escolhidas pela IA), só no treino')
treino = lambda idx: (np.vstack([X[idx], Xe]), np.concatenate([y[idx], ye]))


def nota(escolhidas, esp, acc):
    """Mesma conta de pontuar() (avaliar-escolha-memorias-metricas.ts), sem juiz."""
    s = set(escolhidas)
    atingidas = s & set(esp)
    aceitas = len([p for p in s - set(esp) if p in acc])
    erros = len(s) - len(atingidas) - aceitas
    acertos = len(atingidas) + aceitas
    prec = acertos / (acertos + erros) if acertos + erros else (1.0 if not esp else None)
    cob = 1.0 if not esp else len(atingidas) / len(esp)
    return 0.0 if prec is None or prec + cob == 0 else 2 * prec * cob / (prec + cob)


def decidir(c, p, baixo, alto):
    """Igual a decidirComModelo (escolhaModelo.ts) → (escolhidas, chamou_ia)."""
    if p.max() < baixo:
        return [], False
    if ((p >= baixo) & (p < alto)).any():
        return c['sonnet'], True
    return [c['ids'][i] for i in np.argsort(-p)[:MAX] if p[i] >= alto], False


GRADE = [(round(b, 2), round(a, 2)) for b in np.arange(0.02, 0.6, 0.02) for a in np.arange(0.3, 1.0001, 0.05) if a > b] + [(1.01, 1.01)]


def avaliar(cs, probs, baixo, alto):
    r = [decidir(c, probs[c['id']], baixo, alto) for c in cs]
    return (np.mean([nota(e, c['esp'], c['acc']) for (e, _), c in zip(r, cs)]), np.mean([ia for _, ia in r]),
            np.mean([c['tokens'] if ia else 0 for (_, ia), c in zip(r, cs)]))


def escolher_limites(cs, probs, peso_ia):
    return max(GRADE, key=lambda bl: (lambda n, f, _: (round(n - peso_ia * f, 6), -f))(*avaliar(cs, probs, *bl)))


fabrica = lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.3, class_weight='balanced', max_iter=2000))
linhas_de = lambda ids: [l for i in ids for l in casos[i]['linhas']]


def oof(ids, semente):
    """Chances fora da dobra (5 dobras por pedido) para os casos dados."""
    perm = np.random.RandomState(semente).permutation(ids)
    out = {}
    for k, te in enumerate(np.array_split(perm, 5)):
        tr = np.setdiff1d(perm, te)
        m = fabrica().fit(*treino(linhas_de(tr)))
        for i in te:
            out[casos[i]['id']] = m.predict_proba(X[casos[i]['linhas']])[:, 1]
    return out


print(f'Sonnet v3 sozinho (100% com IA): nota {100 * np.mean([nota(c["sonnet"], c["esp"], c["acc"]) for c in casos]):.1f}%'
      f' · {np.mean([c["tokens"] for c in casos]):.0f} tokens/pedido')
alc = [e in c['ids'] for c in casos for e in c['esp']]
print(f'certa entre as 8 candidatas do app: {100 * np.mean(alc):.1f}% · {len(casos)} pedidos, {len(y)} candidatas, {y.sum()} certas\n')

for peso_ia in (0.0, 0.05, 0.10, 0.20, 1.0):
    res = []
    for s in range(o.repeticoes):
        perm = np.random.RandomState(100 + s).permutation(len(casos))
        soma = np.zeros(3)
        for te in np.array_split(perm, 5):
            tr = np.setdiff1d(perm, te)
            bl = escolher_limites([casos[i] for i in tr], oof(tr, s), peso_ia)  # limites só no treino
            m = fabrica().fit(*treino(linhas_de(tr)))
            p_te = {casos[i]['id']: m.predict_proba(X[casos[i]['linhas']])[:, 1] for i in te}
            soma += np.array(avaliar([casos[i] for i in te], p_te, *bl)) * len(te)
        res.append(soma / len(casos))
    n, f, t = zip(*res)
    print(f'peso da IA {peso_ia:4.2f}: nota {100 * statistics.mean(n):.1f}% (±{100 * statistics.pstdev(n):.1f})'
          f' · pedidos com IA {100 * statistics.mean(f):.0f}% · tokens/pedido {statistics.mean(t):.0f}')

if o.exportar:
    baixo, alto = escolher_limites(casos, oof(list(range(len(casos))), 0), o.peso_ia)
    m = fabrica().fit(*treino(list(range(len(y)))))
    lr, sc = m.named_steps['logisticregression'], m.named_steps['standardscaler']
    json.dump({'tipo': 'logistica', 'versao': f'{date.today().isoformat()}-{len(casos)}p', 'caracteristicas': NOMES,
               'media': [round(v, 6) for v in sc.mean_], 'escala': [round(v, 6) for v in sc.scale_],
               'pesos': [round(v, 6) for v in lr.coef_[0]], 'vies': round(float(lr.intercept_[0]), 6),
               'baixo': baixo, 'alto': alto, 'max': MAX}, open(o.exportar, 'w'), indent=1)
    print(f'\nexportado: limites baixo {baixo} · alto {alto}')
    print('pesos mais fortes:', sorted(zip(NOMES, lr.coef_[0].round(2)), key=lambda z: -abs(z[1]))[:8])
