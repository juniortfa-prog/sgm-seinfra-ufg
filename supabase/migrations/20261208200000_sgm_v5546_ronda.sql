-- SGM V55.46 — Módulo Ronda (técnico de manutenção), por tema.
-- Perfil novo "tecnico" (Técnico de manutenção): entra pela /campo/, vê só as áreas vinculadas
-- pelo gestor, faz rondas por tema (Elétrica, Hidráulica, Cobertura, Civil, Serralheria,
-- Refrigeração ou Completa) com o checklist do Anexo A, e o que precisa de oficina vira
-- solicitação. Gestor ou supervisor transformam a solicitação em OS do SGM (Nova OS) ou descartam.
-- A base histórica de OS não muda. Nenhum técnico é pré-cadastrado (decisão D3).
BEGIN;

-- 1) Perfil novo
ALTER TABLE public.sgm_profiles DROP CONSTRAINT sgm_profiles_role_check;
ALTER TABLE public.sgm_profiles ADD CONSTRAINT sgm_profiles_role_check
    CHECK (role = ANY (ARRAY['gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico']));
ALTER TABLE public.sgm_access_requests DROP CONSTRAINT sgm_access_requests_requested_role_check;
ALTER TABLE public.sgm_access_requests ADD CONSTRAINT sgm_access_requests_requested_role_check
    CHECK (requested_role = ANY (ARRAY['supervisor','encarregado','secretaria_os','colaborador','tecnico']));
ALTER TABLE public.sgm_access_requests DROP CONSTRAINT sgm_access_requests_decided_role_check;
ALTER TABLE public.sgm_access_requests ADD CONSTRAINT sgm_access_requests_decided_role_check
    CHECK (decided_role IS NULL OR decided_role = ANY (ARRAY['gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico']));

-- 2) Tabelas
CREATE TABLE public.sgm_area_tecnicos (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    area_id text NOT NULL REFERENCES public.sgm_areas_manutencao(id),
    user_id uuid NOT NULL REFERENCES auth.users(id),
    inicio timestamptz NOT NULL DEFAULT now(),
    fim timestamptz,
    atribuido_por uuid NOT NULL REFERENCES auth.users(id),
    encerrado_por uuid REFERENCES auth.users(id),
    CHECK (fim IS NULL OR fim >= inicio)
);
CREATE UNIQUE INDEX sgm_area_tecnicos_um_ativo ON public.sgm_area_tecnicos(area_id) WHERE fim IS NULL;
CREATE INDEX sgm_area_tecnicos_user ON public.sgm_area_tecnicos(user_id) WHERE fim IS NULL;

CREATE TABLE public.sgm_ronda_itens (
    id integer PRIMARY KEY CHECK (id BETWEEN 1 AND 999),
    ambiente text NOT NULL,
    item text NOT NULL,
    verificar text NOT NULL,
    pequeno_reparo text NOT NULL,
    abrir_os_quando text NOT NULL,
    oficina_indicada text NOT NULL,
    oficinas text[] NOT NULL,
    prioridade text NOT NULL,
    nivel text NOT NULL CHECK (nivel IN ('emergencial','condicional','normal')),
    temas text[] NOT NULL,
    ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE public.sgm_rondas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tecnico uuid NOT NULL REFERENCES auth.users(id),
    edificacao_id bigint NOT NULL REFERENCES public.sgm_area_edificacoes(id),
    area_id text REFERENCES public.sgm_areas_manutencao(id),
    tema text NOT NULL CHECK (tema IN ('completa','eletrica','hidraulica','cobertura','civil','serralheria','refrigeracao')),
    pavimento text NOT NULL CHECK (length(btrim(pavimento)) BETWEEN 1 AND 60),
    situacao text NOT NULL DEFAULT 'andamento' CHECK (situacao IN ('andamento','finalizada','cancelada')),
    iniciada_em timestamptz NOT NULL DEFAULT now(),
    finalizada_em timestamptz,
    observacao text CHECK (observacao IS NULL OR length(observacao) <= 1000),
    resumo jsonb
);
CREATE UNIQUE INDEX sgm_rondas_uma_em_andamento ON public.sgm_rondas(tecnico) WHERE situacao = 'andamento';
CREATE INDEX sgm_rondas_edificacao ON public.sgm_rondas(edificacao_id, tema, finalizada_em DESC);

CREATE TABLE public.sgm_ronda_marcas (
    ronda_id uuid NOT NULL REFERENCES public.sgm_rondas(id),
    item_id integer NOT NULL REFERENCES public.sgm_ronda_itens(id),
    situacao text NOT NULL CHECK (situacao IN ('ok','reparado','abrir_os','risco','na')),
    feito text CHECK (feito IS NULL OR length(feito) <= 300),
    local text CHECK (local IS NULL OR length(local) <= 200),
    descricao text CHECK (descricao IS NULL OR length(descricao) <= 500),
    oficina text,
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (ronda_id, item_id)
);

CREATE TABLE public.sgm_ronda_solicitacoes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ronda_id uuid NOT NULL REFERENCES public.sgm_rondas(id),
    item_id integer NOT NULL REFERENCES public.sgm_ronda_itens(id),
    edificacao_id bigint NOT NULL REFERENCES public.sgm_area_edificacoes(id),
    area_id text REFERENCES public.sgm_areas_manutencao(id),
    tecnico uuid NOT NULL REFERENCES auth.users(id),
    tipo text NOT NULL CHECK (tipo IN ('abrir_os','risco')),
    prioridade text NOT NULL CHECK (prioridade IN ('Emergencial','A avaliar','Normal')),
    local text NOT NULL,
    descricao text NOT NULL,
    oficina text NOT NULL,
    situacao text NOT NULL DEFAULT 'nova' CHECK (situacao IN ('nova','os_aberta','descartada')),
    os_id text,
    motivo text,
    criada_em timestamptz NOT NULL DEFAULT now(),
    decidido_por uuid REFERENCES auth.users(id),
    decidido_em timestamptz,
    UNIQUE (ronda_id, item_id)
);
CREATE INDEX sgm_ronda_solicitacoes_situacao ON public.sgm_ronda_solicitacoes(situacao, criada_em);

ALTER TABLE public.sgm_area_tecnicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sgm_ronda_itens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sgm_rondas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sgm_ronda_marcas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sgm_ronda_solicitacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sgm_area_tecnicos, public.sgm_ronda_itens, public.sgm_rondas, public.sgm_ronda_marcas,
    public.sgm_ronda_solicitacoes FROM PUBLIC, anon, authenticated;

