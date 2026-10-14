# Atualização do sistema de ponto — 14/10/2026

Preparada a partir do arquivo project (4).zip enviado por Moisés. Este é um pacote parcial: copie sobre o projeto existente. Não é um sistema completo para instalar do zero.

## O que mudou

- Coordenador ativo pode ajustar ou incluir seu próprio ponto diretamente em Meu ponto → Ajustar meu ponto. Também continua podendo revisar e adicionar marcações em Coordenador → Marcações. Não depende de outro aprovador.
- Justificativa dos ajustes e parecer nas aprovações/recusas são opcionais para coordenadores. Descrição de ocorrência também é opcional para o coordenador.
- Colaboradores e motoristas podem selecionar Ponto esquecido, escolher o dia (inclusive anterior), entrada/saída e horário, preencher a justificativa e enviar para aprovação.
- Aprovar um ponto esquecido insere a marcação no espelho e no Excel; recusar não cria marcação. Enquanto pendente, o horário solicitado não conta na jornada.
- Correção de uma marcação existente continua disponível para colaboradores, sujeita à aprovação.
- Coordenador pode resolver seus pedidos antigos na aba Pedidos de ponto, inclusive os que antes dependiam de outro administrador.
- A aba Histórico de alterações foi removida. A auditoria permanece no banco, sem exclusão de registros.
- A antiga aba de solicitações foi renomeada para Ausências e documentos. Essa área não insere marcações: use o novo fluxo de ponto esquecido para isso.

Data, horário, tipo de marcação e identificação do colaborador continuam necessários. Nome e início do controle no cadastro permanecem necessários para identificar a pessoa e calcular a jornada. O preenchimento das justificativas dos colaboradores continua obrigatório. A marcação normal com o botão Bater ponto continua usando horário do servidor e geolocalização; esta atualização não muda essa regra.

## 1 — No Windows: faça uma cópia

Feche o terminal que está executando o projeto, se houver. Copie a pasta atual C:\Users\moises.almeida\Downloads\project para uma pasta de backup, por exemplo project-backup-20261014. Preserve seu .env e configurações existentes.

## 2 — Copie os arquivos do ZIP

Extraia este ZIP e copie as pastas src, supabase e tests para a raiz do projeto, onde está package.json. Mescle as pastas e confirme a substituição dos arquivos de mesmo nome. Não apague as pastas antigas nem coloque uma segunda pasta de projeto dentro da primeira.

São cinco arquivos de aplicação, um SQL novo e dois arquivos de testes. Não há mudança de package.json, dependências, .env, chaves, Edge Functions ou configuração HTTPS.

## 3 — Execute o SQL no Supabase

No VS Code, abra supabase/migrations/20261014120000_simple_punch_requests.sql e copie TODO o conteúdo.

No Supabase do sistema de ponto (o mesmo banco já utilizado): SQL Editor → nova consulta → cole o conteúdo → Run.

Execute somente esse novo arquivo. Ele pressupõe que a atualização de pedidos de alteração de 07/10 já foi aplicada. Inclui a regra de ajuste próprio e motivo opcional; não é preciso executar de novo os arquivos de 07/10 ou 13/10. Não use o banco local ponto_estudo.

A consulta é uma transação e pode ser reaplicada. Adiciona campos e índice para os novos pedidos e atualiza funções; não apaga usuários, pedidos, marcações ou auditoria. Se houver erro, pare antes de publicar e envie a mensagem. Não rode migrações antigas por cima dessa atualização: elas podem restaurar regras anteriores.

Faça o backup do banco pelo procedimento da empresa antes de uma alteração em produção. O backup dos arquivos do site na etapa 5 não substitui o backup do banco.

## 4 — Gere a versão no Windows

No PowerShell do computador, não no SSH do Ubuntu:

```powershell
cd "C:\Users\moises.almeida\Downloads\project"
npm run build
```

Só prossiga se terminar sem erro. A dist precisa ser gerada no seu projeto com sua configuração existente. Este pacote não contém dist pronta.

## 5 — Envie para uma pasta temporária

No MESMO PowerShell do Windows:

```powershell
$PontoUpload = "ponto-simples-$(Get-Date -Format yyyyMMdd-HHmmss)"
scp -r ./dist "moises.almeida@10.18.0.122:/home/moises.almeida/$PontoUpload"
Write-Output $PontoUpload
```

