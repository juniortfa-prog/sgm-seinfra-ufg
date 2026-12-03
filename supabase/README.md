# Supabase — primeira etapa

O destino previsto é o projeto **sgm-seinfra-ufg** (`whjvmlcdomtmmgdzdheu`). Confirme o **nome e o ref** na conexão autorizada antes de aplicar a migração. A migração foi executada em PostgreSQL local descartável com funções de autenticação simuladas.

A migração cria três tabelas com RLS:

| Tabela | Responsabilidade |
| --- | --- |
| `sgm_profiles` | Vincula uma conta de Supabase Auth ao perfil e indica se está habilitada. |
| `sgm_campaigns` | Guarda código, contagem esperada, metadados da interface e catálogos. A segunda migração acrescenta o snapshot territorial da campanha. |
| `sgm_orders` | Preserva OS original, data, posição, classificação preparada, localização conciliada e pertinência ao balanço V54.9. |

Os quatro perfis habilitados têm a mesma permissão de consulta nesta etapa. Cada conta vê somente seu próprio perfil ativo. As tabelas não concedem leitura à role `anon` nem escrita à role `authenticated`. A habilitação de contas será administrada pelo responsável pelo banco.

## Validação local

- `npm ci`, `npm test` e `npm run build` verificam o cliente com fixtures sintéticas.
- `tests/sgm_rls.sql` testa a migração em PostgreSQL descartável. Execute primeiro `tests/sgm_auth_fixture.sql` para criar as roles e funções simuladas de Auth. Aplique as migrações na ordem dos arquivos e então execute o teste com `psql -v ON_ERROR_STOP=1` como proprietário. O teste reverte os registros sintéticos.
- Para conferir o acesso sem conexão, execute `npm run dev`. Para validar o login real em ambiente autorizado, copie `.env.example` para `.env.local`, preencha a chave publicável, reinicie o servidor e use uma conta previamente habilitada. Os módulos da V55.5 abrem após a validação da campanha. Veja o contrato de carga em `docs/ETAPA_02_CONTRATO_DE_DADOS.md`.

## Próxima migração

1. Conferir catálogo e identificadores do pacote privado em ambiente seguro. Modelar localidades, edifícios, blocos e vínculos com chaves textuais de origem. Aceitar localidades sem bloco e manter explicitamente os casos em revisão.
2. Mapear o conteúdo para o formato `D` e validar o manifesto antes da carga. Importar privadamente em transação idempotente e conferir os totais históricos, temporais, operacionais e territoriais.
3. Modelar progresso, OT, vínculos OS–OT, pré-vistorias, roteiros, programação e eventos de auditoria. Programação, Kanban e Agenda devem consultar a mesma posição ativa, com unicidade por OT. Mover uma OT em transação, validar a versão esperada do registro e revogar aprovação da rota alterada. Registrar mudanças com a conta autenticada, a data e a versão anterior. Concluir e reabrir atualizam progresso e balanço sem alterar a OS original.
4. Antes de expor a escrita, testar as permissões de aprovação de Gestor/Supervisor, compartilhamento de roteiro aprovado por Encarregado e registro/encerramento pela Secretaria de OS. Testar concorrência e rodar os advisors no projeto autorizado.

## Carga histórica privada V55.3

Execute o importador em estação privada, com o ZIP e a configuração fora do checkout e da publicação. O comando padrão simula a carga integral sem instalar o driver de banco, abrir conexão ou escrever arquivos de saída com registros.

```bash
python scripts/importar_sgm_v553.py /caminho/privado/pacote.zip --config /caminho/privado/sgm-importacao.local.json
```

A configuração é JSON. Campos aceitos:

| Campo | Como preencher |
| --- | --- |
| `campo_balanco_original` | Caminho pontuado até o booleano de elegibilidade **já registrado** no JSONL. Para a V55.3 conferida, use `classificacao_preparada.elegivel_ao_balanco_v54_9_24m`. A validação é independente da data e da classificação. |
| `colunas_edificios` | Opcional. As chaves `localidade` e `bloco` apontam para os cabeçalhos do CSV 01. Na V55.3 conferida, use `campus` para localidade e `area_id` para bloco. |
| `rotulos_localidade` | Opcional. Mapa de ID do CSV 07 para o rótulo `site` usado na navegação V55.5 quando difere de `nome_localidade`. |
| `aliases_localidade` | Opcional. Mapa de rótulo territorial registrado para ID do CSV 07 quando a grafia da fonte difere do catálogo. Não usar a unidade requisitante para resolver campus. |
| `metadados_v55` | Opcional na simulação e obrigatório na escrita. Fornecer `original_metadata` (o objeto de metadados de `D` sem `rows`, `sites` ou `staff`), `sites_catalog` e `staff_catalog` da fonte privada. |