-- 3) Checklist do Anexo A (50 itens). Oficinas já no nome do SGM (Pedreiro = Alvenaria; Pintor = Pintura/Gesso).
INSERT INTO public.sgm_ronda_itens(id, ambiente, item, verificar, pequeno_reparo, abrir_os_quando, oficina_indicada,
    oficinas, prioridade, nivel, temas) VALUES
    (1,'Área externa','Iluminação externa (postes, refletores, arandelas)','Pontos apagados, piscando ou acesos de dia; luminária quebrada','Trocar lâmpada de arandela ou ponto acessível com escada de até 2 m','Poste ou refletor em altura, fotocélula/relé com defeito, circuito inteiro apagado','Elétrica',ARRAY['Elétrica']::text[],'Emergencial','emergencial',ARRAY['eletrica']::text[]),
    (2,'Área externa','Calçadas, rampas e escadas externas','Piso solto ou afundado, buraco, degrau quebrado, risco de tropeço','Sinalizar o local com fita ou cone','Recompor piso, degrau, rampa ou meio-fio','Pedreiro',ARRAY['Alvenaria']::text[],'Emergencial se houver risco de queda','condicional',ARRAY['civil']::text[]),
    (3,'Área externa','Portões, grades e alambrados','Abre e fecha, trinco, cadeado, ferrugem, partes soltas ou cortantes','Lubrificar dobradiças e trincos, reapertar parafusos','Solda, peça quebrada, portão desalinhado ou arrastando, corrosão avançada','Serralheria',ARRAY['Serralheria']::text[],'Normal','normal',ARRAY['serralheria']::text[]),
    (4,'Área externa','Tampas de caixas e grelhas','Tampas quebradas, faltando ou desniveladas','Sinalizar e isolar se houver risco de queda','Substituir tampa ou reparar caixa','Pedreiro',ARRAY['Alvenaria']::text[],'Emergencial se houver risco de queda','condicional',ARRAY['civil']::text[]),
    (5,'Área externa','Drenagem, ralos e caixas de esgoto','Grelhas entupidas, água empoçada, esgoto retornando ou com mau cheiro','Retirar folhas e lixo das grelhas','Rede entupida, caixa de esgoto transbordando, retorno de esgoto','Hidráulica',ARRAY['Hidráulica']::text[],'Emergencial','emergencial',ARRAY['hidraulica']::text[]),
    (6,'Área externa','Calhas e condutores aparentes','Transbordando na chuva, soltos, entupidos ou quebrados','Nenhum (não subir no telhado)','Limpeza ou reparo de calha e condutor','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['cobertura']::text[]),
    (7,'Circulação','Iluminação','Lâmpadas queimadas ou piscando, luminária sem difusor','Trocar lâmpada; recolocar difusor','Luminária danificada, reator/driver com defeito, circuito todo apagado','Elétrica',ARRAY['Elétrica']::text[],'Emergencial','emergencial',ARRAY['eletrica']::text[]),
    (8,'Circulação','Iluminação de emergência','Botão de teste; LED de carga aceso; bloco fixado','Recolocar o plugue na tomada; refixar o bloco','Não acende no teste, bateria fraca, sem tomada próxima','Elétrica',ARRAY['Elétrica']::text[],'Emergencial','emergencial',ARRAY['eletrica']::text[]),
    (9,'Circulação','Tomadas e interruptores','Espelho quebrado ou solto, faísca, aquecimento, cheiro de queimado','Reapertar ou trocar o espelho, sem mexer na fiação','Tomada/interruptor com defeito, aquecimento, marca de queimado, fio exposto','Elétrica',ARRAY['Elétrica']::text[],'Emergencial se houver fio exposto ou aquecimento','condicional',ARRAY['eletrica']::text[]),
    (10,'Circulação','Corrimãos e guarda-corpos','Firmeza, partes soltas ou faltando, pontas cortantes','Reapertar parafusos acessíveis','Solto da base, precisa de solda, peça faltando','Serralheria',ARRAY['Serralheria']::text[],'Emergencial se houver risco de queda','condicional',ARRAY['serralheria']::text[]),
    (11,'Circulação','Pisos e rodapés','Peças soltas, trincadas ou ocas, desnível, rodapé solto','Sinalizar se houver risco de tropeço','Reassentar piso ou rodapé','Pedreiro',ARRAY['Alvenaria']::text[],'Normal','normal',ARRAY['civil']::text[]),
    (12,'Circulação','Forro','Placas deslocadas, manchadas ou caídas; forro cedendo','Reposicionar placa modular solta (até 2 m)','Forro com risco de queda, gesso trincado, mancha de umidade (anotar possível origem)','Pedreiro',ARRAY['Alvenaria']::text[],'Emergencial se houver risco de queda','condicional',ARRAY['civil']::text[]),
    (13,'Circulação','Paredes e pintura','Fissuras, reboco solto, umidade, mofo, pintura descascada, pichação','Nenhum','Fissura, reboco solto ou umidade: Pedreiro. Repintura: Pintor','Pedreiro / Pintor',ARRAY['Alvenaria','Pintura/Gesso']::text[],'Normal','normal',ARRAY['civil']::text[]),
    (14,'Circulação','Portas e fechaduras','Abre e fecha, maçaneta, fechadura, dobradiça, mola aérea, batente','Reapertar maçaneta e dobradiças; lubrificar','Fechadura quebrada, porta empenada ou arrastando, mola aérea com defeito','Serralheria',ARRAY['Serralheria']::text[],'Normal','normal',ARRAY['serralheria']::text[]),
    (15,'Circulação','Rotas de fuga e portas corta-fogo','Saídas desobstruídas, placas de saída, porta corta-fogo fechando sozinha, barra antipânico','Pedir ao setor que desobstrua a passagem','Mola, barra antipânico ou porta corta-fogo com defeito','Serralheria',ARRAY['Serralheria']::text[],'Emergencial','emergencial',ARRAY['serralheria']::text[]),
    (16,'Circulação','Extintores e hidrantes','No lugar, lacre, ponteiro no verde, validade, acesso livre','Liberar o acesso','Vencido, descarregado, sem lacre ou faltando: comunicar ao encarregado','Comunicar encarregado','{}'::text[],'Emergencial','emergencial',ARRAY['serralheria']::text[]),
    (17,'Sanitários','Torneiras','Pingando, vazando, solta, arejador entupido, sem água','Trocar vedante ou reparo, limpar arejador, reapertar','Torneira quebrada, vazamento na parede ou embutido','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['hidraulica']::text[]),
    (18,'Sanitários','Válvulas de descarga','Disparada, fraca, vazando no vaso, botão solto','Regular a vazão, reapertar botão e acabamento','Reparo interno ou troca da válvula, vazamento embutido','Hidráulica',ARRAY['Hidráulica']::text[],'Emergencial se o sanitário ficar sem uso','condicional',ARRAY['hidraulica']::text[]),
    (19,'Sanitários','Caixas acopladas','Água escorrendo sem parar, boia, botão, tampa','Regular a boia, ajustar o botão','Troca do mecanismo, caixa trincada','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['hidraulica']::text[]),
    (20,'Sanitários','Bacias sanitárias e assentos','Fixação, vazamento na base, entupimento, assento quebrado','Desentupir com desentupidor; reapertar ou trocar assento','Vaso solto ou trincado, vazamento na base, entupimento que não sai','Hidráulica',ARRAY['Hidráulica']::text[],'Emergencial se o sanitário ficar sem uso','condicional',ARRAY['hidraulica']::text[]),
    (21,'Sanitários','Mictórios','Válvula, vazamento, entupimento','Regular a válvula; limpar o ralo','Troca de peças, entupimento persistente','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['hidraulica']::text[]),
    (22,'Sanitários','Lavatórios, cubas e sifões','Sifão pingando, cuba solta, ralo lento','Reapertar sifão, trocar vedação, limpar ralo','Cuba ou bancada solta, cuba ou sifão quebrado','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['hidraulica']::text[]),
    (23,'Sanitários','Ralos e cheiro de esgoto','Mau cheiro, ralo entupido, água voltando','Limpar grelha; jogar água no ralo seco (fecho hídrico)','Cheiro persistente ou retorno de esgoto','Hidráulica',ARRAY['Hidráulica']::text[],'Emergencial','emergencial',ARRAY['hidraulica']::text[]),
    (24,'Sanitários','Chuveiros (onde houver)','Liga, esquenta, vazamento, fio aparente','Trocar a resistência com o disjuntor do circuito desligado','Fio derretido, disjuntor desarmando, sem aquecer após a troca: Elétrica. Vazamento: Hidráulica','Elétrica / Hidráulica',ARRAY['Elétrica','Hidráulica']::text[],'Normal','normal',ARRAY['eletrica','hidraulica']::text[]),
    (25,'Sanitários','Portas de box e divisórias','Trinco, dobradiça, porta alinhada, divisória firme','Reapertar; trocar trinco simples','Divisória solta, porta quebrada','Serralheria',ARRAY['Serralheria']::text[],'Normal','normal',ARRAY['serralheria']::text[]),
    (26,'Sanitários','Barras de apoio (sanitário acessível)','Barras firmes e no lugar','Reapertar','Barra solta ou faltando','Serralheria',ARRAY['Serralheria']::text[],'Emergencial','emergencial',ARRAY['serralheria']::text[]),
    (27,'Sanitários','Acessórios (papeleira, saboneteira, toalheiro, espelho)','Soltos, quebrados ou faltando','Refixar ou reapertar','Bucha não segura na parede, espelho trincado','Pedreiro',ARRAY['Alvenaria']::text[],'Normal','normal',ARRAY['civil']::text[]),
    (28,'Sanitários','Revestimentos','Azulejos soltos, ocos ou quebrados, rejunte aberto','Nenhum','Reassentar revestimento','Pedreiro',ARRAY['Alvenaria']::text[],'Normal','normal',ARRAY['civil']::text[]),
    (29,'Sanitários','Iluminação e exaustor','Lâmpadas acesas, exaustor funcionando','Trocar lâmpada','Exaustor parado, luminária danificada','Elétrica',ARRAY['Elétrica']::text[],'Normal','normal',ARRAY['eletrica']::text[]),
    (30,'Copas','Torneira, pia e sifão','Vazamento, entupimento','Reapertar; desentupir o sifão','Peça quebrada, vazamento embutido','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['hidraulica']::text[]),
    (31,'Copas','Tomadas de eletrodomésticos','Tomada aquecida ou derretida, benjamim ou extensão','Orientar o usuário a não sobrecarregar','Tomada aquecida, derretida ou insuficiente','Elétrica',ARRAY['Elétrica']::text[],'Emergencial se houver aquecimento','condicional',ARRAY['eletrica']::text[]),
    (32,'Bebedouros','Bebedouros','Liga, gela, sai água, vazamento, botão/torneira','Verificar se está ligado; reapertar botão','Não gela: Refrigeração. Sem água ou vazando: Hidráulica','Refrigeração / Hidráulica',ARRAY['Refrigeração','Hidráulica']::text[],'Emergencial','emergencial',ARRAY['hidraulica','refrigeracao']::text[]),
    (33,'Salas','Iluminação','Lâmpadas queimadas ou piscando','Trocar lâmpada','Luminária danificada, circuito apagado','Elétrica',ARRAY['Elétrica']::text[],'Normal','normal',ARRAY['eletrica']::text[]),
    (34,'Salas','Tomadas e interruptores','Mesmos pontos do item 9','Reapertar ou trocar o espelho','Defeito, aquecimento, fio exposto','Elétrica',ARRAY['Elétrica']::text[],'Emergencial se houver fio exposto ou aquecimento','condicional',ARRAY['eletrica']::text[]),
    (35,'Salas','Ar-condicionado','Liga, gela, água pingando, barulho, controle remoto','Trocar pilhas do controle','Não liga, não gela, pingando, barulho, gelo na tubulação','Refrigeração',ARRAY['Refrigeração']::text[],'Normal','normal',ARRAY['refrigeracao']::text[]),
    (36,'Salas','Ventiladores','Funciona, velocidades, balanço, fixação','Reapertar pás e grade','Motor com defeito, balanço forte, fixação no teto','Elétrica',ARRAY['Elétrica']::text[],'Normal','normal',ARRAY['eletrica']::text[]),
    (37,'Salas','Janelas e vidros','Abre e fecha, trinco, roldana, vidro trincado ou quebrado','Limpar e lubrificar trilho, reapertar trinco','Vidro quebrado (isolar), esquadria emperrada ou quebrada','Serralheria',ARRAY['Serralheria']::text[],'Emergencial se houver vidro quebrado','condicional',ARRAY['serralheria']::text[]),
    (38,'Salas','Quadros, lousas e suportes de TV/projetor','Fixação na parede ou no teto','Reapertar parafusos acessíveis','Suporte solto, risco de queda','Serralheria',ARRAY['Serralheria']::text[],'Emergencial se houver risco de queda','condicional',ARRAY['serralheria']::text[]),
    (39,'Salas','Paredes, teto e piso','Infiltração, mofo, fissuras, piso solto, forro manchado','Nenhum','Infiltração ou fissura: Pedreiro. Pintura: Pintor','Pedreiro / Pintor',ARRAY['Alvenaria','Pintura/Gesso']::text[],'Normal','normal',ARRAY['civil']::text[]),
    (40,'Instalações elétricas','Quadros de distribuição (só olhar, não abrir)','Porta fechada, identificação, zumbido, cheiro de queimado, porta quente, objetos encostados','Retirar objetos da frente; fechar a porta','Qualquer anormalidade, disjuntor desarmando, porta quebrada ou sem tranca','Elétrica',ARRAY['Elétrica']::text[],'Emergencial','emergencial',ARRAY['eletrica']::text[]),
    (41,'Instalações elétricas','Fios, eletrodutos e canaletas','Fios ou emendas expostos, eletroduto solto, canaleta aberta','Recolocar tampa de canaleta, se não houver fio exposto','Fio ou emenda exposta: isolar e abrir solicitação','Elétrica',ARRAY['Elétrica']::text[],'Emergencial','emergencial',ARRAY['eletrica']::text[]),
    (42,'Instalações elétricas','Falta de energia','Ambiente ou andar sem energia','Não rearmar disjuntor que volta a desarmar','Qualquer falta de energia','Elétrica',ARRAY['Elétrica']::text[],'Emergencial','emergencial',ARRAY['eletrica']::text[]),
    (43,'Instalações hidráulicas','Vazamentos e umidade','Poças, manchas, paredes úmidas, tubulação aparente pingando','Reapertar conexão aparente e acessível','Vazamento embutido, tubo rompido, umidade sem origem visível','Hidráulica',ARRAY['Hidráulica']::text[],'Emergencial','emergencial',ARRAY['hidraulica']::text[]),
    (44,'Instalações hidráulicas','Registros','Abrem e fecham, vazamento pela haste','Reapertar a porca da haste','Registro travado, quebrado ou vazando','Hidráulica',ARRAY['Hidráulica']::text[],'Normal','normal',ARRAY['hidraulica']::text[]),
    (45,'Instalações hidráulicas','Reservatórios e extravasor (ladrão)','Ladrão escorrendo sem parar, tampa da caixa d''água','Nenhum','Boia com defeito, ladrão escorrendo, falta de água','Hidráulica',ARRAY['Hidráulica']::text[],'Emergencial se faltar água','condicional',ARRAY['hidraulica']::text[]),
    (46,'Cobertura e fachada','Infiltração no último pavimento','Manchas, goteiras, forro molhado','Proteger móveis e equipamentos; avisar o setor','Goteira ou infiltração vinda da cobertura','Pedreiro',ARRAY['Alvenaria']::text[],'Emergencial se atingir equipamentos ou instalação elétrica','condicional',ARRAY['cobertura']::text[]),
    (47,'Cobertura e fachada','Telhas, rufos e platibandas (vistos do chão)','Telhas quebradas ou deslocadas, rufos soltos','Nenhum (não subir no telhado)','Reparo na cobertura','Pedreiro',ARRAY['Alvenaria']::text[],'Normal','normal',ARRAY['cobertura']::text[]),
    (48,'Cobertura e fachada','Fachada e marquises','Revestimento solto, reboco caindo, ferragem aparente','Isolar a área abaixo','Qualquer risco de queda de material','Pedreiro',ARRAY['Alvenaria']::text[],'Emergencial','emergencial',ARRAY['cobertura']::text[]),
    (49,'Cobertura e fachada','Pintura externa','Descascada, manchada, pichação','Nenhum','Repintura','Pintor',ARRAY['Pintura/Gesso']::text[],'Normal','normal',ARRAY['cobertura']::text[]),
    (50,'Geral','Outras ocorrências','Qualquer problema não listado','Conforme o caso','Descrever na observação','Conforme o caso','{}'::text[],'Conforme o caso','normal',ARRAY['eletrica','hidraulica','cobertura','civil','serralheria','refrigeracao']::text[]);

-- 4) Funções auxiliares
CREATE FUNCTION sgm_internal.ronda_temas() RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT '[{"id":"eletrica","nome":"Elétrica"},{"id":"hidraulica","nome":"Hidráulica"},
             {"id":"cobertura","nome":"Cobertura, fachada e calhas"},{"id":"civil","nome":"Civil (pedreiro e pintor)"},
             {"id":"serralheria","nome":"Serralheria e segurança"},{"id":"refrigeracao","nome":"Refrigeração"},
             {"id":"completa","nome":"Completa (todos os itens)"}]'::jsonb $$;

CREATE FUNCTION sgm_internal.ronda_item_no_tema(p_temas text[], p_tema text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT p_tema = 'completa' OR p_tema = ANY(p_temas) $$;

CREATE FUNCTION sgm_internal.tecnico_or_fail() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.actor_or_fail();
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND role = 'tecnico' AND active) THEN
        RAISE EXCEPTION 'SGM: tela exclusiva do tecnico de manutencao' USING ERRCODE = '42501';
    END IF;
    RETURN v;
END $$;

CREATE FUNCTION sgm_internal.ronda_gestao_or_fail() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.actor_or_fail();
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND role IN ('gestor','supervisor') AND active) THEN
        RAISE EXCEPTION 'SGM: somente gestor e supervisor acompanham as rondas' USING ERRCODE = '42501';
    END IF;
    RETURN v;
END $$;

-- Ronda do próprio técnico, ainda em andamento (trava a linha).
CREATE FUNCTION sgm_internal.ronda_propria(p_ronda uuid, p_tecnico uuid) RETURNS public.sgm_rondas
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.sgm_rondas%ROWTYPE;
BEGIN
    SELECT * INTO r FROM public.sgm_rondas WHERE id = p_ronda AND tecnico = p_tecnico FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: ronda nao encontrada' USING ERRCODE = '22023'; END IF;
    IF r.situacao <> 'andamento' THEN RAISE EXCEPTION 'SGM: esta ronda ja foi encerrada e so pode ser consultada' USING ERRCODE = '40001'; END IF;
    RETURN r;
END $$;

-- 5) Técnico: tela inicial
CREATE FUNCTION sgm_internal.ronda_inicio() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail(); v_and public.sgm_rondas%ROWTYPE;
BEGIN
    SELECT * INTO v_and FROM public.sgm_rondas WHERE tecnico = v AND situacao = 'andamento';
    RETURN jsonb_build_object(
        'nome', sgm_internal.person_label(v),
        'hoje', sgm_internal.today_br(),
        'temas', (SELECT jsonb_agg(t.v || jsonb_build_object('itens',
                    (SELECT count(*) FROM public.sgm_ronda_itens i WHERE i.ativo AND sgm_internal.ronda_item_no_tema(i.temas, t.v ->> 'id'))))
                  FROM jsonb_array_elements(sgm_internal.ronda_temas()) AS t(v)),
        'areas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'campus', a.campus, 'quadras', a.quadras) ORDER BY a.id), '[]'::jsonb)
                  FROM public.sgm_area_tecnicos t JOIN public.sgm_areas_manutencao a ON a.id = t.area_id
                  WHERE t.user_id = v AND t.fim IS NULL),
        'edificacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'area_id', e.area_id,
                    'a_confirmar', e.localizacao_a_confirmar,
                    'ultimas', (SELECT coalesce(jsonb_object_agg(x.tema, x.quando), '{}'::jsonb) FROM (
                        SELECT r.tema, max(r.finalizada_em) AS quando FROM public.sgm_rondas r
                         WHERE r.edificacao_id = e.id AND r.situacao = 'finalizada' GROUP BY r.tema) x),
                    'pavimentos', (SELECT coalesce(jsonb_agg(p.pavimento ORDER BY p.n DESC), '[]'::jsonb) FROM (
                        SELECT r.pavimento, count(*) AS n FROM public.sgm_rondas r WHERE r.edificacao_id = e.id
                         GROUP BY r.pavimento ORDER BY count(*) DESC LIMIT 8) p),
                    'solicitacoes_abertas', (SELECT count(*) FROM public.sgm_ronda_solicitacoes s
                        WHERE s.edificacao_id = e.id AND s.situacao = 'nova'))
                    ORDER BY e.area_id, e.ordem, e.id), '[]'::jsonb)
                  FROM public.sgm_area_edificacoes e
                  WHERE e.ativo AND e.na_ronda AND e.area_id IN (SELECT t.area_id FROM public.sgm_area_tecnicos t WHERE t.user_id = v AND t.fim IS NULL)),
        'andamento', CASE WHEN v_and.id IS NULL THEN NULL ELSE jsonb_build_object('id', v_and.id, 'tema', v_and.tema,
                    'pavimento', v_and.pavimento, 'edificacao', (SELECT nome FROM public.sgm_area_edificacoes WHERE id = v_and.edificacao_id),
                    'marcados', (SELECT count(*) FROM public.sgm_ronda_marcas m WHERE m.ronda_id = v_and.id),
                    'total', (SELECT count(*) FROM public.sgm_ronda_itens i WHERE i.ativo AND sgm_internal.ronda_item_no_tema(i.temas, v_and.tema))) END);
