// Etapa 3D.5: base estritamente FICTÍCIA para conferir a aparência V55.7.
// Não importar a base institucional aqui; NÃO persistir estes registros.
export const CODIGO_CAMPANHA_DEMO = 'sgm-homologacao-ficticia-v557';

export function baseFicticiaV557() {
  const locais = [
    'Centro de Aulas — prédio fictício',
    'Centro de Aulas — prédio fictício',
    'Casa de Estudantes — prédio fictício',
    'Bloco de Aulas — prédio fictício',
  ];
  const rows = locais.map((building, i) => {
    const id = `OS-DEMO-00${i + 1}`;
    const team = i === 3 ? 'Equipe 2' : 'Equipe 1';
    const office = i === 3 ? 'Hidráulica' : 'Elétrica';
    const site = team === 'Equipe 1' ? 'Campus I - Colemar' : 'Campus II - Samambaia';
    const req = `DEMO-00${i + 1}/2026`;
    return {
      id, div: 'Predial', office, service: 'Manutenção fictícia',
      req, reqs: [req], count: 1, first: req, date: '2026-11-30',
      unit: 'Unidade demonstrativa', local: building,
      desc: 'Ordem fictícia para conferir a interface, sem referência à UFG real.',
      obs: '', site, team, locconf: 'Confirmado', status: 'PENDENTE',
      category: 'Funcionalidade', g: 3, u: 3, t: 3, gut: 27, reason: '',
      review: false, h: 0, href: '', hist: [], duplicate: false,
      building, buildingConfirmed: true, material: false, priority: 'Alta',
      archive: [], dupWith: [], prof: [], sourceSite: site,
      sourceBuilding: building, sourceTeam: team, sourceBuildingConfirmed: true,
      territoryStatus: 'confirmado', territoryMethod: '', territoryBuildingId: '',
      territoryAreaId: '', territoryCampus: '', territoryConfirmed: true,
      territoryReview: false,
    };
  });
  return {
    rows,
    sites: [
      { site: 'Campus I - Colemar', city: 'Goiânia', team: 'Equipe 1' },
      { site: 'Campus II - Samambaia', city: 'Goiânia', team: 'Equipe 2' },
    ],
    staff: ['Equipe 1', 'Equipe 2'].flatMap(team => [
      { team, role: 'eletricista seinfra', count: 2 },
      { team, role: 'encanador', count: 2 },
    ]),
    raw: 4, reqoffice: 4, refdate: '2026-11-30',
    latest: '2026-11-30', histrefs: 0, sources: [],
  };
}
