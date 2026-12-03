"""Treina a árvore de decisão da escolha de memórias (P39, peça 8) e exporta arvore.json.

Fora do app (D7): o app só lê o JSON (src/main/memoria/orquestracao/arvore.ts).

Validação honesta: com 2+ acervos, treina em todos menos um e testa no que ficou de fora
(um acervo que a árvore nunca viu); com 1 acervo só, separa por pedido (GroupKFold).
A nota é por pedido (F1 entre o que a árvore deixa entrar e o gabarito; pedido sem memória
certa e nada escolhido = 1), a mesma ideia do avaliador.

    python scripts/arvore/treinar.py --base <base.csv> --saida <pasta> [--profundidades 2,3,4,5]
"""
import argparse
import csv
import json
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.model_selection import GroupKFold
from sklearn.tree import DecisionTreeClassifier, export_text

MAX_POR_PEDIDO = 8


def ler_base(caminho):
    with open(caminho, encoding="utf-8") as f:
        linhas = list(csv.DictReader(f))
    nomes = [k for k in linhas[0].keys() if k not in ("acervo", "caso", "memoria", "rotulo")]
    x = np.array([[float(l[k]) for k in nomes] for l in linhas])
    y = np.array([int(l["rotulo"]) for l in linhas])
    acervo = np.array([l["acervo"] for l in linhas])
    caso = np.array([f'{l["acervo"]}|{l["caso"]}' for l in linhas])
    return nomes, x, y, acervo, caso


def f1_por_pedido(p, y, caso, alto):
    """Média do F1 por pedido: entra quem tem chance >= alto (até 8, as maiores)."""
    notas = []
    for c in np.unique(caso):
        i = np.where(caso == c)[0]
        ordem = i[np.argsort(-p[i])]
        entram = set(j for j in ordem[:MAX_POR_PEDIDO] if p[j] >= alto)
        certas = set(j for j in i if y[j] == 1)
        if not certas and not entram:
            notas.append(1.0)
            continue
        acertos = len(entram & certas)
        prec = acertos / len(entram) if entram else 0.0
        cob = acertos / len(certas) if certas else 0.0
        notas.append(0.0 if acertos == 0 else 2 * prec * cob / (prec + cob))
    return float(np.mean(notas))


def dobras(acervo, caso):
    nomes = np.unique(acervo)
    if len(nomes) >= 2:
        for fora in nomes:
            yield f"fora={fora}", np.where(acervo != fora)[0], np.where(acervo == fora)[0]
    else:
        for k, (tr, te) in enumerate(GroupKFold(n_splits=5).split(caso, groups=caso)):
            yield f"dobra{k + 1}", tr, te


def modelo(prof, folha):
    return DecisionTreeClassifier(max_depth=prof, min_samples_leaf=folha, class_weight="balanced", random_state=7)


def para_json(arvore, nomes):
    t = arvore.tree_

    def no(i):
        if t.children_left[i] == -1:
            v = t.value[i][0]
            # class_weight=balanced pesa as classes: a chance da folha vem dos valores ponderados.
            return {"p": round(float(v[1] / v.sum()) if v.sum() > 0 else 0.0, 4), "n": int(t.n_node_samples[i])}
        return {"c": nomes[t.feature[i]], "limiar": round(float(t.threshold[i]), 6), "sim": no(t.children_left[i]), "nao": no(t.children_right[i])}

    return no(0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--saida", required=True)
    ap.add_argument("--profundidades", default="2,3,4,5")
    args = ap.parse_args()
    nomes, x, y, acervo, caso = ler_base(args.base)
    saida = Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    limiares = [round(a, 2) for a in np.arange(0.3, 0.91, 0.05)]
    resultados = []
    for prof in [int(p) for p in args.profundidades.split(",")]:
        for folha in (5, 10, 20, 40):
            por_dobra = defaultdict(dict)
            for nome, tr, te in dobras(acervo, caso):
                m = modelo(prof, folha).fit(x[tr], y[tr])
                p = m.predict_proba(x[te])[:, 1] if len(m.classes_) == 2 else np.zeros(len(te))
                for a in limiares:
                    por_dobra[a][nome] = f1_por_pedido(p, y[te], caso[te], a)
            for a in limiares:
                media = float(np.mean(list(por_dobra[a].values())))
                resultados.append({"prof": prof, "folha": folha, "alto": a, "f1": media, "dobras": por_dobra[a]})
    melhor = max(resultados, key=lambda r: (round(r["f1"], 4), -r["prof"], r["folha"]))

    final = modelo(melhor["prof"], melhor["folha"]).fit(x, y)
    p_all = final.predict_proba(x)[:, 1]
    # Faixa de dúvida (vai para a IA): de 'baixo' até 'alto'. 'baixo' = o ponto abaixo do qual
    # quase nenhuma certa aparece (<= 5% das certas ficam abaixo dele).
    certas = np.sort(p_all[y == 1])
    baixo = float(round(certas[int(0.05 * len(certas))] if len(certas) else 0.1, 3))
    baixo = min(baixo, melhor["alto"] - 0.05)
    arvore = {
        "versao": 1,
        "alto": melhor["alto"],
        "baixo": max(0.0, baixo),
        "raiz": para_json(final, nomes),
        "origem": {
            "data": date.today().isoformat(),
            "acervos": sorted(set(acervo.tolist())),
            "linhas": int(len(y)),
            "certas": int(y.sum()),
            "pedidos": int(len(np.unique(caso))),
            "profundidade": melhor["prof"],
            "folha_minima": melhor["folha"],
            "f1_validacao": round(melhor["f1"], 4),
            "f1_por_dobra": {k: round(v, 4) for k, v in melhor["dobras"].items()},
        },
    }
    (saida / "arvore.json").write_text(json.dumps(arvore, ensure_ascii=False, indent=2), encoding="utf-8")
    regras = export_text(final, feature_names=nomes, show_weights=False)
    top = sorted(resultados, key=lambda r: -r["f1"])[:8]
    rel = [
        "# Árvore de decisão — escolha de memórias",
        "",
        f"Base: {len(y)} candidatas, {int(y.sum())} certas, {len(np.unique(caso))} pedidos, acervos: {', '.join(sorted(set(acervo.tolist())))}",
        f"Escolhida: profundidade {melhor['prof']}, folha mínima {melhor['folha']}, entra com chance >= {melhor['alto']}, dúvida a partir de {arvore['baixo']}",
        f"Nota de validação (F1 por pedido, sem IA, em dados que a árvore não viu): {melhor['f1']:.1%}",
        "Por dobra: " + ", ".join(f"{k} {v:.1%}" for k, v in melhor["dobras"].items()),
        "",
        "## Melhores combinações testadas",
        *[f"- prof {r['prof']}, folha {r['folha']}, alto {r['alto']}: {r['f1']:.1%}" for r in top],
        "",
        "## Regras (class: 1 = entra)",
        "```",
        regras,
        "```",
    ]
    (saida / "relatorio.md").write_text("\n".join(rel), encoding="utf-8")
    print("\n".join(rel[:6]))


if __name__ == "__main__":
    main()