END $$;

CREATE FUNCTION sgm_internal.ronda_iniciar(p_edificacao bigint, p_tema text, p_pavimento text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail(); e public.sgm_area_edificacoes%ROWTYPE; v_id uuid;
    v_pav text := regexp_replace(btrim(coalesce(p_pavimento, '')), '\s+', ' ', 'g');
BEGIN
    IF p_tema IS NULL OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(sgm_internal.ronda_temas()) AS t(v) WHERE t.v ->> 'id' = p_tema) THEN
        RAISE EXCEPTION 'SGM: escolha o tema da ronda' USING ERRCODE = '22023';
    END IF;
    IF length(v_pav) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'SGM: informe o pavimento (ex.: Terreo, 1o andar)' USING ERRCODE = '22023'; END IF;
    SELECT * INTO e FROM public.sgm_area_edificacoes WHERE id = p_edificacao AND ativo AND na_ronda;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.sgm_area_tecnicos t WHERE t.user_id = v AND t.fim IS NULL AND t.area_id = e.area_id) THEN
        RAISE EXCEPTION 'SGM: este predio nao esta nas suas areas de ronda' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_rondas WHERE tecnico = v AND situacao = 'andamento') THEN
        RAISE EXCEPTION 'SGM: voce ja tem uma ronda em andamento; continue ou cancele aquela antes' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.sgm_rondas(tecnico, edificacao_id, area_id, tema, pavimento) VALUES (v, e.id, e.area_id, p_tema, v_pav)
    RETURNING id INTO v_id;
    INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
    VALUES ('ronda', v_id::text, 'iniciar', NULL, jsonb_build_object('edificacao', e.id, 'tema', p_tema, 'pavimento', v_pav), v);
    RETURN jsonb_build_object('id', v_id);
