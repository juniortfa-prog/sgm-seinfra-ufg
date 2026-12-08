-- SGM V55.40 — Áreas de manutenção (módulo Ronda, etapa 1) e edificação nova para OS.
-- 1) As 10 áreas e as 241 edificações da apresentação "Áreas de Manutenção Predial"
--    (08/12/2026) entram em tabelas próprias. Os 10 blocos do catálogo territorial NÃO
--    mudam: eles continuam servindo ao planejamento das OS. Nenhum técnico é vinculado.
-- 2) O gestor corrige pela tela: área de cada prédio, nome, "fora da ronda" e prédio novo.
-- 3) Prédio novo (sem par no catálogo) também pode receber OS pelo "Nova OS".
--    A base histórica e o catálogo congelado não mudam: a OS guarda o prédio pelo código AE-n.
-- 4) Correção: a equipe da OS nova passa a vir da localidade (maioria das OS históricas
--    daquele câmpus) quando o catálogo não informa equipe — antes caía em "Sem equipe".
BEGIN;

CREATE TABLE public.sgm_areas_manutencao (
    id text PRIMARY KEY CHECK (id ~ '^[0-9]{2}$'),
    campus text NOT NULL,
    site text NOT NULL,
    quadras text NOT NULL,
    area_m2 numeric,
    observacao text,
    ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE public.sgm_area_edificacoes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    area_id text REFERENCES public.sgm_areas_manutencao(id),
    catalog_building_id text UNIQUE,
    nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 200),
    nome_origem text,
    localizacao_a_confirmar boolean NOT NULL DEFAULT false,
    na_ronda boolean NOT NULL DEFAULT true,
    motivo_fora_ronda text,
    ativo boolean NOT NULL DEFAULT true,
    ordem integer NOT NULL DEFAULT 0,
    revisao integer NOT NULL DEFAULT 1,
    criado_por uuid REFERENCES auth.users(id),
    criado_em timestamptz NOT NULL DEFAULT now(),
    atualizado_por uuid REFERENCES auth.users(id),
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    CHECK (na_ronda OR length(btrim(coalesce(motivo_fora_ronda, ''))) >= 3),
    CHECK (catalog_building_id IS NOT NULL OR area_id IS NOT NULL)
);
CREATE INDEX sgm_area_edificacoes_area ON public.sgm_area_edificacoes(area_id);

