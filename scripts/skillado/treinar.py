"""Estudo do modelo do Skillado (scripts/skillado/exportar.ts gera os pares).

Validação: GroupKFold por conversa (5 dobras) — o modelo nunca vê, no treino, a conversa que está prevendo.
Pedidos cujas skills usadas estão todas fora do catálogo do app (pptx, xlsx… do próprio CLI) saem do
estudo: seriam "negativos" falsos.

    python scripts/skillado/treinar.py <pares.csv> <casos.json> [respostas-haiku.json] [--exportar modelo.json]
"""
import csv
import json
import sys
from collections import defaultdict

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

arq_pares, arq_casos = sys.argv[1], sys.argv[2]
arq_haiku = sys.argv[3] if len(sys.argv) > 3 and not sys.argv[3].startswith('--') else None
exportar = sys.argv[sys.argv.index('--exportar') + 1] if '--exportar' in sys.argv else None

casos = json.load(open(arq_casos, encoding='utf-8'))
linhas = list(csv.DictReader(open(arq_pares, encoding='utf-8')))
catalogo = sorted({l['skill'] for l in linhas})
fora = {i for i, c in enumerate(casos) if c['skills'] and not any(s in catalogo for s in c['skills'])}

SINAIS = ['knn10', 'knn5', 'knn3', 'knnRank', 'knnNenhuma10', 'knnNenhuma5', 'knnMaxSim', 'cosP', 'rankP', 'cosC', 'rankC',
          'lexP', 'lexC', 'lexA', 'regraP', 'regraC', 'antes', 'antesQualquer', 'palavras', 'continuacao', 'nArquivos', 'temConversa']
linhas = [l for l in linhas if int(l['caso']) not in fora]
X = np.array([[float(l[s]) for s in SINAIS] for l in linhas], dtype=np.float32)
y = np.array([int(l['rotulo']) for l in linhas])
caso = np.array([int(l['caso']) for l in linhas])
grupo = np.array([l['fonte'] for l in linhas])
skill = np.array([l['skill'] for l in linhas])
ids = sorted(set(caso))
positivos = {i for i in ids if casos[i]['skills'] and any(s in catalogo for s in casos[i]['skills'])}
print(f'{len(ids)} pedidos ({len(positivos)} com skill do catálogo, {len(fora)} fora do estudo) · {len(catalogo)} skills · {len(linhas)} pares\n')


def por_caso(score):
    """caso → lista (score, skill) ordenada."""
    d = defaultdict(list)
    for c, s, v in zip(caso, skill, score):
        d[c].append((v, s))
    return {c: sorted(v, reverse=True) for c, v in d.items()}


def relatorio(nome, score, mostrar_curva=True):
    pc = por_caso(score)
    top1 = sum(1 for c in positivos if pc[c][0][1] in casos[c]['skills'])
    top3 = sum(1 for c in positivos if any(s in casos[c]['skills'] for _, s in pc[c][:3]))
    linha = f'{nome:<34} certa em 1º {top1:>3}/{len(positivos)} ({100 * top1 / len(positivos):4.1f}%) · nas 3 {top3:>3} ({100 * top3 / len(positivos):4.1f}%)'
    if mostrar_curva:
        # Fala só quando a nota da 1ª passa do corte: para cada taxa de "fala à toa" nos negativos, quanto acerta.
        negs = [pc[c][0][0] for c in ids if c not in positivos]
        partes = []
        for alarme in (0.02, 0.05, 0.10):
            corte = float(np.quantile(negs, 1 - alarme))
            fala = [c for c in positivos if pc[c][0][0] >= corte]
            certas = sum(1 for c in fala if pc[c][0][1] in casos[c]['skills'])
            partes.append(f'à toa {int(alarme * 100):>2}% → acerta {certas:>3} ({100 * certas / len(positivos):4.1f}%), precisão {100 * certas / max(1, len(fala)):3.0f}%')
        linha += '\n' + ' ' * 36 + ' | '.join(partes)
    print(linha)
    return pc


def validar(fabrica, colunas=None):
    cols = [SINAIS.index(c) for c in (colunas or SINAIS)]
    score = np.zeros(len(y), dtype=np.float64)
    for tr, te in GroupKFold(n_splits=5).split(X, y, grupo):
        m = fabrica()
        m.fit(X[tr][:, cols], y[tr])
        score[te] = m.predict_proba(X[te][:, cols])[:, 1]
    return score