END $$;

-- Ronda com itens do tema e marcas (técnico: a própria; gestor e supervisor: qualquer uma).
CREATE FUNCTION sgm_internal.ronda_abrir(p_ronda uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.actor_or_fail(); v_role text; r public.sgm_rondas%ROWTYPE;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v AND active;
    SELECT * INTO r FROM public.sgm_rondas WHERE id = p_ronda;
    IF NOT FOUND OR NOT (v_role IN ('gestor','supervisor') OR (v_role = 'tecnico' AND r.tecnico = v)) THEN
        RAISE EXCEPTION 'SGM: ronda nao encontrada' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
        'id', r.id, 'tema', r.tema, 'pavimento', r.pavimento, 'situacao', r.situacao,
        'iniciada_em', r.iniciada_em, 'finalizada_em', r.finalizada_em, 'observacao', r.observacao,
        'tecnico', sgm_internal.person_label(r.tecnico),
        'edificacao', (SELECT nome FROM public.sgm_area_edificacoes WHERE id = r.edificacao_id), 'area_id', r.area_id,
        'itens', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'ambiente', i.ambiente, 'item', i.item,
                    'verificar', i.verificar, 'pequeno_reparo', i.pequeno_reparo, 'abrir_os_quando', i.abrir_os_quando,
                    'oficina_indicada', i.oficina_indicada, 'oficinas', to_jsonb(i.oficinas), 'prioridade', i.prioridade,
                    'marca', (SELECT jsonb_build_object('situacao', m.situacao, 'feito', m.feito, 'local', m.local,
                                'descricao', m.descricao, 'oficina', m.oficina) FROM public.sgm_ronda_marcas m
                              WHERE m.ronda_id = r.id AND m.item_id = i.id)) ORDER BY i.id), '[]'::jsonb)
                  FROM public.sgm_ronda_itens i
                  WHERE sgm_internal.ronda_item_no_tema(i.temas, r.tema)
                    AND (i.ativo OR EXISTS (SELECT 1 FROM public.sgm_ronda_marcas m WHERE m.ronda_id = r.id AND m.item_id = i.id))));
END $$;