CREATE TABLE public.sgm_ronda_eventos (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entidade text NOT NULL,
    chave text NOT NULL,
    acao text NOT NULL,
    antes jsonb,
    depois jsonb,
    ator uuid REFERENCES auth.users(id),
    em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.sgm_areas_manutencao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sgm_area_edificacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sgm_ronda_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sgm_areas_manutencao, public.sgm_area_edificacoes, public.sgm_ronda_eventos
    FROM PUBLIC, anon, authenticated;

INSERT INTO public.sgm_areas_manutencao(id, campus, site, quadras, area_m2) VALUES
    ('01','Câmpus Samambaia','Campus II - Samambaia','Quadras K, B, C e parte da A',46155),
    ('02','Câmpus Samambaia','Campus II - Samambaia','Quadra A',38341),
    ('03','Câmpus Samambaia','Campus II - Samambaia','Quadra D',18842),
    ('04','Câmpus Samambaia','Campus II - Samambaia','Quadras E, F e G',18138),
    ('05','Câmpus Samambaia','Campus II - Samambaia','Quadras H e I',4666),
    ('06','Câmpus Samambaia','Campus II - Samambaia','Quadra J',15137),
    ('07','Câmpus Samambaia','Campus II - Samambaia','Quadra L',15523),
    ('08','Câmpus Samambaia','Campus II - Samambaia','Quadra M',21921),
    ('09','Câmpus Colemar','Campus I - Colemar','Quadras 62 e 68',61161),
    ('10','Câmpus Colemar','Campus I - Colemar','Quadras 71, 86, 87 e FCT',43925);

-- Pré-cadastro: nome da apresentação; par no catálogo quando o nome casou (204);
-- as 37 sem par entram como prédio novo. Tudo na ronda; o gestor ajusta pela tela.
INSERT INTO public.sgm_area_edificacoes(area_id, catalog_building_id, nome, nome_origem, localizacao_a_confirmar, ordem) VALUES
    ('01','64','Media Lab UFG','Media Lab UFG',false,1),
    ('01','65','Faculdade de Artes Visuais (FAV)','Faculdade de Artes Visuais (FAV)',false,2),
    ('01','90','Reitoria','Reitoria',false,3),
    ('01','91','Reitoria DP/CGA','Reitoria DP/CGA',false,4),
    ('01','92','Cantina da Reitoria','Cantina da Reitoria',false,5),
    ('01','93','Engenharia Mecânica','Engenharia Mecânica',false,6),
    ('01','94','Centro de Informação, Documentação e Arquivo (CIDARQ)','Centro de Informação, Documentação e Arquivo (CIDARQ)',false,7),
    ('01','95','Núcleo de Direitos Humanos (NDH)','Núcleo de Direitos Humanos (NDH)',false,8),
    ('01','96','Centro Integrado de Aprendizado em Rede (CIAR)','Centro Integrado de Aprendizado em Rede (CIAR)',false,9),
    ('01','97','Centro de Aulas Práticas e Ecologia (ICB 5)','Centro de Aulas Práticas e Ecologia (ICB 5)',false,10),
    ('01','98','Laboratório de Análises Clínicas e Ensino em Saúde (LACES)','Laboratório de Análises Clínicas e Ensino em Saúde (LACES)',false,11),
    ('01','99','Centro de Cultura e Eventos','Centro de Cultura e Eventos',false,12),
    ('01',NULL,'Seção de Segurança','Seção de Segurança',false,13),
    ('01','150','CRTI','CRTI',false,14),
    ('01','151','Agência de Inovação + Makerspace','Agência de Inovação + Makerspace',false,15),
    ('01',NULL,'Edifício sede da FUNAPE','Edifício sede da FUNAPE',false,16),
    ('01','153','Farmatec','Farmatec',false,17),
    ('01','235','Escola de Música e Artes Cênicas (EMAC)','Escola de Música e Artes Cênicas (EMAC)',false,18),
    ('01','236','Laboratório de Artes Cênicas (EMAC)','Laboratório de Artes Cênicas (EMAC)',false,19),
    ('01','237','Centro de Documentação, Informação e Memória','Centro de Documentação, Informação e Memória',false,20),
    ('01','238','Biblioteca Central','Biblioteca Central',false,21),
    ('01','254','Centro de Excelência em Estudos Moleculares, Energia e Petróleo','Centro de Excelência em Estudos Moleculares, Energia e Petróleo',false,22),
    ('01','255','Centro de Inovação e Empreendimentos Tecnológicos','Centro de Inovação e Empreendimentos Tecnológicos',false,23),
    ('02','66','Instituto de Ciências Biológicas (ICB 1)','Instituto de Ciências Biológicas (ICB 1)',false,1),
    ('02','67','Instituto de Ciências Biológicas (ICB 2)','Instituto de Ciências Biológicas (ICB 2)',false,2),
    ('02','68','Instituto de Ciências Biológicas (ICB 3)','Instituto de Ciências Biológicas (ICB 3)',false,3),
    ('02','69','Instituto de Ciências Biológicas (ICB 4)','Instituto de Ciências Biológicas (ICB 4)',false,4),
    ('02','70','Instituto de Química (IQ)','Instituto de Química (IQ)',false,5),
    ('02','71','Almoxarifado de Material Químico (IQ)','Almoxarifado de Material Químico (IQ)',false,6),
    ('02','72','Laboratório de Microfluídica - QUÍMICA','Laboratório de Microfluídica - QUÍMICA',false,7),
    ('02','73','Instituto de Física (IF) (Subsolo)','Instituto de Física (IF) (Subsolo)',false,8),
    ('02','74','Faculdade de Informação e Comunicação','Faculdade de Informação e Comunicação',false,9),
    ('02','75','Faculdade de Ciências Sociais, História e Filosofia (FCHF)','Faculdade de Ciências Sociais, História e Filosofia (FCHF)',false,10),
    ('02','78','Pátio Coberto (ICB e IQ)','Pátio Coberto (ICB e IQ)',false,11),
    ('02','79','Pátio Coberto (IF e IQ)','Pátio Coberto (IF e IQ)',false,12),
    ('02','80','Pátio Coberto (FCHF)','Pátio Coberto (FCHF)',false,13),
    ('02','81','Diretório Central do Estudantes (DCE)','Diretório Central do Estudantes (DCE)',false,14),
    ('02','83','Cantina (Delícias do Campus)','Cantina (Delícias do Campus)',false,15),
    ('02','85','Centro de Telefonia','Centro de Telefonia',false,16),
    ('02','86','Central de Rede Computadores (CERCOMP)','Central de Rede Computadores (CERCOMP)',false,17),
    ('02','87','Centro de Aulas Aroeira','Centro de Aulas Aroeira',false,18),
    ('02','88','Faculdade de Letras (FL)','Faculdade de Letras (FL)',false,19),
    ('02','89','Café Letras','Café Letras',false,20),
    ('02','239','Centro de Convivência/SECPLAN Reitoria','Centro de Convivência/SECPLAN Reitoria',false,21),
    ('03','101','Faculdade de Administração, Ciências Contábeis e Economia (FACE)','Faculdade de Administração, Ciências Contábeis e Economia (FACE)',false,1),
    ('03','102','Creche UFG','Creche UFG',false,2),
    ('03','103','Centro de Aulas Caraíba','Centro de Aulas Caraíba',false,3),
    ('03','104','Centro de Aulas Baru','Centro de Aulas Baru',false,4),
    ('03','105','Instituto de Estudos Socioambientais (IESA)','Instituto de Estudos Socioambientais (IESA)',false,5),
    ('03','106','Instituto de Matemática e Estatística (IME)','Instituto de Matemática e Estatística (IME)',false,6),
    ('03','107','Instituto de Informática (INF)','Instituto de Informática (INF)',false,7),
    ('03','108','Centro Acadêmico/Convivência','Centro Acadêmico/Convivência',false,8),
    ('03','250','Fundação Rádio e Televisão Educativa e Cultural (RTVE)','Fundação Rádio e Televisão Educativa e Cultural (RTVE)',false,9),
    ('03','251','REUNI Lanchonete','REUNI Lanchonete',false,10),
    ('04','109','Cantina (FEF)','Cantina (FEF)',false,1),
    ('04','110','Faculdade de Educação Física (FEF)','Faculdade de Educação Física (FEF)',false,2),
    ('04','111','Centro de Dança Lenir Miguel de Lima (FEF)','Centro de Dança Lenir Miguel de Lima (FEF)',false,3),
    ('04','112','Ginásio de Ginástica e Lutas (FEF)','Ginásio de Ginástica e Lutas (FEF)',false,4),
    ('04','113','Ginásio de Esportes (FEF)','Ginásio de Esportes (FEF)',false,5),
    ('04','114','Depósito Pista de Atletismo','Depósito Pista de Atletismo',false,6),
    ('04','115','Posto de Saúde','Posto de Saúde',false,7),
    ('04',NULL,'Prédio de Humanidades (FH/FCS/FAFIL)','Prédio de Humanidades (FH/FCS/FAFIL)',false,8),
    ('04',NULL,'Laboratório (LABICOM)','Laboratório (LABICOM)',false,9),
    ('04',NULL,'Licenciatura Intercultural Núcleo Takinahaky (Oca Indígena)','Licenciatura Intercultural Núcleo Takinahaky (Oca Indígena)',false,10),
    ('04','119','Centro de Ensino e Pesquisa Aplicada à Educação (CEPAE)','Centro de Ensino e Pesquisa Aplicada à Educação (CEPAE)',false,11),
    ('04','120','Pátio Coberto (CEPAE)','Pátio Coberto (CEPAE)',false,12),
    ('04','121','Quadra Coberta (CEPAE)','Quadra Coberta (CEPAE)',false,13),
    ('04','122','Ensino Fundamental (CEPAE)','Ensino Fundamental (CEPAE)',false,14),
    ('04',NULL,'Herbário','Herbário',false,15),
    ('05','82','Caixa Econômica Federal','Caixa Econômica Federal',false,1),
    ('05','124','Centro de Genética Humana (ICB)','Centro de Genética Humana (ICB)',false,2),
    ('05','125','Laboratório de Anatomia Animal e Anatomia Comparada (LAANAC)','Laboratório de Anatomia Animal e Anatomia Comparada (LAANAC)',false,3),
    ('05','126','Laboratório de Tecnologia da Informação e Mídias Educacionais (LABTIME)','Laboratório de Tecnologia da Informação e Mídias Educacionais (LABTIME)',false,4),
    ('05','127','Laboratório de Pesquisa e Ensino de Ciência (NUPEC)','Laboratório de Pesquisa e Ensino de Ciência (NUPEC)',false,5),
    ('05','128','Laboratório de Processamento de Imagens e Geoprocessamento (LAPIG)','Laboratório de Processamento de Imagens e Geoprocessamento (LAPIG)',false,6),
    ('05','129','Laboratório de Análise e Gerenciamento Ambiental de Recursos Humanos (LAMARH)','Laboratório de Análise e Gerenciamento Ambiental de Recursos Humanos (LAMARH)',false,7),
    ('05','130','Laboratório de Métodos de Extração e Separação (LAMES)','Laboratório de Métodos de Extração e Separação (LAMES)',false,8),
    ('06','131','Guarita - SEINFRA II e Setor de Transportes','Guarita - SEINFRA II e Setor de Transportes',false,1),
    ('06','132','Centro de Esportes (CECAS)','Centro de Esportes (CECAS)',false,2),
    ('06','133','Casa do Estudante Universitário (CEU 5)','Casa do Estudante Universitário (CEU 5)',false,3),
    ('06',NULL,'Centro de Recursos Computacionais CERPCOMP)','Centro de Recursos Computacionais CERPCOMP)',false,4),
    ('06','137','Centro de Manutenção de Equipamentos CEMEQ)','Centro de Manutenção de Equipamentos CEMEQ)',false,5),
    ('06','138','Casa Projetos Sociais UFG','Casa Projetos Sociais UFG',false,6),
    ('06','139','Observatório Astronômico','Observatório Astronômico',false,7),
    ('06','140','Biotério','Biotério',false,8),
    ('06','141','Centro Editorial e Gráfico ( CEGRAF)','Centro Editorial e Gráfico ( CEGRAF)',false,9),
    ('06','142','Departamento de Material e Patrimônio (DMP)','Departamento de Material e Patrimônio (DMP)',false,10),
    ('06','143','Galpão Inservíveis (DMP)','Galpão Inservíveis (DMP)',false,11),
    ('06','144','Posto de Abastecimento','Posto de Abastecimento',false,12),
    ('06','145','Divisão de Transporte','Divisão de Transporte',false,13),
    ('06','146','Galpão Oficina (Transporte)','Galpão Oficina (Transporte)',false,14),
    ('06','147','Secretaria de Infraestrutura da UFG (SEINFRA-UFG)','Secretaria de Infraestrutura da UFG (SEINFRA-UFG)',false,15),
    ('06','148','Galpão (SEINFRA)','Galpão (SEINFRA)',false,16),
    ('06','149','Galpão Ferramentas','Galpão Ferramentas',false,17),
    ('06','253','Estação de Tratamento de Água (SANEAGO)','Estação de Tratamento de Água (SANEAGO)',false,18),
    ('07','154','Administração','Administração',false,1),
    ('07','155','Almoxarifado','Almoxarifado',false,2),
    ('07','156','Auditório','Auditório',false,3),
    ('07','160','Capril','Capril',false,4),
    ('07','161','Cantina EVZ','Cantina EVZ',false,5),
    ('07','162','Centro Acadêmico','Centro Acadêmico',false,6),
    ('07','163','Centro de Aulas','Centro de Aulas',false,7),
    ('07',NULL,'Centro de Pesquisa em Alimentos','Centro de Pesquisa em Alimentos',false,8),
    ('07','165','Curral Coberto','Curral Coberto',false,9),
    ('07','166','Departamento Clínico / Pós-Graduação','Departamento Clínico / Pós-Graduação',false,10),
    ('07','167','Departamento de Doenças - Medicina Veterinária Preventiva','Departamento de Doenças - Medicina Veterinária Preventiva',false,11),
    ('07','168','Departamento Parasitologia','Departamento Parasitologia',false,12),
    ('07','169','Departamento Patologia','Departamento Patologia',false,13),
    ('07','170','Departamento Reprodução Animal','Departamento Reprodução Animal',false,14),
    ('07','171','Departamento Zootecnia','Departamento Zootecnia',false,15),
    ('07','173','Galpão de Baias Grandes Animais','Galpão de Baias Grandes Animais',false,16),
    ('07','174','Galpão de Grandes Animais','Galpão de Grandes Animais',false,17),
    ('07','175','Galpão de Pequenos Animais','Galpão de Pequenos Animais',false,18),
    ('07','176','Galpão Oficina (Tratores)','Galpão Oficina (Tratores)',false,19),
    ('07','177','Centro de Treinamento Cão-Guia','Centro de Treinamento Cão-Guia',false,20),
    ('07','178','Hospital Veterinário','Hospital Veterinário',false,21),
    ('07','180','Laboratório de Biodigestibilidade / Galpão de Metabolismo Animal','Laboratório de Biodigestibilidade / Galpão de Metabolismo Animal',false,22),
    ('07',NULL,'Laboratório de Microbiologia de Alimentos','Laboratório de Microbiologia de Alimentos',false,23),
    ('07','184','Oficina Demonstração','Oficina Demonstração',false,24),
    ('07','189','Unidade Experimental de POA - LQL','Unidade Experimental de POA - LQL',false,25),
    ('07','252','Sala de Leitura','Sala de Leitura',false,26),
    ('07','257','Posto de Vacinação','Posto de Vacinação',false,27),
    ('07','258','Setor de Forragicultura','Setor de Forragicultura',false,28),
    ('08',NULL,'Aviário','Aviário',false,1),
    ('08',NULL,'Fábrica de Ração e Triturador','Fábrica de Ração e Triturador',false,2),
    ('08',NULL,'Laboratório de Piscicultura','Laboratório de Piscicultura',false,3),
    ('08',NULL,'Fazenda Experimental de Bovinocultura e Leite -ordenha','Fazenda Experimental de Bovinocultura e Leite -ordenha',false,4),
    ('08','187','Suinocultura','Suinocultura',false,5),
    ('08','190','Administração','Administração',false,6),
    ('08','191','Antigo Restaurante','Antigo Restaurante',false,7),
    ('08','192','Sala de Leitura - Biblioteca','Sala de Leitura - Biblioteca',false,8),
    ('08',NULL,'Cantina - EA','Cantina - EA',false,9),
    ('08',NULL,'Casas de Máquinas','Casas de Máquinas',false,10),
    ('08',NULL,'Centro Acadêmico Agronomia','Centro Acadêmico Agronomia',false,11),
    ('08',NULL,'Centro de Aulas Mangaba','Centro de Aulas Mangaba',false,12),
    ('08','197','Centro de Aulas Pequi','Centro de Aulas Pequi',false,13),
    ('08','198','Edificação não identificada (ID 198)','Edificação não identificada (ID 198)',true,14),
    ('08','199','Revista PAT (Colegiado)','Revista PAT (Colegiado)',false,15),
    ('08','200','Copiadora (Central de Cópias)','Copiadora (Central de Cópias)',false,16),
    ('08','201','Manejo Integrado de Pragas (controle Biológico)','Manejo Integrado de Pragas (controle Biológico)',false,17),
    ('08','202','Coordenações da Pós-Graduação','Coordenações da Pós-Graduação',false,18),
    ('08','203','Departamento de Desenvolvimento Rural','Departamento de Desenvolvimento Rural',false,19),
    ('08','204','Departamento de Horticultura','Departamento de Horticultura',false,20),
    ('08','205','Departamento Fitossanitário (Fitopatologia)','Departamento Fitossanitário (Fitopatologia)',false,21),
    ('08',NULL,'Depósito de Agricultura','Depósito de Agricultura',false,22),
    ('08','207','Centro Primavesi de Agroecologia (CEPA)','Centro Primavesi de Agroecologia (CEPA)',true,23),
    ('08','208','Engenharia de Alimentos / Tec. de Alimentos','Engenharia de Alimentos / Tec. de Alimentos',false,24),
    ('08','209','Engenharia de Biossistemas','Engenharia de Biossistemas',false,25),
    ('08','210','Engenharia Florestal','Engenharia Florestal',false,26),
    ('08','211','Escritório AMMA Vivero Florestal','Escritório AMMA Vivero Florestal',true,27),
    ('08','212','Escritório EA Viveiro Florestal','Escritório EA Viveiro Florestal',true,28),
    ('08','213','Entomoloab - Criação de Insetos','Entomoloab - Criação de Insetos',false,29),
    ('08','214','Depósito de Inservíveis','Depósito de Inservíveis',false,30),
    ('08','215','Oficina','Oficina',false,31),
    ('08','216','Galpão de Máquinas Agrícolas / Mecanização Agrícola','Galpão de Máquinas Agrícolas / Mecanização Agrícola',false,32),
    ('08',NULL,'Galpão de Pesquisa - Centro de pesquisa','Galpão de Pesquisa - Centro de pesquisa,',false,33),
    ('08','218','Laboratório de Aproveitamento de Resíduos e Subprodutos Agroindustriais (LABDARSA)','Laboratório de Aproveitamento de Resíduos e Subprodutos Agroindustriais (LABDARSA)',false,34),
    ('08','219','Laboratório Multiusuário de Análises (LABMULTI)','Laboratório Multiusuário de Análises (LABMULTI)',false,35),
    ('08','220','Laboratório de Horticultura - Ed. Prof. M. Sc. Peter Ernst Sonnenberg','Laboratório de Horticultura - Ed. Prof. M. Sc. Peter Ernst Sonnenberg',false,36),
    ('08',NULL,'Melhoramento Genético de Cana-de-açúcar (Laboratório de Melhoramento)','Melhoramento Genético de Cana-de-açúcar (Laboratório de Melhoramento)',false,37),
    ('08','222','Laboratório de Nematologia','Laboratório de Nematologia',false,38),
    ('08','223','Micro Usina de Álcool','Micro Usina de Álcool',true,39),
    ('08','224','Nuclisolos','Nuclisolos',true,40),
    ('08','225','PRONERA - Alojamento','PRONERA - Alojamento',false,41),
    ('08','226','Laboratório Biogás','Laboratório Biogás',false,42),
    ('08','227','Biogás','Biogás',false,43),
    ('08','228','Laboratório Biogás 3','Laboratório Biogás 3',false,44),
    ('08','229','Galpão do Biogás','Galpão do Biogás',false,45),
    ('08',NULL,'Centro de Convivência Pós Graduação (Pós-Graduação)','Centro de Convivência Pós Graduação (Pós-Graduação)',false,46),
    ('08','231','Prédio da Horta (Prática de Horticultura)','Prédio da Horta (Prática de Horticultura)',false,47),
    ('08',NULL,'Solos e Sementes/ Departamento de Agricultura','Solos e Sementes/ Departamento de Agricultura',false,48),
    ('08','233','Transmissor Rádio','Transmissor Rádio',true,49),
    ('08','234','Usina de Biodiesel','Usina de Biodiesel',true,50),
    ('08','248','Galpão Processamento de Vidro - Polo','Galpão Processamento de Vidro - Polo',true,51),
    ('08',NULL,'Centro de Convivência Agroquima','Centro de Convivência Agroquima',false,52),
    ('08','259','Galpão Avicultura de Corte','Galpão Avicultura de Corte',false,53),
    ('08','260','Aviário-Escola (EVZ/UFG)','Aviário-Escola (EVZ/UFG)',false,54),
    ('08','261','Setor de Aquicultura (EVZ/UFG)','Setor de Aquicultura (EVZ/UFG)',false,55),
    ('09','2','Biblioteca Seccional','Biblioteca Seccional',false,1),
    ('09','3','Centro de Aula D','Centro de Aula D',false,2),
    ('09','4','CEI – Centro de Empreendedorismo e Inovação)','CEI – Centro de Empreendedorismo e Inovação)',false,3),
    ('09','5','CMBiotec','CMBiotec',false,4),
    ('09','6','Faculdade de Direito','Faculdade de Direito',false,5),
    ('09','7','Faculdade de Educação','Faculdade de Educação',false,6),
    ('09','8','Faculdade de Odontologia','Faculdade de Odontologia',false,7),
    ('09',NULL,'Farmácia – Guarita','Farmácia – Guarita',false,8),
    ('09',NULL,'Guarita – 235','Guarita – 235',false,9),
    ('09',NULL,'IPTSP','IPTSP',false,10),
    ('09','12','Hospital da Clínica CEROF','Hospital da Clínica CEROF',false,11),
    ('09',NULL,'Depósito de Lixo','Depósito de Lixo',false,12),
    ('09','14','Faculdade de Medicina','Faculdade de Medicina',false,13),
    ('09','15','Faculdade de Enfermagem e Nutrição','Faculdade de Enfermagem e Nutrição',false,14),
    ('09',NULL,'Guarita 1','Guarita 1',false,15),
    ('09',NULL,'Guarita – H.C.','Guarita – H.C.',false,16),
    ('09',NULL,'Guarita – 5ª Avenida','Guarita – 5ª Avenida',false,17),
    ('09',NULL,'Sint-IFESGo','Sint-IFESGo',false,18),
    ('10','1','SIASS e Centro de Psicologia','SIASS e Centro de Psicologia',false,1),
    ('10','20','Casa do Estudante Universitário 1','Casa do Estudante Universitário 1',false,2),
    ('10','21','Casa do Estudante Universitário 3','Casa do Estudante Universitário 3',false,3),
    ('10','22','VERBENA','VERBENA',false,4),
    ('10','23','DCE','DCE',false,5),
    ('10','24','Centro Cultural UFG','Centro Cultural UFG',false,6),
    ('10',NULL,'Guarita – Restaurante','Guarita – Restaurante',false,7),
    ('10',NULL,'Ocupação Irregular','Ocupação Irregular',false,8),
    ('10',NULL,'Quadra Descoberta','Quadra Descoberta',false,9),
    ('10',NULL,'Restaurante Universitário','Restaurante Universitário',false,10),
    ('10','29','Seinfra','Seinfra',false,11),
    ('10',NULL,'Seinfra – Manutenção','Seinfra – Manutenção',false,12),
    ('10',NULL,'UEE','UEE',false,13),
    ('10','32','Bloco A','Bloco A',false,14),
    ('10','33','Bloco B','Bloco B',false,15),
    ('10','34','Bloco C','Bloco C',false,16),
    ('10','35','Bloco D','Bloco D',false,17),
    ('10','36','Bloco E','Bloco E',false,18),
    ('10','37','Bloco F – Diretório Acadêmico de Ciências Exatas e Tecnológicas','Bloco F – Diretório Acadêmico de Ciências Exatas e Tecnológicas',false,19),
    ('10','38','Bloco G','Bloco G',false,20),
    ('10','39','Bloco H / Auditório Bioclínico Pereira','Bloco H / Auditório Bioclínico Pereira',false,21),
    ('10','40','Bloco K – Laboratório de Metrologia','Bloco K – Laboratório de Metrologia',false,22),
    ('10','41','Equipamento de Conversão de Energia (LABETRO)','Equipamento de Conversão de Energia (LABETRO)',false,23),
    ('10','42','Bloco N – CERCOMP','Bloco N – CERCOMP',false,24),
    ('10','43','Bloco M – Sala de Vigilância','Bloco M – Sala de Vigilância',false,25),
    ('10','44','Bloco O – Programa de Pós-Graduação em Geotecnia e Construção Civil','Bloco O – Programa de Pós-Graduação em Geotecnia e Construção Civil',false,26),
    ('10','45','Bloco Q – Guarita','Bloco Q – Guarita',false,27),
    ('10','46','Bloco T – Guarita (Rua 240)','Bloco T – Guarita (Rua 240)',false,28),
    ('10','47','Bloco U – Centro de Aula Engenharia','Bloco U – Centro de Aula Engenharia',false,29),
    ('10','48','Bloco W – Laboratório de Inovação Tecnológica na Construção Civil (LABTECC)','Bloco W – Laboratório de Inovação Tecnológica na Construção Civil (LABTECC)',false,30),
    ('10','49','Cantina','Cantina',false,31),
    ('10','50','CEHIGE','CEHIGE',false,32),
    ('10','51','Laboratório de Materiais e Processo de Fabricação – LAMAF (Antigo Galpão da Engenharia Mecânica)','Laboratório de Materiais e Processo de Fabricação – LAMAF (Antigo Galpão da Engenharia Mecânica)',false,33),
    ('10','52','Laboratório de Mecânica do Solo','Laboratório de Mecânica do Solo',false,34),
    ('10','53','Núcleo de Resíduos Sólidos e Líquidos (NURSOL)','Núcleo de Resíduos Sólidos e Líquidos (NURSOL)',false,35),
    ('10','54','Faculdade de Farmácia','Faculdade de Farmácia',false,36),
    ('10','55','Oficina de Música – EMAC','Oficina de Música – EMAC',false,37),
    ('10','56','Laboratório Clínico de Musicoterapia e Sala Cici Pinheiro','Laboratório Clínico de Musicoterapia e Sala Cici Pinheiro',false,38),
    ('10','57','Guarita – Praça Universitária','Guarita – Praça Universitária',false,39),
    ('10','58','Guarita – Rua 240','Guarita – Rua 240',false,40),
    ('10','59','Antiga FARMATEC','Antiga FARMATEC',false,41),
    ('10','60','Laboratório de Pesquisa, Desenvolvimento e Inovação (LPD&I) da Faculdade de Farmácia','Laboratório de Pesquisa, Desenvolvimento e Inovação (LPD&I) da Faculdade de Farmácia',false,42),
    ('10','61','Museu Antropológico','Museu Antropológico',false,43),
    ('10','62','LABARQ – Laboratório de Arqueologia','LABARQ – Laboratório de Arqueologia',false,44),
    ('10','FCT','Faculdade de Ciências e Tecnologia (Aparecida)','Faculdade de Ciências e Tecnologia (Aparecida)',false,45);

-- Equipe pela localidade: a equipe mais frequente nas OS históricas daquele câmpus.
CREATE FUNCTION sgm_internal.team_for_site(p_campaign_id uuid, p_site text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce((
        SELECT o.original_os ->> 'team' FROM public.sgm_orders o
         WHERE o.campaign_id = p_campaign_id AND o.original_os ->> 'site' = p_site
           AND coalesce(o.original_os ->> 'team', '') NOT IN ('', 'Sem equipe')
         GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1), 'Sem equipe');
$$;

-- Lista para a tela Administração → Áreas de manutenção (somente gestor).
CREATE FUNCTION sgm_internal.area_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail();
BEGIN
    RETURN jsonb_build_object(
        'areas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'campus', a.campus, 'site', a.site,
                'quadras', a.quadras, 'area_m2', a.area_m2) ORDER BY a.id), '[]'::jsonb)
            FROM public.sgm_areas_manutencao a WHERE a.ativo),
        'edificacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'area_id', e.area_id,
                'catalog_building_id', e.catalog_building_id, 'nome', e.nome, 'nome_origem', e.nome_origem,
                'localizacao_a_confirmar', e.localizacao_a_confirmar, 'na_ronda', e.na_ronda,
                'motivo_fora_ronda', e.motivo_fora_ronda, 'revisao', e.revisao,
                'atualizado_em', e.atualizado_em) ORDER BY e.area_id NULLS LAST, e.ordem, e.id), '[]'::jsonb)
            FROM public.sgm_area_edificacoes e WHERE e.ativo));