print('== Bases (um sinal só) ==')
relatorio('vizinhos (knn10)', X[:, SINAIS.index('knn10')])
relatorio('descrição (cosseno do pedido)', X[:, SINAIS.index('cosP')])
relatorio('palavras (posição, inverso)', -X[:, SINAIS.index('lexP')])

logistica = lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.3, class_weight='balanced', max_iter=3000))
arvores = lambda: HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, l2_regularization=1.0, class_weight='balanced', random_state=0)

print('\n== Modelos com todos os sinais (validação por conversa) ==')
s_log = validar(logistica)
pc_log = relatorio('regressão logística', s_log)
s_arv = validar(arvores)
pc_arv = relatorio('árvores em reforço (gradient boosting)', s_arv)

print('\n== Quanto vale cada família de sinal (árvores sem ela) ==')
familias = {
    'vizinhos': ['knn10', 'knn5', 'knn3', 'knnRank', 'knnNenhuma10', 'knnNenhuma5', 'knnMaxSim'],
    'descrição (sentido)': ['cosP', 'rankP', 'cosC', 'rankC'],
    'palavras': ['lexP', 'lexC', 'lexA'],
    'regras do usuário': ['regraP', 'regraC'],
    'skill já usada na conversa': ['antes', 'antesQualquer'],
    'forma do pedido': ['palavras', 'continuacao', 'nArquivos', 'temConversa'],
}
for nome, fam in familias.items():
    relatorio(f'sem {nome}', validar(arvores, [c for c in SINAIS if c not in fam]), mostrar_curva=False)

melhor = pc_arv
if arq_haiku:
    print('\n== Cascata com o Haiku na dúvida (só os pedidos que o Haiku respondeu na medição) ==')
    ia = {r['pedido']: r.get('indicar') for r in json.load(open(arq_haiku, encoding='utf-8'))}
    chave = {i: casos[i]['pedido'][:200] for i in ids}
    comuns = [i for i in ids if chave[i] in ia]
    pos_c = [i for i in comuns if i in positivos]
    neg_c = [i for i in comuns if i not in positivos]
    print(f'{len(comuns)} pedidos ({len(pos_c)} com skill)')

    def medir(decide):
        cobre = alarme = chamou = 0
        for i in comuns:
            ind, usou_ia = decide(i)
            chamou += usou_ia
            if i in positivos:
                cobre += any(s in casos[i]['skills'] for s in ind)
            else:
                alarme += bool(ind)
        return f'cobre {cobre}/{len(pos_c)} · fala à toa {alarme}/{len(neg_c)} · chama o Haiku em {100 * chamou / len(comuns):.0f}%'

    print('  só o Haiku:            ', medir(lambda i: (ia[chave[i]] or [], 1)))
    negs = [melhor[c][0][0] for c in ids if c not in positivos]
    for alto, baixo in ((0.05, 0.5), (0.05, 0.7), (0.10, 0.5), (0.02, 0.6)):
        c_alto = float(np.quantile(negs, 1 - alto))
        c_baixo = float(np.quantile(negs, baixo))

        def decide(i, c_alto=c_alto, c_baixo=c_baixo):
            topo = melhor[i][0]
            if topo[0] >= c_alto:
                return [topo[1]], 0
            if topo[0] <= c_baixo:
                return [], 0
            return ia[chave[i]] or [], 1
        print(f'  modelo decide o claro (alto: {int(alto * 100)}% à toa; calado abaixo do p{int(baixo * 100)} dos negativos):', medir(decide))

if exportar:
    m = logistica().fit(X, y)
    sc, lr = m.named_steps['standardscaler'], m.named_steps['logisticregression']
    json.dump({'tipo': 'logistica', 'sinais': SINAIS, 'media': sc.mean_.tolist(), 'escala': sc.scale_.tolist(),
               'pesos': lr.coef_[0].tolist(), 'vies': float(lr.intercept_[0])}, open(exportar, 'w', encoding='utf-8'), indent=1)
    print(f'\nmodelo exportado em {exportar}')
    print('pesos (padronizados):', ', '.join(f'{s} {w:+.2f}' for s, w in sorted(zip(SINAIS, lr.coef_[0]), key=lambda x: -abs(x[1]))))