CREATE FUNCTION sgm_internal.ronda_marcar(p_ronda uuid, p_item integer, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail(); r public.sgm_rondas%ROWTYPE; i public.sgm_ronda_itens%ROWTYPE;
    v_sit text := p ->> 'situacao';
    v_feito text := nullif(btrim(coalesce(p ->> 'feito', '')), '');
    v_local text := nullif(btrim(coalesce(p ->> 'local', '')), '');
    v_desc text := nullif(btrim(coalesce(p ->> 'descricao', '')), '');
    v_of text := nullif(btrim(coalesce(p ->> 'oficina', '')), '');
BEGIN
    r := sgm_internal.ronda_propria(p_ronda, v);
    SELECT * INTO i FROM public.sgm_ronda_itens WHERE id = p_item AND ativo;
    IF NOT FOUND OR NOT sgm_internal.ronda_item_no_tema(i.temas, r.tema) THEN
        RAISE EXCEPTION 'SGM: item fora do checklist desta ronda' USING ERRCODE = '22023';
    END IF;
    IF v_sit IS NULL OR v_sit NOT IN ('ok','reparado','abrir_os','risco','na') THEN
        RAISE EXCEPTION 'SGM: marque OK, Reparado, Abrir OS, Risco ou N/A' USING ERRCODE = '22023';
    END IF;
    IF v_sit IN ('abrir_os','risco') THEN
        IF v_local IS NULL OR length(v_local) > 200 THEN RAISE EXCEPTION 'SGM: informe o local exato (sala ou ambiente)' USING ERRCODE = '22023'; END IF;
        IF v_desc IS NULL OR length(v_desc) NOT BETWEEN 10 AND 500 THEN
            RAISE EXCEPTION 'SGM: descreva o problema (de 10 a 500 caracteres)' USING ERRCODE = '22023';
        END IF;
        IF v_of IS NULL OR v_of NOT IN ('Elétrica','Hidráulica','Refrigeração','Serralheria','Marcenaria','Alvenaria','Pintura/Gesso','Vidraçaria') THEN
            RAISE EXCEPTION 'SGM: escolha a oficina' USING ERRCODE = '22023';
        END IF;
        v_feito := NULL;
    ELSE
        v_local := NULL; v_desc := NULL; v_of := NULL;
        IF v_sit <> 'reparado' THEN v_feito := NULL; END IF;
        IF v_feito IS NOT NULL AND length(v_feito) > 300 THEN RAISE EXCEPTION 'SGM: "o que foi feito" com mais de 300 caracteres' USING ERRCODE = '22023'; END IF;
    END IF;
    INSERT INTO public.sgm_ronda_marcas(ronda_id, item_id, situacao, feito, local, descricao, oficina)
    VALUES (r.id, i.id, v_sit, v_feito, v_local, v_desc, v_of)
    ON CONFLICT (ronda_id, item_id) DO UPDATE SET situacao = excluded.situacao, feito = excluded.feito, local = excluded.local,
        descricao = excluded.descricao, oficina = excluded.oficina, atualizado_em = now();
    RETURN jsonb_build_object('item', i.id, 'situacao', v_sit,
        'marcados', (SELECT count(*) FROM public.sgm_ronda_marcas WHERE ronda_id = r.id));
END $$;

CREATE FUNCTION sgm_internal.ronda_restantes_ok(p_ronda uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail(); r public.sgm_rondas%ROWTYPE; n integer;
BEGIN
    r := sgm_internal.ronda_propria(p_ronda, v);
    INSERT INTO public.sgm_ronda_marcas(ronda_id, item_id, situacao)
    SELECT r.id, i.id, 'ok' FROM public.sgm_ronda_itens i
     WHERE i.ativo AND sgm_internal.ronda_item_no_tema(i.temas, r.tema)
       AND NOT EXISTS (SELECT 1 FROM public.sgm_ronda_marcas m WHERE m.ronda_id = r.id AND m.item_id = i.id);
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN jsonb_build_object('marcados_agora', n, 'marcados', (SELECT count(*) FROM public.sgm_ronda_marcas WHERE ronda_id = r.id));
END $$;

CREATE FUNCTION sgm_internal.ronda_finalizar(p_ronda uuid, p_observacao text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail(); r public.sgm_rondas%ROWTYPE; v_falta integer; v_res jsonb;
    v_obs text := nullif(btrim(coalesce(p_observacao, '')), '');
BEGIN
    r := sgm_internal.ronda_propria(p_ronda, v);
    IF v_obs IS NOT NULL AND length(v_obs) > 1000 THEN RAISE EXCEPTION 'SGM: observacao com mais de 1000 caracteres' USING ERRCODE = '22023'; END IF;
    SELECT count(*) INTO v_falta FROM public.sgm_ronda_itens i
     WHERE i.ativo AND sgm_internal.ronda_item_no_tema(i.temas, r.tema)
       AND NOT EXISTS (SELECT 1 FROM public.sgm_ronda_marcas m WHERE m.ronda_id = r.id AND m.item_id = i.id);
    IF v_falta > 0 THEN RAISE EXCEPTION 'SGM: faltam % itens para marcar', v_falta USING ERRCODE = '22023'; END IF;
    SELECT jsonb_build_object('ok', count(*) FILTER (WHERE situacao = 'ok'), 'reparado', count(*) FILTER (WHERE situacao = 'reparado'),
        'abrir_os', count(*) FILTER (WHERE situacao = 'abrir_os'), 'risco', count(*) FILTER (WHERE situacao = 'risco'),
        'na', count(*) FILTER (WHERE situacao = 'na')) INTO v_res FROM public.sgm_ronda_marcas WHERE ronda_id = r.id;
    -- Cada Abrir OS ou Risco vira uma solicitação para gestor e supervisor.
    INSERT INTO public.sgm_ronda_solicitacoes(ronda_id, item_id, edificacao_id, area_id, tecnico, tipo, prioridade, local, descricao, oficina)
    SELECT r.id, m.item_id, r.edificacao_id, r.area_id, r.tecnico, m.situacao,
           CASE WHEN m.situacao = 'risco' THEN 'Emergencial' WHEN i.nivel = 'normal' THEN 'Normal' ELSE 'A avaliar' END,
           m.local, m.descricao, m.oficina
      FROM public.sgm_ronda_marcas m JOIN public.sgm_ronda_itens i ON i.id = m.item_id
     WHERE m.ronda_id = r.id AND m.situacao IN ('abrir_os','risco');
    UPDATE public.sgm_rondas SET situacao = 'finalizada', finalizada_em = now(), observacao = v_obs, resumo = v_res WHERE id = r.id;
    INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
    VALUES ('ronda', r.id::text, 'finalizar', NULL, v_res, v);
    RETURN v_res;
END $$;

CREATE FUNCTION sgm_internal.ronda_cancelar(p_ronda uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail(); r public.sgm_rondas%ROWTYPE;
BEGIN
    r := sgm_internal.ronda_propria(p_ronda, v);
    UPDATE public.sgm_rondas SET situacao = 'cancelada', finalizada_em = now() WHERE id = r.id;
    INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
    VALUES ('ronda', r.id::text, 'cancelar', NULL, jsonb_build_object('marcados', (SELECT count(*) FROM public.sgm_ronda_marcas WHERE ronda_id = r.id)), v);
    RETURN jsonb_build_object('id', r.id, 'situacao', 'cancelada');
END $$;

CREATE FUNCTION sgm_internal.ronda_minhas_solicitacoes() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.tecnico_or_fail();
BEGIN
    RETURN (SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'criada_em') DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', s.id, 'criada_em', s.criada_em, 'edificacao', e.nome, 'local', s.local,
            'item', i.item, 'descricao', s.descricao, 'oficina', s.oficina, 'tipo', s.tipo, 'prioridade', s.prioridade,
            'situacao', s.situacao, 'os_id', s.os_id, 'motivo', s.motivo) AS x
          FROM public.sgm_ronda_solicitacoes s
          JOIN public.sgm_area_edificacoes e ON e.id = s.edificacao_id
          JOIN public.sgm_ronda_itens i ON i.id = s.item_id
         WHERE s.tecnico = v ORDER BY s.criada_em DESC LIMIT 100) t);
END $$;

-- 6) Gestão: técnico responsável por área (gestor)
CREATE FUNCTION sgm_internal.ronda_tecnicos_areas() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail();
BEGIN
    RETURN jsonb_build_object(
        'tecnicos', (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'nome', sgm_internal.person_label(p.user_id))
                        ORDER BY sgm_internal.person_label(p.user_id)), '[]'::jsonb)
                     FROM public.sgm_profiles p WHERE p.role = 'tecnico' AND p.active),
        'vinculos', (SELECT coalesce(jsonb_agg(jsonb_build_object('area_id', t.area_id, 'user_id', t.user_id,
                        'nome', sgm_internal.person_label(t.user_id), 'inicio', t.inicio) ORDER BY t.area_id), '[]'::jsonb)
                     FROM public.sgm_area_tecnicos t WHERE t.fim IS NULL),
        'historico', (SELECT coalesce(jsonb_agg(jsonb_build_object('area_id', t.area_id, 'nome', sgm_internal.person_label(t.user_id),
                        'inicio', t.inicio, 'fim', t.fim) ORDER BY t.area_id, t.inicio DESC), '[]'::jsonb)
                     FROM public.sgm_area_tecnicos t WHERE t.fim IS NOT NULL));
