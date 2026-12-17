# Calendário SETRE / Salvador, abonos e jornada semanal
Atualização de 14/10/2026. Aplicar sobre a versão atualizada com o pacote atualizacao-ponto-simples, derivada de project (4).zip. Pacote parcial, sem dependências ou chaves.

## Resultado
- Calendário compartilhado pela equipe e motoristas, com 14 feriados de 2026 cadastrados. Os feriados zeram a carga prevista do dia e não criam entradas ou saídas fictícias.
- Coordenador pode cadastrar dispensa / abono integral, recesso de vários dias, abono parcial, informação ou suspensão de expediente com compensação. Pode aplicar a todos ou a um colaborador por lançamento; para vários colaboradores específicos, faça um lançamento para cada um.
- Nome e observação são opcionais. Datas, tratamento e quantidade de horas no abono parcial são necessários.
- Cancelamento desativa o lançamento e recalcula os saldos; mantém a auditoria. Para corrigir um período, cancele e cadastre o período correto.
- Relatórios do coordenador e espelho do colaborador usam as mesmas regras. Motoristas usam esse calendário nos relatórios e exportações, mantendo sua tela simples de marcação.
- Excel mantém o modelo original, seus campos de assinatura e as marcações reais. A nova aba Calendário e abonos mostra cada dia, horas trabalhadas, carga prevista, abono parcial, saldo e descrição. Na folha principal há uma indicação dessa aba.

## Jornada da equipe SETRE
Foi considerada a jornada já informada de 08h às 18h:

| Dias | Almoço previsto | Carga de trabalho |
|---|---|---|
| Segunda e sexta | 1h30 | 8h30 por dia |
| Terça, quarta e quinta | 1h | 9h por dia |
| Semana completa | — | 44h |

O sistema calcula o trabalho pelas marcações reais, sem descontar almoço duas vezes nem preencher almoço automaticamente. A regra vale para perfis account_kind=team que usam a carga padrão anterior de 528 minutos (média de 8h48). Perfis com carga personalizada mantêm essa configuração; se houver daily_target_by_weekday no work_schedule, a configuração individual por dia prevalece. Motoristas mantêm sua jornada anterior: foi confirmado o mesmo calendário, mas não a mesma escala de almoço.

Os cálculos são refeitos também para meses anteriores: feriados e nova distribuição semanal passam a refletir no espelho ao abrir o mês. Não há alteração das marcações antigas. Se algum colaborador tiver outra escala, é necessário manter a configuração individual correta antes de usar os saldos.

## Pontos facultativos, Dia do Servidor e recesso
O cadastro inicial NÃO é uma afirmação de que todas as dispensas da SETRE já foram publicadas ou incluídas. Há 14 feriados e registros informativos de suspensões confirmadas. Consulte FONTES-E-DATAS.md.

O dia 28/10/2026 aparece como informação para confirmar a data efetiva do Dia do Servidor. Não recebe abono automático: a dispensa pode ser transferida pelo órgão. Não foi presumido recesso de fim de ano nem Carnaval. Quando a chefia confirmar uma dispensa, cadastre a data real como Dispensa / abono integral. O cadastro permite outros anos, mas os feriados iniciais são apenas de 2026; não há sincronização automática com o Diário Oficial.

Suspensão com compensação NÃO é abono. A opção Sem expediente a compensar mantém a carga prevista para não apagar horas que precisam ser repostas. O sistema não distribui automaticamente reposições nem transfere saldo entre meses. A chefia segue a instrução normativa aplicável. Para uma dispensa efetivamente sem reposição, use Dispensa / abono integral.