O importador grava a origem, a classificação e o território nas colunas existentes. A terceira migração acrescenta o SHA-256 do manifesto à campanha e o objeto JSONL original em `sgm_orders.source_record`, coluna reservada à operação administrativa. A mesma campanha é protegida por trava transacional. Reexecuções idênticas comparam campanha e linhas completas, sem duplicar. Uma divergência interrompe a carga, preservando o conteúdo anterior. A campanha histórica inteira é carregada na primeira execução, inclusive OS fora dos recortes.

### Verificação e execução remota

1. Conservar o ZIP e a configuração fora do checkout. Executar a simulação na estação privada e guardar apenas o resultado agregado. Conferir as contagens do manifesto, a data de referência e os totais dos catálogos.
2. Confirmar que a instância esperada é `sgm-seinfra-ufg` / `whjvmlcdomtmmgdzdheu`. Injetar `SGM_SUPABASE_ACCESS_TOKEN` no ambiente e rodar `python scripts/importar_sgm_v553.py --verificar-destino`. Se a confirmação falhar, interromper.
3. Antes da primeira alteração remota, revisar o SQL e reproduzir os testes locais com `tests/sgm_auth_fixture.sql`, as migrações em ordem e `tests/sgm_rls.sql` em PostgreSQL descartável. No projeto confirmado, verificar que é possível provisionar contas reais e perfis ativos e que os testes de acesso podem ser realizados antes da carga institucional.
4. Em checkout de desenvolvimento, executar `supabase init` se `supabase/config.toml` estiver ausente. Vincular explicitamente ao ref confirmado e revisar o histórico e a lista de migrações pendentes:

   ```bash
   supabase link --project-ref whjvmlcdomtmmgdzdheu
   supabase migration list --linked
   supabase db push --linked --dry-run
   ```

   Após revisar o plano e obter autorização de execução, aplicar com `supabase db push --linked`. Não usar opções de carga de seed. Reexaminar o histórico após a aplicação.
5. Antes da carga real, validar Auth e RLS na instância confirmada com sessões reais e dados sintéticos controlados. Verificar leitura de perfis ativos, bloqueio de anônimos, contas sem perfil ou inativas, ausência de escrita pelo cliente e proteção da coluna `source_record`. O fixture SQL das roles e funções simuladas destina-se exclusivamente ao PostgreSQL local.
6. Instalar o driver com `python -m pip install -r scripts/requirements-importacao.txt` e injetar `SGM_SUPABASE_DB_PASSWORD` no ambiente. Quando a carga for autorizada, acrescentar `--aplicar --confirmar-ref whjvmlcdomtmmgdzdheu` ao comando de simulação. O importador repete a verificação do projeto e usa TLS com verificação do hostname. Após a carga, conferir os quantitativos e a leitura autenticada. Divergências não autorizam sobrescrita ou exclusão.

Para repetir o teste de idempotência, execute as migrações em um PostgreSQL descartável com as funções de Auth simuladas, instale o driver e rode a suíte Python com `SGM_TEST_POSTGRES_PORT` apontando para a porta local dessa instância vazia.
## Inspeção remota no Windows

