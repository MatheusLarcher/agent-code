# Backup e pasta de dados

Onde o Agent Code guarda cada coisa e como o backup funciona. A tabela que decide
o que é dado e o que é cache está em `src/main/backup/inventory.ts` (pastas e
tabelas) e `src/main/backup/keyInventory.ts` (configurações); um teste barra item
novo sem classificação.

## Onde fica cada coisa

| O quê | Windows | Linux |
|---|---|---|
| Dados do usuário: `memories/`, `skills/`, `vault/`, `planning/` | `%LOCALAPPDATA%\agent-code\dados` | `~/.local/share/agent-code/dados` |
| Banco (PostgreSQL embutido) | `%LOCALAPPDATA%\agent-code\pgdata` | `~/.local/share/agent-code/pgdata` |
| Configuração desta máquina, logs, caches | `%APPDATA%\agent-code-desktop\agent-code-local` | `~/.config/agent-code-desktop/agent-code-local` |
| Anexos das conversas, ícones de projeto | `%APPDATA%\agent-code-desktop` | `~/.config/agent-code-desktop` |
| Backups (até o usuário escolher outra pasta) | `Documentos\Agent Code Backups` | `~/Documents/Agent Code Backups` |
| Backup feito antes de uma restauração | `%LOCALAPPDATA%\agent-code\backups-antes-da-restauracao` | `~/.local/share/agent-code/backups-antes-da-restauracao` |

Na variante Homol o nome das pastas é `agent-code-homol`. Com
`AGENT_CODE_DEV_DATA_DIR` (instância isolada de desenvolvimento) tudo fica dentro
da pasta indicada.

## A pasta "Salvar dados" deixou de existir

Antes o usuário escolhia uma pasta (quase sempre no OneDrive) para memórias,
skills, cofre e planos. Agora esses dados moram na pasta local fixa acima, e quem
vai para a nuvem é só o arquivo de backup.

Na primeira abertura da versão nova (`src/main/dataTransition.ts`):

1. a pasta antiga (a do ponteiro `~/.agent-code/location.json`, ou
   `Documentos/agent-code`) é **copiada** para `dados`;
2. cada arquivo é conferido por tamanho e SHA-256, e a contagem por pasta;
3. só então o app passa a usar a pasta local e grava
   `dados/.agent-code-transicao.json` (de onde veio, quando, quantos arquivos).

A pasta antiga **nunca é apagada nem alterada**, e o ponteiro continua apontando
para ela: o outro computador, ainda na versão anterior, segue funcionando. O
usuário apaga a pasta antiga quando quiser. Se a cópia falhar, o app continua na
pasta antiga, registra o motivo no log e tenta de novo na próxima abertura.

Os backups antigos do banco (`<pasta antiga>/backups/*.dump`) ficam onde estão e
continuam na lista "Backups antigos" de Configurações › Backup e dados, de onde
podem ser restaurados. Nada novo é gravado nessa pasta.