Digite a senha do servidor. Anote o nome ponto-simples-... exibido. O envio para essa pasta ainda não atualiza o site.

Conecte ao Ubuntu:

```powershell
ssh moises.almeida@10.18.0.122
```

No terminal do Ubuntu, cole este bloco. Quando solicitado, cole SOMENTE o nome ponto-simples-... que anotou:

```bash
(
  set -eu
  read -r -p 'Nome da pasta enviada (ponto-simples-...): ' PONTO_PASTA
  case "$PONTO_PASTA" in
    ponto-simples-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]) ;;
    *) printf 'Nome inválido. Nenhuma publicação feita.\n'; exit 1 ;;
  esac
  PONTO_STAGE="$HOME/$PONTO_PASTA"
  PONTO_DEST="/var/www/controle-ponto"
  PONTO_BACKUP="$HOME/ponto-backup-$(date +%Y%m%d-%H%M%S)"
  test -f "$PONTO_STAGE/index.html"
  test -d "$PONTO_STAGE/assets"
  sudo cp -a "$PONTO_DEST" "$PONTO_BACKUP"
  sudo mkdir -p "$PONTO_DEST/assets"
  sudo cp -a "$PONTO_STAGE/assets/." "$PONTO_DEST/assets/"
  sudo chmod -R a+rX "$PONTO_DEST/assets"
  sudo install -m 644 "$PONTO_STAGE/index.html" "$PONTO_DEST/index.html.novo"
  sudo mv "$PONTO_DEST/index.html.novo" "$PONTO_DEST/index.html"
  printf 'Publicado. Backup dos arquivos do site: %s\n' "$PONTO_BACKUP"
)
```

O procedimento mantém os assets anteriores e troca index.html por último. Não altera Nginx, HTTPS nem os containers GLPI/PostgreSQL. Se não aparecer Publicado, envie a saída para conferência.

## 6 — Confira no navegador

Abra https://ponto.intranet.setre/ e pressione Ctrl+F5.

Coordenador: Meu ponto → Ajustar meu ponto → escolha corrigir horário registrado ou Ponto esquecido → informe data, tipo e horário → Salvar marcação. A justificativa pode ficar vazia. Para a equipe, use Coordenador → Marcações.

Colaborador/motorista: Ajustar / ponto esquecido → Ponto esquecido → escolha a data anterior, tipo e horário → justifique → Enviar solicitação. O motorista encontra a opção abaixo de seus pontos do dia.

Coordenador: Pedidos de ponto → selecione o mês da data solicitada → confira o colaborador e horário → Aprovar alteração → Confirmar decisão. Parecer pode ficar vazio. Para recusar, use Recusar alteração e confirme. Confira o espelho e a exportação após aprovação.

Atenção aos filtros: um pedido de setembro aparece no filtro de setembro, mesmo se enviado em outubro. Pedidos com marcação já existente, datas futuras, anteriores ao início do controle, conta inativa ou horários fora de ordem são bloqueados. Se a jornada mudou após o pedido, a aprovação pode ser impedida para evitar sobrescrever ou duplicar uma marcação. Recuse o pedido conflitante e corrija o ponto ou peça nova solicitação.

## Vercel

Essa publicação só atualiza a intranet. Para Vercel, envie os arquivos atualizados à branch Git conectada ao projeto e aguarde o deploy. Se os dois sites usam o mesmo Supabase, aplique o SQL apenas uma vez nesse banco. Nenhuma mudança de rota é necessária nesta entrega.

## Verificações realizadas

86 testes automatizados passaram, incluindo os fluxos de autorização e os novos pedidos no PostgreSQL de testes. Compilação TypeScript/Vite e ESLint dos cinco arquivos modificados passaram. Teste de navegador com API simulada passou para colaborador, coordenador e motorista em tela de celular: reenvio, correção, pedido esquecido, aprovação sem parecer, atualização do espelho, recusa, ajuste próprio direto e ausência da aba de histórico.

Os testes não acessaram o Supabase real. Esta entrega não executou SQL nem publicou arquivos no servidor da empresa. Faça uma conferência com conta de teste após instalar.