END $$;

-- Cria (id nulo) ou altera um prédio. Revisão otimista; auditoria em sgm_ronda_eventos.
CREATE FUNCTION sgm_internal.area_save_building(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v uuid := sgm_internal.gestor_or_fail();
    v_id bigint; v_old public.sgm_area_edificacoes%ROWTYPE; v_new public.sgm_area_edificacoes%ROWTYPE;
    v_nome text := regexp_replace(btrim(coalesce(p ->> 'nome', '')), '\s+', ' ', 'g');
    v_area text := nullif(btrim(coalesce(p ->> 'area_id', '')), '');
    v_ronda boolean := coalesce((p ->> 'na_ronda')::boolean, true);
    v_motivo text := nullif(btrim(coalesce(p ->> 'motivo_fora_ronda', '')), '');
    v_conf boolean := coalesce((p ->> 'localizacao_a_confirmar')::boolean, false);
BEGIN
    IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'SGM: dados do prédio inválidos' USING ERRCODE = '22023'; END IF;
    IF length(v_nome) < 2 OR length(v_nome) > 200 THEN RAISE EXCEPTION 'SGM: informe o nome do prédio (2 a 200 caracteres)' USING ERRCODE = '22023'; END IF;
    IF v_area IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.sgm_areas_manutencao WHERE id = v_area AND ativo) THEN
        RAISE EXCEPTION 'SGM: área inexistente' USING ERRCODE = '22023';
    END IF;
    IF v_ronda THEN v_motivo := NULL;
    ELSIF v_motivo IS NULL OR length(v_motivo) < 3 OR length(v_motivo) > 300 THEN
        RAISE EXCEPTION 'SGM: informe o motivo de deixar o prédio fora da ronda' USING ERRCODE = '22023';
    END IF;

    IF nullif(p ->> 'id', '') IS NULL THEN
        IF v_area IS NULL THEN RAISE EXCEPTION 'SGM: escolha a área do prédio novo' USING ERRCODE = '22023'; END IF;
        IF EXISTS (SELECT 1 FROM public.sgm_area_edificacoes WHERE ativo AND area_id = v_area AND lower(nome) = lower(v_nome)) THEN
            RAISE EXCEPTION 'SGM: já existe um prédio com esse nome nesta área' USING ERRCODE = '23505';
        END IF;
        INSERT INTO public.sgm_area_edificacoes(area_id, nome, nome_origem, localizacao_a_confirmar, na_ronda, motivo_fora_ronda,
            ordem, criado_por, atualizado_por)
        VALUES (v_area, v_nome, NULL, v_conf, v_ronda, v_motivo,
            (SELECT coalesce(max(ordem), 0) + 1 FROM public.sgm_area_edificacoes WHERE area_id = v_area), v, v)
        RETURNING * INTO v_new;
        INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
        VALUES ('edificacao', v_new.id::text, 'cadastrar', NULL, to_jsonb(v_new), v);
    ELSE
        BEGIN v_id := (p ->> 'id')::bigint;
        EXCEPTION WHEN others THEN RAISE EXCEPTION 'SGM: prédio inválido' USING ERRCODE = '22023'; END;
        SELECT * INTO v_old FROM public.sgm_area_edificacoes WHERE id = v_id AND ativo FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'SGM: prédio inexistente' USING ERRCODE = '22023'; END IF;
        IF (p ->> 'revisao')::int IS DISTINCT FROM v_old.revisao THEN
            RAISE EXCEPTION 'SGM: outra pessoa alterou este prédio; atualize a lista' USING ERRCODE = '40001';
        END IF;
        IF v_area IS NULL AND v_old.catalog_building_id IS NULL THEN
            RAISE EXCEPTION 'SGM: prédio novo precisa de uma área' USING ERRCODE = '22023';
        END IF;
        IF v_area IS NOT NULL AND EXISTS (SELECT 1 FROM public.sgm_area_edificacoes WHERE ativo AND id <> v_id
               AND area_id = v_area AND lower(nome) = lower(v_nome)) THEN
            RAISE EXCEPTION 'SGM: já existe um prédio com esse nome nesta área' USING ERRCODE = '23505';
        END IF;
        UPDATE public.sgm_area_edificacoes SET nome = v_nome, area_id = v_area, na_ronda = v_ronda,
            motivo_fora_ronda = v_motivo, localizacao_a_confirmar = v_conf,
            ordem = CASE WHEN v_area IS DISTINCT FROM v_old.area_id
                THEN (SELECT coalesce(max(ordem), 0) + 1 FROM public.sgm_area_edificacoes WHERE area_id = v_area) ELSE ordem END,
            revisao = revisao + 1, atualizado_por = v, atualizado_em = now()
         WHERE id = v_id RETURNING * INTO v_new;
        INSERT INTO public.sgm_ronda_eventos(entidade, chave, acao, antes, depois, ator)
        VALUES ('edificacao', v_id::text, CASE WHEN v_new.area_id IS DISTINCT FROM v_old.area_id THEN 'mover_area' ELSE 'alterar' END,
            to_jsonb(v_old), to_jsonb(v_new), v);
    END IF;
    RETURN jsonb_build_object('id', v_new.id, 'area_id', v_new.area_id, 'catalog_building_id', v_new.catalog_building_id,
        'nome', v_new.nome, 'na_ronda', v_new.na_ronda, 'motivo_fora_ronda', v_new.motivo_fora_ronda,
        'localizacao_a_confirmar', v_new.localizacao_a_confirmar, 'revisao', v_new.revisao);