END $$;

CREATE FUNCTION sgm_internal.ronda_vincular_tecnico(p_area text, p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail(); v_old public.sgm_area_tecnicos%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_areas_manutencao WHERE id = p_area AND ativo) THEN
        RAISE EXCEPTION 'SGM: area inexistente' USING ERRCODE = '22023';
    END IF;
    IF p_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = p_user AND role = 'tecnico' AND active) THEN
        RAISE EXCEPTION 'SGM: escolha um tecnico de manutencao ativo' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('sgm_area_tecnico:' || p_area));
    SELECT * INTO v_old FROM public.sgm_area_tecnicos WHERE area_id = p_area AND fim IS NULL FOR UPDATE;
    IF v_old.id IS NOT NULL AND v_old.user_id IS NOT DISTINCT FROM p_user THEN
        RETURN jsonb_build_object('area_id', p_area, 'user_id', p_user, 'mudou', false);
    END IF;
    IF v_old.id IS NOT NULL THEN
        UPDATE public.sgm_area_tecnicos SET fim = now(), encerrado_por = v WHERE id = v_old.id;
    END IF;
    IF p_user IS NOT NULL THEN
        INSERT INTO public.sgm_area_tecnicos(area_id, user_id, atribuido_por) VALUES (p_area, p_user, v);
    END IF;
    INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
    VALUES ('area', p_area, CASE WHEN p_user IS NULL THEN 'remover_tecnico' ELSE 'vincular_tecnico' END,
        CASE WHEN v_old.id IS NOT NULL THEN jsonb_build_object('user_id', v_old.user_id) END,
        CASE WHEN p_user IS NOT NULL THEN jsonb_build_object('user_id', p_user) END, v);
    RETURN jsonb_build_object('area_id', p_area, 'user_id', p_user, 'mudou', true);
END $$;

-- 7) Gestão: solicitações da ronda (gestor e supervisor)
CREATE FUNCTION sgm_internal.ronda_solicitacoes(p_situacao text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.ronda_gestao_or_fail();
BEGIN
    RETURN (SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'ordem')::int, (x ->> 'criada_em')), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('id', s.id, 'criada_em', s.criada_em, 'area_id', s.area_id, 'edificacao', e.nome,
            'edificacao_id', e.id, 'pavimento', r.pavimento, 'local', s.local, 'item', i.item, 'ambiente', i.ambiente,
            'descricao', s.descricao, 'oficina', s.oficina, 'tipo', s.tipo, 'prioridade', s.prioridade,
            'tecnico', sgm_internal.person_label(s.tecnico), 'situacao', s.situacao, 'os_id', s.os_id, 'motivo', s.motivo,
            'decidido_por', CASE WHEN s.decidido_por IS NOT NULL THEN sgm_internal.person_label(s.decidido_por) END,
            'decidido_em', s.decidido_em,
            'estrategica', lower(e.nome) ~ '(centros? de aulas?|casas? d[oe]s? estudantes?|(^|[^a-z])ceu([^a-z]|$))',
            'ordem', CASE WHEN s.tipo = 'risco' THEN 0 WHEN s.prioridade = 'Emergencial' THEN 1 ELSE 2 END) AS x
          FROM public.sgm_ronda_solicitacoes s
          JOIN public.sgm_rondas r ON r.id = s.ronda_id
          JOIN public.sgm_area_edificacoes e ON e.id = s.edificacao_id
          JOIN public.sgm_ronda_itens i ON i.id = s.item_id
         WHERE (p_situacao IS NULL OR p_situacao = '' OR s.situacao = p_situacao)
           AND (s.situacao = 'nova' OR s.decidido_em > now() - interval '60 days')
         LIMIT 500) t);
END $$;

