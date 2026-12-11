# Modo serviço — roteiro de reinício (para fazer na máquina)

O teste de reinício de verdade não pode ser automatizado: precisa da senha da conta,
de reiniciar a máquina e de um celular. Siga na ordem e anote o que não bater.

## Windows

1. Instale a versão nova (`AgentCode-setup.exe`).
2. Configurações > Sistema > **Modo serviço**: ligue, digite a senha do Windows no campo do
   app e aceite o pedido de administrador uma vez.
   Esperado: aviso "Modo serviço ligado…" e estado **Ligado**.
3. Feche a janela no X. Esperado: a janela some e o ícone fica na bandeja.
4. Reinicie o PC e não toque em nada. Esperado:
   - o Windows entra sozinho e a tela bloqueia em poucos segundos;
   - o Agent Code abre minimizado;
   - em até ~2 min o celular conecta (Wi-Fi e fora de casa), lista as conversas, envia,
     recebe, para e responde pergunta/permissão — sem desbloquear o PC.
5. Repita com Iniciar > **Desligar** e ligue de novo (caminho da inicialização rápida).
   Esperado: o mesmo do passo 4.
6. Gerenciador de Tarefas: finalize o Agent Code. Esperado: volta em 2 a 4 s, e o celular
   reconecta sozinho.
7. No celular, Configurações > **Modo serviço do computador** > Desligar > "Desligar agora".
   Esperado: aviso verde no celular e, no PC, estado **Desligado**.
8. Reinicie. Esperado: o Windows volta a pedir a senha e o app não abre sozinho.
9. Se algo falhar com o modo ligado: `C:\ProgramData\AgentCode\Vigia\vigia.log`.

## Linux (KDE e GNOME, app instalado pelo `.deb`)

Faça uma vez no KDE (SDDM ou Plasma Login) e uma vez no GNOME (GDM).

1. Instale o `.deb` (`sudo apt install ./AgentCode-linux-amd64.deb`).
2. Configurações > Sistema > **Modo serviço**: ligue e confirme a senha de administrador
   no pedido do sistema. Esperado: estado **Ligado** e o app reabre uma vez.
3. Confira (terminal):
   - `systemctl --user status agent-code-vigia.service` → ativo;
   - KDE: `cat /etc/sddm.conf.d/zz-agent-code-servico.conf` (ou
     `/etc/plasmalogin.conf.d/…`) com `User=` = você;
   - GNOME: `grep -A3 '\[daemon\]' /etc/gdm3/custom.conf` (ou `/etc/gdm/custom.conf`) com
     `AutomaticLoginEnable=true` e o resto do arquivo intacto;
   - `ls ~/.config/autostart/agent-code-bloquear.desktop` → existe.
4. Feche a janela. KDE: o ícone fica na bandeja. GNOME sem a extensão de bandeja: a janela
   some sem ícone — abra o app pelo menu para voltar.
5. Reinicie sem tocar em nada. Esperado:
   - entra sozinho na sua conta e a tela bloqueia logo em seguida;
   - o Agent Code abre; em até ~2 min o celular conecta e conversa.
6. Primeiro boot depois de ligar: o chaveiro pode pedir a senha uma vez.
   Esperado: depois disso, as contas (Claude/GitHub) continuam funcionando sem pedir de novo.
7. `kill -9` no processo principal do Agent Code. Esperado: volta em poucos segundos
   (`journalctl --user -u agent-code-vigia -n 20` mostra o relançamento).
8. Prioridade: `ps -eo pid,ni,comm | grep -i agent` → o processo principal com nice negativo.
9. Desligue no app (pede administrador). Esperado: estado **Desligado**; o arquivo do
   gerenciador de login, a unidade do vigia e o autostart somem; reinicie e a senha volta a ser pedida.
10. Pelo celular, desligar sem ninguém no PC: vigia e prioridade saem, mas o login automático só
    sai quando alguém confirmar a senha de administrador no PC (o celular avisa o erro).