END $$;

-- Prédios novos (sem par no catálogo) que podem receber OS: quem cadastra OS consulta.
CREATE FUNCTION sgm_internal.new_buildings_for_orders() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.actor_or_fail(); v_role text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: seu perfil não cadastra OS' USING ERRCODE = '42501';
    END IF;
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'AE-' || e.id, 'nome', e.nome, 'site', a.site,
            'area_id', a.id) ORDER BY a.site, e.nome), '[]'::jsonb)
        FROM public.sgm_area_edificacoes e JOIN public.sgm_areas_manutencao a ON a.id = e.area_id
       WHERE e.ativo AND e.catalog_building_id IS NULL);
END $$;

-- Cadastro de OS (V55.34) — agora aceita prédio novo (AE-n) e acha a equipe pela localidade.
CREATE OR REPLACE FUNCTION sgm_internal.register_order(p_campaign_id uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_actor uuid := sgm_internal.actor_or_fail();
    v_role text; v_c public.sgm_campaigns%ROWTYPE;
    v_building jsonb; v_block jsonb; v_locality jsonb;
    v_office text := btrim(coalesce(p ->> 'office', ''));
    v_desc text := btrim(coalesce(p ->> 'description', ''));
    v_unit text := btrim(coalesce(p ->> 'requester', ''));
    v_local text := btrim(coalesce(p ->> 'local', ''));
    v_emerg text := nullif(btrim(coalesce(p ->> 'emergency', '')), '');
    v_bid text := btrim(coalesce(p ->> 'building_id', ''));
    v_opened date; v_team text; v_site text; v_name text; v_hier text;
    v_seq int; v_pos int; v_os text; v_who text; v_original jsonb;
    v_area_bloco text; v_loc_id text; v_novo boolean := false; v_ae public.sgm_area_edificacoes%ROWTYPE; v_ae_site text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: seu perfil não cadastra OS' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_c FROM public.sgm_campaigns WHERE id = p_campaign_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '22023'; END IF;

    IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'SGM: dados da OS inválidos' USING ERRCODE = '22023'; END IF;
    IF v_office NOT IN ('Elétrica','Hidráulica','Refrigeração','Serralheria','Marcenaria','Alvenaria','Pintura/Gesso','Vidraçaria') THEN
        RAISE EXCEPTION 'SGM: escolha a oficina' USING ERRCODE = '22023';
    END IF;
    IF length(v_desc) < 10 OR length(v_desc) > 2000 THEN
        RAISE EXCEPTION 'SGM: descreva o serviço (de 10 a 2000 caracteres)' USING ERRCODE = '22023';
    END IF;
    IF length(v_unit) < 2 OR length(v_unit) > 200 THEN
        RAISE EXCEPTION 'SGM: informe o solicitante ou a unidade' USING ERRCODE = '22023';
    END IF;
    IF length(v_local) > 200 THEN RAISE EXCEPTION 'SGM: local exato com mais de 200 caracteres' USING ERRCODE = '22023'; END IF;
    IF v_emerg IS NOT NULL AND v_emerg NOT IN ('Energia elétrica / risco elétrico','Iluminação de circulação',
        'Sanitário sem condições de uso','Bebedouro sem funcionamento','Vazamento / alagamento',
        'Esgoto obstruído / retorno','Forro com risco de queda','Risco à segurança — vistoria imediata') THEN
        RAISE EXCEPTION 'SGM: motivo de emergência inválido' USING ERRCODE = '22023';
    END IF;
    BEGIN v_opened := (p ->> 'opened_on')::date;
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'SGM: data de abertura inválida' USING ERRCODE = '22023'; END;
    IF v_opened IS NULL OR v_opened > sgm_internal.today_br() OR v_opened < sgm_internal.today_br() - 365 THEN
        RAISE EXCEPTION 'SGM: a data de abertura deve estar entre hoje e um ano atrás' USING ERRCODE = '22023';
    END IF;

    IF v_bid ~ '^AE-[0-9]{1,12}$' THEN
        -- Prédio novo cadastrado em Áreas de manutenção (sem par no catálogo congelado).
        SELECT e.* INTO v_ae FROM public.sgm_area_edificacoes e
         WHERE e.id = substr(v_bid, 4)::bigint AND e.ativo AND e.catalog_building_id IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'SGM: escolha a edificação da lista' USING ERRCODE = '22023'; END IF;
        SELECT a.site INTO v_ae_site FROM public.sgm_areas_manutencao a WHERE a.id = v_ae.area_id;
        v_novo := true; v_name := v_ae.nome; v_site := coalesce(v_ae_site, 'Local a confirmar');
        SELECT l INTO v_locality FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
         WHERE l ->> 'site' = v_site LIMIT 1;
        v_loc_id := v_locality ->> 'id';
        v_area_bloco := NULL;
        v_team := coalesce(nullif(v_locality ->> 'team', ''), sgm_internal.team_for_site(p_campaign_id, v_site));
    ELSE
        -- Edificação do catálogo territorial: define localidade, bloco e equipe.
        SELECT b INTO v_building FROM jsonb_array_elements(v_c.territory_catalog -> 'buildings') b
         WHERE b ->> 'id' = v_bid;
        IF v_building IS NULL THEN RAISE EXCEPTION 'SGM: escolha a edificação da lista' USING ERRCODE = '22023'; END IF;
        SELECT l INTO v_locality FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
         WHERE l ->> 'id' = v_building ->> 'locality_id';
        SELECT k INTO v_block FROM jsonb_array_elements(v_c.territory_catalog -> 'blocks') k
         WHERE k ->> 'id' = v_building ->> 'block_id';
        v_name := v_building ->> 'name';
        v_site := coalesce(v_locality ->> 'site', 'Local a confirmar');
        v_loc_id := v_building ->> 'locality_id';
        v_area_bloco := v_building ->> 'block_id';
        v_team := coalesce(nullif(v_block ->> 'team', ''), nullif(v_locality ->> 'team', ''),
            sgm_internal.team_for_site(p_campaign_id, v_site));
    END IF;

    -- Encarregado só cadastra para a própria equipe e oficina.
    IF v_role = 'encarregado' AND NOT sgm_internal.in_scope(p_campaign_id, v_actor, v_role, v_team, v_office) THEN
        RAISE EXCEPTION 'SGM: % · % está fora do seu escopo de equipe e oficina', v_team, v_office USING ERRCODE = '42501';
    END IF;

    -- Hierarquia de atendimento: edificação estratégica > emergência > demais.
    v_hier := CASE
        WHEN lower(v_name) ~ '(centros? de aulas?|casas? d[oe]s? estudantes?|moradia estudantil|resid[eê]ncia estudantil|(^|[^a-z])ceu([^a-z]|$))' THEN 'H1'
        WHEN v_emerg IS NOT NULL THEN 'H2' ELSE 'H3' END;

    PERFORM pg_advisory_xact_lock(hashtext('sgm_register_order:' || p_campaign_id::text));
    SELECT coalesce(max(seq), 0) + 1 INTO v_seq FROM public.sgm_order_registrations WHERE campaign_id = p_campaign_id;
    SELECT greatest(coalesce(max(source_position), -1) + 1, v_c.expected_count) INTO v_pos
      FROM public.sgm_orders WHERE campaign_id = p_campaign_id;
    v_os := 'SGM-' || to_char(sgm_internal.today_br(), 'YYYY') || '-' || lpad(v_seq::text, 4, '0');
    v_who := sgm_internal.person_label(v_actor);

    v_original := jsonb_build_object(
        'id', v_os, 'div', CASE WHEN v_office = 'Refrigeração' THEN 'Equipamentos' ELSE 'Predial' END,
        'office', v_office, 'service', 'Outros', 'req', v_os, 'reqs', jsonb_build_array(v_os), 'count', 1,
        'first', v_opened, 'date', v_opened, 'unit', v_unit, 'local', coalesce(nullif(v_local, ''), v_name),
        'desc', v_desc, 'obs', 'OS cadastrada no SGM por ' || v_who || ' em ' || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
        'site', v_site, 'team', v_team,
        'locconf', CASE WHEN v_novo THEN 'Prédio novo cadastrado em Áreas de manutenção' ELSE 'Edifício escolhido no cadastro da OS' END,
        'status', 'CADASTRADA NO SGM',
        'category', 'A classificar', 'g', NULL, 'u', NULL, 't', NULL, 'gut', NULL,
        'reason', 'OS cadastrada no SGM' || CASE WHEN v_emerg IS NOT NULL THEN ' · emergência: ' || v_emerg ELSE '' END,
        'review', false) || jsonb_build_object('h', 4, 'href', 'Estimativa padrão — OS cadastrada no SGM', 'hist', '[]'::jsonb,
        'duplicate', false, 'building', v_name, 'buildingConfirmed', NOT v_novo, 'material', false,
        'priority', CASE WHEN v_emerg IS NOT NULL THEN 'Alta' ELSE 'Sem nota' END,
        'archive', '[]'::jsonb, 'reviewFlags', '[]'::jsonb, 'priorityOrig', 'Sem nota', 'gutOrig', NULL,
        'dupWith', '[]'::jsonb, 'prof', '[]'::jsonb, 'sourceSite', v_site, 'sourceBuilding', v_name,
        'sourceTeam', v_team, 'sourceBuildingConfirmed', NOT v_novo,
        'territoryStatus', CASE WHEN v_novo THEN 'UNIDADE_IDENTIFICADA' ELSE 'CATALOGO_CONFIRMADO' END,
        'territoryMethod', 'CADASTRO NO SGM', 'territoryBuildingId', CASE WHEN v_novo THEN v_bid ELSE v_building ->> 'id' END,
        'territoryAreaId', v_area_bloco, 'territoryCampus', v_site,
        'territoryConfirmed', true, 'territoryReview', false,
        'sgmNova', true, 'registeredBy', v_who);

    INSERT INTO public.sgm_orders(campaign_id, os_id, source_position, opened_on, original_os,
        prepared_classification, reconciled_location, in_v549_24m_balance)
    VALUES (p_campaign_id, v_os, v_pos, v_opened, v_original,
        jsonb_build_object('g', NULL, 'u', NULL, 't', NULL, 'gut', NULL,
            'priority', v_original ->> 'priority', 'hierarchy', v_hier, 'deferredPreventive', false,
            'emergencyLabel', coalesce(v_emerg, ''), 'team', v_team),
        -- Prédio novo: "local explícito" (UNIDADE_IDENTIFICADA), sem bloco do catálogo; a
        -- interface mostra o nome gravado. O código AE-n fica guardado para consulta.
        CASE WHEN v_novo THEN jsonb_build_object('situacao', 'UNIDADE_IDENTIFICADA',
                'edificio_id_catalogo', NULL, 'edificio_area_id', v_bid, 'area_manutencao', v_ae.area_id,
                'area_id', NULL, 'localidade_id', v_loc_id, 'team', v_team, 'building', v_name)
            ELSE jsonb_build_object('situacao', 'CATALOGO_CONFIRMADO', 'edificio_id_catalogo', v_building ->> 'id',
                'area_id', v_building -> 'block_id', 'localidade_id', v_building ->> 'locality_id',
                'team', v_team, 'building', v_name) END,
        false);
    INSERT INTO public.sgm_order_registrations(campaign_id, os_id, seq, registered_by)
    VALUES (p_campaign_id, v_os, v_seq, v_actor);
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', v_os, 'cadastrar_os', NULL,
        jsonb_build_object('office', v_office, 'building_id', v_bid, 'team', v_team,
            'opened_on', v_opened, 'emergency', v_emerg, 'hierarchy', v_hier), v_actor);

    RETURN jsonb_build_object('os_id', v_os, 'req', v_os, 'team', v_team, 'office', v_office,
        'site', v_site, 'building', v_name, 'hierarchy', v_hier);