-- Criar a OS no SGM (Nova OS) a partir da solicitação, ou descartar com motivo.
CREATE FUNCTION sgm_internal.ronda_decidir_solicitacao(p_campaign_id uuid, p_id bigint, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.ronda_gestao_or_fail(); s public.sgm_ronda_solicitacoes%ROWTYPE;
    e public.sgm_area_edificacoes%ROWTYPE; i public.sgm_ronda_itens%ROWTYPE; v_os jsonb;
    v_acao text := p ->> 'acao';
    v_motivo text := nullif(btrim(coalesce(p ->> 'motivo', '')), '');
    v_emerg text := nullif(btrim(coalesce(p ->> 'emergencia', '')), '');
    v_of text := coalesce(nullif(btrim(coalesce(p ->> 'oficina', '')), ''), NULL);
BEGIN
    SELECT * INTO s FROM public.sgm_ronda_solicitacoes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: solicitacao nao encontrada' USING ERRCODE = '22023'; END IF;
    IF s.situacao <> 'nova' THEN RAISE EXCEPTION 'SGM: esta solicitacao ja foi decidida' USING ERRCODE = '40001'; END IF;
    IF v_acao = 'descartar' THEN
        IF v_motivo IS NULL OR length(v_motivo) NOT BETWEEN 10 AND 500 THEN
            RAISE EXCEPTION 'SGM: informe o motivo do descarte (10 a 500 caracteres)' USING ERRCODE = '22023';
        END IF;
        UPDATE public.sgm_ronda_solicitacoes SET situacao = 'descartada', motivo = v_motivo, decidido_por = v, decidido_em = now() WHERE id = p_id;
        INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
        VALUES ('solicitacao', p_id::text, 'descartar', jsonb_build_object('situacao', 'nova'), jsonb_build_object('situacao', 'descartada', 'motivo', v_motivo), v);
        RETURN jsonb_build_object('id', p_id, 'situacao', 'descartada');
    ELSIF v_acao IS DISTINCT FROM 'criar_os' THEN
        RAISE EXCEPTION 'SGM: acao invalida' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO e FROM public.sgm_area_edificacoes WHERE id = s.edificacao_id;
    SELECT * INTO i FROM public.sgm_ronda_itens WHERE id = s.item_id;
    v_os := sgm_internal.register_order(p_campaign_id, jsonb_build_object(
        'building_id', coalesce(e.catalog_building_id, 'AE-' || e.id),
        'office', coalesce(v_of, s.oficina),
        'requester', left('Ronda de manutenção · ' || sgm_internal.person_label(s.tecnico), 200),
        'local', left(s.local, 200),
        'description', left(i.item || ': ' || s.descricao, 2000),
        'opened_on', least((s.criada_em AT TIME ZONE 'America/Sao_Paulo')::date, sgm_internal.today_br()),
        'emergency', v_emerg));
    UPDATE public.sgm_ronda_solicitacoes SET situacao = 'os_aberta', os_id = v_os ->> 'os_id', decidido_por = v, decidido_em = now(),
        oficina = coalesce(v_of, s.oficina) WHERE id = p_id;
    INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
    VALUES ('solicitacao', p_id::text, 'criar_os', jsonb_build_object('situacao', 'nova'), jsonb_build_object('situacao', 'os_aberta', 'os_id', v_os ->> 'os_id'), v);
    RETURN jsonb_build_object('id', p_id, 'situacao', 'os_aberta', 'os_id', v_os ->> 'os_id', 'team', v_os ->> 'team', 'hierarchy', v_os ->> 'hierarchy');
END $$;

-- 8) Painel das áreas (gestor e supervisor): situação por área e por prédio, para um tema.
CREATE FUNCTION sgm_internal.ronda_painel(p_tema text, p_dias integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.ronda_gestao_or_fail(); v_dias integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_tema text := coalesce(nullif(p_tema, ''), 'qualquer');
BEGIN
    RETURN jsonb_build_object('tema', v_tema, 'dias', v_dias, 'temas', sgm_internal.ronda_temas(),
        'areas', (SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'id'), '[]'::jsonb) FROM (
            SELECT jsonb_build_object('id', a.id, 'campus', a.campus, 'quadras', a.quadras,
                'tecnico', (SELECT sgm_internal.person_label(t.user_id) FROM public.sgm_area_tecnicos t WHERE t.area_id = a.id AND t.fim IS NULL),
                'predios', count(b.id),
                'em_dia', count(b.id) FILTER (WHERE b.ultima > now() - make_interval(days => v_dias)),
                'atrasados', count(b.id) FILTER (WHERE b.ultima <= now() - make_interval(days => v_dias)),
                'nunca', count(b.id) FILTER (WHERE b.ultima IS NULL),
                'rondas_periodo', (SELECT count(*) FROM public.sgm_rondas r WHERE r.area_id = a.id AND r.situacao = 'finalizada'
                    AND r.finalizada_em > now() - make_interval(days => v_dias) AND (v_tema = 'qualquer' OR r.tema = v_tema)),
                'reparados', (SELECT count(*) FROM public.sgm_ronda_marcas m JOIN public.sgm_rondas r ON r.id = m.ronda_id
                    WHERE r.area_id = a.id AND r.situacao = 'finalizada' AND m.situacao = 'reparado'
                    AND r.finalizada_em > now() - make_interval(days => v_dias)),
                'solicitacoes_novas', (SELECT count(*) FROM public.sgm_ronda_solicitacoes s WHERE s.area_id = a.id AND s.situacao = 'nova'),
                'predios_lista', coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'nome', b.nome, 'ultima', b.ultima, 'quem', b.quem)
                    ORDER BY b.ultima NULLS FIRST, b.nome) FILTER (WHERE b.id IS NOT NULL), '[]'::jsonb)) AS x
              FROM public.sgm_areas_manutencao a
              LEFT JOIN LATERAL (
                SELECT e.id, e.nome, lr.finalizada_em AS ultima, CASE WHEN lr.tecnico IS NOT NULL THEN sgm_internal.person_label(lr.tecnico) END AS quem
                  FROM public.sgm_area_edificacoes e
                  LEFT JOIN LATERAL (SELECT r.finalizada_em, r.tecnico FROM public.sgm_rondas r
                       WHERE r.edificacao_id = e.id AND r.situacao = 'finalizada' AND (v_tema = 'qualquer' OR r.tema = v_tema OR r.tema = 'completa')
                       ORDER BY r.finalizada_em DESC LIMIT 1) lr ON true
                 WHERE e.area_id = a.id AND e.ativo AND e.na_ronda) b ON true
             WHERE a.ativo GROUP BY a.id) t),
        'rondas', (SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'finalizada_em' DESC), '[]'::jsonb) FROM (
            SELECT jsonb_build_object('id', r.id, 'finalizada_em', r.finalizada_em, 'area_id', r.area_id, 'tema', r.tema,
                'edificacao', e.nome, 'pavimento', r.pavimento, 'tecnico', sgm_internal.person_label(r.tecnico), 'resumo', r.resumo) AS x
              FROM public.sgm_rondas r JOIN public.sgm_area_edificacoes e ON e.id = r.edificacao_id
             WHERE r.situacao = 'finalizada' AND r.finalizada_em > now() - make_interval(days => v_dias)
             ORDER BY r.finalizada_em DESC LIMIT 200) t));
END $$;

