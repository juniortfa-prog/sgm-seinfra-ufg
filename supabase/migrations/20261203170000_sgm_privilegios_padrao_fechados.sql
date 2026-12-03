-- SGM SEINFRA/UFG | Seguranca | Privilegios padrao fechados para a Data API.
-- Substitui o arquivo vazio 20261129145640_sgm_restricao_privilegios_padrao.sql.
--
-- Por padrao, o Supabase concede acesso automatico a anon/authenticated em
-- todo objeto novo do schema public, e o PostgreSQL concede EXECUTE a PUBLIC
-- em toda funcao nova. Assim, um GRANT esquecido em migracao futura abriria
-- dados por engano. A partir desta migracao, objeto novo nasce FECHADO:
-- o acesso exige GRANT explicito (padrao ja seguido pelas migracoes do SGM).
-- Objetos existentes nao sao alterados aqui; seus GRANT/REVOKE continuam valendo.
-- service_role (uso exclusivo no servidor) mantem o padrao do Supabase.
BEGIN;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
-- O EXECUTE para PUBLIC e um padrao global do PostgreSQL (nao por schema).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMIT;