END $$;

-- OS novas já gravadas com "Sem equipe" (catálogo sem equipe) e ainda fora de OT: corrige a equipe.
DO $corrige$
DECLARE r record; v_team text;
BEGIN
    FOR r IN SELECT o.campaign_id, o.os_id, o.original_os ->> 'site' AS site FROM public.sgm_orders o
              WHERE (o.original_os ->> 'sgmNova')::boolean IS TRUE AND o.original_os ->> 'team' = 'Sem equipe'
                AND NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders w WHERE w.campaign_id = o.campaign_id AND w.os_id = o.os_id) LOOP
        v_team := sgm_internal.team_for_site(r.campaign_id, r.site);
        CONTINUE WHEN v_team = 'Sem equipe';
        UPDATE public.sgm_orders SET
            original_os = original_os || jsonb_build_object('team', v_team, 'sourceTeam', v_team),
            prepared_classification = prepared_classification || jsonb_build_object('team', v_team),
            reconciled_location = reconciled_location || jsonb_build_object('team', v_team)
         WHERE campaign_id = r.campaign_id AND os_id = r.os_id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (r.campaign_id, 'OS', r.os_id, 'corrigir_equipe_os_nova', jsonb_build_object('team', 'Sem equipe'),
            jsonb_build_object('team', v_team, 'motivo', 'V55.40: equipe pela localidade'), NULL);
    END LOOP;
END $corrige$;

CREATE FUNCTION public.sgm_area_listar() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.area_list(); $$;
CREATE FUNCTION public.sgm_area_salvar_edificacao(p_edificacao jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.area_save_building(p_edificacao); $$;
CREATE FUNCTION public.sgm_edificacoes_novas_os() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.new_buildings_for_orders(); $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.team_for_site(uuid,text)','sgm_internal.area_list()',
        'sgm_internal.area_save_building(jsonb)','sgm_internal.new_buildings_for_orders()',
        'public.sgm_area_listar()','public.sgm_area_salvar_edificacao(jsonb)','public.sgm_edificacoes_novas_os()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