-- 9) Wrappers públicos
CREATE FUNCTION public.sgm_ronda_inicio() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_inicio(); $$;
CREATE FUNCTION public.sgm_ronda_iniciar(p_edificacao bigint, p_tema text, p_pavimento text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_iniciar(p_edificacao, p_tema, p_pavimento); $$;
CREATE FUNCTION public.sgm_ronda_abrir(p_ronda uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_abrir(p_ronda); $$;
CREATE FUNCTION public.sgm_ronda_marcar(p_ronda uuid, p_item integer, p_marca jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_marcar(p_ronda, p_item, p_marca); $$;
CREATE FUNCTION public.sgm_ronda_restantes_ok(p_ronda uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_restantes_ok(p_ronda); $$;
CREATE FUNCTION public.sgm_ronda_finalizar(p_ronda uuid, p_observacao text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_finalizar(p_ronda, p_observacao); $$;
CREATE FUNCTION public.sgm_ronda_cancelar(p_ronda uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_cancelar(p_ronda); $$;
CREATE FUNCTION public.sgm_ronda_minhas_solicitacoes() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_minhas_solicitacoes(); $$;
CREATE FUNCTION public.sgm_ronda_tecnicos_areas() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_tecnicos_areas(); $$;
CREATE FUNCTION public.sgm_ronda_vincular_tecnico(p_area text, p_user uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_vincular_tecnico(p_area, p_user); $$;
CREATE FUNCTION public.sgm_ronda_solicitacoes(p_situacao text) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_solicitacoes(p_situacao); $$;
CREATE FUNCTION public.sgm_ronda_decidir_solicitacao(p_campaign_id uuid, p_id bigint, p_decisao jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_decidir_solicitacao(p_campaign_id, p_id, p_decisao); $$;
CREATE FUNCTION public.sgm_ronda_painel(p_tema text, p_dias integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ronda_painel(p_tema, p_dias); $$;

-- 10) Perfil técnico no pedido de acesso, na aprovação e na desativação
CREATE OR REPLACE FUNCTION sgm_internal.request_access(p_full_name text, p_role text, p_team text, p_offices text[], p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v uuid := sgm_internal.actor_or_fail();
    v_email text;
    v_old public.sgm_access_requests%ROWTYPE;
    v_offices text[] := coalesce(p_offices, '{}');
    v_name text := btrim(coalesce(p_full_name, ''));
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = v;
    -- Colaborador e Técnico de manutenção (V55.46) podem usar e-mail pessoal; os demais, só @ufg.br.
    IF v_email IS NULL OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       OR (p_role NOT IN ('colaborador','tecnico') AND v_email !~ '^[^@\s]+@ufg\.br$') THEN
        RAISE EXCEPTION 'SGM: o acesso ao SGM e restrito a e-mails @ufg.br (exceto perfil Colaborador)' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND active) THEN
        RAISE EXCEPTION 'SGM: esta conta ja possui acesso ativo' USING ERRCODE = '23505';
    END IF;
    IF length(v_name) NOT BETWEEN 3 AND 120 OR p_role NOT IN ('supervisor','encarregado','secretaria_os','colaborador','tecnico')
       OR (p_team IS NOT NULL AND p_team NOT IN ('Equipe 1','Equipe 2'))
       OR cardinality(v_offices) > 12
       OR EXISTS (SELECT 1 FROM unnest(v_offices) o WHERE NOT sgm_internal.valid_office(o))
       OR (v_note IS NOT NULL AND length(v_note) > 500) THEN
        RAISE EXCEPTION 'SGM: confira nome, perfil, equipe e oficinas da solicitacao' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_old FROM public.sgm_access_requests WHERE user_id = v FOR UPDATE;
    IF FOUND AND v_old.status = 'pendente' AND v_old.updated_at > now() - interval '1 minute' THEN
        RAISE EXCEPTION 'SGM: solicitacao ja enviada; aguarde a aprovacao' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.sgm_access_requests AS r
        (user_id, email, full_name, requested_role, requested_team, requested_offices, note)
    VALUES (v, v_email, v_name, p_role, p_team, v_offices, v_note)
    ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, full_name = excluded.full_name,
        requested_role = excluded.requested_role, requested_team = excluded.requested_team,
        requested_offices = excluded.requested_offices, note = excluded.note, status = 'pendente',
        decided_by = NULL, decided_at = NULL, decided_role = NULL, decision_note = NULL, updated_at = now();
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v, v, 'solicitar', CASE WHEN v_old.id IS NOT NULL THEN to_jsonb(v_old) - 'user_id' END,
        jsonb_build_object('full_name', v_name, 'role', p_role, 'team', p_team, 'offices', v_offices));
    RETURN jsonb_build_object('status', 'pendente', 'email', v_email);
END $function$;

CREATE OR REPLACE FUNCTION sgm_internal.decide_access(p_campaign_id uuid, p_request_id uuid, p_decision text, p_role text, p_scopes jsonb, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v uuid := sgm_internal.gestor_or_fail();
    v_req public.sgm_access_requests%ROWTYPE;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
    v_sc jsonb;
    v_n integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;
    SELECT * INTO v_req FROM public.sgm_access_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: solicitacao nao encontrada' USING ERRCODE = '23503'; END IF;
    IF v_req.status <> 'pendente' THEN
        RAISE EXCEPTION 'SGM: esta solicitacao ja foi decidida' USING ERRCODE = '40001';
    END IF;
    IF v_note IS NOT NULL AND length(v_note) > 500 THEN
        RAISE EXCEPTION 'SGM: observacao muito longa' USING ERRCODE = '22023';
    END IF;

    IF p_decision = 'recusar' THEN
        IF v_note IS NULL OR length(v_note) < 5 THEN
            RAISE EXCEPTION 'SGM: informe o motivo da recusa' USING ERRCODE = '22023';
        END IF;
        UPDATE public.sgm_access_requests SET status = 'recusado', decided_by = v, decided_at = now(),
            decision_note = v_note, updated_at = now() WHERE id = p_request_id;
        INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
        VALUES (v_req.user_id, v, 'recusar', jsonb_build_object('status', 'pendente'),
            jsonb_build_object('status', 'recusado', 'note', v_note));
        RETURN jsonb_build_object('status', 'recusado', 'user_id', v_req.user_id);
    END IF;

    IF p_decision IS DISTINCT FROM 'aprovar' OR p_role NOT IN ('gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico')
       OR jsonb_typeof(coalesce(p_scopes, '[]'::jsonb)) <> 'array' THEN
        RAISE EXCEPTION 'SGM: decisao invalida' USING ERRCODE = '22023';
    END IF;
    IF v_req.email !~ '^[^@\s]+@ufg\.br$' AND p_role NOT IN ('colaborador','tecnico') THEN
        RAISE EXCEPTION 'SGM: e-mail fora da UFG so pode receber o perfil Colaborador ou Tecnico de manutencao' USING ERRCODE = '42501';
    END IF;
    SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb));
    -- Técnico de manutenção (V55.46): o escopo dele é a área, vinculada em Áreas de manutenção.
    IF p_role = 'tecnico' AND v_n > 0 THEN
        RAISE EXCEPTION 'SGM: o tecnico de manutencao nao recebe equipe nem oficina; vincule a area em Areas de manutencao' USING ERRCODE = '22023';
    END IF;
    IF p_role NOT IN ('gestor','tecnico') AND v_n = 0 THEN
        RAISE EXCEPTION 'SGM: informe ao menos uma equipe e oficina para este perfil' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb)) s
                WHERE (s ->> 'team') NOT IN ('Equipe 1','Equipe 2') OR NOT sgm_internal.valid_office(s ->> 'office')) THEN
        RAISE EXCEPTION 'SGM: equipe ou oficina invalida' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.sgm_profiles(user_id, role, active) VALUES (v_req.user_id, p_role, true)
    ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, active = true;
    -- Escopos: os escolhidos ficam ativos; os demais desta campanha ficam inativos.
    UPDATE public.sgm_operational_scopes SET active = false
     WHERE campaign_id = p_campaign_id AND user_id = v_req.user_id;
    FOR v_sc IN SELECT value FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb)) LOOP
        INSERT INTO public.sgm_operational_scopes(campaign_id, user_id, team, office, valid_from, assigned_by)
        VALUES (p_campaign_id, v_req.user_id, v_sc ->> 'team', v_sc ->> 'office', current_date, v)
        ON CONFLICT (campaign_id, user_id, team, office) DO UPDATE
           SET active = true, valid_to = NULL, assigned_by = v, assigned_at = now(),
               valid_from = least(public.sgm_operational_scopes.valid_from, current_date);
    END LOOP;
    UPDATE public.sgm_access_requests SET status = 'aprovado', decided_by = v, decided_at = now(),
        decided_role = p_role, decision_note = v_note, updated_at = now() WHERE id = p_request_id;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v_req.user_id, v, 'aprovar',
        jsonb_build_object('requested_role', v_req.requested_role, 'requested_team', v_req.requested_team,
                           'requested_offices', to_jsonb(v_req.requested_offices)),
        jsonb_build_object('role', p_role, 'scopes', coalesce(p_scopes, '[]'::jsonb), 'note', v_note));
    RETURN jsonb_build_object('status', 'aprovado', 'user_id', v_req.user_id, 'role', p_role, 'scopes', v_n);
END $function$;

CREATE OR REPLACE FUNCTION sgm_internal.set_user_active(p_user_id uuid, p_active boolean, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v uuid := sgm_internal.gestor_or_fail();
    v_prof public.sgm_profiles%ROWTYPE;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    IF p_user_id = v THEN
        RAISE EXCEPTION 'SGM: o gestor nao pode desativar a propria conta' USING ERRCODE = '42501';
    END IF;
    IF p_active IS NULL OR (v_note IS NOT NULL AND length(v_note) > 500) THEN
        RAISE EXCEPTION 'SGM: dados invalidos (observacao ate 500 caracteres)' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_prof FROM public.sgm_profiles WHERE user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: usuario sem perfil no SGM' USING ERRCODE = '23503'; END IF;
    IF v_prof.active = p_active THEN
        RETURN jsonb_build_object('user_id', p_user_id, 'active', p_active, 'changed', false);
    END IF;
    UPDATE public.sgm_profiles SET active = p_active WHERE user_id = p_user_id;
    -- V55.46: técnico desativado perde os vínculos de área (o histórico fica).
    IF NOT p_active THEN
        UPDATE public.sgm_area_tecnicos SET fim = now(), encerrado_por = v
         WHERE user_id = p_user_id AND fim IS NULL;
    END IF;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (p_user_id, v, CASE WHEN p_active THEN 'reativar' ELSE 'desativar' END,
        jsonb_build_object('active', v_prof.active, 'role', v_prof.role),
        jsonb_build_object('active', p_active, 'note', v_note));
    RETURN jsonb_build_object('user_id', p_user_id, 'active', p_active, 'changed', true);
END $function$;


DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'sgm_internal.ronda_temas()','sgm_internal.ronda_item_no_tema(text[],text)','sgm_internal.tecnico_or_fail()',
        'sgm_internal.ronda_gestao_or_fail()','sgm_internal.ronda_propria(uuid,uuid)','sgm_internal.ronda_inicio()',
        'sgm_internal.ronda_iniciar(bigint,text,text)','sgm_internal.ronda_abrir(uuid)','sgm_internal.ronda_marcar(uuid,integer,jsonb)',
        'sgm_internal.ronda_restantes_ok(uuid)','sgm_internal.ronda_finalizar(uuid,text)','sgm_internal.ronda_cancelar(uuid)',
        'sgm_internal.ronda_minhas_solicitacoes()','sgm_internal.ronda_tecnicos_areas()','sgm_internal.ronda_vincular_tecnico(text,uuid)',
        'sgm_internal.ronda_solicitacoes(text)','sgm_internal.ronda_decidir_solicitacao(uuid,bigint,jsonb)','sgm_internal.ronda_painel(text,integer)',
        'public.sgm_ronda_inicio()','public.sgm_ronda_iniciar(bigint,text,text)','public.sgm_ronda_abrir(uuid)',
        'public.sgm_ronda_marcar(uuid,integer,jsonb)','public.sgm_ronda_restantes_ok(uuid)','public.sgm_ronda_finalizar(uuid,text)',
        'public.sgm_ronda_cancelar(uuid)','public.sgm_ronda_minhas_solicitacoes()','public.sgm_ronda_tecnicos_areas()',
        'public.sgm_ronda_vincular_tecnico(text,uuid)','public.sgm_ronda_solicitacoes(text)',
        'public.sgm_ronda_decidir_solicitacao(uuid,bigint,jsonb)','public.sgm_ronda_painel(text,integer)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
