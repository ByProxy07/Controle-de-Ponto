# Ajuste do próprio ponto pelo coordenador

Atualização parcial de 13/10/2026 para o projeto com pedidos de alteração de 07/10 e correção de identificador de 08/10. Não é um projeto completo.

## O que muda
O coordenador (perfil admin ativo) pode revisar, adicionar e cancelar suas próprias marcações no painel de coordenação. A justificativa é opcional nos ajustes diretos do coordenador e os valores anteriores, novos valores e responsável ficam no histórico de auditoria. Os colaboradores continuam sujeitos à aprovação. As verificações de ordem dos horários, duplicidade, datas futuras e acesso permanecem.

O fluxo direto é: Coordenador → Marcações → selecione seu nome e o período → Revisar → informe o horário e, se quiser, a justificativa → salve. Para inserir marcação, use Adicionar marcação e selecione seu nome.

Pedidos já enviados pelo menu Meu ponto continuam sendo pedidos: o coordenador não aprova seu próprio pedido nessa lista. Para ajustar diretamente, use Revisar em Marcações. Pedidos antigos podem ser cancelados pelo solicitante; não são apagados automaticamente por esta atualização.

## 1. Faça uma cópia do projeto
No Windows, copie a pasta atual do projeto para guardar uma versão anterior. Preserve seu .env. Este pacote não contém nem altera chaves ou dependências.

## 2. Copie os arquivos
Extraia este ZIP. Copie as pastas src, supabase e tests para a raiz do projeto existente, onde fica package.json. Mescle as pastas e substitua os arquivos de mesmo nome. Não apague as pastas antigas e não coloque a pasta inteira do pacote dentro do projeto.

Arquivo de produção substituído: src/pages/AdminPanel.tsx.
SQL novo: supabase/migrations/20261013203000_admin_own_adjustment.sql.
Os dois arquivos em tests atualizam as verificações locais; não precisam ser enviados ao Nginx.

## 3. Aplique o SQL no Supabase
Abra o projeto Supabase usado pelo sistema → SQL Editor → nova consulta. Abra o arquivo SQL deste pacote em um editor, copie todo o conteúdo, cole na consulta e execute. Execute somente esse SQL novo, após a atualização de pedidos de alteração de 07/10 já instalada. Não execute no PostgreSQL de estudo ponto_estudo. Se houver erro, pare e envie a mensagem antes de publicar.

Esse SQL substitui apenas a função clock_adjust e suas permissões de execução. Não exclui usuários nem marcações. A autorização no banco passa a permitir o ajuste próprio assim que a consulta for aplicada.

## 4. Compile no Windows
Abra o PowerShell na pasta do projeto, onde fica package.json, e execute:

```powershell
npm run build
```

Use as dependências já instaladas. Esta atualização não exige alteração de package.json. A pasta dist gerada no seu computador usa a configuração do seu projeto; não há dist pronto neste ZIP.

## 5. Publique
Para a intranet, envie a nova dist ao servidor e publique seu conteúdo em /var/www/controle-ponto pelo procedimento de staging e backup já utilizado. O envio por scp sozinho não substitui os arquivos do site se o destino for uma pasta temporária. Preserve a configuração HTTPS do Nginx.

Para a Vercel, envie as alterações do código ao Git da branch conectada e aguarde o deploy terminar. A publicação da intranet não atualiza a Vercel. Se ambas usam o mesmo projeto Supabase, execute o SQL somente uma vez nesse projeto.

## 6. Confira
Recarregue o site com Ctrl+F5. Entre como coordenador ativo, selecione sua marcação, revise com e sem justificativa e confira o relatório e o histórico. Confirme também que colaborador comum continua usando o pedido de alteração. Faça a conferência inicialmente com uma conta de teste.

## Validação desta entrega
Passaram os 12 testes do arquivo punch-changes.test.mjs (incluindo o agrupamento), a compilação TypeScript/Vite e o ESLint do AdminPanel. Os testes cobrem ajuste próprio com auditoria, motivo vazio, nulo e curto aceitos, inserção, cancelamento, ordem dos horários, data futura, bloqueio de colaborador e de administrador inativo, e proibição de aprovar o próprio pedido. O teste visual automatizado não pôde executar porque o Chromium falhou ao iniciar neste ambiente; a conferência visual após publicação ainda é necessária. Nenhuma alteração foi aplicada diretamente ao seu servidor ou banco por esta entrega.

As solicitações dos colaboradores continuam exigindo justificativa. Esta mudança torna o campo opcional no ajuste direto do painel do coordenador. Se você já aplicou a versão anterior do SQL de 13/10, execute novamente o SQL deste pacote: ele atualiza a mesma função sem apagar dados.