Execute na raiz do repositório. Use a CA da seção **SSL Configuration** do
[painel do projeto SGM](https://supabase.com/dashboard/project/whjvmlcdomtmmgdzdheu/settings/database)
ou a [CA Supabase 2021 distribuída na CLI 3.4.0](https://github.com/supabase/cli/blob/v3.4.0/apps/cli/src/command-internal/supabase-ca-templates/prod-ca-2021.ts),
testada com o Session Pooler deste projeto. Use o caminho relativo da CA para
evitar problemas do libpq com caminhos Windows que contêm acentos.

```powershell
$env:SGM_SUPABASE_DB_SSLROOTCERT = 'private/pooler-ca.pem'
& '.\private\tools\python\python.exe' scripts/inspecionar_migracoes_sgm.py --confirmar-ref whjvmlcdomtmmgdzdheu --testar-tls
& '.\private\tools\python\python.exe' scripts/inspecionar_migracoes_sgm.py --confirmar-ref whjvmlcdomtmmgdzdheu
```

A inspeção solicita a senha sem eco e usa uma transação somente leitura.
Confirme o histórico e a presença de objetos antes de interpretar o plano
da CLI. A ausência de histórico pode coexistir com tabelas já criadas.

A ajuda local da CLI 3.4.0 confirma `migration list --remote=<url>` e
`db push --remote=<url> --dry-run --skip-vault`. Para visualizar o plano
no Session Pooler, confirme o ref no prompt e informe a senha sem eco. A
CLI recebe a senha pelo ambiente do processo e a URL contém apenas os
parâmetros públicos. O plano indica as versões pendentes. A compatibilidade
do SQL com o catálogo remoto exige a inspeção acima.

```powershell
if ((Read-Host 'Confirme o Project Ref do SGM') -cne 'whjvmlcdomtmmgdzdheu') {
    throw 'Project Ref divergente'
}
$sgmCa = [uri]::EscapeDataString((Resolve-Path $env:SGM_SUPABASE_DB_SSLROOTCERT).Path)
$sgmUrl = 'postgresql://postgres.whjvmlcdomtmmgdzdheu@aws-1-sa-east-1.pooler.supabase.com:5432/postgres' +
    "?sslmode=verify-full&sslrootcert=$sgmCa&connect_timeout=10&options=-c%20default_transaction_read_only%3Don"
try {
    $env:PGPASSWORD = Read-Host 'Senha PostgreSQL do SGM' -MaskInput
    if (!$env:PGPASSWORD) { throw 'Senha ausente' }
    & '.\private\cli\supabase.exe' db push "--remote=$sgmUrl" --dry-run --skip-vault
    if ($LASTEXITCODE) { throw "Dry-run interrompido (código $LASTEXITCODE)" }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
```

Para uma carga posteriormente autorizada, acrescente `--session-pooler`
ao comando do importador junto de `--aplicar --confirmar-ref whjvmlcdomtmmgdzdheu`.
O importador também exige a verificação do destino pela API de gerenciamento.

## Homologação local da conferência e finalização da V55.7

Use exclusivamente o Supabase local com a campanha
`sgm-homologacao-ficticia-v557`. Se a conta ainda não existir, crie o usuário
`sgm-secretaria@example.test` em **Authentication → Users** no Studio local
(`http://127.0.0.1:54323`), com senha fictícia escolhida no próprio Studio.
Depois, no SQL Editor **local**, habilite a conta para o cenário da Equipe 1.

```sql
BEGIN;
INSERT INTO public.sgm_profiles(user_id, role, active)
SELECT id, 'secretaria_os', true FROM auth.users
WHERE email='sgm-secretaria@example.test'
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.sgm_operational_scopes
  (campaign_id,user_id,team,office,valid_from,assigned_by)
SELECT c.id,u.id,'Equipe 1','Eletrica',least(current_date,DATE '2026-12-01'),g.id
FROM public.sgm_campaigns c
JOIN auth.users u ON u.email='sgm-secretaria@example.test'
JOIN public.sgm_profiles p ON p.user_id=u.id AND p.role='secretaria_os' AND p.active
JOIN auth.users g ON g.email='sgm-piloto@example.test'
WHERE c.code='sgm-homologacao-ficticia-v557'
ON CONFLICT (campaign_id,user_id,team,office) DO NOTHING;
COMMIT;
```

1. Inicie `npm run dev -- --mode homologacao --host 127.0.0.1` e abra
   `http://127.0.0.1:5173/homologacao-v557/`. Selecione o período
   de 01/12/2026 a 02/12/2026 para a carga fictícia atual.
2. Como Encarregado, conclua todas as OS de uma OT fictícia da Equipe 1
   em roteiro aprovado, ou use uma OT cujas OS já estejam concluídas.
3. Em outra sessão, entre como Supervisor. Em **Execução → Ordens de trabalho**,
   abra a mesma OT, preencha o responsável pela conferência e use o botão original
   para conferir. Uma OT com OS pendentes ou impedidas não deve ser conferida.
4. Como Secretaria de OS, abra **Execução → Ordens de trabalho →
   OT conferidas aguardando finalização**. Use **Abrir e finalizar**,
   informe um responsável e uma referência fictícia como `BAIXA-QA-001`,
   e clique em **Finalizar OT**.
5. Confirme que a OT saiu da fila, exibe a referência fictícia e continua
   no mesmo roteiro. Em outra sessão ativa, a programação é reconsultada
   a cada dez segundos. O botão original **Desfazer finalização** devolve
   a OT à fila sem apagar o histórico.