## Regras de cálculo
- Feriado/dispensa integral: carga prevista zero; trabalho efetivamente registrado é preservado.
- Abono parcial: cobre até as horas faltantes da carga prevista, sem criar saldo positivo artificial. Se houver dois abonos parciais sobrepostos, vale o maior por dia (não a soma); para abonar um total maior, cancele e cadastre o total correto.
- Feriado mais abono parcial: não há crédito duplicado.
- Futuro, dias fora da escala e anteriores ao início do controle não recebem crédito de abono.
- Marcações incompletas continuam sinalizadas para revisão, mesmo em dia com abono. Complete/corrija a marcação quando necessário.
- Aprovar uma ocorrência de ausência ou documento não abona automaticamente: o coordenador deve cadastrar o abono na nova aba.

## Instalação — primeiro no Windows
1. Faça uma cópia da pasta atual project.
2. Extraia este ZIP. Copie as pastas src, supabase e tests para a raiz do projeto (onde está package.json), mesclando as pastas e substituindo os arquivos de mesmo nome. Não apague as pastas existentes.
3. Preserve .env, package.json, package-lock.json, Nginx e configurações existentes. Nenhuma chave foi incluída ou alterada. Não há necessidade de reinstalar dependências.

## SQL — antes de publicar o site
No VS Code, abra:

supabase/migrations/20261014150000_work_calendar.sql

Copie TODO o conteúdo para uma nova consulta no SQL Editor do Supabase usado pelo sistema e execute. Não execute no banco local de estudo. Execute somente esse SQL novo; não reexecute migrações antigas.

A consulta cria a tabela e funções do calendário, permissões, auditoria e os feriados iniciais. Não apaga ponto ou usuários. Pode ser reaplicada sem duplicar feriados nem reativar feriado cancelado. Se houver erro, pare e envie a mensagem antes de publicar. Use o procedimento de backup do banco da empresa antes da instalação; o backup dos arquivos do site não é backup do Supabase.

## Compilar — PowerShell do Windows
```powershell
cd "C:\Users\moises.almeida\Downloads\project"
npm run build
```
Só envie se terminar sem erro. Não há dist pronta neste pacote: a compilação local usa suas configurações existentes.

## Enviar — mesmo PowerShell
```powershell
$PontoUpload = "ponto-calendario-$(Get-Date -Format yyyyMMdd-HHmmss)"
scp -r ./dist "moises.almeida@10.18.0.122:/home/moises.almeida/$PontoUpload"
Write-Output $PontoUpload
```
Digite a senha e anote o nome completo ponto-calendario-... exibido. Enviar para a pasta temporária não publica o site. Informe esse nome na conversa para receber o bloco de backup e publicação com o caminho exato. O destino final permanece /var/www/controle-ponto. Não é necessário mexer nos containers de GLPI ou PostgreSQL.

## Conferência após publicar
Abra https://ponto.intranet.setre/ e use Ctrl+F5.

Coordenador → Calendário e abonos → selecione o mês no filtro superior. Para uma semana de recesso autorizado: Aplicar a Todos → Dispensa / abono integral → datas inicial e final → nome opcional → Salvar calendário. Confira o mês do recesso nos relatórios. Se atravessar o ano, confira os dois meses.

Para duas horas abonadas em um dia: selecione a pessoa → Abono parcial → mesma data inicial/final → 02:00 → Salvar calendário. Confira o espelho e a aba Calendário e abonos no Excel. Use uma conta de teste na primeira conferência.

A alteração do banco vale para todos os sites que usam esse Supabase, mas os arquivos do site precisam ser publicados em cada ambiente. Para Vercel, envie as alterações à branch Git conectada e aguarde o deploy; publicação na intranet não atualiza a Vercel.

## Validação
94 testes automatizados passaram, incluindo cálculo semanal, feriados, abonos, sobreposição, cancelamento, acesso ao banco e idempotência. Compilação e ESLint passaram. Testes de navegador com API simulada verificaram cadastro/cancelamento do calendário e reflexo no espelho, além dos fluxos anteriores de ponto. A exportação Excel foi testada para preservação do modelo e inclusão da aba de calendário, com feriado zerando carga e saldo.

Nenhuma consulta foi executada no banco real e nenhum arquivo foi publicado no servidor por esta entrega.
