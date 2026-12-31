// SGM V55.15 — Ponte da página OPERACIONAL (nuvem) com a interface V55.14.
// O iframe é isolado (sandbox sem allow-same-origin): não recebe JWT nem chave.
// Ele só PEDE operações por postMessage; quem grava é a página principal, por
// RPC autenticada. O PostgreSQL confere perfil, escopo e revisão em cada ação.
// Fonte da verdade: OT, vínculos OT→OS (os_ids) e roteiros vindos do banco.

const UUID_TXT = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

// Rótulo legível e estável derivado do UUID (o banco ainda não tem numeração
// institucional de OT). Mesmo UUID => mesmo rótulo, para todos os perfis.
export function rotuloCurto(prefixo, id) {
  if (!new RegExp(`^${UUID_TXT}$`, 'i').test(id ?? '')) throw Error('SGM: identificador inválido');
  return `${prefixo}-${id.slice(0, 8).toUpperCase()}`;
}

// Monta as propostas de OT a partir dos itens da pré-programação da interface.
// Função pura (testável): recebe os "jobs" já com o dia calculado.
export function montarPropostasOT(jobs, { dias, inicio, hoje, usadas, maxOS = 100 }) {
  const propostas = [];
  const tomadas = new Set(usadas ?? []);
  const limite = Number.isSafeInteger(maxOS) && maxOS >= 1 && maxOS <= 100 ? maxOS : 100;
  for (const job of jobs ?? []) {
    if (!dias.includes(job.dia) || job.dia < inicio || job.dia < hoje) continue;
    if (!['Equipe 1', 'Equipe 2'].includes(job.team) || !job.office) continue;
    // Remover duplicidade inclusive dentro da mesma pré-programação.
    const ids = [...new Set(job.osIds ?? [])].filter(id => !tomadas.has(id));
    if (!ids.length) continue;
    const local = String(job.building || 'Local sem especificação').trim().slice(0, 240);
    for (let i = 0; i < ids.length; i += limite) {
      const parte = ids.slice(i, i + limite);
      propostas.push({
        team: job.team, office: job.office, location_label: local,
        title: `${job.office} · ${local}`.slice(0, 240),
        os_ids: parte, planned_for: job.dia,
      });
    }
    ids.forEach(id => tomadas.add(id));
  }
  return propostas;
}

export function injetarPonteOperacao(documento, origin, canal, papel) {
  if (typeof documento !== 'string' || !documento.includes('id="content"') ||
      !documento.includes('id="data"') || !documento.includes('</body>')) {
    throw Error('SGM: interface V55 não reconhecida');
  }
  if (!/^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/i.test(origin ?? '') ||
      !/^[0-9a-f-]{36}$/i.test(canal ?? '')) {
    throw Error('SGM: origem ou canal inválido');
  }
  const papeis = { gestor: 'Gestor', supervisor: 'Supervisor', encarregado: 'Encarregado', secretaria_os: 'Secretaria de OS' };
  if (!Object.hasOwn(papeis, papel)) throw Error('SGM: perfil inválido');
  if (documento.includes('id="sgm-operacao-ponte"')) throw Error('SGM: a ponte já foi instalada');
  const final = /(<\/body>)(\s*<\/html>\s*)$/i;
  if (!final.test(documento)) throw Error('SGM: fechamento final do HTML não encontrado');
  const style = `<style id="sgm-operacao-visual">
    #content [data-move-date],#content [data-reset-move],#content [data-v42-addot],
    #content [data-v42-delroute],#content [data-v42-newroute],#content [data-v42-move],
    #content [data-v42-delitem],#content [data-v42-time],#content [data-v42-assign],
    #content [data-v47-sync],#content [data-v545-edit],#content [data-v545-program]{opacity:.44;cursor:not-allowed !important}
    /* Ações locais da V55 que não gravam no banco: ocultas (use a barra "Atualizar OS selecionadas"). */
    #content [data-ot-record],#content #sdiDelete{display:none !important}
    /* V55.44 — Administração (gestor): Acessos e Áreas de manutenção dentro da interface */
    #content #sgmAdmin [hidden]{display:none !important}
    #content .sgma-msg{min-height:1.2em;margin:4px 0 10px;font-size:13px;color:#164c55}
    #content .sgma-msg[data-erro="true"]{color:#b3261e}
    #content .sgma-msg:empty{display:none}
    #content .sgma-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin:0 0 10px}
    #content .sgma-head h2{margin:2px 0 0;font-size:24px;display:flex;align-items:center;gap:8px}
    #content .sgma-ajuda{width:22px;height:22px;padding:0;border-radius:50%;border:1px solid #b4c7d5;background:#fff;color:#52677a;font-size:12px;font-weight:700;line-height:1;cursor:pointer}
    #content .sgma-ajuda[aria-expanded="true"]{background:#0067ac;border-color:#0067ac;color:#fff}
    #content .sgma-ajuda-texto{margin:0 0 10px;padding:8px 12px;border:1px solid #d6e1ea;border-radius:8px;background:#f6fafc;color:#52677a;font-size:13px;max-width:900px}
    #content .sgma-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:0 0 10px}
    #content .sgma-kpi{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:12px 14px;border:1px solid #d6e1ea;border-radius:10px;background:#fff;text-align:left;cursor:pointer;font:inherit}
    #content .sgma-kpi:disabled{cursor:default;opacity:1}
    #content .sgma-kpi span{font-size:11.5px;font-weight:700;letter-spacing:.04em;color:#52677a}
    #content .sgma-kpi b{font-size:22px;color:#0f2638}
    #content .sgma-kpi--alerta b{color:#9a5208}
    #content .sgma-kpi[aria-pressed="true"]{border-color:#0067ac;box-shadow:inset 0 -3px 0 #0067ac}
    #content .sgma-filtros{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 12px;margin:0 0 10px;border:1px solid #d6e1ea;border-radius:10px;background:#fff}
    #content .sgma-filtros input[type=search]{flex:1 1 260px}
    #content .sgma-filtros select{flex:0 1 360px}
    #content #sgmaTotal{margin-left:auto;font-size:12.5px;color:#52677a;white-space:nowrap}
    #content .sgma-tabelacartao{border:1px solid #d6e1ea;border-radius:10px;background:#fff;overflow:auto}
    #content .sgma-tabela{width:100%;border-collapse:collapse;font-size:13px}
    #content .sgma-tabela th{background:#eaf0f5;color:#1c3042;text-align:left;font-size:12px;font-weight:700;padding:7px 12px;position:sticky;top:0}
    #content .sgma-tabela td{padding:6px 12px;border-top:1px solid #e3eaf0;vertical-align:middle}
    #content .sgma-tabela td small{display:block;color:#52677a;font-size:11.5px}
    #content .sgma-predios td:first-child{min-width:280px}
    #content .sgma-predios select{width:100%;max-width:230px;height:32px;padding:2px 8px}
    #content .sgma-predios label{display:inline-flex;gap:5px;align-items:center;white-space:nowrap;font-size:13px}
    #content .sgma-predios input[type=text]{width:100%;height:30px;margin:2px 0}
    #content .sgma-nome{font-weight:600;color:#0f2638}
    #content .sgma-info{font-size:11.5px;color:#52677a;margin-top:1px}
    #content .sgma-edicao{display:grid;gap:2px;justify-items:start}
    #content #sgmAdmin input[type=checkbox]{width:auto;margin:0}
    #content .sgma-grade{width:auto}
    #content .sgma-grade td{min-width:90px}
    #content .sgma-acoes{white-space:normal;text-align:right;width:320px;min-width:265px}
    #content .sgma-acoes-grupo{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px}
    #content .sgma-acoes .sgma-link{display:inline-flex;justify-content:center;align-items:center;gap:5px;min-height:31px;padding:5px 10px;border:1px solid #cad9e4;border-radius:7px;background:#fff;color:#34556d;font:inherit;font-size:12px;font-weight:650;line-height:1.2;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,box-shadow .15s}
    #content .sgma-acoes .sgma-link:hover{background:#edf5fa;border-color:#91b5cb;text-decoration:none}
    #content .sgma-acoes .sgma-link:focus-visible{outline:2px solid #0a6599;outline-offset:2px}
    #content .sgma-acoes .sgma-editar-acesso{background:#0c6495;border-color:#0c6495;color:#fff;font-weight:750}
    #content .sgma-acoes .sgma-editar-acesso:hover{background:#084e78;border-color:#084e78;color:#fff}
    #content .sgma-acoes .sgma-perigo{background:#fff;border-color:#e9c6c0;color:#a0342b!important}
    #content .sgma-acoes .sgma-perigo:hover{background:#fff1ee;border-color:#d59a90}
    #content .sgma-acoes .action{padding:5px 12px;font-size:12.5px}
    @media(max-width:1100px){#content .sgma-acoes{min-width:190px;width:250px}#content .sgma-acoes-grupo{justify-content:flex-start}}

    #content .sgma-bloco{margin:0 0 12px}
    #content .sgma-bloco h3{font-size:15px;margin:0 0 8px}
    #content .sgma-kpi--perigo b{color:#b3261e}
    #content .sgma-tecnicos{border:1px solid #d6e1ea;border-radius:10px;background:#fff;padding:8px 12px}
    #content .sgma-tecnicos summary{cursor:pointer;padding:4px 0}
    #content .sgma-tecnicos summary small{color:#52677a;margin-left:6px}
    #content .sgma-tecnicos .sgma-tabelacartao{border:0;margin-top:6px}
    #content .sgma-tecnicos select{min-width:220px;height:auto;padding:5px 8px;line-height:1.3}
    #content .sgma-filtros .sgma-campo{margin:0}
    #content .sgma-filtros .sgma-campo select{flex:none;height:auto;padding:6px 8px;min-width:200px}
    #content #sgmRonda .sgma-filtros{align-items:flex-end}
    #content #sgmConcluir .sgma-filtros{align-items:flex-end}
    #content .sgm-os-desc{display:block;max-width:340px;margin-top:2px;color:#52677a;font-size:12px;font-weight:400;line-height:1.35}
    #content .sgmc-link{background:none;border:0;padding:0;font:inherit;font-weight:800;color:#0067ac;text-decoration:underline;cursor:pointer}
    #content .sgmc-modal{position:fixed;inset:0;z-index:50;background:rgba(11,31,51,.45);display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto}
    #content .sgmc-modal__caixa{background:#fff;border-radius:14px;max-width:980px;width:100%;padding:16px 18px;box-shadow:0 16px 40px rgba(11,31,51,.28)}
    #content .sgmc-modal__topo{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px}
    #content .sgmc-modal__topo h3{margin:2px 0;font-size:19px;color:#0f2638}#content .sgmc-modal__topo p{margin:0;color:#52677a;font-size:13px}
    #content .sgmc-modal .sgma-tabela td small{display:block;color:#52677a;font-size:12px;margin-top:2px}
    #content .sgmc-modal .sgmc-devolver{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:flex-start!important;gap:8px;margin-top:10px;font-size:14px;font-weight:400;color:#1c3042}
    #content .sgmc-modal .sgmc-devolver input{width:auto;margin:0}
    #content .sgmc-modal .sgmc-ficha td{background:#f6fafc}
    #content .sgmc-ficha dl{display:grid;grid-template-columns:minmax(120px,auto) 1fr;gap:4px 14px;margin:0 0 10px;font-size:13.5px}
    #content .sgmc-ficha dt{color:#52677a;font-weight:600}#content .sgmc-ficha dd{margin:0;color:#1c3042}
    #content .sgmc-modal__nota{margin:6px 0 0;font-size:13px;color:#52677a}
    #content #sgmConcluir [data-sgmc-search]{height:38px!important;min-height:0!important;max-height:38px;min-width:220px;box-sizing:border-box}
    #content .sgmr-tabela td{vertical-align:top}
    #content .sgmr-pri{display:inline-block;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:#eaf0f5;color:#52677a}
    #content .sgmr-emerg{background:#fdf0dd;color:#9a5208}
    #content .sgmr-risco{background:#b3261e;color:#fff}
    #content .sgmr-risco-txt{color:#b3261e}
    #content .sgmr-h1{color:#0067ac !important;font-weight:700}
    #content .sgmr-form td{background:#e3f0fa}
    #content .sgmr-form .sgma-campo{min-width:220px}
    #content .sgmr-motivo{min-width:420px !important}
    #content .sgmr-form button{margin:4px 6px 4px 0}
    #content .sgmr-predios{list-style:none;margin:6px 0 0;padding:0;max-height:240px;overflow:auto;min-width:280px}
    #content .sgmr-predios li{display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-top:1px solid #eef2f6;font-size:12.5px}
    #content .sgmr-predios small{white-space:nowrap}
    #content .sgma-cartao{border:1px solid #d6e1ea;border-radius:10px;padding:12px 14px;margin:0 0 10px;background:#fff}
    #content .sgma-linha{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:6px 0}
    #content .sgma-linha small,#content .sgma-tabela small,#content .v42-table td small{display:block;color:#52677a}
    #content .sgma-cartao .sgma-linha small{display:inline}
    #content .sgma-campo{display:inline-flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:#1c3042;margin:4px 12px 4px 0}
    #content .sgma-cartao input[type=text]{width:100%;margin-top:6px}
    #content .sgma-grade{border-collapse:collapse;margin:6px 0;font-size:12px}
    #content .sgma-grade th,#content .sgma-grade td{border:1px solid #d6e1ea;padding:3px 8px;text-align:center}
    #content .sgma-grade th:first-child{text-align:left}
    #content .sgma-perigo{color:#b3261e !important;border-color:#e5b4a5 !important}
    #content .sgma-inativo td{opacity:.6}
    #content .sgma-senha{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:0 0 12px;padding:10px 14px;border:1px dashed #0067ac;border-radius:8px;background:#e2f3ea}
    #content .sgma-senha code{font-size:17px;font-weight:700;letter-spacing:.06em}
    #content .sgma-senha small{flex-basis:100%;color:#52677a}
    #content .sgma-novo-form{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:flex-end;margin:0 0 12px;padding:10px 12px;border:1px solid #0067ac;border-radius:8px;background:#e3f0fa}
    #content .sgma-novo-form .sgma-campo{min-width:220px}
    #content .sgma-check{display:inline-flex;gap:6px;align-items:center;font-size:12.5px;margin-bottom:8px;white-space:nowrap}
    #content .sgma-check input{width:auto}
    #content .sgma-selo{display:inline-block;font-size:11px;font-weight:700;padding:1px 7px;border-radius:4px;background:#eaf0f5;color:#52677a;white-space:nowrap}
    #content .sgma-novo{background:#fdf0dd;color:#9a5208}
    #content tr.sgma-alterada td{background:#e3f0fa}
    #content .v545-card[data-sgm-movivel="1"]{cursor:grab !important}
    #content .v545-card[data-sgm-movivel="1"]:active{cursor:grabbing !important}
    #content .v545-column.sgm-destino-ativo{outline:2px dashed #11847f;background:#e4f7f1}
    #detailbox .sgm-encerrar{margin-top:16px;padding:12px 14px;border:1px solid #d6e1ea;border-radius:8px;background:#f7fafc;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:flex-end}#detailbox .sgm-encerrar h3,#detailbox .sgm-encerrar p{flex-basis:100%;margin:0}#detailbox .sgm-encerrar label{display:grid;gap:2px;font-size:12px}#detailbox .sgm-encerrar .sgm-encerrar-motivo{flex:1 1 260px}#detailbox .sgm-encerrar .sgm-encerrar-ok{color:#1f7a4c;font-weight:600}#detailbox .sgm-encerrar-msg{font-size:12px;color:#85321e}
    #content .sgm-mudar-dia{display:inline-flex;gap:4px;align-items:center;margin-left:6px;white-space:nowrap}#content .sgm-mudar-dia input{width:auto;padding:2px 4px;font-size:12px}#content .sgm-mudar-dia button{padding:2px 8px;font-size:12px}
    #content .sgm-op-status{margin:8px 0;padding:8px 12px;border-radius:6px;border:1px solid #a8d4cf;background:#edf9f7;color:#164c55;font-size:12px}
    #content .sgm-op-status[data-erro="true"]{border-color:#e5b4a5;background:#fff2ee;color:#85321e}
    #content .sgm-op-status[data-processando="true"]{background:#fff5d9}
    #content .sgm-op-gerar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:8px 0;padding:10px 12px;border:1px solid #c9d8e4;border-radius:8px;background:#f6fafc;font-size:12.5px;color:#203c52}
    #content .sgm-op-gerar b{color:#0b4f7a}
    #content .sgm-semanal-filtros{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0}
    @media(max-width:1050px){#content .sgm-semanal-filtros{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:550px){#content .sgm-semanal-filtros{grid-template-columns:1fr}}
    #content .sgm-semanal-filtros label{display:grid;gap:4px;font-size:12px;font-weight:650}
    #content .sgm-semanal-filtros select{width:100%}
    #content .sgm-semanal-grade{display:grid;grid-template-columns:repeat(5,minmax(170px,1fr));gap:8px;overflow-x:auto;margin:12px 0}
    #content .sgm-semanal-dia{border:1px solid #dbe5ef;border-radius:8px;background:#f3f7fb;min-width:170px;padding:8px}
    #content .sgm-semanal-dia header{display:flex;justify-content:space-between;gap:5px;margin:0 0 8px;padding-bottom:7px;border-bottom:1px solid #dbe5ef}
    #content .sgm-semanal-card{display:grid;gap:5px;border:1px solid #dbe5ef;border-radius:7px;background:#fff;padding:9px;margin-bottom:8px;font-size:12px}
    #content .sgm-semanal-card small{font-size:11px;color:#536b7e}
    #content .sgm-proposta{border-style:dashed}
    #content .sgm-previsoes-dia{display:grid;gap:8px;margin-bottom:9px}
    #content .sgm-previsoes-dia>strong{font-size:11px;color:#526b7d}
    #content .sgm-fonte-dia{display:block;font-size:10px;line-height:1.2;color:#355d7c;margin-top:3px}

    #content .sgm-semanal-card ul{margin:4px 0;padding-left:17px}
    #content .sgm-aprovar-semana{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
    #content .sgm-aprovar-semana .sub{margin:4px 0 0}
    #content .sgm-dia-foco{outline:3px solid #0067ac;outline-offset:2px}
    @media(max-width:850px){#content .sgm-semanal-filtros{grid-template-columns:1fr}#content .sgm-aprovar-semana{flex-wrap:wrap}}

    #content .sgm-horizonte{flex:1 1 100%;display:grid;gap:7px;min-width:0;margin-top:4px}
    #content .sgm-horizonte-tabela{width:100%;border-collapse:collapse;background:#fff;font-size:12px}
    #content .sgm-horizonte-tabela th,#content .sgm-horizonte-tabela td{border:1px solid #d4e3ef;padding:7px 9px;text-align:left}
    #content .sgm-horizonte-tabela th{background:#eaf3f9;color:#173b56}
    #content .sgm-horizonte-tabela button{font-size:11px;white-space:nowrap}
    #content .sgm-horizonte>small{line-height:1.5;color:#526b7d}
    #content .sgm-horizonte details{border:1px solid #d4e3ef;border-radius:6px;padding:6px 9px;background:#fff}
    #content .sgm-horizonte summary{cursor:pointer;font-weight:650;color:#174c70}
    #content .sgm-horizonte ul{margin:7px 0 3px;padding-left:19px;line-height:1.6}

    @media(max-width:850px){#content .sgm-horizonte-tabela{display:block;overflow-x:auto;white-space:nowrap}}

    #content .sgm-reabrir-painel{margin-top:8px;display:grid;gap:6px;font-size:12px}
    #content .sgm-reabrir-painel textarea{width:100%;font:inherit;border:1px solid #b4c7d5;border-radius:6px;padding:6px}
    #content .sgm-reabrir-acoes{display:flex;gap:6px;justify-content:flex-end}
  </style>`;
  // A função do iframe é serializada com toString(): ela NÃO pode depender de nomes
  // de fora (o build de produção renomeia identificadores). Tudo entra por parâmetro.
  const script = `<script id="sgm-operacao-ponte">(${ponteOperacao.toString()})(${JSON.stringify(origin)},${JSON.stringify(canal)},${JSON.stringify(papeis[papel])},(${montarPropostasOT.toString()}));<\/script>`;
  return documento.replace(final, (_t, body, html) => style + script + body + html);
}

function ponteOperacao(origemConfiavel, canalEsperado, papelRotulo, montarPropostasOT) {
  'use strict';
  const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  let instalado = false, pendente = false, arrastando = null;
  let rotasVisiveis = [];
  const itens = new Map();
  const rotulos = new Map();
  let bancoOS = [];
  let rotasOficiais = [];
  const bancoSelecao = new Set();
  let bancoOTDestino = '';
  const bancoFiltros = { site: '', building: '', team: '', office: '', q: '', page: 0, novas: false, situacao: 'fila' };
  let encerradas = new Map();       // V55.53: os_id -> encerramento pela ficha
  let planoPorOS = new Map();       // V55.58: os_id -> dia programado
  let estados = new Map();          // os_id -> estado de execução do escopo operacional
  let resultadosGlobais = new Map(); // os_id -> estado global (somente leitura, todos os perfis)
  let geracaoSemana = null;          // V55.110: última geração automática + capacidade
  let resultadosGlobaisAnteriores = new Set();
  let rankingOficial = { registros:[], erro:'Ranking ainda não carregado.' };
  let lotePendente = null, ultimoLote = null, transicaoPendente = null, ultimaTransicao = null;
  let aviso = 'Arraste a OT para um dia útil a partir do início. Sem roteiro no dia, ele é criado (gestor ou supervisor). Roteiro aprovado: use “Reabrir para ajuste”. Tudo é gravado no banco.';
  const canonical = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const asDay = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso ?? '');
  const weekday = iso => { const [y,m,d] = iso.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)).getUTCDay(); };
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const curto = (p, id) => `${p}-${String(id).slice(0,8).toUpperCase()}`;
  const enviar = msg => window.parent.postMessage({ ...msg, canal: canalEsperado }, origemConfiavel);
  // V55.36/37 — links externos (WhatsApp, Gmail): a aba aberta daqui herdaria o isolamento do iframe
  // e esses sites recusam (ERR_BLOCKED_BY_RESPONSE). O link vai para a página principal, que confere o
  // endereço e abre uma aba normal.
  const linkExterno = url => {
    try {
      const u = new URL(String(url ?? ''), 'https://sgm.invalid/');
      return u.protocol === 'https:' && ['wa.me', 'api.whatsapp.com', 'mail.google.com'].includes(u.hostname) ? u.href : null;
    } catch { return null; }
  };
  try {
    const abrirJanela = window.open.bind(window);
    window.open = function (url, ...resto) {
      const ext = linkExterno(url);
      if (ext) { enviar({ type: 'SGM_OP_ABRIR_LINK', url: ext.slice(0, 8000) }); return { closed: false, close() {} }; }
      return abrirJanela(url, ...resto);
    };
  } catch {}
  document.addEventListener('click', ev => {
    const a = ev.target.closest?.('a[href]');
    const ext = a && linkExterno(a.getAttribute('href'));
    if (!ext) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    enviar({ type: 'SGM_OP_ABRIR_LINK', url: ext.slice(0, 8000) });
  }, true);
  const ehGestor = () => papelRotulo === 'Gestor';
  // V55.108/V55.109: Supervisor e Encarregado também geram OT (Banco de OS e programação da semana).
  // O banco confere o escopo de equipe/oficina do Encarregado.
  const podeGerarOT = () => ['Gestor', 'Supervisor', 'Encarregado'].includes(papelRotulo);
  // V55.44 — Aba Administração (gestor): as páginas "Acessos" e "Áreas de manutenção" aparecem
  // DENTRO da interface, no lugar do antigo Painel administrativo (cadastros do protótipo, que só
  // gravavam no navegador). A interface só mostra e PEDE; quem lê e grava no banco é a página
  // principal, que confere o perfil gestor. Todo texto vindo do banco é escapado aqui.
  const adm = { secao: 'acessos', acessos: null, areas: null, msg: '', erro: false, senha: null,
    area: '', cat: '', busca: '', ajuda: false, novoAberto: false, editarUsuario: null, ocupado: false, pedido: { acessos: false, areas: false } };
  const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dataBr = iso => { const t = String(iso ?? '').slice(0, 10).split('-'); return t.length === 3 ? `${t[2]}/${t[1]}/${t[0]}` : ''; };
  const normA = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const pedirAdmin = (acao, extra = {}) => { adm.ocupado = acao !== 'carregar'; enviar({ type: 'SGM_OP_ADMIN', acao, secao: adm.secao, ...extra }); };
  const carregarSecao = secao => { if (!adm.pedido[secao]) { adm.pedido[secao] = true; enviar({ type: 'SGM_OP_ADMIN', acao: 'carregar', secao }); } };
  const avisoAdm = () => `<p id="sgmaMsg" class="sgma-msg" role="status" data-erro="${adm.erro}">${h(adm.msg)}</p>`;

  function menuAdmin() {
    try {
      const menu = document.querySelector('.nav-secondary');
      if (!menu || /Cadastramento/.test(menu.getAttribute('aria-label') || '') || menu.querySelector('[data-sgma-secao]')) return;
      menu.querySelectorAll('[data-tab="19"]').forEach(b => b.remove());
      const botoes = [['acessos', 'Acessos'], ['areas', 'Áreas de manutenção']].map(([id, rotulo]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.sgmaSecao = id; b.textContent = rotulo;
        if (adm.secao === id) { b.className = 'active'; b.setAttribute('aria-current', 'page'); }
        return b;
      });
      const crumb = menu.querySelector('.v35-crumb');
      if (crumb) crumb.after(...botoes); else menu.prepend(...botoes);
      const prim = document.querySelector('.nav-primary button[data-tab="19"] small');
      if (prim) prim.textContent = '2 páginas';
    } catch {}
  }

  // V55.45 — telas mais compactas, no padrão da tela de Planejamento: título numa linha com a
  // ação à direita, explicação no "?", faixa de números clicáveis e um cartão de filtros.
  const cabecalho = (titulo, ajuda, acao = '') => `<div class="sgma-head"><div><span class="sectionlabel">ADMINISTRAÇÃO</span>` +
    `<h2>${titulo} <button type="button" class="sgma-ajuda" data-sgma-ajuda aria-expanded="${adm.ajuda}" aria-label="O que é esta página">?</button></h2></div>${acao}</div>` +
    `<p class="sgma-ajuda-texto" ${adm.ajuda ? '' : 'hidden'}>${ajuda}</p>` + avisoAdm();
  const kpi = (rotulo, n, filtro, cor = '') => `<button type="button" class="sgma-kpi ${cor}" ${filtro != null ? `data-sgma-cat="${filtro}" aria-pressed="${adm.cat === filtro}"` : 'disabled'}>` +
    `<span>${rotulo}</span><b>${n}</b></button>`;

  function viewAcessos() {
    const d = adm.acessos;
    let html = cabecalho('Acessos ao SGM', 'Pedidos de acesso, perfis e escopos de cada usuário. O que é salvo aqui vale na hora para todos. Desativar e redefinir senha pedem dois cliques, para evitar engano.');
    if (!d) return `<div id="sgmAdmin">${html}${panel('Acessos', '<p class="sub">Carregando os usuários do banco…</p>')}</div>`;
    const usuarios = d.usuarios || [], pendentes = d.pendentes || [];
    html += `<div class="sgma-kpis">${kpi('PEDIDOS PENDENTES', pendentes.length, null, pendentes.length ? 'sgma-kpi--alerta' : '')}` +
      `${kpi('USUÁRIOS ATIVOS', usuarios.filter(u => u.active).length, null)}${kpi('DESATIVADOS', usuarios.filter(u => !u.active).length, null)}</div>`;
    if (adm.senha) {
      html += `<div class="sgma-senha"><span>Senha provisória de <b>${h(adm.senha.nome)}</b>:</span><code>${h(adm.senha.senha)}</code>` +
        `<button type="button" class="secondary" data-sgma-copiar>Copiar</button><small>Passe para ${h(adm.senha.nome)} (${h(adm.senha.email)}). ` +
        `No primeiro acesso o SGM pede uma senha nova. Ela não aparece de novo depois que você sair desta página.</small></div>`;
    }
    const meta = d.meta || {};
    const perfis = meta.perfis || {};
    // V55.47: rótulo com o campus de cada equipe (o valor gravado continua "Equipe 1"/"Equipe 2").
    const CAMPUS_EQ = { 'Equipe 1': 'Equipe 1 · Colemar', 'Equipe 2': 'Equipe 2 · Samambaia' };
    const grade = (id, marcados) => `<table class="sgma-grade"><tr><th>Oficina</th>${(meta.equipes || []).map(e => `<th>${h(CAMPUS_EQ[e] || e)}</th>`).join('')}</tr>` +
      (meta.oficinas || []).map(o => `<tr><th>${h(o)}</th>${(meta.equipes || []).map(e => `<td><input type="checkbox" data-sgma-escopo="${h(id)}" data-team="${h(e)}" data-office="${h(o)}" aria-label="${h(e)} · ${h(o)}" ${marcados.has(e + '|' + o) ? 'checked' : ''}></td>`).join('')}</tr>`).join('') + '</table>';
    if (pendentes.length) {
      html += `<div class="sgma-bloco"><h3>Pedidos pendentes</h3>` + pendentes.map(p => {
        const pedido = new Set((p.requested_offices || []).flatMap(o => (p.requested_team ? [p.requested_team] : (meta.equipes || [])).map(e => e + '|' + o)));
        const opcoes = (p.perfis_permitidos || []).map(v => `<option value="${h(v)}" ${v === p.perfil_sugerido ? 'selected' : ''}>${h(perfis[v] || v)}</option>`).join('');
        return `<div class="sgma-cartao" data-sgma-pedido="${h(p.request_id)}"><div class="sgma-linha"><b>${h(p.full_name)}</b><span>${h(p.email)}</span><small>pedido em ${h(dataBr(p.created_at))}</small></div>` +
          `<p class="sub">Pediu: ${h(perfis[p.requested_role] || p.requested_role)}${p.requested_role === 'tecnico' ? ' · serviços gerais' : p.requested_role === 'acompanhamento' ? ' · só consulta do painel' : ` · ${h(p.requested_team || 'equipe não informada')} · ${h((p.requested_offices || []).join(', ') || 'sem oficina')}`}${p.note ? ` · “${h(p.note)}”` : ''}</p>` +
          `<label class="sgma-campo">Perfil a conceder <select data-sgma-perfil>${opcoes}</select></label>` +
          `<div data-sgma-escopos ${['tecnico','acompanhamento'].includes(p.perfil_sugerido) ? 'hidden style="display:none"' : ''}><p class="sub">Equipes e oficinas que esta pessoa poderá ver e operar (o gestor vê tudo).</p>${grade(p.request_id, pedido)}</div>` +
          `<p class="sub" data-sgma-nota-tec ${['tecnico','acompanhamento'].includes(p.perfil_sugerido) ? '' : 'hidden style="display:none"'}>Este perfil não usa equipe nem oficina. Técnico de manutenção: depois de aprovar, escolha a área dele em Áreas de manutenção. Acompanhamento: só consulta o Painel de Resultados (/painel/).</p>` +
          `<input type="text" maxlength="500" data-sgma-obs placeholder="Observação (obrigatória para recusar)">` +
          `<div class="sgma-linha"><button type="button" class="action" data-sgma-aprovar="${h(p.request_id)}">Aprovar</button>` +
          `<button type="button" class="secondary sgma-perigo" data-sgma-recusar="${h(p.request_id)}">Recusar</button></div></div>`;
      }).join('') + '</div>';
    }
    const linhas = usuarios.map(u => {
      const esc = (u.scopes || []).filter(x => x.active).map(x => `${x.team} · ${x.office}`);
      const acoes = u.is_self ? '<small>Sua conta</small>'
        : `<div class="sgma-acoes-grupo">` +
          (u.role==='gestor'?'':`<button type="button" class="sgma-link sgma-editar-acesso" data-sgma-editar-usuario="${h(u.user_id)}" title="Alterar perfil, equipe e oficina de ${h(u.full_name)}" aria-label="Editar acesso de ${h(u.full_name)}">Editar acesso</button>`) +
          `<button type="button" class="sgma-link" data-sgma-senha="${h(u.user_id)}" title="Redefinir a senha de ${h(u.full_name)}" aria-label="Redefinir senha de ${h(u.full_name)}">Senha</button>` +
          `<button type="button" class="sgma-link ${u.active ? 'sgma-perigo' : ''}" data-sgma-ativo="${h(u.user_id)}" data-ativar="${u.active ? '0' : '1'}" title="${u.active?'Desativar':'Reativar'} acesso de ${h(u.full_name)}" aria-label="${u.active?'Desativar':'Reativar'} acesso de ${h(u.full_name)}">${u.active ? 'Desativar' : 'Reativar'}</button></div>`;
      return `<tr class="${u.active ? '' : 'sgma-inativo'}"><td><b>${h(u.full_name)}</b><small>${h(u.email)}</small></td><td>${h(perfis[u.role] || u.role)}${u.active ? '' : '<small>Desativado</small>'}</td>` +
        `<td>${u.role === 'gestor' ? 'Todas as equipes e oficinas' : u.role === 'tecnico' ? 'Serviços gerais · área em Áreas de manutenção' : u.role === 'acompanhamento' ? 'Só consulta · Painel de Resultados' : h(esc.join(' | ') || 'Sem equipe/oficina nesta campanha')}</td><td class="sgma-acoes">${acoes}</td></tr>`;
    }).join('');
    const pessoa = usuarios.find(u=>u.user_id===adm.editarUsuario);
    if (pessoa && pessoa.role !== 'gestor' && !pessoa.is_self) {
      const escolhas = Object.entries(perfis).filter(([id])=>id!=='gestor'&&
        (/[^@]+@ufg[.]br$/i.test(pessoa.email)||['colaborador','tecnico','supervisor'].includes(id)));
      const atuais = new Set((pessoa.scopes||[]).filter(x=>x.active).map(s=>s.team+'|'+s.office));
      html += `<section class="sgma-cartao" id="sgmaEditarUsuario" data-sgma-usuario="${h(pessoa.user_id)}"
        style="border:1px solid #a9c8da;background:#f3f9fc;border-radius:12px;padding:17px;margin:15px 0">
        <div class="sgma-head"><div><span class="sectionlabel">GESTÃO DE ACESSOS</span>
          <h3 style="margin:5px 0">Alterar acesso de ${h(pessoa.full_name)}</h3>
          <small>${h(pessoa.email)}</small></div></div>
        <p class="sub">Escolha o perfil e marque as combinações de equipes e oficinas autorizadas.
          Alterações só terão efeito depois de salvar e serão registradas na auditoria.</p>
        <label class="sgma-campo">Perfil<select data-sgma-edit-perfil>
          ${escolhas.map(([v,nome])=>'<option value="'+h(v)+'" '+(v===pessoa.role?'selected':'')+'>'+h(nome)+'</option>').join('')}
        </select></label>
        <div data-sgma-edit-grade ${pessoa.role==='tecnico'?'hidden style="display:none"':''}>
          <p class="sub" style="margin:12px 0 8px">Equipes e oficinas permitidas (é possível marcar mais de uma combinação):</p>
          ${grade('editar-'+pessoa.user_id,atuais)}
        </div>
        <p class="sub" data-sgma-edit-tec ${pessoa.role==='tecnico'?'':'hidden style="display:none"'}>
          Técnico de manutenção utiliza vínculo de área, sem equipe/oficina neste cadastro.</p>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0">
          <button type="button" class="action" data-sgma-salvar-usuario>Salvar alterações</button>
          <button type="button" class="secondary" data-sgma-cancelar-usuario>Cancelar</button>
        </div>
      </section>`;
    }
    html += `<div class="sgma-tabelacartao"><table class="sgma-tabela"><thead><tr><th>Usuário</th><th>Perfil</th><th>Equipe / oficina</th><th>Ações</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
    return `<div id="sgmAdmin">${html}</div>`;
  }

  const areaRotulo = (a, curto) => !a ? 'Sem área' : `Área ${a.id} · ${String(a.campus || '').replace(/^Câmpus\s+/, '')}${curto ? '' : ' · ' + a.quadras}`;
  function predioVisivel(e) {
    const f = adm.area, c = adm.cat;
    if (f === 'sem-area' && e.area_id) return false;
    if (/^\d{2}$/.test(f) && e.area_id !== f) return false;
    if (c === 'ronda' && !e.na_ronda) return false;
    if (c === 'fora' && e.na_ronda) return false;
    if (c === 'novos' && e.catalog_building_id) return false;
    if (c === 'confirmar' && !e.localizacao_a_confirmar) return false;
    const t = normA(`${e.nome} ${e.nome_origem || ''} ${e.catalog_building_id || ''}`);
    return normA(adm.busca).split(/\s+/).filter(Boolean).every(p => t.includes(p));
  }
  function kpisAreas() {
    const l = adm.areas.edificacoes;
    return kpi('PRÉDIOS', l.length, '') + kpi('NA RONDA', l.filter(e => e.na_ronda).length, 'ronda') +
      kpi('FORA DA RONDA', l.filter(e => !e.na_ronda).length, 'fora') +
      kpi('PRÉDIOS NOVOS', l.filter(e => !e.catalog_building_id).length, 'novos', 'sgma-kpi--alerta') +
      kpi('A CONFIRMAR', l.filter(e => e.localizacao_a_confirmar).length, 'confirmar', 'sgma-kpi--alerta');
  }
  function opcoesFiltroArea() {
    const d = adm.areas, conta = new Map(d.areas.map(a => [a.id, 0])); let sem = 0;
    for (const e of d.edificacoes) { if (conta.has(e.area_id)) conta.set(e.area_id, conta.get(e.area_id) + 1); else sem++; }
    return `<option value="">Todas as áreas (${d.edificacoes.length})</option>` +
      d.areas.map(a => `<option value="${h(a.id)}" ${adm.area === a.id ? 'selected' : ''}>${h(areaRotulo(a))} (${conta.get(a.id)})</option>`).join('') +
      (sem ? `<option value="sem-area" ${adm.area === 'sem-area' ? 'selected' : ''}>Sem área (${sem})</option>` : '');
  }
  function linhaPredio(e) {
    const d = adm.areas, ver = predioVisivel(e);
    const opcoes = (e.catalog_building_id ? '<option value="">Sem área</option>' : '') +
      d.areas.map(a => `<option value="${h(a.id)}" title="${h(areaRotulo(a))}" ${a.id === e.area_id ? 'selected' : ''}>${h(areaRotulo(a, true))}</option>`).join('');
    const info = [e.catalog_building_id ? `<span>Catálogo ${h(e.catalog_building_id)}</span>` : '<span class="sgma-selo sgma-novo">Prédio novo</span>'];
    if (e.localizacao_a_confirmar) info.push('<span>localização a confirmar</span>');
    if (!e.na_ronda && e.motivo_fora_ronda) info.push(`<span>fora da ronda: ${h(e.motivo_fora_ronda)}</span>`);
    if (e.nome_origem && e.nome_origem !== e.nome) info.push(`<span>na apresentação: ${h(e.nome_origem)}</span>`);
    return `<tr data-sgma-id="${h(e.id)}" ${ver ? '' : 'hidden style="display:none"'}>` +
      `<td><span class="sgma-nome">${h(e.nome)}</span><div class="sgma-edicao" hidden><input type="text" maxlength="200" data-k="nome" value="${h(e.nome)}" aria-label="Nome do prédio">` +
      `<label><input type="checkbox" data-k="conf" ${e.localizacao_a_confirmar ? 'checked' : ''}> Localização a confirmar</label></div>` +
      `<div class="sgma-info">${info.join(' · ')}</div></td>` +
      `<td><select data-k="area_id" aria-label="Área">${opcoes}</select></td>` +
      `<td><label><input type="checkbox" data-k="na_ronda" ${e.na_ronda ? 'checked' : ''}> Na ronda</label>` +
      `<input type="text" maxlength="300" data-k="motivo" placeholder="Motivo de ficar fora (obrigatório)" value="${h(e.motivo_fora_ronda || '')}" ${e.na_ronda ? 'hidden style="display:none"' : ''}></td>` +
      `<td class="sgma-acoes"><button type="button" class="sgma-link" data-sgma-editar>Editar</button>` +
      `<button type="button" class="action" data-sgma-salvar hidden style="display:none">Salvar</button></td></tr>`;
  }
  // V55.46 — técnico responsável por área (só o gestor grava; uma área tem no máximo um técnico).
  function blocoTecnicos() {
    const t = adm.areas?.tecnicos; if (!t) return '';
    const vinc = new Map((t.vinculos || []).map(v => [v.area_id, v]));
    const com = adm.areas.areas.filter(a => vinc.has(a.id)).length;
    const conta = new Map(adm.areas.areas.map(a => [a.id, 0]));
    adm.areas.edificacoes.forEach(e => { if (conta.has(e.area_id) && e.na_ronda) conta.set(e.area_id, conta.get(e.area_id) + 1); });
    const linhas = adm.areas.areas.map(a => { const v = vinc.get(a.id);
      return `<tr><td><b>${h(areaRotulo(a, true))}</b><small>${h(a.quadras)}</small></td><td>${conta.get(a.id)} na ronda</td>` +
        `<td><select data-sgma-tec="${h(a.id)}" aria-label="Técnico da Área ${h(a.id)}"><option value="">Sem responsável</option>` +
        (t.tecnicos || []).map(x => `<option value="${h(x.user_id)}" ${v && v.user_id === x.user_id ? 'selected' : ''}>${h(x.nome)}</option>`).join('') + `</select></td>` +
        `<td><small>${v ? `desde ${h(String(v.inicio).slice(8, 10))}/${h(String(v.inicio).slice(5, 7))}/${h(String(v.inicio).slice(0, 4))}` : ''}</small></td></tr>`; }).join('');
    const aberto = adm.tecAberto ?? com < adm.areas.areas.length;
    return `<details class="sgma-bloco sgma-tecnicos" ${aberto ? 'open' : ''}><summary><b>Técnico responsável por área</b> <small>${com} de ${adm.areas.areas.length} áreas com técnico</small></summary>` +
      ((t.tecnicos || []).length ? '' : '<p class="sub">Nenhum técnico de manutenção aprovado ainda. Aprove o pedido em Acessos com o perfil "Técnico de manutenção".</p>') +
      `<div class="sgma-tabelacartao"><table class="sgma-tabela"><thead><tr><th>Área</th><th>Prédios</th><th>Técnico responsável</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div></details>`;
  }

  function viewAreas() {
    const d = adm.areas;
    let html = cabecalho('Áreas de manutenção',
      'Escolha em qual área fica cada prédio e clique em Salvar na linha. A área vale para as rondas; a equipe das OS continua definida pelo câmpus. ' +
      'Prédio novo também aparece no Nova OS. Mudar o nome aqui não muda o nome no catálogo das OS.',
      d ? '<button type="button" class="action" data-sgma-novo>+ Cadastrar prédio</button>' : '');
    if (!d) return `<div id="sgmAdmin">${html}${panel('Áreas', '<p class="sub">Carregando áreas e prédios do banco…</p>')}</div>`;
    const visiveis = d.edificacoes.filter(predioVisivel).length;
    html += `<div class="sgma-kpis" id="sgmaKpis">${kpisAreas()}</div>` + blocoTecnicos() +
      `<div class="sgma-novo-form" ${adm.novoAberto ? '' : 'hidden style="display:none"'}><label class="sgma-campo">Nome do prédio novo <input type="text" maxlength="200" id="sgmaNovoNome" placeholder="Ex.: Galpão de Pesquisa"></label>` +
      `<label class="sgma-campo">Área <select id="sgmaNovoArea"><option value="">Escolha a área</option>${d.areas.map(a => `<option value="${h(a.id)}" ${a.id === adm.area ? 'selected' : ''}>${h(areaRotulo(a))}</option>`).join('')}</select></label>` +
      `<label class="sgma-check"><input type="checkbox" id="sgmaNovoConf"> Localização a confirmar</label>` +
      `<button type="button" class="action" data-sgma-cadastrar>Cadastrar</button><button type="button" class="secondary" data-sgma-cancelar>Cancelar</button></div>` +
      `<div class="sgma-filtros"><input type="search" data-sgma-busca placeholder="Buscar prédio" value="${h(adm.busca)}" aria-label="Buscar prédio">` +
      `<select data-sgma-filtrosel aria-label="Área">${opcoesFiltroArea()}</select>` +
      `<button type="button" class="secondary" data-sgma-limpar>Limpar filtros</button><span id="sgmaTotal">${visiveis} de ${d.edificacoes.length}</span></div>` +
      `<div class="sgma-tabelacartao"><table class="sgma-tabela sgma-predios"><thead><tr><th>Prédio</th><th>Área</th><th>Ronda</th><th></th></tr></thead>` +
      `<tbody>${d.edificacoes.map(linhaPredio).join('')}</tbody></table></div>`;
    return `<div id="sgmAdmin">${html}</div>`;
  }

  const mostrar = (el, sim) => { if (!el) return; el.hidden = !sim; el.style.display = sim ? '' : 'none'; };
  const valoresLinha = tr => {
    const v = k => tr.querySelector(`[data-k="${k}"]`);
    const ronda = v('na_ronda').checked;
    return { nome: v('nome').value.trim().replace(/\s+/g, ' '), area_id: v('area_id').value || null, na_ronda: ronda,
      motivo_fora_ronda: ronda ? null : v('motivo').value.trim(), localizacao_a_confirmar: v('conf').checked };
  };
  const predioPorId = id => adm.areas?.edificacoes.find(e => String(e.id) === String(id));
  function conferirLinha(tr) {
    const e = predioPorId(tr.dataset.sgmaId); if (!e) return;
    const a = valoresLinha(tr);
    mostrar(tr.querySelector('[data-k="motivo"]'), !a.na_ronda);
    const mudou = a.nome !== e.nome || (a.area_id || null) !== (e.area_id || null) || a.na_ronda !== e.na_ronda ||
      (!a.na_ronda && a.motivo_fora_ronda !== (e.motivo_fora_ronda || '')) || a.localizacao_a_confirmar !== e.localizacao_a_confirmar;
    const salvar = tr.querySelector('[data-sgma-salvar]');
    mostrar(salvar, mudou); salvar.disabled = false;
    mostrar(tr.querySelector('[data-sgma-editar]'), !mudou && tr.querySelector('.sgma-edicao').hidden);
    tr.classList.toggle('sgma-alterada', mudou);
  }
  function aplicarFiltroAreas() {
    if (!adm.areas) return;
    let n = 0;
    document.querySelectorAll('#sgmAdmin tr[data-sgma-id]').forEach(tr => {
      const e = predioPorId(tr.dataset.sgmaId); const ver = !!e && predioVisivel(e); mostrar(tr, ver); if (ver) n++;
    });
    const t = document.getElementById('sgmaTotal'); if (t) t.textContent = `${n} de ${adm.areas.edificacoes.length}`;
    document.querySelectorAll('#sgmAdmin [data-sgma-cat]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sgmaCat === adm.cat)));
    const sel = document.querySelector('#sgmAdmin [data-sgma-filtrosel]'); if (sel) sel.value = adm.area;
    const busca = document.querySelector('#sgmAdmin [data-sgma-busca]'); if (busca && busca.value !== adm.busca) busca.value = adm.busca;
  }
  const marcarMsg = (t, erro = false) => { adm.msg = t; adm.erro = erro; const p = document.getElementById('sgmaMsg'); if (p) { p.textContent = t; p.dataset.erro = String(erro); } };
  const naAdmin = () => typeof tab !== 'undefined' && (tab === 19 || tab === 31) && ehGestor();

  try {
    const adminOriginal = v42AdminView;
    v42AdminView = (...args) => {
      if (!ehGestor()) return adminOriginal(...args);
      menuAdmin();
      carregarSecao(adm.secao);
      return adm.secao === 'areas' ? viewAreas() : viewAcessos();
    };
  } catch {}

  // Cliques da Administração: tratados aqui (antes do bloqueio dos comandos legados).
  const armar = (b, texto, acao) => {
    if (b.dataset.armado !== '1') {
      b.dataset.rotulo = b.textContent; b.dataset.armado = '1'; b.textContent = texto;
      setTimeout(() => { if (b.isConnected && b.dataset.armado === '1') { b.dataset.armado = ''; b.textContent = b.dataset.rotulo; } }, 5000);
      return;
    }
    b.dataset.armado = ''; acao();
  };
  document.addEventListener('click', ev => {
    const alvo = ev.target.closest?.('[data-sgma-secao],#sgmAdmin button');
    if (!alvo) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (!ehGestor()) return;
    const d = alvo.dataset;
    if (d.sgmaSecao) {
      adm.secao = d.sgmaSecao; adm.msg = ''; adm.erro = false; adm.senha = null;
      if (!adm[adm.secao]) adm.pedido[adm.secao] = false;   // sem dados (ex.: falha anterior): tenta de novo
      tab = adm.secao === 'areas' ? 31 : 19; render(); window.scrollTo(0, 0); return;
    }
    if ('sgmaEditarUsuario' in d){
      const pessoa=adm.acessos?.usuarios?.find(u=>u.user_id===d.sgmaEditarUsuario);
      if(!pessoa||pessoa.is_self||pessoa.role==='gestor'){
        marcarMsg('Perfil Gestor não pode ser alterado nesta tela.',true);return;
      }
      adm.editarUsuario=pessoa.user_id;adm.msg='';render();
      document.getElementById('sgmaEditarUsuario')?.scrollIntoView({block:'nearest'});return;
    }
    if ('sgmaCancelarUsuario' in d){adm.editarUsuario=null;adm.msg='';render();return;}
    if ('sgmaSalvarUsuario' in d){
      const painel=document.getElementById('sgmaEditarUsuario');
      const perfil=painel?.querySelector('[data-sgma-edit-perfil]')?.value||'';
      const pessoa=adm.acessos?.usuarios?.find(u=>u.user_id===adm.editarUsuario);
      if(!pessoa||pessoa.is_self||pessoa.role==='gestor'||perfil==='gestor'){
        marcarMsg('Perfil Gestor não pode ser alterado aqui.',true);return;
      }
      const escopos=perfil==='tecnico'?[]:
        [...(painel?.querySelectorAll('[data-sgma-escopo]:checked')||[])].map(x=>({
          team:x.dataset.team,office:x.dataset.office,
        }));
      if(perfil!=='tecnico'&&!escopos.length){
        marcarMsg('Selecione pelo menos uma equipe e uma oficina.',true);return;
      }
      armar(alvo,'Confirmar alterações',()=>{
        marcarMsg('Atualizando perfil e equipes/oficinas no PostgreSQL…');
        pedirAdmin('editar_perfil',{user_id:pessoa.user_id,perfil,escopos});
      });
      return;
    }
    if ('sgmaAjuda' in d) { adm.ajuda = !adm.ajuda; alvo.setAttribute('aria-expanded', String(adm.ajuda)); mostrar(document.querySelector('#sgmAdmin .sgma-ajuda-texto'), adm.ajuda); return; }
    if ('sgmaCat' in d) { adm.cat = adm.cat === d.sgmaCat ? '' : d.sgmaCat; aplicarFiltroAreas(); return; }
    if ('sgmaLimpar' in d) { adm.cat = ''; adm.area = ''; adm.busca = ''; aplicarFiltroAreas(); return; }
    if ('sgmaEditar' in d) {
      const tr = alvo.closest('tr'); const ed = tr?.querySelector('.sgma-edicao'); if (!ed) return;
      mostrar(ed, true); mostrar(tr.querySelector('.sgma-nome'), false); mostrar(alvo, false);
      ed.querySelector('[data-k="nome"]')?.focus(); return;
    }
    if (adm.ocupado && !('sgmaCopiar' in d)) { marcarMsg('Aguarde: gravando a alteração anterior…'); return; }
    if ('sgmaCopiar' in d) { try { navigator.clipboard.writeText(adm.senha?.senha || '').then(() => { alvo.textContent = 'Copiada'; }, () => { alvo.textContent = 'Copie à mão'; }); } catch { alvo.textContent = 'Copie à mão'; } return; }
    if ('sgmaNovo' in d) {
      adm.novoAberto = !adm.novoAberto; mostrar(document.querySelector('#sgmAdmin .sgma-novo-form'), adm.novoAberto);
      if (adm.novoAberto) { const sa = document.getElementById('sgmaNovoArea'); if (sa && /^\d{2}$/.test(adm.area)) sa.value = adm.area; document.getElementById('sgmaNovoNome')?.focus(); }
      return;
    }
    if ('sgmaCancelar' in d) { adm.novoAberto = false; mostrar(document.querySelector('#sgmAdmin .sgma-novo-form'), false); return; }
    if ('sgmaCadastrar' in d) {
      const nome = (document.getElementById('sgmaNovoNome')?.value || '').trim().replace(/\s+/g, ' ');
      const area = document.getElementById('sgmaNovoArea')?.value || '';
      if (nome.length < 2) { marcarMsg('Informe o nome do prédio novo.', true); return; }
      if (!area) { marcarMsg('Escolha a área do prédio novo.', true); return; }
      marcarMsg(`Cadastrando ${nome}…`);
      pedirAdmin('salvar_predio', { predio: { nome, area_id: area, na_ronda: true, localizacao_a_confirmar: !!document.getElementById('sgmaNovoConf')?.checked } });
      return;
    }
    if ('sgmaSalvar' in d) {
      const tr = alvo.closest('tr'); const e = predioPorId(tr?.dataset.sgmaId); if (!e) return;
      const v = valoresLinha(tr);
      if (v.nome.length < 2) { marcarMsg(`${e.nome}: informe o nome do prédio.`, true); return; }
      if (!v.na_ronda && v.motivo_fora_ronda.length < 3) { marcarMsg(`${e.nome}: informe o motivo de deixar o prédio fora da ronda.`, true); tr.querySelector('[data-k="motivo"]').focus(); return; }
      if (!v.area_id && !e.catalog_building_id) { marcarMsg(`${e.nome}: prédio novo precisa de uma área.`, true); return; }
      alvo.disabled = true; marcarMsg(`Gravando ${v.nome}…`);
      pedirAdmin('salvar_predio', { predio: { id: e.id, revisao: e.revisao, ...v } });
      return;
    }
    const cartao = alvo.closest('[data-sgma-pedido]');
    if (d.sgmaAprovar && cartao) {
      const tec = ['tecnico', 'acompanhamento'].includes(cartao.querySelector('[data-sgma-perfil]')?.value);
      const escopos = tec ? [] : [...cartao.querySelectorAll('[data-sgma-escopo]:checked')].map(c => ({ team: c.dataset.team, office: c.dataset.office }));
      marcarMsg('Gravando a aprovação…');
      pedirAdmin('decidir', { request_id: d.sgmaAprovar, decisao: 'aprovar', perfil: cartao.querySelector('[data-sgma-perfil]')?.value || '', escopos, obs: cartao.querySelector('[data-sgma-obs]')?.value || '' });
      return;
    }
    if (d.sgmaRecusar && cartao) {
      const obs = (cartao.querySelector('[data-sgma-obs]')?.value || '').trim();
      if (obs.length < 5) { marcarMsg('Escreva o motivo da recusa (mínimo 5 caracteres).', true); cartao.querySelector('[data-sgma-obs]')?.focus(); return; }
      marcarMsg('Gravando a recusa…');
      pedirAdmin('decidir', { request_id: d.sgmaRecusar, decisao: 'recusar', obs });
      return;
    }
    if (d.sgmaAtivo) {
      const ativar = d.ativar === '1';
      armar(alvo, ativar ? 'Confirmar: reativar' : 'Confirmar: desativar', () => { marcarMsg(ativar ? 'Reativando…' : 'Desativando…'); pedirAdmin('ativo', { user_id: d.sgmaAtivo, ativo: ativar }); });
      return;
    }
    if (d.sgmaSenha) {
      armar(alvo, 'Confirmar: nova senha', () => { marcarMsg('Redefinindo a senha…'); pedirAdmin('senha', { user_id: d.sgmaSenha }); });
    }
  }, true);
  document.addEventListener('toggle', ev => { if (ev.target.matches?.('.sgma-tecnicos')) adm.tecAberto = ev.target.open; }, true);
  document.addEventListener('input', ev => {
    if (!ev.target.closest?.('#sgmAdmin')) return;
    if (ev.target.matches('[data-sgma-busca]')) { adm.busca = ev.target.value; aplicarFiltroAreas(); return; }
    const tr = ev.target.closest('tr[data-sgma-id]'); if (tr) conferirLinha(tr);
  }, true);
  document.addEventListener('change', ev => {
    if (!ev.target.closest?.('#sgmAdmin')) return;
    if (ev.target.matches('[data-sgma-filtrosel]')) { adm.area = ev.target.value; aplicarFiltroAreas(); return; }
    if(ev.target.matches('[data-sgma-edit-perfil]')){
      const painel=ev.target.closest('#sgmaEditarUsuario'),tec=ev.target.value==='tecnico';
      const grade=painel?.querySelector('[data-sgma-edit-grade]'),nota=painel?.querySelector('[data-sgma-edit-tec]');
      if(grade){grade.hidden=tec;grade.style.display=tec?'none':'';}
      if(nota){nota.hidden=!tec;nota.style.display=tec?'':'none';}
      return;
    }
    if (ev.target.matches('[data-sgma-perfil]')) {
      const c = ev.target.closest('[data-sgma-pedido]'), tec = ['tecnico', 'acompanhamento'].includes(ev.target.value);
      const esc = c?.querySelector('[data-sgma-escopos]'), nota = c?.querySelector('[data-sgma-nota-tec]');
      if (esc) { esc.hidden = tec; esc.style.display = tec ? 'none' : ''; }
      if (nota) { nota.hidden = !tec; nota.style.display = tec ? '' : 'none'; }
      return;
    }
    if (ev.target.matches('[data-sgma-tec]')) {
      if (adm.ocupado) { marcarMsg('Aguarde: gravando a alteração anterior…'); return; }
      marcarMsg('Gravando o técnico da área…');
      pedirAdmin('vincular', { area_id: ev.target.dataset.sgmaTec, user_id: ev.target.value || null }); return;
    }
    const tr = ev.target.closest('tr[data-sgma-id]'); if (tr) conferirLinha(tr);
  }, true);

  function receberAdmin(m) {
    if (m.secao !== 'acessos' && m.secao !== 'areas') return;
    adm.ocupado = false;
    if (m.dados) adm[m.secao] = m.dados;
    if (m.erro) { adm.pedido[m.secao] = m.dados ? true : adm.pedido[m.secao]; marcarMsg(String(m.erro), true); }
    else if (m.mensagem) marcarMsg(String(m.mensagem));
    if(!m.erro && m.secao==='acessos' && /Perfil e escopos de/.test(m.mensagem||'')) adm.editarUsuario=null;
    if (m.senha && m.secao === 'acessos') adm.senha = m.senha;
    if (m.novo) adm.novoAberto = false;
    if (!naAdmin() || adm.secao !== m.secao) return;
    if (m.erro && !m.dados) {
      // Falha: nada mudou no banco; reabilita as linhas alteradas e mantém o que foi digitado.
      document.querySelectorAll('#sgmAdmin tr.sgma-alterada').forEach(conferirLinha);
      if (!adm[m.secao]) render();
      return;
    }
    // Áreas: depois de salvar uma linha, redesenha só ela (as outras edições não se perdem).
    if (m.secao === 'areas' && m.alvo && !m.novo && document.querySelector(`#sgmAdmin tr[data-sgma-id="${CSS.escape(String(m.alvo))}"]`)) {
      const e = predioPorId(m.alvo), tr = document.querySelector(`#sgmAdmin tr[data-sgma-id="${CSS.escape(String(m.alvo))}"]`);
      if (e) { const t = document.createElement('tbody'); t.innerHTML = linhaPredio(e); tr.replaceWith(t.firstElementChild); }
      const k = document.getElementById('sgmaKpis'); if (k) k.innerHTML = kpisAreas();
      const sel = document.querySelector('#sgmAdmin [data-sgma-filtrosel]'); if (sel) sel.innerHTML = opcoesFiltroArea();
      aplicarFiltroAreas();
      return;
    }
    if (m.secao === 'areas' && m.novo) { adm.area = String(m.novo.area_id || ''); adm.cat = ''; adm.busca = String(m.novo.nome || ''); }
    render();
  }

  // V55.46 — Execução → "Solicitações da ronda" e "Rondas por área" (gestor e supervisor).
  // Páginas desenhadas dentro da interface; os dados e as gravações passam pela página principal.
  const rnd = { pagina: '', dados: null, pedido: false, msg: '', erro: false, sit: 'nova', tema: 'qualquer', dias: 30,
    aberto: null, ocupado: false };
  const podeRondas = () => ['Gestor', 'Supervisor'].includes(papelRotulo);
  const ROTULO_TEMA = { qualquer: 'Qualquer tema', completa: 'Completa', eletrica: 'Elétrica', hidraulica: 'Hidráulica',
    cobertura: 'Cobertura, fachada e calhas', civil: 'Civil (pedreiro e pintor)', serralheria: 'Serralheria e segurança', refrigeracao: 'Refrigeração' };
  const dtBr = iso => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'; };
  const pedirRonda = (acao, extra = {}) => { rnd.ocupado = acao !== 'carregar'; enviar({ type: 'SGM_OP_RONDA', acao, tema: rnd.tema, dias: rnd.dias, ...extra }); };
  const msgRonda = () => `<p id="sgmrMsg" class="sgma-msg" role="status" data-erro="${rnd.erro}">${h(rnd.msg)}</p>`;
  const marcarRonda = (t, erro = false) => { rnd.msg = t; rnd.erro = erro; const p = document.getElementById('sgmrMsg'); if (p) { p.textContent = t; p.dataset.erro = String(erro); } };
  const cabecalhoRonda = (titulo, ajuda, extra = '') => `<div class="sgma-head"><div><span class="sectionlabel">EXECUÇÃO · RONDAS</span>` +
    `<h2>${titulo} <button type="button" class="sgma-ajuda" data-sgmr-ajuda aria-expanded="${!!rnd.ajuda}" aria-label="O que é esta página">?</button></h2></div>${extra}</div>` +
    `<p class="sgma-ajuda-texto" ${rnd.ajuda ? '' : 'hidden style="display:none"'}>${ajuda}</p>` + msgRonda();

  function viewSolicitacoes() {
    const d = rnd.dados;
    let html = cabecalhoRonda('Solicitações da ronda', 'O que os técnicos de manutenção marcaram como Abrir OS ou Risco nas rondas. ' +
      '<b>Criar OS</b> gera a OS no SGM (como o Nova OS), já com prédio, local, descrição e oficina. <b>Descartar</b> pede o motivo (duplicada, já atendida, não procede). ' +
      'Risco aparece primeiro, depois Emergencial, das mais antigas para as mais novas.');
    if (!d) return `<div id="sgmRonda">${html}${panel('Solicitações', '<p class="sub">Carregando do banco…</p>')}</div>`;
    const l = d.solicitacoes || [];
    const n = f => l.filter(f).length;
    const k = (rotulo, valor, sit, cor = '') => `<button type="button" class="sgma-kpi ${cor}" data-sgmr-sit="${sit}" aria-pressed="${rnd.sit === sit}"><span>${rotulo}</span><b>${valor}</b></button>`;
    html += `<div class="sgma-kpis">${k('NOVAS', n(s => s.situacao === 'nova'), 'nova', n(s => s.situacao === 'nova') ? 'sgma-kpi--alerta' : '')}` +
      `${k('RISCO (NOVAS)', n(s => s.situacao === 'nova' && s.tipo === 'risco'), 'risco', 'sgma-kpi--perigo')}` +
      `${k('OS CRIADAS · 60 DIAS', n(s => s.situacao === 'os_aberta'), 'os_aberta')}${k('DESCARTADAS · 60 DIAS', n(s => s.situacao === 'descartada'), 'descartada')}</div>`;
    const vis = l.filter(s => rnd.sit === 'risco' ? s.situacao === 'nova' && s.tipo === 'risco' : s.situacao === rnd.sit);
    const pri = s => s.tipo === 'risco' ? '<span class="sgmr-pri sgmr-risco">Risco</span>'
      : `<span class="sgmr-pri ${s.prioridade === 'Emergencial' ? 'sgmr-emerg' : ''}">${h(s.prioridade)}</span>`;
    const linhas = vis.map(s => {
      const acoes = s.situacao === 'nova'
        ? `<button type="button" class="action" data-sgmr-criar="${h(s.id)}">Criar OS</button><button type="button" class="sgma-link sgma-perigo" data-sgmr-descartar="${h(s.id)}">Descartar</button>`
        : s.situacao === 'os_aberta' ? `<b>OS ${h(s.os_id)}</b><small>${h(s.decidido_por || '')} · ${h(dtBr(s.decidido_em))}</small>`
          : `<span>Descartada</span><small>${h(s.motivo || '')}</small>`;
      let form = '';
      if (rnd.aberto && rnd.aberto.id === s.id) {
        form = rnd.aberto.tipo === 'criar'
          ? `<tr class="sgmr-form"><td colspan="5"><label class="sgma-campo">Oficina <select data-sgmr-oficina>${(d.oficinas || []).map(o => `<option ${o === s.oficina ? 'selected' : ''}>${h(o)}</option>`).join('')}</select></label>` +
            `<label class="sgma-campo">Emergência <select data-sgmr-emerg><option value="">Não é emergência</option>${(d.motivos || []).map(o => `<option ${o === s.emergencia_sugerida ? 'selected' : ''}>${h(o)}</option>`).join('')}</select></label>` +
            `<button type="button" class="action" data-sgmr-confirmar="${h(s.id)}">Confirmar e criar a OS</button><button type="button" class="secondary" data-sgmr-fechar>Cancelar</button></td></tr>`
          : `<tr class="sgmr-form"><td colspan="5"><label class="sgma-campo sgmr-motivo">Motivo do descarte <input type="text" maxlength="500" data-sgmr-motivo placeholder="Ex.: duplicada, já atendida, não procede (mínimo 10 caracteres)"></label>` +
            `<button type="button" class="secondary sgma-perigo" data-sgmr-confirmar-desc="${h(s.id)}">Confirmar descarte</button><button type="button" class="secondary" data-sgmr-fechar>Cancelar</button></td></tr>`;
      }
      return `<tr><td>${pri(s)}${s.estrategica ? '<small class="sgmr-h1">H1 · Edificação estratégica</small>' : ''}<small>${h(dtBr(s.criada_em))}</small></td>` +
        `<td><b>${h(s.edificacao)}</b><small>Área ${h(s.area_id || '—')} · ${h(s.pavimento)} · ${h(s.local)}</small></td>` +
        `<td><b>${h(s.item)}</b><small>${h(s.descricao)}</small></td><td>${h(s.oficina)}<small>${h(s.tecnico)}</small></td>` +
        `<td class="sgma-acoes">${acoes}</td></tr>${form}`;
    }).join('');
    html += `<div class="sgma-tabelacartao"><table class="sgma-tabela sgmr-tabela"><thead><tr><th>Prioridade</th><th>Prédio · local</th><th>Item · descrição</th><th>Oficina · técnico</th><th></th></tr></thead>` +
      `<tbody>${linhas || '<tr><td colspan="5" class="sub">Nenhuma solicitação nesta situação.</td></tr>'}</tbody></table></div>`;
    return `<div id="sgmRonda">${html}</div>`;
  }

  function viewPainelRondas() {
    const d = rnd.dados;
    const filtros = `<div class="sgma-filtros"><label class="sgma-campo">Tema <select data-sgmr-tema>${Object.entries(ROTULO_TEMA).map(([v, t]) => `<option value="${v}" ${rnd.tema === v ? 'selected' : ''}>${h(t)}</option>`).join('')}</select></label>` +
      `<label class="sgma-campo">Em dia se teve ronda nos últimos <select data-sgmr-dias>${[7, 15, 30, 60, 90].map(n => `<option value="${n}" ${rnd.dias === n ? 'selected' : ''}>${n} dias</option>`).join('')}</select></label></div>`;
    let html = cabecalhoRonda('Rondas por área', 'Situação de cada área de manutenção: técnico responsável, prédios com ronda em dia, atrasada ou nunca visitada no tema escolhido, ' +
      'rondas e pequenos reparos no período e solicitações aguardando decisão. A ronda Completa vale para todos os temas.') + filtros;
    if (!d) return `<div id="sgmRonda">${html}${panel('Rondas', '<p class="sub">Carregando do banco…</p>')}</div>`;
    const areas = d.painel?.areas || [];
    const soma = k => areas.reduce((n, a) => n + (a[k] || 0), 0);
    html += `<div class="sgma-kpis"><button type="button" class="sgma-kpi" disabled><span>PRÉDIOS NA RONDA</span><b>${soma('predios')}</b></button>` +
      `<button type="button" class="sgma-kpi" disabled><span>EM DIA</span><b>${soma('em_dia')}</b></button>` +
      `<button type="button" class="sgma-kpi sgma-kpi--alerta" disabled><span>ATRASADOS</span><b>${soma('atrasados')}</b></button>` +
      `<button type="button" class="sgma-kpi sgma-kpi--perigo" disabled><span>NUNCA VISITADOS</span><b>${soma('nunca')}</b></button>` +
      `<button type="button" class="sgma-kpi" disabled><span>RONDAS NO PERÍODO</span><b>${soma('rondas_periodo')}</b></button></div>`;
    const linhas = areas.map(a => `<tr><td><b>Área ${h(a.id)}</b><small>${h(String(a.campus || '').replace(/^Câmpus\s+/, ''))} · ${h(a.quadras)}</small></td>` +
      `<td>${a.tecnico ? h(a.tecnico) : '<span class="sgmr-pri sgmr-emerg">Sem responsável</span>'}</td>` +
      `<td>${a.em_dia}</td><td>${a.atrasados}</td><td>${a.nunca}</td><td>${a.rondas_periodo}</td><td>${a.reparados}</td><td>${a.solicitacoes_novas}</td>` +
      `<td><details><summary class="sgma-link">Prédios</summary><ul class="sgmr-predios">${(a.predios_lista || []).map(p => `<li><span>${h(p.nome)}</span><small>${p.ultima ? `${h(dtBr(p.ultima))} · ${h(p.quem || '')}` : 'nunca visitado'}</small></li>`).join('')}</ul></details></td></tr>`).join('');
    html += `<div class="sgma-tabelacartao"><table class="sgma-tabela"><thead><tr><th>Área</th><th>Técnico</th><th>Em dia</th><th>Atrasados</th><th>Nunca</th><th>Rondas</th><th>Reparos</th><th>Solicitações</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>`;
    const rondas = d.painel?.rondas || [];
    html += `<div class="sgma-bloco" style="margin-top:12px"><h3>Últimas rondas finalizadas (${rnd.dias} dias)</h3><div class="sgma-tabelacartao"><table class="sgma-tabela"><thead><tr><th>Quando</th><th>Prédio · pavimento</th><th>Tema</th><th>Técnico</th><th>Resultado</th></tr></thead><tbody>` +
      (rondas.length ? rondas.map(r => { const s = r.resumo || {};
        return `<tr><td>${h(dtBr(r.finalizada_em))}</td><td><b>${h(r.edificacao)}</b><small>Área ${h(r.area_id)} · ${h(r.pavimento)}</small></td><td>${h(ROTULO_TEMA[r.tema] || r.tema)}</td><td>${h(r.tecnico)}</td>` +
          `<td>${s.ok ?? 0} OK · ${s.reparado ?? 0} reparados · ${(s.abrir_os ?? 0) + (s.risco ?? 0)} solicitações${s.risco ? ` · <b class="sgmr-risco-txt">${s.risco} risco</b>` : ''}</td></tr>`; }).join('')
        : '<tr><td colspan="5" class="sub">Nenhuma ronda finalizada no período.</td></tr>') + '</tbody></table></div></div>';
    return `<div id="sgmRonda">${html}</div>`;
  }

  function menuRondas() {
    const menu = document.querySelector('.nav-secondary');
    if (!menu || !/Execução|Finalização/.test(menu.getAttribute('aria-label') || '') || menu.querySelector('[data-sgmr-pagina]')) return;
    const novas = (rnd.dados?.solicitacoes || []).filter(s => s.situacao === 'nova').length;
    for (const [id, rotulo] of [['solicitacoes', `Solicitações da ronda${novas ? ` (${novas})` : ''}`], ['painel', 'Rondas por área']]) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.sgmrPagina = id; b.textContent = rotulo;
      if (rnd.pagina === id) { b.className = 'active'; b.setAttribute('aria-current', 'page'); }
      menu.append(b);
    }
    if (rnd.pagina) menu.querySelectorAll('[data-tab]').forEach(b => { b.classList.remove('active'); b.removeAttribute('aria-current'); });
    const prim = document.querySelector('.nav-primary button.active small');
    if (prim && !prim.dataset.sgmr) { const n = parseInt(prim.textContent, 10); if (n) { prim.textContent = `${n + 2} páginas`; prim.dataset.sgmr = '1'; } }
  }
  function posRender() {
    if (!podeRondas()) return;
    menuRondas();
    if (!rnd.pagina) return;
    const content = document.getElementById('content');
    if (!content) return;
    if (!rnd.pedido) { rnd.pedido = true; pedirRonda('carregar'); }
    content.innerHTML = rnd.pagina === 'painel' ? viewPainelRondas() : viewSolicitacoes();
  }
  try {
    const renderOriginal = render;
    render = function (...args) { const r = renderOriginal.apply(this, args); try { posRender(); } catch (e) { console.error(e); } return r; };
  } catch {}
  // Carrega as solicitações cedo, para o menu já mostrar o número de novas.
  if (podeRondas()) setTimeout(() => { if (!rnd.pedido) { rnd.pedido = true; pedirRonda('carregar'); } }, 1500);

  document.addEventListener('click', ev => {
    if (ev.target.closest?.('.nav-primary [data-tab],.nav-secondary [data-tab]')) { rnd.pagina = ''; rnd.aberto = null; return; }
    const alvo = ev.target.closest?.('[data-sgmr-pagina],#sgmRonda button');
    if (!alvo) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (!podeRondas()) return;
    const d = alvo.dataset;
    if (d.sgmrPagina) {
      rnd.pagina = d.sgmrPagina; rnd.msg = ''; rnd.erro = false; rnd.aberto = null;
      rnd.pedido = !!rnd.dados && rnd.pedido; if (rnd.dados) pedirRonda('carregar');   // sempre atualiza ao entrar
      render(); window.scrollTo(0, 0); return;
    }
    if ('sgmrAjuda' in d) { rnd.ajuda = !rnd.ajuda; render(); return; }
    if (d.sgmrSit) { rnd.sit = d.sgmrSit; rnd.aberto = null; render(); return; }
    if ('sgmrFechar' in d) { rnd.aberto = null; render(); return; }
    if (rnd.ocupado) { marcarRonda('Aguarde: gravando a decisão anterior…'); return; }
    if (d.sgmrCriar) { rnd.aberto = { id: Number(d.sgmrCriar), tipo: 'criar' }; render(); return; }
    if (d.sgmrDescartar) { rnd.aberto = { id: Number(d.sgmrDescartar), tipo: 'descartar' }; render(); document.querySelector('[data-sgmr-motivo]')?.focus(); return; }
    if (d.sgmrConfirmar) {
      const tr = alvo.closest('tr');
      marcarRonda('Criando a OS no banco…');
      pedirRonda('decidir', { id: Number(d.sgmrConfirmar), decisao: 'criar_os',
        oficina: tr.querySelector('[data-sgmr-oficina]')?.value || '', emergencia: tr.querySelector('[data-sgmr-emerg]')?.value || '' });
      alvo.disabled = true; return;
    }
    if (d.sgmrConfirmarDesc) {
      const motivo = (alvo.closest('tr').querySelector('[data-sgmr-motivo]')?.value || '').trim();
      if (motivo.length < 10) { marcarRonda('Escreva o motivo do descarte (mínimo 10 caracteres).', true); return; }
      marcarRonda('Gravando o descarte…');
      pedirRonda('decidir', { id: Number(d.sgmrConfirmarDesc), decisao: 'descartar', motivo });
      alvo.disabled = true;
    }
  }, true);
  document.addEventListener('change', ev => {
    if (!ev.target.closest?.('#sgmRonda')) return;
    if (ev.target.matches('[data-sgmr-tema]')) { rnd.tema = ev.target.value; marcarRonda('Carregando…'); pedirRonda('carregar'); }
    if (ev.target.matches('[data-sgmr-dias]')) { rnd.dias = Number(ev.target.value) || 30; marcarRonda('Carregando…'); pedirRonda('carregar'); }
  }, true);

  // V55.50 — Execução → "Concluir OT": várias OT de uma vez (secretaria, encarregado, supervisor, gestor).
  // Lista as OT abertas de roteiros liberados até hoje; a gravação passa pela página principal e o banco confere o escopo.
  const cot = { ver: null, verOs: null, verSel: new Set(), verDevolver: true, verConfirmar: false, pagina: false, sel: new Set(), dia: '', equipe: '', oficina: '', site:'', situacao:'todas', q:'', page:0, data: '', resp: '', confirmar: false, ocupado: false, msg: '', erro: false, ajuda: false };
  const podeConcluirOT = () => ['Gestor', 'Supervisor', 'Encarregado', 'Secretaria de OS'].includes(papelRotulo);
  const dataBrCurta = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—';
  function otsParaConcluir() {
    const lista = [];
    for (const [id, it] of itens) {
      const o = sdiRecords[id]; if(!o)continue;
      const concluida=it.state==='concluida',cancelada=it.state==='cancelada';
      const abertas=(o.rows||[]).filter(os=>estados.get(os)?.os_state!=='concluida').length;
      // V55.96: qualquer OT aberta pode ser concluída (antes do dia, sem roteiro aprovado, fora do escopo).
      const apta=!concluida&&!cancelada&&abertas>0;
      const situacao=concluida?'encerrada':cancelada?'cancelada':!it.routeId||!o.date?'criada':o.date>hoje()?'planejada':(semAprov||it.review==='aprovado')?'programada':'planejada';
      lista.push({id,dia:o.date||'',equipe:it.team||'',oficina:it.office||'',
        site:o.site||'',local:o.building||'',titulo:o.title||'',numero:curto('OT',id),
        total:(o.rows||[]).length,abertas,apta,situacao});
    }
    return lista.sort((a,b)=>(a.dia||'9999').localeCompare(b.dia||'9999')||
      a.equipe.localeCompare(b.equipe)||a.oficina.localeCompare(b.oficina)||a.local.localeCompare(b.local));
  }
  function viewConcluirOT() {
    const todas = otsParaConcluir();
    for (const id of [...cot.sel]) if (!todas.some(x => x.id === id && x.apta)) cot.sel.delete(id);
    const vis = todas.filter(x=>(!cot.dia||x.dia===cot.dia)&&(!cot.equipe||x.equipe===cot.equipe)&&(!cot.oficina||x.oficina===cot.oficina)&&(!cot.site||x.site===cot.site)&&(cot.situacao==='todas'||x.situacao===cot.situacao||cot.situacao==='aptas'&&x.apta)&&(!cot.q||canonical([x.id,x.numero,x.titulo,x.local,x.site,x.oficina,x.equipe].join(' ')).includes(canonical(cot.q))));
    const pages=Math.max(1,Math.ceil(vis.length/40));cot.page=Math.min(cot.page,pages-1);const pagina=vis.slice(cot.page*40,(cot.page+1)*40);
    const opc = (lista, atual, rot) => `<option value="">${rot}</option>` + [...new Set(lista)].sort().map(v => `<option value="${h(v)}" ${v === atual ? 'selected' : ''}>${h(v.length === 10 && v[4] === '-' ? dataBrCurta(v) : v)}</option>`).join('');
    const nSel = cot.sel.size, nOs = todas.filter(x => cot.sel.has(x.id)).reduce((n, x) => n + x.abertas, 0);
    const data = cot.data || hoje();
    let html = `<div id="sgmConcluir"><div class="sgma-head"><div><span class="sectionlabel">FINALIZAÇÃO</span><h2>Finalizar OT <button type="button" class="sgma-ajuda" data-sgmc-ajuda aria-expanded="${cot.ajuda}" aria-label="O que é esta página">?</button></h2></div></div>` +
      `<p class="sgma-ajuda-texto" ${cot.ajuda ? '' : 'hidden style="display:none"'}>Marque as OT cujo serviço já foi feito e clique em Concluir. Todas as OS ainda abertas dessas OT ficam concluídas (baixa) na data escolhida, no seu nome. A OT concluída sai do Kanban. Qualquer OT aberta pode ser concluída, mesmo antes do dia programado ou sem roteiro aprovado. A data da conclusão pode ser hoje ou até 60 dias atrás.</p>` +
      `<p id="sgmcMsg" class="sgma-msg" role="status" data-erro="${cot.erro}">${h(cot.msg)}</p>` +
      `<div class="sgma-kpis"><button type="button" class="sgma-kpi" disabled><span>TODAS AS OT</span><b>${todas.length}</b></button>` +
      `<button type="button" class="sgma-kpi" disabled><span>APTAS À CONCLUSÃO</span><b>${todas.filter(x=>x.apta).length}</b></button>` +
      `<button type="button" class="sgma-kpi ${nSel ? 'sgma-kpi--alerta' : ''}" disabled><span>SELECIONADAS</span><b>${nSel}</b></button></div>` +
      `<div class="sgma-filtros">
      <label class="sgma-campo">Situação <select data-sgmc-f="situacao">
        ${[['todas','Todas as OT'],['criada','Criadas'],['planejada','Planejadas'],
        ['programada','Programadas'],['aptas','Aptas à conclusão'],
        ['encerrada','Encerradas'],['cancelada','Canceladas']].map(([v,l])=>
          '<option value="'+v+'" '+(cot.situacao===v?'selected':'')+'>'+l+'</option>').join('')}
      </select></label>
      <label class="sgma-campo">Pesquisar OT <input data-sgmc-search type="search" value="${h(cot.q)}" placeholder="OT, prédio ou serviço"></label>
      <label class="sgma-campo">Campus <select data-sgmc-f="site">${opc(todas.map(x=>x.site),cot.site,'Todos os campi')}</select></label>
      <label class="sgma-campo">Dia <select data-sgmc-f="dia">${opc(todas.map(x => x.dia), cot.dia, 'Todos os dias')}</select></label>` +
      `<label class="sgma-campo">Equipe <select data-sgmc-f="equipe">${opc(todas.map(x => x.equipe), cot.equipe, 'Todas')}</select></label>` +
      `<label class="sgma-campo">Oficina <select data-sgmc-f="oficina">${opc(todas.map(x => x.oficina), cot.oficina, 'Todas')}</select></label>` +
      `<button type="button" class="secondary" data-sgmc-todas>${pagina.filter(x=>x.apta).length && pagina.filter(x=>x.apta).every(x=>cot.sel.has(x.id)) ? 'Desmarcar aptas nesta página' : 'Marcar aptas nesta página'} (${pagina.filter(x=>x.apta).length})</button></div>`;
    html += `<div class="sgma-tabelacartao"><table class="sgma-tabela"><thead><tr><th></th><th>OT</th><th>Dia</th><th>Equipe · oficina</th><th>Campus / local</th><th>Situação</th><th>OS abertas</th></tr></thead><tbody>` +
      (pagina.length ? pagina.map(x => `<tr><td><input type="checkbox" data-sgmc-ot="${h(x.id)}" aria-label="Concluir ${h(x.local)}" ${x.apta?'':'disabled'} ${cot.sel.has(x.id) ? 'checked' : ''}></td><td><button type="button" class="sgmc-link" data-sgmc-ver="${h(x.id)}" title="Ver as OS desta OT">${h(x.numero)}</button></td><td>${h(dataBrCurta(x.dia))}</td>` +
        `<td>${h(x.equipe)} · ${h(x.oficina)}</td><td><b>${h(x.local)}</b><small>${h(x.site||'Campus a confirmar')}</small></td><td>${h(x.situacao)}<small>${h(x.titulo)}</small></td><td>${x.abertas} de ${x.total}<small>${x.apta?'Apta à conclusão':'Somente consulta'}</small></td></tr>`).join('')
        : `<tr><td colspan="7"><small>Nenhuma OT encontrada com esses filtros.</small></td></tr>`) + `</tbody></table></div>`;
    html += `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:10px 0"><span>${vis.length} OT encontradas · Página ${cot.page+1} de ${pages}</span><div><button class="secondary" type="button" data-sgmc-page="-1" ${cot.page===0?'disabled':''}>Anterior</button> <button class="secondary" type="button" data-sgmc-page="1" ${cot.page>=pages-1?'disabled':''}>Próxima</button></div></div>`;
    html += `<div class="sgma-filtros" style="margin-top:12px"><label class="sgma-campo">Data da conclusão <input type="date" data-sgmc-data value="${h(data)}" max="${h(hoje())}"></label>` +
      `<label class="sgma-campo">Responsável / frente (opcional) <input type="text" maxlength="200" data-sgmc-resp value="${h(cot.resp)}" placeholder="Nome de quem executou"></label>` +
      (cot.confirmar && nSel
        ? `<button type="button" class="action" data-sgmc-confirmar ${cot.ocupado ? 'disabled' : ''}>Confirmar: concluir ${nSel} OT (${nOs} OS) em ${h(dataBrCurta(data))}</button><button type="button" class="secondary" data-sgmc-cancelar>Cancelar</button>`
        : `<button type="button" class="action" data-sgmc-concluir ${nSel && !cot.ocupado ? '' : 'disabled'}>Concluir selecionadas (${nSel})</button>`) + `</div>` + viewOsDaOt(todas) + `</div>`;
    return html;
  }
  // V55.97 — pop-up da OT: ver as OS, escolher quais concluir e devolver as outras ao Banco de OS.
  const estadoOsOt = id => { const e = estados.get(id)?.os_state; return e === 'concluida' ? 'Concluída' : e === 'nao_executada' ? 'Impedida' : 'Aberta'; };
  // V55.98 — clicar no número da OS abre os dados dela ali mesmo, no pop-up da OT.
  function fichaOsOt(l) {
    const r = l.row, dt = d => d ? String(d).split('-').reverse().join('/') : '';
    const campos = [['Abertura', dt(r.date)], ['Local', [r.building || r.unit || r.local, r.site].filter(Boolean).join(' · ')],
      ['Serviço', r.service], ['Categoria', r.category], ['Equipe / oficina', [r.team, r.office].filter(Boolean).join(' · ')],
      ['Prioridade', [r.priority, r.gut ? 'GUT ' + r.gut : ''].filter(Boolean).join(' · ')], ['Situação no sistema da UFG', r.status],
      ['Observações', r.obs]].filter(([, v]) => v && String(v).trim());
    return `<tr class="sgmc-ficha"><td></td><td colspan="3"><dl>${campos.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl>` +
      `<button type="button" class="secondary" data-sgmc-ver-ficha-completa="${h(l.id)}">Abrir a ficha completa</button></td></tr>`;
  }
  function viewOsDaOt(todas) {
    if (!cot.ver) return '';
    const x = todas.find(t => t.id === cot.ver), o = sdiRecords[cot.ver];
    if (!x || !o) { cot.ver = null; return ''; }
    const lista = (o.rows || []).map(id => ({ id, row: D.rows.find(r => r.id === id) || {}, estado: estadoOsOt(id) }));
    const abertas = lista.filter(l => l.estado !== 'Concluída');
    for (const id of [...cot.verSel]) if (!abertas.some(l => l.id === id)) cot.verSel.delete(id);
    const nSel = cot.verSel.size, nDev = cot.verDevolver ? abertas.length - nSel : 0;
    const pode = x.apta && !cot.ocupado;
    const data = cot.data || hoje();
    const linhas = lista.map(l => {
      const desc = String(l.row.desc || l.row.service || '').trim();
      return `<tr><td>${l.estado === 'Concluída' ? '' : `<input type="checkbox" data-sgmc-ver-os="${h(l.id)}" aria-label="Concluir a OS ${h(l.row.req || l.id)}" ${cot.verSel.has(l.id) ? 'checked' : ''} ${pode ? '' : 'disabled'}>`}</td>` +
        `<td><button type="button" class="sgmc-link" data-sgmc-ver-ficha="${h(l.id)}" aria-expanded="${cot.verOs === l.id}" title="Ver os dados da OS">${h(l.row.req || l.id)}</button></td><td>${h(desc.length > 260 && cot.verOs !== l.id ? desc.slice(0, 257) + '…' : desc || '—')}<small>${h([l.row.building || l.row.unit || '', l.row.service && l.row.service !== desc ? l.row.service : ''].filter(Boolean).join(' · '))}</small></td>` +
        `<td>${h(l.estado)}</td></tr>` + (cot.verOs === l.id ? fichaOsOt(l) : '');
    }).join('');
    return `<div class="sgmc-modal" role="dialog" aria-modal="true" aria-label="OS da ${h(x.numero)}"><div class="sgmc-modal__caixa">
      <div class="sgmc-modal__topo"><div><span class="sectionlabel">${h(x.equipe)} · ${h(x.oficina)} · ${h(dataBrCurta(x.dia))}</span><h3>${h(x.numero)} — ${h(x.local || 'Sem local')}</h3>
        <p>${lista.length} OS nesta OT · ${abertas.length} abertas</p></div><button type="button" class="secondary" data-sgmc-ver-fechar>Fechar</button></div>
      ${pode ? '' : `<p class="sgma-msg">Esta OT está ${h(x.situacao)}: só consulta.</p>`}
      <div class="sgma-tabelacartao"><table class="sgma-tabela"><thead><tr><th>${pode && abertas.length ? `<input type="checkbox" data-sgmc-ver-todas aria-label="Marcar todas as abertas" ${nSel && nSel === abertas.length ? 'checked' : ''}>` : ''}</th><th>OS</th><th>Descrição</th><th>Situação</th></tr></thead><tbody>${linhas}</tbody></table></div>
      ${pode ? `<label class="sgmc-devolver"><input type="checkbox" data-sgmc-ver-devolver ${cot.verDevolver ? 'checked' : ''}><span>As OS abertas <b>não marcadas</b> voltam para o Banco de OS (saem desta OT)</span></label>
      <div class="sgma-filtros" style="margin-top:10px"><label class="sgma-campo">Data da conclusão <input type="date" data-sgmc-data value="${h(data)}" max="${h(hoje())}"></label>
        <label class="sgma-campo">Responsável / frente (opcional) <input type="text" maxlength="200" data-sgmc-resp value="${h(cot.resp)}" placeholder="Nome de quem executou"></label>
        ${cot.verConfirmar && nSel
          ? `<button type="button" class="action" data-sgmc-ver-confirmar>Confirmar: concluir ${nSel} OS${nDev ? ` e devolver ${nDev}` : ''} em ${h(dataBrCurta(data))}</button><button type="button" class="secondary" data-sgmc-ver-cancelar>Cancelar</button>`
          : `<button type="button" class="action" data-sgmc-ver-concluir ${nSel ? '' : 'disabled'}>Concluir ${nSel} OS marcada${nSel === 1 ? '' : 's'}</button>`}</div>
      <p class="sgmc-modal__nota">${nSel ? `${nSel} OS ficam concluídas no seu nome.` : 'Marque as OS que foram feitas.'}${nDev ? ` ${nDev} OS não marcada${nDev === 1 ? '' : 's'} volta${nDev === 1 ? '' : 'm'} para o Banco de OS.` : (abertas.length - nSel > 0 ? ` As não marcadas continuam nesta OT.` : ' Com todas concluídas, a OT é concluída.')}</p>` : ''}
    </div></div>`;
  }
  function menuConcluir() {
    const menu = document.querySelector('.nav-secondary');
    if (!menu || !/Execução|Finalização/.test(menu.getAttribute('aria-label') || '') || menu.querySelector('[data-sgmc-pagina]')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.sgmcPagina = '1'; b.textContent = 'Finalizar OT';
    if (cot.pagina) { b.className = 'active'; b.setAttribute('aria-current', 'page'); menu.querySelectorAll('[data-tab],[data-sgmr-pagina]').forEach(x => { x.classList.remove('active'); x.removeAttribute('aria-current'); }); }
    const primeiraFinalizada = menu.querySelector('[data-tab="26"]');
    if (primeiraFinalizada) menu.insertBefore(b, primeiraFinalizada);
    else { const primeiro = menu.querySelector('[data-sgmr-pagina]'); if (primeiro) menu.insertBefore(b, primeiro); else menu.append(b); }
    const prim = document.querySelector('.nav-primary button.active small');
    if (prim && !prim.dataset.sgmc) { const n = parseInt(prim.textContent, 10); if (n) { prim.textContent = `${n + 1} páginas`; prim.dataset.sgmc = '1'; } }
  }
  function posRenderConcluir() {
    if (!podeConcluirOT()) return;
    menuConcluir();
    if (!cot.pagina) return;
    const content = document.getElementById('content');
    if (content) content.innerHTML = viewConcluirOT();
    const faixa=document.querySelector('.executive-strip');
    if(faixa){
      faixa.classList.add('sgm-vg-title');
      const titulo=faixa.querySelector('.executive-strip-heading h2');
      if(titulo)titulo.textContent='Finalizar OT';
      const eyebrow=faixa.querySelector('.eyebrow-dark');
      if(eyebrow)eyebrow.textContent='SEINFRA · FINALIZAÇÃO DA MANUTENÇÃO';
    }
  }
  try {
    const renderAnterior = render;
    render = function (...args) { const r = renderAnterior.apply(this, args); try { posRenderConcluir(); } catch (e) { console.error(e); } return r; };
  } catch {}
  const marcarConcluir = (t, erro = false) => { cot.msg = t; cot.erro = erro; const p = document.getElementById('sgmcMsg'); if (p) { p.textContent = t; p.dataset.erro = String(erro); } };
  document.addEventListener('click', ev => {
    if (ev.target.closest?.('.nav-primary [data-tab],.nav-secondary [data-tab],[data-sgmr-pagina]')) { cot.pagina = false; cot.confirmar = false; cot.ver = null; return; }
    const alvo = ev.target.closest?.('[data-sgmc-pagina],#sgmConcluir button,#sgmConcluir input[type=checkbox],[data-sgmc-ver],.sgmc-modal button,.sgmc-modal input[type=checkbox]');
    if (ev.target.classList?.contains('sgmc-modal')) { cot.ver = null; cot.verConfirmar = false; render(); return; }
    if (!alvo) return;
    if (!podeConcluirOT()) return;
    const d = alvo.dataset;
    if ('sgmcVerOs' in d || 'sgmcVerTodas' in d || 'sgmcVerDevolver' in d) {
      ev.stopImmediatePropagation();
      if ('sgmcVerDevolver' in d) cot.verDevolver = alvo.checked;
      else if ('sgmcVerTodas' in d) {
        const ids = [...document.querySelectorAll('#sgmConcluir [data-sgmc-ver-os]:not(:disabled)')].map(e => e.dataset.sgmcVerOs);
        cot.verSel = alvo.checked ? new Set(ids) : new Set();
      } else if (alvo.checked) cot.verSel.add(d.sgmcVerOs); else cot.verSel.delete(d.sgmcVerOs);
      cot.verConfirmar = false; render(); return;
    }
    if (alvo.matches('input[type=checkbox]')) {
      ev.stopImmediatePropagation();
      if (!otsParaConcluir().some(x=>x.id===d.sgmcOt&&x.apta))return;
      if (alvo.checked) cot.sel.add(d.sgmcOt); else cot.sel.delete(d.sgmcOt);
      cot.confirmar = false; render(); return;
    }
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (d.sgmcPagina) { tab = 15; cot.pagina = true; rnd.pagina = ''; rnd.aberto = null; cot.msg = ''; cot.erro = false; cot.confirmar = false; render(); window.scrollTo(0, 0); return; }
    if ('sgmcAjuda' in d) { cot.ajuda = !cot.ajuda; render(); return; }
    if (d.sgmcVerFicha) { cot.verOs = cot.verOs === d.sgmcVerFicha ? null : d.sgmcVerFicha; render(); return; }
    if (d.sgmcVerFichaCompleta) {
      const row = D.rows.find(x => x.id === d.sgmcVerFichaCompleta);
      cot.ver = null; cot.verOs = null; render();
      if (row) showDetail(row);
      return;
    }
    if (d.sgmcVer) { cot.verOs = null; cot.ver = d.sgmcVer; cot.verSel = new Set(); cot.verDevolver = true; cot.verConfirmar = false; render(); return; }
    if ('sgmcVerFechar' in d || 'sgmcVerCancelar' in d) { if ('sgmcVerFechar' in d) cot.ver = null; cot.verConfirmar = false; render(); return; }
    if ('sgmcVerConcluir' in d) { if (cot.verSel.size) { cot.verConfirmar = true; render(); } return; }
    if ('sgmcVerConfirmar' in d) {
      const x = otsParaConcluir().find(t => t.id === cot.ver);
      if (cot.ocupado || !x || !x.apta || !cot.verSel.size) return;
      const data = cot.data || hoje();
      if (data > hoje()) { marcarConcluir('A data da conclusão não pode ser futura.', true); return; }
      cot.ocupado = true; alvo.disabled = true; marcarConcluir('Concluindo as OS escolhidas no banco…');
      enviar({ type: 'SGM_OP_CONCLUIR_OS_OT', ot: cot.ver, os: [...cot.verSel], dia: data, responsavel: cot.resp.trim(), devolver: cot.verDevolver });
      return;
    }
    if ('sgmcTodas' in d) {
      const vis = [...document.querySelectorAll('#sgmConcluir input[data-sgmc-ot]:not(:disabled)')].map(el=>({id:el.dataset.sgmcOt}));
      const todasMarcadas = vis.length && vis.every(x => cot.sel.has(x.id));
      for (const x of vis) { if (todasMarcadas) cot.sel.delete(x.id); else cot.sel.add(x.id); }
      cot.confirmar = false; render(); return;
    }
    if ('sgmcPage' in d) { cot.page=Math.max(0,cot.page+Number(d.sgmcPage));render();return; }
    if ('sgmcCancelar' in d) { cot.confirmar = false; render(); return; }
    if ('sgmcConcluir' in d) {
      if(cot.sel.size && [...cot.sel].every(id=>otsParaConcluir().some(ot=>ot.id===id&&ot.apta))){
        cot.confirmar=true;render();
      }
      return;
    }
    if ('sgmcConfirmar' in d) {
      if (cot.ocupado || !cot.sel.size || ![...cot.sel].every(id=>otsParaConcluir().some(ot=>ot.id===id&&ot.apta))) return;
      const data = cot.data || hoje();
      if (data > hoje()) { marcarConcluir('A data da conclusão não pode ser futura.', true); return; }
      cot.ocupado = true; alvo.disabled = true; marcarConcluir('Concluindo as OT no banco…');
      enviar({ type: 'SGM_OP_CONCLUIR_OTS', ids: [...cot.sel], dia: data, responsavel: cot.resp.trim() });
    }
  }, true);
  document.addEventListener('change', ev => {
    if (!ev.target.closest?.('#sgmConcluir')) return;
    const t = ev.target;
    if (t.matches('[data-sgmc-f]')) { cot[t.dataset.sgmcF] = t.value;cot.page=0;cot.confirmar = false; render(); }
    else if (t.matches('[data-sgmc-data]')) { cot.data = t.value; cot.confirmar = false; render(); }
    else if (t.matches('[data-sgmc-resp]')) { cot.resp = t.value; }
  }, true);
  document.addEventListener('input', ev => {
    const inp=ev.target.closest?.('#sgmConcluir [data-sgmc-search]');
    if(!inp)return;
    const s=inp.selectionStart,e=inp.selectionEnd;
    cot.q=inp.value;cot.page=0;render();
    const novo=document.querySelector('#sgmConcluir [data-sgmc-search]');
    novo?.focus({preventScroll:true});
    try{novo?.setSelectionRange(s,e)}catch{}
  },true);
  function receberConcluir(m) {
    cot.ocupado = false; cot.confirmar = false; cot.verConfirmar = false;
    if (m.ok) { cot.sel.clear(); cot.ver = null; cot.verSel = new Set(); }
    cot.msg = String(m.mensagem || ''); cot.erro = !m.ok;
    if (cot.pagina) render();
  }

  function receberRonda(m) {
    rnd.ocupado = false;
    if (m.dados) rnd.dados = m.dados;
    if (m.erro) marcarRonda(String(m.erro), true);
    else { if (m.os || /descartada/.test(String(m.mensagem || ''))) rnd.aberto = null; rnd.msg = String(m.mensagem || ''); rnd.erro = false; }
    if (rnd.pagina) render();
    else { const menu = document.querySelector('.nav-secondary [data-sgmr-pagina="solicitacoes"]');
      const novas = (rnd.dados?.solicitacoes || []).filter(s => s.situacao === 'nova').length;
      if (menu) menu.textContent = `Solicitações da ronda${novas ? ` (${novas})` : ''}`; }
  }
  const podeCriarRoteiro = () => ['Gestor','Supervisor'].includes(papelRotulo);
  const podeMover = () => ['Gestor','Supervisor','Encarregado'].includes(papelRotulo);

  // V55.32 — campanha sem etapa de aprovação: todo roteiro programado já vale para a equipe.
  let semAprov = false;
  // V55.32 — menu por perfil: gestor vê tudo; supervisor, o fluxo; encarregado e secretaria, o essencial.
  // V55.39 — 15 = Ordens de trabalho (registrar execução, conferir e finalizar a OT) e 13/18 = Minhas OT:
  // sem elas, o botão "Abrir OT" devolvia o perfil para a página anterior.
  const MENU = {
    Supervisor: [8, 11, 22, 24, 12, 9, 17, 15, 13, 18, 10, 20, 3, 16, 21],
    Encarregado: [17, 15, 13, 18, 22, 24, 9, 10, 20, 3, 16],
    'Secretaria de OS': [10, 15, 20, 24, 9, 3, 16],
  };
  const ABA_INICIAL = { Encarregado: 17, 'Secretaria de OS': 10 };
  try {
    const podiaVer = v42CanTab;
    v42CanTab = t => podiaVer(t) && (!MENU[papelRotulo] || MENU[papelRotulo].includes(t));
  } catch {}
  // V55.34 — OS cadastrada no SGM marcada como emergência entra como H2 (a interface
  // deduz a emergência pelo texto; aqui vale o motivo escolhido no cadastro).
  try {
    const emergenciaTexto = v543Emergency;
    v543Emergency = r => (r && r.sgmNova === true && r.emergencyLabel) || emergenciaTexto(r);
  } catch {}

  // Perfil autenticado (vindo do banco) vale também dentro da interface.
  try {
    v42State.users = v42State.users.filter(u => u.id !== 'sgm-autenticado');
    v42State.users.push({ id: 'sgm-autenticado', name: papelRotulo, email: '', role: papelRotulo, team: '', office: '', active: true });
    v42State.currentUserId = 'sgm-autenticado';
  } catch {}
  // A pré-programação original continua disponível para PROPOR OT (Gerar OT),
  // mas nunca cria OT ou roteiros locais por conta própria.
  const planoOriginal = v47Plan;
  v47EnsureAuto = () => ({ ots: [], routes: [] });
  v47EnsureDay = () => [];
  persistState = () => {};
  v42Save = () => true;
  v42Mode = () => 'read';

  function dados(pacote) {
    const modelo = pacote?.programacao;
    if (!modelo || !Array.isArray(modelo.kanban) || !Array.isArray(pacote.semRoteiro)) throw Error('Programação inválida');
    const indice = new Map(D.rows.map(r => [r.id, r]));
    const records = {}, routes = [];
    itens.clear(); rotulos.clear();
    const registrar = (ot, dia, route) => {
      if (!ot.work_order_id || records[ot.work_order_id]) throw Error('OT repetida na programação');
      const rows = (ot.os_ids || []).filter(id => indice.has(id));
      if (!rows.length) throw Error('OT sem OS correspondentes na base');
      const first = indice.get(rows[0]);
      rotulos.set(ot.work_order_id.toLowerCase(), curto('OT', ot.work_order_id));
      records[ot.work_order_id] = {
        id: ot.work_order_id, key: sdiKey(first), team: ot.team, site: first.site,
        office: ot.office, building: ot.location_label, rows, title: ot.title,
        official: '', date: dia || '', foreman: '', notes: '', created: ot.created_at || '', updated: '',
        validatedAt: ot.checked_at ?? '', validatedBy: ot.checked_label ?? '',
        finalizedAt: ot.finalized_at ?? '', finalizedBy: ot.finalized_label ?? '',
        finalRef: ot.final_reference ?? '', revision: ot.revision, autoPlan: false,
      };
      itens.set(ot.work_order_id, {
        routeId: route?.id ?? null, team: ot.team, office: ot.office, revision: ot.revision,
        review: route?.revisao ?? '', routeRevision: route?.revisaoRoteiro ?? null,
        state: ot.state,
      });
    };
    for (const route of modelo.kanban) {
      rotulos.set(route.id.toLowerCase(), curto('ROT', route.id));
      const items = [];
      // V55.50: OT concluída (ou cancelada) sai do Kanban; fica só o que falta fazer.
      for (const ot of route.ot) { registrar(ot, route.dia, route); if (!['concluida', 'cancelada'].includes(ot.state)) items.push({ otId: ot.work_order_id, start: '', end: '' }); }
      if (route.ot.length && !items.length) continue;
      routes.push({ id: route.id, date: route.dia, team: route.equipe, office: route.oficina,
        frontId: `V45-${route.equipe === 'Equipe 1' ? '1' : '2'}-1-${route.oficina}`,
        items, revision: route.revisaoRoteiro, created: '', updated: '', autoPlan: false,
        review: (semAprov || route.revisao === 'aprovado') ? 'Aprovado' : 'Pendente', manualEdited: false,
        revisaoRoteiro: route.revisaoRoteiro });
    }
    for (const ot of pacote.semRoteiro) registrar(ot, '', null);
    const exec = new Map();
    for (const a of pacote.execucao || []) {
      if (!a || typeof a.os_id !== 'string' || !itens.has(a.work_order_id)) continue;
      exec.set(a.os_id, a);
    }
    return { records, routes, exec };
  }

  function informar(mensagem, { erro = false, processando = false } = {}) {
    aviso = mensagem;
    const box = document.getElementById('sgm-op-status');
    if (box) { box.textContent = mensagem; box.dataset.erro = String(erro); box.dataset.processando = String(processando); }
  }

  function trocarRotulos() {
    const raiz = document.getElementById('content');
    if (!raiz) return;
    const re = new RegExp(UUID, 'ig');
    const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const antigo = n.nodeValue;
      let novo = antigo.replace(re, id => rotulos.get(id.toLowerCase()) || id);
      if (tab === 22) novo = novo.replace(/Seu perfil permite apenas consultar a programação no Kanban\. Para modificar os cartões, solicite permissão ao gestor\./,
        'Programação gravada no banco: arraste os cartões para mudar o dia. Os botões antigos de edição ficam desativados.');
      if (semAprov && tab === 22) novo = novo.replace(/Roteiro aprovado/g, 'Programação válida').replace(/Aprovar roteiro/g, 'Programação válida');
      if (novo !== antigo) n.nodeValue = novo;
    }
  }

  // Horizonte de mobilização independente da semana exibida no Kanban.
  // Horizonte operacional padrão de duas semanas; a consulta histórica permanece disponível.
  let sgmPlanoInicio = '', sgmPlanoSemanas = 2; // Sem data fixa: avança uma semana a cada virada, continuamente.
  function diasDaSemana() {
    const referencia = sgmPlanoInicio || hoje();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(referencia)) return [];
    const base = new Date(referencia + 'T12:00:00Z');
    if (!Number.isFinite(base.getTime())) return [];
    const dia = base.getUTCDay();
    base.setUTCDate(base.getUTCDate() - ((dia + 6) % 7));
    const primeiro = base.toISOString().slice(0, 10);
    const dias = [];
    for (let semana = 0; semana < sgmPlanoSemanas; semana++)
      for (let d = 0; d < 5; d++) dias.push(shiftDay(primeiro, semana * 7 + d));
    return dias;
  }
  // OT que o gestor pode desfazer: ainda não começou e fora de roteiro aprovado.
  function desfazivel(id) {
    const it = itens.get(id), o = sdiRecords[id];
    return Boolean(ehGestor() && it && o && ['rascunho','programada'].includes(it.state) &&
      (semAprov || it.review !== 'aprovado') && !o.validatedAt);
  }
  function desfaziveisDaSemana() {
    const dias = diasDaSemana();
    return Object.values(sdiRecords).filter(o => dias.includes(o.date) && desfazivel(o.id))
      .map(o => ({ work_order_id: o.id, revision: itens.get(o.id).revision }));
  }
  function painelMotivo(alvo, dados, rotulo) {
    alvo.querySelector('.sgm-reabrir-painel')?.remove();
    const p = document.createElement('div'); p.className = 'sgm-reabrir-painel'; p.dataset.sgmDesfazerDados = JSON.stringify(dados);
    const l = document.createElement('label'); l.textContent = 'Motivo (obrigatório, fica na auditoria)';
    const t = document.createElement('textarea'); t.maxLength = 500; t.rows = 2; t.placeholder = 'Ex.: agrupamento conferido; gerar novamente com outra capacidade.';
    l.append(t);
    const a = document.createElement('div'); a.className = 'sgm-reabrir-acoes';
    const c = document.createElement('button'); c.type = 'button'; c.className = 'secondary'; c.dataset.sgmDesfazerCancelar = '1'; c.textContent = 'Cancelar';
    const s2 = document.createElement('button'); s2.type = 'button'; s2.className = 'action'; s2.dataset.sgmDesfazerSalvar = '1'; s2.textContent = rotulo;
    a.append(c, s2); p.append(l, a); alvo.append(p); t.focus();
  }
  function propostas() {
    const dias = diasDaSemana();
    const usadas = Object.values(sdiRecords).flatMap(o => o.rows || []);
    const jobs = planoOriginal().all.map(x => ({
      dia: isoDay(calendarDate(x.start)), team: x.team, office: x.office, building: x.building,
      osIds: x.r.filter(r => !isClosed(r) && !encerradas.has(r.id) &&
        estados.get(r.id)?.os_state !== 'concluida' && !v543DeferredRefrig(r)).map(r => r.id),
    })).filter(j => !isClosedDay(j.dia));
    return montarPropostasOT(jobs, { dias, inicio: settings.start || '', hoje: hoje(), usadas });
  }

  function resumoHorizonte() {
    const dias = diasDaSemana();
    const semanas = Array.from({ length: Math.ceil(dias.length / 5) }, (_, i) => {
      const grupo = dias.slice(i * 5, i * 5 + 5);
      return { inicio: grupo[0], fim: grupo[grupo.length - 1], dias: new Set(grupo),
        agendadas: new Set(), sugeridas: [], novas: [], semData: 0 };
    });
    const hojeISO = hoje();
    const rotasFuturas = new Set();
    for (const rota of v42State.routes || []) {
      // Relatório considera roteiros históricos; a fila de pendências considera apenas futuros.
      if (rota.date >= hojeISO)
        for (const it of rota.items || []) rotasFuturas.add(it.otId);
      for (const semana of semanas) if (semana.dias.has(rota.date))
        for (const it of rota.items || []) {
          const ot = sdiRecords[it.otId];
          if (ot && itens.get(it.otId)?.state !== 'cancelada') semana.agendadas.add(it.otId);
        }
    }
    // As propostas existentes são derivadas do planejamento calculado por OS.
    // Nunca altera a data da OT, o roteiro ou a aprovação na base de dados.
    const sugestaoPorOS = new Map();
    for (const job of planoOriginal().all) {
      const dia = isoDay(calendarDate(job.start));
      if (dia < hojeISO || !dias.includes(dia) || isClosedDay(dia)) continue;
      for (const os of job.r || []) if (!sugestaoPorOS.has(os.id)) sugestaoPorOS.set(os.id, dia);
    }
    let semData = 0;
    const naoProgramadas = [];
    for (const ot of Object.values(sdiRecords)) {
      const item = itens.get(ot.id);
      if (ot.validatedAt || !v53OTActiveCount(ot) || item?.state === 'cancelada' ||
          item?.state === 'concluida' || rotasFuturas.has(ot.id)) continue;
      const datas = (ot.rows || []).map(id => sugestaoPorOS.get(id)).filter(Boolean).sort();
      const dia = datas[0] || (ot.date >= hojeISO && dias.includes(ot.date) && !isClosedDay(ot.date) ? ot.date : '');
      const semana = semanas.find(w => w.dias.has(dia));
      if (semana) semana.sugeridas.push({ id: ot.id, dia, team: ot.team, office: ot.office });
      else { semData++; naoProgramadas.push(ot.id); }
    }
    for (const proposta of propostas()) {
      const semana = semanas.find(w => w.dias.has(proposta.planned_for));
      if (semana) semana.novas.push(proposta);
    }
    return { semanas, semData, naoProgramadas };
  }

  function painelHorizonte(dados) {
    const quadro=document.createElement('div');
    quadro.className='sgm-horizonte';
    quadro.setAttribute('aria-label','Programação semanal existente e fila de pendências');
    const titulo=document.createElement('strong');
    titulo.textContent='Visão por semana · OT já registradas no PostgreSQL';
    quadro.append(titulo);
    const tabela=document.createElement('table');
    tabela.className='sgm-horizonte-tabela';
    const cabecalho=document.createElement('thead');
    cabecalho.innerHTML='<tr><th>Semana</th><th>OT programadas</th><th>Fila A programar</th><th>Ação</th></tr>';
    tabela.append(cabecalho);
    const corpo=document.createElement('tbody');
    const hojeISO=hoje();
    const fila=Object.values(sdiRecords).filter(o => {
      const info=itens.get(o.id);
      return !o.validatedAt && v53OTActiveCount(o)>0 && info &&
        !['cancelada','concluida'].includes(info.state) &&
        !rotasVisiveis.some(r=>r.date>=hojeISO&&r.items?.some(it=>it.otId===o.id));
    }).length;
    for(const semana of dados.semanas) {
      const linha=document.createElement('tr');
      const td=t=>{const x=document.createElement('td');x.textContent=String(t);linha.append(x);};
      td(dt(semana.inicio)+' a '+dt(semana.fim));
      td(semana.agendadas.size+' OT com data definida');
      td(fila+' OT pendentes disponíveis');
      const acao=document.createElement('td');
      const abrir=document.createElement('button');
      abrir.type='button';abrir.className='secondary';
      abrir.dataset.sgmHorizonteSemana=semana.inicio;abrir.textContent='Abrir semana';
      acao.append(abrir);linha.append(acao);corpo.append(linha);
    }
    tabela.append(corpo);quadro.append(tabela);
    const nota=document.createElement('small');
    nota.textContent='A coluna A programar é permanente: OTs com saldo não concluído e sem data futura continuam disponíveis ao mudar a semana. Abrir semana não cria nem duplica OTs. Arraste as OTs existentes para o dia desejado; novas OTs são formadas exclusivamente no Banco de OS.';
    quadro.append(nota);
    return quadro;
  }

  function decorarPreprogramacao() {
    // V55.78 — A navegação entre semanas já existe no Kanban principal.
    // O painel superior de horizonte era redundante e foi removido apenas
    // visualmente. Geração de OT permanece exclusivamente no Banco de OS,
    // com os fluxos de reprogramação e histórico preservados.
  }

  // V55.69 — Semanal OT é somente leitura e reflete os roteiros registrados.
  let semanalInicio = '', semanalEquipe = '', semanalOficina = '', semanalLocalidade = '';
  const inicioDaSemana = dia => {
    const d = new Date(dia + 'T12:00:00Z');
    if (!Number.isFinite(d.getTime())) return '';
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0,10);
  };
  const deslocarDia = (dia, n) => {
    const d = new Date(dia + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0,10);
  };
  const semanasDisponiveis = () => {
    const atual = inicioDaSemana(hoje());
    const semanas = new Set((v42State.routes || []).map(r => inicioDaSemana(r.date)).filter(Boolean));
    for (let n = 0; n < 4; n++) semanas.add(deslocarDia(atual, 7*n));
    return [...semanas].sort();
  };
  // Fonte compartilhada: roteiros reais + previsão do motor. Propostas não são OT gravadas.
  // Previsão conservadora: distribui OTs abertas PRIMEIRO e propostas novas
  // somente na capacidade residual de cada equipe/oficina em cada dia.
  // A simulação não altera PostgreSQL: somente confirmação pode gravar.
  function previsoesCompartilhadas(dias) {
    const hojeISO=hoje(), elegiveis=dias.filter(d=>d>=hojeISO && !isClosedDay(d));
    if(!elegiveis.length)return [];
    const indexRows=new Map((D.rows||[]).map(row=>[row.id,row]));
    const vinculadas=new Map(),comRoteiroFuturo=new Set();
    const ocupacao=new Map();
    const key=(dia,team,office)=>[dia,team,office].join('|');
    // V55.104: refrigeração conta horas por frente (corretiva 4 h, preventiva 2 h; jornada de 8 h);
    // as demais oficinas continuam com uma OT por frente/dia.
    const JORNADA_REFRIG=8;
    const ehRefrig=office=>canonical(office)===canonical('Refrigeração');
    const horasDaOT=osIds=>(osIds||[]).reduce((t,id)=>{const r=indexRows.get(id);const hh=typeof window.sgmHorasRefrig==='function'?window.sgmHorasRefrig(r):null;return t+(hh||4)},0);
    const peso=(office,osIds)=>ehRefrig(office)?Math.max(2,horasDaOT(osIds)):1;
    const contar=(dia,team,office,p=1)=>{const k=key(dia,team,office);ocupacao.set(k,(ocupacao.get(k)||0)+p)};
    const disponivel=(dia,team,office,p=1)=>{
      const frentes=Math.max(0,Math.min(20,Number(cap(team,office)?.fronts)||0));
      const usado=ocupacao.get(key(dia,team,office))||0;
      if(frentes<=0)return false;
      if(ehRefrig(office))return usado===0||usado+p<=frentes*JORNADA_REFRIG;
      return usado<frentes;
    };
    for(const ot of Object.values(sdiRecords))
      if(itens.get(ot.id)?.state!=='cancelada')
        for(const id of ot.rows||[])vinculadas.set(id,ot.id);
    for(const rota of v42State.routes||[]) {
      for(const item of rota.items||[]) {
        if(rota.date>=hojeISO)comRoteiroFuturo.add(item.otId);
        if(elegiveis.includes(rota.date))contar(rota.date,rota.team,rota.office,peso(rota.office,sdiRecords[item.otId]?.rows));
      }
    }
    const resolvida=id=>encerradas.has(id)||estados.get(id)?.os_state==='concluida';
    const priorizar=osIds=>{
      const linhas=osIds.map(id=>indexRows.get(id)).filter(Boolean);
      const rank=linhas.length?Math.min(...linhas.map(r=>{
        const p=String(r.priority||'').toLowerCase();
        return /institucional|cr[ií]tica/.test(p)?0:/emerg[eê]ncia|alta/.test(p)?1:/m[eé]dia/.test(p)?2:3;
      })):3;
      const gut=Math.max(0,...linhas.map(r=>Number(r.gut)||0));
      return {rank,gut};
    };
    const propostasNovas=[],otVistas=new Set(),osVistas=new Set();
    const jobs=planoOriginal().all||[];
    for(const job of jobs) {
      if(ehRefrig(job.office))continue; // V55.105: refrigeração usa a fila completa abaixo
      const dia=isoDay(calendarDate(job.start));
      if(!elegiveis.includes(dia))continue;
      const novas=[];
      for(const os of job.r||[]){
        if(isClosed(os)||resolvida(os.id)||v543DeferredRefrig(os)||osVistas.has(os.id))continue;
        osVistas.add(os.id);
        if(vinculadas.has(os.id))continue;
        novas.push(os.id);
      }
      if(ehRefrig(job.office)){
        // V55.104: na refrigeração cada OT é o dia de uma frente (técnico + auxiliar): até 8 h de serviço.
        let lote=[],horas=0;
        for(const id of novas){
          const hh=(typeof window.sgmHorasRefrig==='function'?window.sgmHorasRefrig(indexRows.get(id)):null)||4;
          if(lote.length&&horas+hh>JORNADA_REFRIG){propostasNovas.push({tipo:'nova',preferencia:dia,team:job.team,office:job.office,building:job.building,osIds:lote});lote=[];horas=0;}
          lote.push(id);horas+=hh;
        }
        if(lote.length)propostasNovas.push({tipo:'nova',preferencia:dia,team:job.team,office:job.office,building:job.building,osIds:lote});
      } else for(let i=0;i<novas.length;i+=100)
        propostasNovas.push({tipo:'nova',preferencia:dia,team:job.team,office:job.office,building:job.building,osIds:novas.slice(i,i+100)});
    }
    // V55.105 — Refrigeração: todas as OS abertas sem OT (inclusive as atrasadas e as preventivas),
    // na ordem 1º Centros de Aulas/CEU, 2º emergências, 3º GUT. Cada OT = o dia de uma frente (até 8 h).
    // O preenchimento por dia (7 frentes × 8 h por equipe) é feito em inserir(), pela capacidade.
    try {
      // V55.108: desde a V55.8 a refrigeração é oficina comum (div Predial), então a fila é pela oficina.
      const filaRefrig=(D.rows||[]).filter(row=>ehRefrig(row.office)&&isPlanningRow(row)&&row.date>=cut()&&canSchedule(row)&&!isClosed(row)&&
        !resolvida(row.id)&&!vinculadas.has(row.id)&&!osVistas.has(row.id));
      const tierDe=row=>{try{return v543Tier(row)}catch{return 3}};
      const porGrupo=new Map();
      for(const row of filaRefrig){
        const team=planTeam(row);if(!['Equipe 1','Equipe 2'].includes(team))continue;
        const building=row.building||row.unit||row.local||'Local a conferir';
        const k=team+'|'+row.site+'|'+building;
        if(!porGrupo.has(k))porGrupo.set(k,{team,building,rows:[]});
        porGrupo.get(k).rows.push(row);osVistas.add(row.id);
      }
      const ordemRow=(a,b)=>tierDe(a)-tierDe(b)||(Number(b.gut)||0)-(Number(a.gut)||0)||String(a.date).localeCompare(String(b.date));
      const grupos=[...porGrupo.values()].map(g=>({...g,rows:g.rows.sort(ordemRow)}))
        .sort((a,b)=>ordemRow(a.rows[0],b.rows[0])||b.rows.length-a.rows.length);
      let ordem=0;
      for(const g of grupos){
        let lote=[],horas=0;
        const fechar=()=>{if(lote.length)propostasNovas.push({tipo:'nova',ordem:ordem++,preferencia:elegiveis[0],team:g.team,office:'Refrigeração',building:g.building,osIds:lote});lote=[];horas=0;};
        for(const row of g.rows){
          const hh=(typeof window.sgmHorasRefrig==='function'?window.sgmHorasRefrig(row):null)||4;
          if(lote.length&&horas+hh>JORNADA_REFRIG)fechar();
          lote.push(row.id);horas+=hh;
        }
        fechar();
      }
    } catch(e) { console.warn('V55.105 fila da refrigeração', e); }
    // Inclui também as OT que o cálculo legado não selecionou: é o saldo pendente.
    const otPendentes=Object.values(sdiRecords).filter(ot=>{
      const info=itens.get(ot.id);
      if(!info||otVistas.has(ot.id)||comRoteiroFuturo.has(ot.id)||ot.validatedAt)return false;
      if(['cancelada','concluida'].includes(info.state)||v53OTActiveCount(ot)<=0)return false;
      otVistas.add(ot.id);
      return true;
    }).map(ot=>{
      const info=itens.get(ot.id);
      return {tipo:'existente',otId:ot.id,team:info.team,office:info.office,building:ot.building,osIds:ot.rows||[],preferencia:elegiveis[0]};
    });
    const comparar=(a,b)=>{
      if(a.ordem!=null&&b.ordem!=null)return a.ordem-b.ordem;
      const pa=priorizar(a.osIds),pb=priorizar(b.osIds);
      return pa.rank-pb.rank||pb.gut-pa.gut||String(a.preferencia).localeCompare(String(b.preferencia));
    };
    const resultado=[];
    const inserir=p=>{
      // Não converte previsões em compromissos sem capacidade confirmada.
      // Cada OT consome, no mínimo, uma frente/dia; serviços maiores podem
      // precisar de reprogramação manual após vistoria.
      const datas=[...elegiveis.filter(d=>d>=p.preferencia),...elegiveis.filter(d=>d<p.preferencia)];
      for(const dia of datas){
        const carga=peso(p.office,p.osIds);
        if(!disponivel(dia,p.team,p.office,carga))continue;
        contar(dia,p.team,p.office,carga);
        resultado.push({...p,dia});
        return true;
      }
      return false;
    };
    otPendentes.sort(comparar).forEach(inserir);
    propostasNovas.sort(comparar).forEach(inserir);
    return resultado;
  }
  function conteudoSemanal() {
    const semanas = semanasDisponiveis();
    if (!semanas.includes(semanalInicio)) semanalInicio = bancoInicioSemanaOperacional();
    const todas = (v42State.routes || []).filter(r=>r.date >= semanalInicio && r.date <= deslocarDia(semanalInicio,4));
    const oficinas = [...new Set([...(v42State.routes || []).map(r => r.office),...previsoesCompartilhadas(Array.from({length:5},(_,i)=>deslocarDia(semanalInicio,i))).map(p=>p.office)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const campusOT = otId => {
      const ot=sdiRecords[otId];
      if(!ot)return '';
      return ot.site || (ot.rows||[]).map(id=>D.rows.find(row=>row.id===id)?.site).find(Boolean) || '';
    };
    const campusProposta = p => (p.osIds||[]).map(id=>D.rows.find(row=>row.id===id)?.site).find(Boolean) || '';
    const localidades = [...new Set([
      ...Object.values(sdiRecords).map(o=>o.site),
      ...(D.rows||[]).map(row=>row.site),
    ].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const localOpts = ['',...localidades].map(x=>'<option value="'+esc(x)+'" '+(x===semanalLocalidade?'selected':'')+'>'+(x?esc(x):'Todos os campi / localidades')+'</option>').join('');
    const filtradas = todas.filter(r=>(!semanalEquipe || r.team===semanalEquipe) &&
      (!semanalOficina || r.office===semanalOficina) &&
      (!semanalLocalidade || (r.items||[]).some(item=>campusOT(item.otId)===semanalLocalidade)));
    const dias = Array.from({length:5},(_,i)=>deslocarDia(semanalInicio,i));
    const nomes = ['Segunda','Terça','Quarta','Quinta','Sexta'];
    const previstas = previsoesCompartilhadas(dias).filter(p=>(!semanalEquipe||p.team===semanalEquipe)&&
      (!semanalOficina||p.office===semanalOficina)&&(!semanalLocalidade||campusProposta(p)===semanalLocalidade));
    const otAtivas = r => (r.items||[]).filter(x => itens.has(x.otId) && itens.get(x.otId).state !== 'cancelada');
    const rotasOficiais = filtradas.filter(r=>otAtivas(r).some(it=>
      !semanalLocalidade || campusOT(it.otId)===semanalLocalidade));
    const imprimirLiberado = rotasOficiais.length>0 && (semAprov || rotasOficiais.every(r=>r.review==='Aprovado'));
    const roteirosPendentes = rotasOficiais.filter(r=>r.review!=='Aprovado').length;
    const opcoes = semanas.map(x=>'<option value="'+esc(x)+'" '+(x===semanalInicio?'selected':'')+'>'+esc(dt(x))+' a '+esc(dt(deslocarDia(x,4)))+'</option>').join('');
    const equipeOpts = ['', 'Equipe 1','Equipe 2'].map(x=>'<option value="'+esc(x)+'" '+(x===semanalEquipe?'selected':'')+'>'+(x?esc(x):'Todas')+'</option>').join('');
    const oficinaOpts = ['',...oficinas].map(x=>'<option value="'+esc(x)+'" '+(x===semanalOficina?'selected':'')+'>'+(x?esc(x):'Todas')+'</option>').join('');
    const diasHTML = dias.map((dia,i)=>{
      const rotas = filtradas.filter(r=>r.date===dia);
      const cartoes = rotas.flatMap(r=>(r.items || [])
        .filter(it=>itens.get(it.otId)?.state!=='cancelada' &&
          (!semanalLocalidade || campusOT(it.otId)===semanalLocalidade)).map(it=>{
        const ot = sdiRecords[it.otId]; if(!ot) return '';
        const os = (ot.rows || []).map(id=>D.rows.find(x=>x.id===id)).filter(Boolean);
        const osHtml = os.map(x=>'<li>OS '+esc(x.req || x.id)+' · '+esc(x.service || x.desc || 'Serviço')+'</li>').join('');
        const item = itens.get(it.otId);
        const status = semAprov ? 'Programação válida' : r.review === 'Aprovado' ? 'Roteiro aprovado' : 'Aguardando aprovação';
        const identificador = rotulos.get(String(it.otId).toLowerCase()) || ('OT-'+String(it.otId).slice(0,8).toUpperCase());
        return '<article class="sgm-semanal-card"><b>'+esc(identificador)+'</b><small>'+esc(r.team)+' · '+esc(r.office)+'</small><strong>'+esc(ot.building || ot.site || 'Local não informado')+'</strong><small>'+esc(it.start || 'Horário não definido')+(it.end?'–'+esc(it.end):'')+' · '+status+'</small><small>'+os.length+' OS vinculada(s) · '+esc(item?.state || 'programada')+'</small><details><summary>Consultar OS</summary><ul>'+osHtml+'</ul></details></article>';
      }));
      const sugestoes = previstas.filter(p=>p.dia===dia).map(p=>{
        const rows = p.osIds.map(id=>D.rows.find(r=>r.id===id)).filter(Boolean);
        const itensOS = rows.map(r=>'<li>OS '+esc(r.req||r.id)+' · '+esc(r.service||r.desc||'Serviço')+'</li>').join('');
        return '<article class="sgm-semanal-card sgm-proposta"><b>'+(p.tipo==='existente'?'OT existente a programar':'OS previstas · formar OT')+'</b>'+
        '<small>'+esc(p.team)+' · '+esc(p.office)+'</small><strong>'+esc(p.building||'Local a conferir')+'</strong>'+
        '<small>'+p.osIds.length+' OS · previsão ainda não confirmada</small>'+
        '<details><summary>Consultar OS</summary><ul>'+itensOS+'</ul></details>'+
        '<p class="sub">Para alterar ou confirmar, acesse o Kanban.</p></article>';
      }).join('');
      return '<section class="sgm-semanal-dia"><header><b>'+nomes[i]+'</b><small>'+esc(dt(dia))+' · '+cartoes.filter(Boolean).length+' OT em roteiro · '+previstas.filter(p=>p.dia===dia).length+' propostas</small></header>'+
        (cartoes.filter(Boolean).join('')+sugestoes || '<p class="sub">Sem serviços previstos.</p>')+'</section>';
    }).join('');
    const nOT = new Set(rotasOficiais.flatMap(r=>otAtivas(r)
      .filter(it=>!semanalLocalidade || campusOT(it.otId)===semanalLocalidade)
      .map(x=>x.otId))).size;
    const nAprovadas = rotasOficiais.filter(r=>r.review==='Aprovado').length;
    return '<section id="sgm-semanal-ot" class="panel" aria-label="Semanal OT, consulta de programação">'+
      '<div class="row space"><div><h2>Semanal OT</h2><p class="sub">Programação e propostas do mesmo planejamento do Calendário. Alterações somente no Kanban.</p></div><button type="button" class="action" data-sgm-semanal-pdf '+(!imprimirLiberado?'disabled title="Conclua a programação no Kanban e aprove todos os roteiros da seleção no Calendário"':'')+'>Gerar PDF</button></div>'+
      '<div class="sgm-semanal-filtros"><label>Semana<select data-sgm-semanal-semana>'+opcoes+'</select></label><label>Equipe<select data-sgm-semanal-equipe>'+equipeOpts+'</select></label><label>Oficina<select data-sgm-semanal-oficina>'+oficinaOpts+'</select></label><label>Campus / localidade<select data-sgm-semanal-localidade>'+localOpts+'</select></label></div>'+
      '<p class="sub">'+nOT+' OT em roteiros · '+rotasOficiais.length+' roteiros · '+(semAprov ? 'aprovação dispensada · ' : nAprovadas+' aprovados · '+roteirosPendentes+' aguardando aprovação · ')+previstas.length+' propostas sem roteiro. Impressão inclui apenas as OT efetivamente programadas, sem previsões. Sem edição nesta página.</p>'+
      '<div class="sgm-semanal-grade">'+diasHTML+'</div>'+
      '<p class="sub">'+previstas.length+' proposta(s) ainda sem roteiro · '+(imprimirLiberado?'Relatório liberado com as OT oficialmente programadas. Propostas não gravadas e OT canceladas não serão impressas.':'A impressão exige OT programadas e, quando aplicável, roteiros aprovados. Faça alterações no Kanban.')+'</p></section>';
  }
  function decorarPrevisoesKanban() {
    if(tab!==22) return;
    const days=v545Dates(), previstas=previsoesCompartilhadas(days);
    // A busca restringe os cartões, mas não é filtro de seleção para operações em lote.
    // Bloquear o lote durante uma pesquisa evita programar OT ocultas do usuário.
    const buscaAtiva=String(v545Search||'').trim().length>0;
    const pendentes = previstas.filter(p=>p.dia>=hoje() && (!v545Team||p.team===v545Team) && (!v545Office||p.office===v545Office));
    const novasSemana=pendentes.filter(p=>p.tipo==='nova').length;
    const existentesSemana=pendentes.filter(p=>p.tipo==='existente').length;
    const barra=document.querySelector('#content .v545-shell .v545-controls');
    if (barra && !barra.querySelector('.sgm-semana-orientacao')) {
      const info=document.createElement('section');
      info.className='sgm-semana-orientacao';
      info.style.cssText='flex-basis:100%;margin:5px 0 0;padding:12px 14px;background:#e9f5fa;border:1px solid #bddde9;border-radius:9px;color:#194961;font-size:12px;line-height:1.6';
      // Total pendente no mesmo escopo dos filtros usados pelo Kanban.
      // Não confundir o saldo global com as OT exibidas para a equipe/oficina.
      const disponiveis=Object.values(sdiRecords).filter(o => {
        const item=itens.get(o.id);
        return v53OTActiveCount(o)>0 && item &&
          !['cancelada','concluida'].includes(item.state) &&
          (!v545Team || item.team===v545Team) &&
          (!v545Office || item.office===v545Office) &&
          !rotasVisiveis.some(r=>r.date>=hoje() && r.items?.some(it=>it.otId===o.id));
      });
      const propostasNovas=pendentes.filter(p=>p.tipo==='nova');
      const propostasExistentes=pendentes.filter(p=>p.tipo==='existente' && itens.get(p.otId)?.revision > 0);
      const indice=new Map((D.rows||[]).map(r=>[r.id,r]));
      const novasSemOT=bancoOS.filter(os=>!os.work_order_id && indice.get(os.os_id)?.sgmNova === true).length;
      const inicioSemana=days[0],fimSemana=days[4];
      const atrasado=fimSemana < hoje();
      const quantidade=propostasExistentes.length+propostasNovas.length;
      info.innerHTML='<div style="font-weight:800;font-size:14px;margin-bottom:5px">Programação semanal · '+
        esc(dt(inicioSemana))+' a '+esc(dt(fimSemana))+'</div>'+
        '<div><b>'+disponiveis.length+' OT</b> sem data futura, na fila permanente <b>A programar</b> · '+
        '<b>'+propostasNovas.length+'</b> propostas de novas OT (criação somente pelo Banco de OS) · '+
        '<b>'+propostasExistentes.length+'</b> OT existentes elegíveis para programação nesta semana.</div>'+
        '<small>O botão da semana cria OT a partir de OS sem vínculo e programa OT existentes, mediante confirmação. Sugestões não são agendamentos confirmados; OT sem data continua em A programar e pode ser arrastada manualmente. '+
        (buscaAtiva?'Pesquisa ativa: limpe a busca para habilitar a programação em lote. A faixa resume o escopo de equipe/oficina, não o resultado da pesquisa. ':'')+
        (novasSemOT?novasSemOT+' OS cadastradas recentemente ainda aguardam OT e também podem ser tratadas pelo Banco de OS. ':'')+
        'Não cria OT duplicada para uma OS já vinculada.</small>';
      if(podeGerarOT()) {
        const b=document.createElement('button');
        b.className='action';b.type='button';b.dataset.sgmGerarSemana='1';
        b.textContent='Gerar programação da semana · '+quantidade+' OT';
        b.disabled=Boolean(pendente||atrasado||buscaAtiva||quantidade===0||propostasExistentes.length>300||propostasNovas.length>300);
        b.style.cssText='display:block;margin-top:10px';
        info.append(b);
        if(propostasExistentes.length>300||propostasNovas.length>300) {
          const alerta=document.createElement('small');alerta.textContent='Lote acima do limite de 300 OT novas ou 300 existentes. Divida a programação em partes.';info.append(alerta);
        }
      }
      barra.append(info);
    }
    if(buscaAtiva) return; // Não mostrar propostas alheias às OT buscadas.
    for (const dia of days) {
      if (dia < hoje()) continue;
      const col=document.querySelector('.v545-column[data-v545-drop="'+dia+'"] .v545-column-body');
      if (!col || col.querySelector('.sgm-previsoes-dia')) continue;
      const propostas=previstas.filter(p=>p.dia===dia && (!v545Team||p.team===v545Team) && (!v545Office||p.office===v545Office));
      if(!propostas.length) continue;
      const painel=document.createElement('section');painel.className='sgm-previsoes-dia';
      const titulo=document.createElement('strong');titulo.textContent=propostas.length+' proposta(s) do planejamento · não gravadas neste dia';
      painel.append(titulo);
      for (const p of propostas) {
        const card=document.createElement('article');card.className='sgm-semanal-card sgm-proposta';
        const cab=document.createElement('b');cab.textContent=p.tipo==='existente'?'OT existente · aguarda programação':'Nova OT necessária';
        const detail=document.createElement('small');detail.textContent=p.team+' · '+p.office+' · '+p.osIds.length+' OS · '+(p.building||'Local a conferir');
        card.append(cab,detail);
        const bt=document.createElement('button');bt.type='button';bt.className='secondary';
        if(p.tipo==='existente') {
          bt.textContent='Programar OT existente';bt.dataset.sgmPreverOt=p.otId;
        } else {
          bt.textContent='Abrir Banco de OS';bt.dataset.sgmPreverNova=String(painel.querySelectorAll('[data-sgm-prever-nova]').length);
          bt.dataset.sgmPreverDados=JSON.stringify({team:p.team,office:p.office,location_label:p.building||'Local a conferir',title:(p.office+' · '+(p.building||'Local a conferir')).slice(0,240),os_ids:p.osIds,planned_for:p.dia});
        }
        card.append(bt);painel.append(card);
      }
      col.prepend(painel);
    }
  }
  // V55.71: planejamento semanal em um só comando. Somente propostas não gravadas.
  // Sem autoaprovação e sem duplicar OS em OT já existente.
  // A geração semanal aproveita a previsão calculada, mas só efetiva
  // registros após prévia e confirmação do Gestor. A revalidação final é do banco.
  document.addEventListener('click', async ev => {
    const botao=ev.target.closest?.('[data-sgm-gerar-semana]');
    if(!botao) return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(tab!==22 || pendente || !podeGerarOT())return;
    // V55.109: fora do Gestor, a semana é gerada por equipe e oficina (o banco confere o escopo).
    if(!ehGestor() && (!v545Team || !v545Office)) {
      informar('Escolha a Equipe e a Oficina no filtro do Kanban antes de gerar a programação da semana.',{erro:true});
      return;
    }
    if(String(v545Search||'').trim()) {
      informar('Limpe a pesquisa antes de programar OT em lote. A busca não seleciona apenas as OT encontradas.',{erro:true});
      return;
    }
    const dias=v545Dates();
    const segunda=dias[0];
    if(dias[4]<hoje()) {informar('Não é permitido gerar programação de uma semana encerrada.',{erro:true});return;}
    const previstas=previsoesCompartilhadas(dias);
    const existentes=[], novas=[];
    const otVistas=new Set(), osNovasVistas=new Set();
    for(const p of previstas) {
      if(!dias.includes(p.dia) || isClosedDay(p.dia))continue;
      if(p.tipo==='nova') {
        if((v545Team && p.team!==v545Team) || (v545Office && p.office!==v545Office)) continue;
        const ids=(p.osIds||[]).filter(id=>{
          if(osNovasVistas.has(id)||!bancoOS.some(os=>os.os_id===id&&!os.work_order_id))return false;
          osNovasVistas.add(id);return true;
        });
        if(ids.length && ['Equipe 1','Equipe 2'].includes(p.team)) novas.push({
          team:p.team,office:p.office,location_label:p.building||'Local não identificado',
          title:(p.office+' · '+(p.building||'Local não identificado')).slice(0,240),
          os_ids:ids,planned_for:p.dia,
        });
      }
      if(p.tipo==='existente') {
        // O lote deve respeitar os mesmos filtros exibidos no Kanban.
        if((v545Team && p.team!==v545Team) || (v545Office && p.office!==v545Office)) continue;
        const info=itens.get(p.otId);
        if(!info || !Number.isSafeInteger(info.revision)||info.revision<1||otVistas.has(p.otId))continue;
        if(rotasVisiveis.some(r=>r.date>=hoje()&&r.items?.some(it=>it.otId===p.otId)))continue;
        otVistas.add(p.otId);
        existentes.push({workOrderId:p.otId,date:p.dia,expectedRevision:info.revision});
      }
    }
    if(existentes.length===0 && novas.length===0){
      informar('Não há OT ou OS elegíveis à programação automática nesta semana. As pendências continuam no Banco de OS e em A programar.');
      return;
    }
    if(existentes.length>300 || novas.length>300){
      informar('Lote acima de 300 OT novas ou 300 OT existentes. Divida a programação.',{erro:true});
      return;
    }
    const quebra = String.fromCharCode(10);
    const escopo = [v545Team, v545Office].filter(Boolean).join(' / ') || 'Todas as equipes e oficinas';
    const msg='Gerar programação semanal de '+dt(segunda)+' a '+dt(dias[4])+' ('+escopo+')?'+quebra+quebra+
      novas.length+' OT novas a criar e '+existentes.length+' OT existentes a programar.'+quebra+quebra+
      'Esta operação GRAVARÁ OT, vínculos de OS e datas no PostgreSQL institucional. '+
      'As OT já programadas permanecem intactas; as demais pendências continuam em A programar. '+
      'O Calendário e a impressão usarão somente a programação gravada. Confirmar?';
    const ok=typeof uiConfirm==='function' ? await uiConfirm(msg):confirm(msg);
    if(!ok||pendente||tab!==22)return;
    pendente=true;informar('Gerando e programando OT no PostgreSQL…',{processando:true});
    enviar({type:'SGM_OP_GERAR_SEMANA',segunda,novas,existentes});
  },true);

  // O antigo lote de geração de OT era incompatível com o Banco de OS.
  // A programação ocorre diretamente nos cartões existentes no Kanban.
  document.addEventListener('click', ev => {
    const botao=ev.target.closest?.('[data-sgm-abrir-semana-seguinte]');
    if(!botao)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    const base=v545Base();
    const semanaAtual=inicioDaSemana(hoje());
    const proxima=deslocarDia(semanaAtual,7);
    v545Week=Math.max(0,Math.round((Date.parse(proxima+'T12:00:00Z')-Date.parse(base+'T12:00:00Z'))/604800000));
    tab=22;render();
    document.querySelector('.v545-board')?.scrollIntoView({block:'start',behavior:'smooth'});
  },true);

  function decorarCalendarioIntegrado() {
    if(tab!==12) return;
    const first=(typeof monthlyView==='string' && /^\d{4}-\d{2}-\d{2}$/.test(monthlyView))?monthlyView:inicioDaSemana(hoje());
    const inicio=inicioDaSemana(first),dias=Array.from({length:49},(_,i)=>deslocarDia(inicio,i));
    const propostas=previsoesCompartilhadas(dias);
    for(const cell of document.querySelectorAll('.monthCell[data-month-day]')) {
      if(cell.dataset.sgmFonte) continue;
      const date=cell.dataset.monthDay;
      const reais=(v42State.routes||[]).filter(r=>r.date===date).reduce((n,r)=>n+(r.items||[]).filter(it=>itens.get(it.otId)?.state!=='cancelada').length,0);
      const espera=propostas.filter(p=>p.dia===date).length;
      if(!reais&&!espera) continue;
      const hint=document.createElement('small');hint.className='sgm-fonte-dia';
      hint.textContent=reais+' OT em roteiro · '+espera+' proposta(s)';
      cell.append(hint);cell.dataset.sgmFonte='1';
    }
    const content=document.querySelector('#content .monthGridSection');
    if(content && !content.querySelector('.sgm-legenda-fontes')){
      const expl=document.createElement('p');expl.className='sub sgm-legenda-fontes';
      expl.textContent='O calendário apresenta previsões do motor e roteiros reais. OT só está confirmada quando vinculada a roteiro no PostgreSQL. Consulte e ajuste as propostas no Kanban.';
      content.append(expl);
    }
  }
  document.addEventListener('click',async ev=>{
    const botao=ev.target.closest?.('[data-sgm-prever-ot],[data-sgm-prever-nova]');
    if(!botao||tab!==22||pendente)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(botao.dataset.sgmPreverOt){
      const id=botao.dataset.sgmPreverOt;
      v545Search=id;v545ShowAll=true;v545Editing=id+'|';render();
      document.querySelector('[data-v545-form="'+id+'"]')?.scrollIntoView({block:'nearest'});
    } else if(botao.dataset.sgmPreverDados && podeGerarOT()) {
      informar('Para gerar uma nova OT, utilize Planejamento → Banco de OS.');
      tab=24; render();
    }
  },true);
  function decorarSemanalOT() {
    if (tab !== 9) return;
    const alvo = document.getElementById('content');
    if (!alvo || alvo.querySelector('#sgm-semanal-ot')) return;
    alvo.innerHTML = conteudoSemanal();
  }
  function decorarAprovacaoCalendario() {
    if (tab !== 12) return;
    const alvo = document.getElementById('content');
    if (!alvo || alvo.querySelector('#sgm-aprovar-semana')) return;
    const dia = (typeof monthlySelected === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(monthlySelected)) ? monthlySelected : hoje();
    const inicio = inicioDaSemana(dia),fim = deslocarDia(inicio,4);
    const rotas = (v42State.routes || []).filter(r=>r.date >= inicio && r.date <= fim && (r.items || []).length);
    const pend = rotas.filter(r=>r.review!=='Aprovado');
    const aguardando = previsoesCompartilhadas(Array.from({length:5},(_,i)=>deslocarDia(inicio,i))).filter(p=>p.dia>=hoje());
    const autorizado = (papelRotulo === 'Gestor' || papelRotulo === 'Supervisor') && !semAprov;
    const barra = document.createElement('section'); barra.id='sgm-aprovar-semana';barra.className='panel sgm-aprovar-semana';
    barra.innerHTML='<div><strong>Semana de '+esc(dt(inicio))+' a '+esc(dt(fim))+'</strong><p class="sub">'+rotas.length+' roteiros · '+pend.length+' aguardando aprovação · '+aguardando.length+' propostas a formalizar. '+(aguardando.length?'Gere a programação no Kanban antes de aprovar a semana.':'A programação é alterada no Kanban.')+'</p></div>'+
      '<button type="button" class="action" data-sgm-aprovar-semana="'+esc(inicio)+'" '+(!autorizado||!pend.length||aguardando.length?'disabled':'')+'>'+
      (aguardando.length ? 'Programação incompleta' : pend.length ? 'Aprovar semana' : 'Semana sem pendências')+'</button>';
    const calendar = alvo.querySelector('.monthGridSection');
    if (calendar) calendar.before(barra); else alvo.prepend(barra);
  }
  function decorarPlanejamento() {
    decorarSemanalOT();
    decorarAprovacaoCalendario();
  }
  document.addEventListener('change', ev=>{
    const e = ev.target;
    if (tab!==9 || !e?.dataset) return;
    if (e.dataset.sgmSemanalSemana !== undefined) semanalInicio=e.value;
    else if (e.dataset.sgmSemanalEquipe !== undefined) semanalEquipe=e.value;
    else if (e.dataset.sgmSemanalOficina !== undefined) semanalOficina=e.value;
    else if (e.dataset.sgmSemanalLocalidade !== undefined) semanalLocalidade=e.value;
    else return;
    const painel = document.getElementById('sgm-semanal-ot');
    if (painel) painel.outerHTML=conteudoSemanal();
  }, true);
  document.addEventListener('click', async ev=>{
    const e=ev.target.closest?.('button');if(!e)return;
    if (e.dataset.sgmSemanalPdf !== undefined && tab===9){
      ev.preventDefault();ev.stopImmediatePropagation();
      enviar({type:'SGM_OP_RELATORIO_SEMANAL',segunda:semanalInicio,equipe:semanalEquipe,oficina:semanalOficina,localidade:semanalLocalidade});
      return;
    }
    if(e.dataset.sgmAprovarSemana && tab===12){
      ev.preventDefault();ev.stopImmediatePropagation();
      const semana=e.dataset.sgmAprovarSemana;
      const ok = typeof uiConfirm==='function'
        ? await uiConfirm('Aprovar todos os roteiros pendentes de '+dt(semana)+' a '+dt(deslocarDia(semana,4))+'?')
        : confirm('Aprovar os roteiros pendentes desta semana?');
      if (!ok) return;
      e.disabled=true;
      enviar({type:'SGM_OP_APROVAR_SEMANA',segunda:semana});
      return;
    }
    // O clique em um dia do Calendário pertence à função nativa
    // monthlyCalendar(): seleciona monthlySelected e atualiza os painéis do dia.
    // Não redirecionar automaticamente ao Kanban; existe botão dedicado.
    if (tab === 12 && e.hasAttribute('data-month-day')) return;
  }, true);

  // V55.110 — painel "Geração automática da semana" no Kanban (relatório da última execução + capacidade).
  function painelGeracaoSemana(shell) {
    shell.querySelector('#sgm-geracao-semana')?.remove();
    const g = geracaoSemana;
    if (!g) return;
    const rel = g.relatorio, res = rel?.resumo || {};
    const det = document.createElement('details'); det.id = 'sgm-geracao-semana'; det.className = 'sgm-gs';
    if (rel && rel.status !== 'ok') det.open = true;
    const sm = document.createElement('summary');
    const selo = document.createElement('span');
    selo.className = 'sgm-gs-selo ' + (!rel ? 'nada' : rel.status === 'ok' ? 'ok' : rel.status === 'erro' ? 'erro' : 'alerta');
    selo.textContent = !rel ? 'Ainda não rodou' : rel.status === 'ok' ? 'Gerada' : rel.status === 'erro' ? 'Falhou' : 'Gerada com alertas';
    const quando = rel ? new Date(rel.executado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    sm.append(document.createTextNode('Geração automática da semana · toda segunda às 04:00 '), selo,
      document.createTextNode(rel ? ` · semana de ${dt(String(rel.semana))} · ${quando} · ${res.ot_novas ?? 0} OT novas e ${res.ot_existentes_programadas ?? 0} existentes programadas` : ''));
    det.append(sm);
    if (rel?.status === 'erro') { const p = document.createElement('p'); p.className = 'sgm-gs-erro'; p.textContent = 'Erro: ' + String(res.erro || 'desconhecido'); det.append(p); }
    const linhas = Array.isArray(res.equipes) ? res.equipes.filter(e => e && Number(e.frentes) > 0) : [];
    if (linhas.length) {
      const t = document.createElement('table'); t.className = 'sgm-gs-tab';
      const cab = document.createElement('tr');
      for (const c of ['Equipe', 'Oficina', 'Frentes', 'OT novas', 'OT existentes', 'OS programadas', 'Dias sem programação', 'OS paradas no Banco', 'Erros']) { const th = document.createElement('th'); th.textContent = c; cab.append(th); }
      t.append(cab);
      for (const e of linhas) {
        const tr = document.createElement('tr');
        const vazio = Array.isArray(e.dias_sem_programacao) ? e.dias_sem_programacao : [];
        if (Number(e.erros) > 0 || (vazio.length && Number(e.os_restantes_banco) > 0)) tr.className = 'alerta';
        for (const v of [e.equipe, e.oficina, e.frentes, e.ot_novas, e.ot_existentes_programadas, e.os_programadas, vazio.join(', ') || '—', e.os_restantes_banco ?? '—', e.erros]) {
          const td = document.createElement('td'); td.textContent = String(v ?? ''); tr.append(td);
        }
        t.append(tr);
      }
      det.append(t);
    }
    const erros = Array.isArray(res.erros) ? res.erros.slice(0, 30) : [];
    if (erros.length) {
      const ul = document.createElement('ul'); ul.className = 'sgm-gs-erros';
      for (const x of erros) { const li = document.createElement('li'); li.textContent = [x.equipe, x.oficina, x.local || x.ot, x.erro].filter(Boolean).join(' · '); ul.append(li); }
      det.append(ul);
    }
    if (g.pode_editar && Array.isArray(g.capacidade) && g.capacidade.length) {
      const cap = document.createElement('div'); cap.className = 'sgm-gs-cap';
      const h = document.createElement('strong'); h.textContent = 'Capacidade usada na geração (frentes por dia)';
      const dica = document.createElement('small'); dica.textContent = 'Refrigeração: cada frente é 1 técnico + 1 auxiliar, até 8 h por dia. Demais oficinas: 1 OT por frente por dia.';
      cap.append(h, dica);
      const grade = document.createElement('div'); grade.className = 'sgm-gs-grade';
      for (const c of g.capacidade) {
        const l = document.createElement('label');
        const nome = document.createElement('span'); nome.textContent = `${c.equipe} · ${c.oficina}`;
        const inp = document.createElement('input'); inp.type = 'number'; inp.min = '0'; inp.max = '30'; inp.value = String(c.frentes);
        inp.dataset.sgmGsCap = JSON.stringify({ team: c.equipe, office: c.oficina, frentes: c.frentes });
        l.append(nome, inp); grade.append(l);
      }
      cap.append(grade); det.append(cap);
    }
    shell.insertBefore(det, shell.firstChild);
  }
  document.addEventListener('change', ev => {
    const inp = ev.target.closest?.('[data-sgm-gs-cap]');
    if (!inp || !ehGestor() || pendente) return;
    let c; try { c = JSON.parse(inp.dataset.sgmGsCap); } catch { return; }
    const n = Number(inp.value);
    if (!Number.isSafeInteger(n) || n < 0 || n > 30) { inp.value = String(c.frentes); informar('Use de 0 a 30 frentes.', { erro: true }); return; }
    if (n === c.frentes) return;
    enviar({ type: 'SGM_OP_CAPACIDADE', team: c.team, office: c.office, frentes: n });
  }, true);
  const gsCss = document.createElement('style');
  gsCss.textContent = `
    #content .sgm-gs{flex-basis:100%;margin:8px 0;border:1px solid #cfe0ec;border-radius:10px;background:#fff;padding:0 12px}
    #content .sgm-gs summary{cursor:pointer;padding:10px 0;font-weight:700;color:#183d57;font-size:13px}
    #content .sgm-gs-selo{display:inline-block;margin:0 4px;padding:2px 9px;border-radius:99px;font-size:11.5px}
    #content .sgm-gs-selo.ok{background:#e3f6ec;color:#17603a}#content .sgm-gs-selo.alerta{background:#fdf0dd;color:#7a4306}
    #content .sgm-gs-selo.erro{background:#fde6e6;color:#8b1d1d}#content .sgm-gs-selo.nada{background:#eef2f5;color:#4c5d6b}
    #content .sgm-gs-tab{width:100%;border-collapse:collapse;font-size:12px;margin:4px 0 10px}
    #content .sgm-gs-tab th{background:#eaf2f8;text-align:left;padding:6px}#content .sgm-gs-tab td{border-top:1px solid #e7edf2;padding:6px}
    #content .sgm-gs-tab tr.alerta td{background:#fff7ed}
    #content .sgm-gs-erro,#content .sgm-gs-erros{color:#8b1d1d;font-size:12px}
    #content .sgm-gs-cap{border-top:1px solid #e7edf2;padding:10px 0}#content .sgm-gs-cap small{display:block;color:#5b6b7c;margin:2px 0 8px}
    #content .sgm-gs-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px}
    #content .sgm-gs-grade label{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;border:1px solid #e1e9ef;border-radius:8px;padding:5px 8px}
    #content .sgm-gs-grade input{width:64px}`;
  document.head.appendChild(gsCss);

  function decorarKanban() {
    trocarRotulos();
    decorarPreprogramacao();
    decorarPlanejamento();
    decorarCalendarioIntegrado();
    if (tab !== 22) return;
    const shell = document.querySelector('#content .v545-shell');
    if (!shell) return;
    try { painelGeracaoSemana(shell); } catch (e) { console.error(e); }
    let box = shell.querySelector('#sgm-op-status');
    if (!box) {
      box = document.createElement('p'); box.id = 'sgm-op-status'; box.className = 'sgm-op-status'; box.setAttribute('role', 'status');
      shell.insertBefore(box, shell.querySelector('.v545-board') || shell.firstChild);
    }
    box.textContent = aviso; box.dataset.processando = String(pendente);
    decorarPrevisoesKanban();
    for (const card of shell.querySelectorAll('.v545-card[data-v545-card]')) {
      const item = itens.get(card.dataset.v545Card);
      const movivel = Boolean(item && podeMover() && (semAprov || item.review !== 'aprovado') &&
        !['concluida','cancelada'].includes(item.state) && (item.routeId || podeCriarRoteiro()));
      card.setAttribute('draggable', String(movivel && !pendente));
      card.dataset.sgmMovivel = movivel ? '1' : '0';
      card.title = movivel ? 'Arraste esta OT para um dia útil' :
        item?.review==='aprovado'&&!semAprov ? 'Roteiro aprovado: reabra para ajustar a data' :
        !podeMover() ? 'Seu perfil não permite movimentar OT' : 'OT indisponível para movimentação';
      const barra = card.querySelector('.v545-card-actions');
      if (desfazivel(card.dataset.v545Card) && barra && !card.querySelector('[data-sgm-desfazer-ot]')) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'secondary';
        x.dataset.sgmDesfazerOt = card.dataset.v545Card; x.textContent = '✕ Desfazer OT'; barra.append(x);
      }
      if (!semAprov && item && item.review === 'aprovado' && podeCriarRoteiro() && barra && !card.querySelector('[data-sgm-reabrir-abrir]')) {
        const r = document.createElement('button'); r.type = 'button'; r.className = 'secondary';
        r.dataset.sgmReabrirAbrir = item.routeId; r.textContent = '↺ Reabrir roteiro para ajuste'; barra.append(r);
      }
    }
    try { simplificarCartoesKanban(); } catch {}
  }

  function diaUtil(dia) {
    if (!asDay(dia) || weekday(dia) === 0 || weekday(dia) === 6) return false;
    try { if (isClosedDay(dia)) return false; } catch {}
    return true;
  }
  function destino(otId, dia) {
    if (pendente || !diaUtil(dia) || (settings.start && dia < settings.start) || dia < hoje()) return null;
    const item = itens.get(otId);
    if (!item || (!semAprov && item.review === 'aprovado')) return null;
    const doDia = rotasVisiveis.find(r => r.date === dia && r.team === item.team && canonical(r.office) === canonical(item.office));
    if (doDia) {
      // V55.104: sem etapa de aprovação todo roteiro aparece como "Aprovado"; isso não pode impedir
      // levar a OT para um dia que já tem roteiro da mesma equipe/oficina (era o "Kanban não arrasta").
      if (doDia.id === item.routeId || (!semAprov && doDia.review === 'Aprovado')) return null;
      return { dia };
    }
    if (!podeCriarRoteiro()) return null;
    return { dia };
  }

  // Situação de cada OS conforme o banco (roteiros aprovados na janela de execução).
  function aplicarExecucao() {
    if (typeof execution !== 'object') return;
    // Resultados institucionais iguais para Gestor/Supervisor/Encarregado/Secretaria:
    // A consulta operacional pode continuar restrita à oficina para ações, mas
    // nunca pode ocultar conclusões do painel Resumo/Resultados.
    for (const id of resultadosGlobaisAnteriores) {
      if (!resultadosGlobais.has(id) && !encerradas.has(id) && !estados.has(id)) delete execution[id];
    }
    resultadosGlobaisAnteriores = new Set(resultadosGlobais.keys());
    for (const row of resultadosGlobais.values()) {
      const anterior = execution[row.os_id] || {};
      execution[row.os_id] = { ...anterior,
        status: row.status==='concluida'?'Concluída':'Impedida',
        date: row.dia || anterior.date || '' };
    }
    for (const e of encerradas.values()) {
      execution[e.os_id] = { ...execution[e.os_id], status: 'Concluída', date: e.dia || '', hours: 0, responsible: e.por || '',
        notes: (e.tipo === 'executada' ? 'Encerrada pela ficha (feita fora da programação): ' : 'Encerrada pela ficha, sem execução: ') + (e.motivo || '') };
    }
    const impedimentos = { nao_localizada: 'Não localizada', cancelamento_solicitado: 'Cancelamento solicitado' };
    for (const os of estados.values()) {
      const status = os.os_state === 'concluida' ? 'Concluída'
        : os.os_state === 'nao_executada' ? (impedimentos[os.last_situation] ?? 'Impedida')
          : os.last_outcome ? 'Em execução' : 'Programada';
      execution[os.os_id] = { ...execution[os.os_id], status, date: os.last_work_day ?? '',
        notes: os.last_note ?? '', hours: os.last_hours ?? 0, responsible: os.last_responsible ?? '' };
    }
  }
  const podeRegistrar = () => ['Gestor','Supervisor','Encarregado'].includes(papelRotulo);
  window.sgmPodeSolicitarLoteOperacional = (otId, ids) => podeRegistrar() && Array.isArray(ids) && ids.length > 0 &&
    ids.every(id => estados.get(id)?.work_order_id === otId && estados.get(id).os_state !== 'concluida');
  window.sgmEnviarLoteOperacional = ({ workOrderId, ids, status, date, hours, responsible, notes }) => {
    const erro = document.getElementById('v35BulkErr');
    if (lotePendente) return;
    if (!window.sgmPodeSolicitarLoteOperacional(workOrderId, ids)) {
      if (erro) erro.textContent = 'Só é possível registrar OS abertas de OT em roteiro APROVADO. A data do registro não pode ser futura.';
      return;
    }
    const itensOS = [...ids].sort().map(id => estados.get(id));
    const assinatura = JSON.stringify([workOrderId, ids.slice().sort(), status, date, hours, responsible, notes]);
    if (ultimoLote?.assinatura !== assinatura) {
      ultimoLote = { assinatura, requestId: crypto.randomUUID(), workOrderId, status, day: date || hoje(),
        hours, responsible: responsible || '', note: notes || '', revision: itensOS[0].revision,
        items: itensOS.map(x => ({ os_id: x.os_id, os_revision: x.os_revision })) };
    }
    lotePendente = ultimoLote.requestId;
    if (erro) erro.textContent = 'Gravando no banco…';
    const b = document.getElementById('v35BulkApply'); if (b) b.disabled = true;
    enviar({ type: 'SGM_OP_LOTE_OS', lote: { ...ultimoLote, assinatura: undefined } });
  };

  function instalar(pacote, atualizacao = false) {
    if (instalado && !atualizacao) return;
    semAprov = pacote?.semAprovacao === true;
    bancoOS = Array.isArray(pacote?.bancoOS) ? pacote.bancoOS : [];
    rotasOficiais = Array.isArray(pacote?.programacao?.kanban) ? pacote.programacao.kanban : [];
    if (semAprov) aviso = 'Arraste a OT para um dia útil a partir do início. Sem roteiro no dia, ele é criado. Não há etapa de aprovação: o que está programado já vale para a equipe. Tudo é gravado no banco.';
    const x = dados(pacote);
    sdiRecords = x.records;
    estados = x.exec;
    resultadosGlobais = new Map((pacote.resultadosGlobais?.items || []).map(item => [item.os_id,item]));
    geracaoSemana = pacote.geracaoSemana && typeof pacote.geracaoSemana === 'object' ? pacote.geracaoSemana : null;
    rankingOficial = pacote.ranking && typeof pacote.ranking==='object'
      ? pacote.ranking : {registros:[],erro:'Ranking auditado não disponível neste pacote.'};
    // V55.53: OS encerradas pela ficha (lista do banco).
    for (const id of encerradas.keys()) if (typeof execution === 'object') delete execution[id];
    encerradas = new Map((pacote.encerradas || []).filter(e => e && typeof e.os_id === 'string').map(e => [e.os_id, e]));
    planoPorOS = new Map();          // V55.58: dia programado de cada OS (OT não cancelada em roteiro)
    for (const route of pacote.programacao?.kanban || []) for (const ot of route.ot || [])
      if (ot.state !== 'cancelada') for (const id of ot.os_ids || []) planoPorOS.set(id, route.dia);
    aplicarExecucao();
    rotasVisiveis = x.routes;
    v42State.routes = x.routes;
    v42State.assignments = {};
    v42Banner = () => '<div class="v42-notice"><span class="v42-badge">OPERAÇÃO · BANCO</span><span>OT e roteiros vêm do PostgreSQL. Mudanças são gravadas para todos, conforme o seu perfil.</span></div>';
    const primeira = !instalado;
    instalado = true;
    if (primeira) {
      tab = ABA_INICIAL[papelRotulo] ?? 8;
      // No primeiro acesso, abrir a semana operacional, não a escala de dias já encerrados.
      const hojeISO = hoje();
      const base = v545Base();
      const referencia = [0,6].includes(weekday(hojeISO)) ? deslocarDia(inicioDaSemana(hojeISO),7) : inicioDaSemana(hojeISO);
      v545Week = Math.max(0, Math.round((Date.parse(referencia+'T12:00:00Z')-Date.parse(base+'T12:00:00Z'))/604800000));
    }
    pendente = false;
    render();
    decorarKanban();
    if (primeira) {
      new MutationObserver(() => queueMicrotask(decorarKanban)).observe(document.getElementById('content'), { childList: true });
      enviar({ type: 'SGM_OP_PRONTO', ots: Object.keys(x.records).length, roteiros: x.routes.length });
    }
  }

  // Atualiza a prévia sem gravar nada no PostgreSQL.
  document.addEventListener('change', ev => {
    const data = ev.target.closest?.('[data-sgm-plano-inicio]');
    const quantidade = ev.target.closest?.('[data-sgm-plano-semanas]');
    if (!data && !quantidade) return;
    if (pendente || !ehGestor()) return;
    if (data) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data.value) || data.value < hoje()) {
        informar('Escolha uma data atual ou futura para antecipar a programação.', { erro: true }); return;
      }
      sgmPlanoInicio = data.value;
    }
    if (quantidade) sgmPlanoSemanas = Math.min(4, Math.max(1, Number(quantidade.value) || 2));
    document.querySelector('#content .sgm-op-gerar')?.remove();
    decorarPreprogramacao();
  }, true);

  document.addEventListener('click', ev => {
    const botao = ev.target.closest?.('[data-sgm-horizonte-semana]');
    if (!botao) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const semana = botao.dataset.sgmHorizonteSemana;
    const base = v545Base();
    const indice = Math.round((Date.parse(semana + 'T12:00:00Z') - Date.parse(base + 'T12:00:00Z')) / 604800000);
    if (!Number.isFinite(indice)) return;
    v545Week = indice; tab = 22; render();
  }, true);

  document.addEventListener('click', ev => {
    const botao = ev.target.closest?.('[data-sgm-plano-automatico]');
    if (!botao || pendente || !ehGestor()) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    sgmPlanoInicio = '';
    document.querySelector('#content .sgm-op-gerar')?.remove();
    decorarPreprogramacao();
  }, true);

  // Se a página permanecer aberta na virada do dia, atualiza apenas a prévia.
  // Nenhum pedido de criação de OT é disparado automaticamente.
  let sgmDiaHorizonte = hoje();
  setInterval(() => {
    const atual = hoje();
    if (atual === sgmDiaHorizonte) return;
    sgmDiaHorizonte = atual;
    if (pendente || tab !== 22 || sgmPlanoInicio) return;
    document.querySelector('#content .sgm-op-gerar')?.remove();
    decorarPreprogramacao();
  }, 60000);

  // ---- Gerar OT (somente gestor) ----
  document.addEventListener('click', ev => {
    const b=ev.target.closest?.('[data-sgm-gerar-ot]');
    if(!b)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    informar('A criação de OT agora é feita em Planejamento → Banco de OS.');
  }, true);
  // ---- Desfazer OT (somente gestor) ----
  document.addEventListener('click', ev => {
    const umaOT = ev.target.closest?.('[data-sgm-desfazer-ot]');
    const semana = ev.target.closest?.('[data-sgm-desfazer-semana]');
    const salvar = ev.target.closest?.('[data-sgm-desfazer-salvar]');
    const cancelar = ev.target.closest?.('[data-sgm-desfazer-cancelar]');
    if (!umaOT && !semana && !salvar && !cancelar) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (cancelar) { cancelar.closest('.sgm-reabrir-painel')?.remove(); return; }
    if (pendente || !ehGestor()) return;
    if (umaOT) {
      const id = umaOT.dataset.sgmDesfazerOt;
      if (!desfazivel(id)) return;
      painelMotivo(umaOT.closest('.v545-card'), [{ work_order_id: id, revision: itens.get(id).revision }], 'Desfazer esta OT');
      return;
    }
    if (semana) {
      const lista = desfaziveisDaSemana();
      if (!lista.length) return;
      painelMotivo(semana.closest('.sgm-op-gerar'), lista, `Desfazer ${lista.length} OT`);
      return;
    }
    const painel = salvar.closest('.sgm-reabrir-painel');
    const motivo = painel?.querySelector('textarea')?.value.trim() ?? '';
    if (motivo.length < 10) { informar('Informe o motivo (mínimo de 10 caracteres).', { erro: true }); return; }
    let lista = [];
    try { lista = JSON.parse(painel.dataset.sgmDesfazerDados || '[]'); } catch {}
    if (!lista.length) return;
    pendente = true;
    informar(`Desfazendo ${lista.length} OT no banco…`, { processando: true });
    decorarKanban();
    enviar({ type: 'SGM_OP_DESFAZER', itens: lista, motivo });
  }, true);

  // ---- Conferência e finalização administrativa da OT ----
  document.addEventListener('click', async ev => {
    const b = ev.target.closest?.('[data-ot-validate],[data-ot-remove-validation],[data-v557-final],[data-v557-undo]');
    if (!b) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (transicaoPendente) return;
    const { otValidate, otRemoveValidation, v557Final, v557Undo } = b.dataset;
    const id = otValidate || otRemoveValidation || v557Final || v557Undo;
    const ot = sdiRecords[id];
    if (!ot) return;
    const action = otValidate ? 'conferir_ot' : otRemoveValidation ? 'desfazer_conferencia_ot' : v557Final ? 'finalizar_ot' : 'desfazer_finalizacao_ot';
    const label = (otValidate || v557Final) ? (document.getElementById(otValidate ? 'otReviewer' : 'v557By')?.value.trim() ?? '') : '';
    const reference = v557Final ? (document.getElementById('v557Ref')?.value.trim() ?? '') : '';
    if ((otValidate || v557Final) && !label) { uiAlert('Informe o responsável por esta etapa.'); return; }
    if (v557Final && !reference) { uiAlert('Informe a referência da baixa no sistema da UFG.'); return; }
    if (otRemoveValidation && ot.finalizedAt) { uiAlert('Desfaça a finalização antes de desfazer a conferência.'); return; }
    if (otRemoveValidation || v557Undo) {
      transicaoPendente = 'confirmando';
      const ok = await uiConfirm(otRemoveValidation ? 'Desfazer a conferência desta Ordem de Trabalho?' : 'Desfazer a finalização? A OT volta para “Conferida”.');
      transicaoPendente = null;
      if (!ok) return;
    }
    const assinatura = JSON.stringify([id, action, label, reference, ot.revision]);
    if (ultimaTransicao?.assinatura !== assinatura)
      ultimaTransicao = { assinatura, workOrderId: id, action, label, reference, revision: ot.revision, requestId: crypto.randomUUID() };
    transicaoPendente = ultimaTransicao.requestId;
    b.disabled = true;
    enviar({ type: 'SGM_OP_TRANSICAO', transicao: { ...ultimaTransicao, assinatura: undefined } });
  }, true);

  // ---- Reabrir roteiro aprovado ----
  document.addEventListener('click', ev => {
    const abrir = ev.target.closest?.('[data-sgm-reabrir-abrir]');
    const salvar = ev.target.closest?.('[data-sgm-reabrir-salvar]');
    const cancelar = ev.target.closest?.('[data-sgm-reabrir-cancelar]');
    if (!abrir && !salvar && !cancelar) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const card = ev.target.closest('.v545-card[data-v545-card]');
    if (!card) return;
    if (cancelar) { card.querySelector('.sgm-reabrir-painel')?.remove(); return; }
    if (pendente || !podeCriarRoteiro()) return;
    const item = itens.get(card.dataset.v545Card);
    if (!item || item.review !== 'aprovado') return;
    if (abrir) {
      card.querySelector('.sgm-reabrir-painel')?.remove();
      const p = document.createElement('div'); p.className = 'sgm-reabrir-painel';
      const l = document.createElement('label'); l.textContent = 'Justificativa da reabertura (obrigatória)';
      const t = document.createElement('textarea'); t.maxLength = 500; t.rows = 3; t.placeholder = 'Ex.: equipe remanejada para atendimento emergencial.';
      l.append(t);
      const a = document.createElement('div'); a.className = 'sgm-reabrir-acoes';
      const c = document.createElement('button'); c.type = 'button'; c.className = 'secondary'; c.dataset.sgmReabrirCancelar = '1'; c.textContent = 'Cancelar';
      const s = document.createElement('button'); s.type = 'button'; s.className = 'action'; s.dataset.sgmReabrirSalvar = '1'; s.textContent = 'Reabrir roteiro';
      a.append(c, s); p.append(l, a); card.append(p); t.focus();
      return;
    }
    const just = card.querySelector('.sgm-reabrir-painel textarea')?.value.trim() ?? '';
    if (just.length < 10) { informar('Informe a justificativa da reabertura (mínimo de 10 caracteres).', { erro: true }); return; }
    pendente = true;
    informar('Reabrindo roteiro no banco…', { processando: true });
    decorarKanban();
    enviar({ type: 'SGM_OP_REABRIR', reabertura: { routeId: item.routeId, expectedRevision: item.routeRevision, reason: just } });
  }, true);

  // ---- Arrastar OT para um dia ----
  document.addEventListener('dragstart', ev => {
    const card = ev.target.closest?.('.v545-card[data-v545-card]');
    const item = card && itens.get(card.dataset.v545Card);
    if (tab !== 22 || !item || pendente || card.dataset.sgmMovivel !== '1') { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    arrastando = card.dataset.v545Card;
    ev.stopImmediatePropagation(); // Evita que o handler legado faça movimentação apenas local.
    ev.dataTransfer?.setData('text/plain', 'SGM-OT');
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
  }, true);
  document.addEventListener('dragover', ev => {
    const col = ev.target.closest?.('.v545-column[data-v545-drop]');
    const d = col && arrastando ? destino(arrastando, col.dataset.v545Drop) : null;
    if (!d) { ev.stopImmediatePropagation(); return; }
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    col.classList.add('sgm-destino-ativo');
  }, true);
  document.addEventListener('dragleave', ev => {
    const col = ev.target.closest?.('.v545-column[data-v545-drop]');
    if (col && !col.contains(ev.relatedTarget)) col.classList.remove('sgm-destino-ativo');
  }, true);
  document.addEventListener('dragend', () => {
    arrastando = null;
    document.querySelectorAll('.sgm-destino-ativo').forEach(el => el.classList.remove('sgm-destino-ativo'));
  }, true);
  document.addEventListener('drop', ev => {
    const col = ev.target.closest?.('.v545-column[data-v545-drop]');
    const ot = arrastando;
    const d = col && ot ? destino(ot, col.dataset.v545Drop) : null;
    arrastando = null;
    document.querySelectorAll('.sgm-destino-ativo').forEach(el => el.classList.remove('sgm-destino-ativo'));
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (!d) {
      informar(podeCriarRoteiro()
        ? 'Destino indisponível: use um dia útil, a partir de hoje e do início do serviço, cujo roteiro não esteja aprovado.'
        : 'Destino indisponível: o encarregado só remaneja OT já programada para outro dia da mesma semana que já tenha roteiro.', { erro: true });
      return;
    }
    const item = itens.get(ot);
    pendente = true;
    informar('Salvando movimentação no banco…', { processando: true });
    decorarKanban();
    enviar({ type: 'SGM_OP_MOVER_DIA', movimento: { workOrderId: ot, date: d.dia, expectedRevision: item.revision, semRoteiro: !item.routeId } });
  }, true);

  // V55.37 — "Conferir roteiros do 1º dia": só navega para a Agenda daquele dia. O original também
  // gerava programação automática no navegador, o que não vale com o banco.
  document.addEventListener('click', ev => {
    const b = ev.target.closest?.('[data-v47-go-day]');
    if (!b) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    try { v42Day = b.dataset.v47GoDay; v42Team = ''; v42Office = ''; v42Goto(17); } catch {}
  }, true);

  // V55.51 — "Corrigir local / edifício" (Local a confirmar): a janela antiga continua a mesma, mas
  // "Confirmar localidade" grava no banco pela página principal (gestor e supervisor).
  let localOS = null, localPendente = false;
  document.addEventListener('click', ev => {
    const link = ev.target.closest?.('[data-v40-link]');
    if (link) { localOS = link.dataset.v40Link; return; }
    const salvar = ev.target.closest?.('#v40Save');
    if (!salvar) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const erro = document.getElementById('v40Error');
    if (!['Gestor', 'Supervisor'].includes(papelRotulo)) { if (erro) erro.textContent = 'Somente gestor ou supervisor corrigem o local da OS.'; return; }
    if (localPendente || !localOS) return;
    const site = document.getElementById('v40Site')?.value || '', edificio = (document.getElementById('v40Building')?.value || '').trim();
    if (!site) { if (erro) erro.textContent = 'Selecione o campus.'; return; }
    localPendente = true; salvar.disabled = true; if (erro) erro.textContent = 'Gravando no banco…';
    enviar({ type: 'SGM_OP_CORRIGIR_LOCAL', osId: localOS, site, edificio });
  }, true);
  function receberLocal(m) {
    localPendente = false;
    const erro = document.getElementById('v40Error'), b = document.getElementById('v40Save');
    if (b) b.disabled = false;
    if (!m.ok) { if (erro) erro.textContent = String(m.mensagem || 'Não foi possível gravar.'); return; }
    const row = D.rows.find(r => r.id === m.osId);
    if (row && m.proj) Object.assign(row, m.proj);
    try { if (typeof makeFilters === 'function') { F.site = ''; makeFilters(); } } catch {}
    try { render(); } catch {}
    try { if (typeof v40OriginMetric !== 'undefined' && v40OriginMetric !== null && typeof v39OpenMetric === 'function') v39OpenMetric(v40OriginMetric); else document.getElementById('detail')?.classList.add('hidden'); } catch {}
    if (typeof v53Toast === 'function') v53Toast(String(m.mensagem || 'Local gravado.'), { type: 'success' });
  }

  // V55.52 — "Mudar dia" ao lado de cada "Abrir OT" (Ordens de trabalho salvas e outras listas):
  // mesma gravação do arrastar no Kanban, sem precisar achar o cartão.
  function decorarMudarDia() {
    if (!podeMover()) return;
    for (const b of document.querySelectorAll('#content button[data-v42-openot]')) {
      const id = b.dataset.v42Openot, it = itens.get(id), o = sdiRecords[id];
      if (!it || !o || ['concluida', 'cancelada'].includes(it.state) || b.parentElement?.querySelector('[data-sgmm-mover]')) continue;
      const caixa = document.createElement('span'); caixa.className = 'sgm-mudar-dia';
      const dia = document.createElement('input'); dia.type = 'date'; dia.dataset.sgmmDia = id; dia.value = o.date || ''; dia.min = hoje();
      dia.setAttribute('aria-label', 'Novo dia da OT');
      const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'secondary'; bt.dataset.sgmmMover = id; bt.textContent = 'Mudar dia';
      caixa.append(dia, bt); b.after(caixa);
    }
  }
  try {
    const renderAntesMover = render;
    render = function (...args) { const r = renderAntesMover.apply(this, args); try { decorarMudarDia(); } catch (e) { console.error(e); } return r; };
  } catch {}
  document.addEventListener('click', ev => {
    const b = ev.target.closest?.('[data-sgmm-mover]');
    if (!b) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const id = b.dataset.sgmmMover, it = itens.get(id), o = sdiRecords[id];
    const dia = b.parentElement?.querySelector('[data-sgmm-dia]')?.value || '';
    const avisar = (t, ok = false) => { if (typeof v53Toast === 'function') v53Toast(t, ok ? { type: 'success' } : {}); else uiAlert(t); };
    if (!it || !o) return;
    if (pendente) { avisar('Aguarde: gravando a operação anterior…'); return; }
    if (!dia || dia === o.date) { avisar('Escolha um dia diferente do atual.'); return; }
    if (!diaUtil(dia) || dia < hoje() || (settings.start && dia < settings.start)) { avisar('Use um dia útil, a partir de hoje e do início do serviço.'); return; }
    if (!semAprov && it.review === 'aprovado') { avisar('Esta OT está num roteiro já aprovado. Reabra o roteiro do dia no Kanban para mudar a data.'); return; }
    pendente = true; b.disabled = true; informar('Salvando movimentação no banco…', { processando: true });
    avisar('Mudando o dia da OT…');
    enviar({ type: 'SGM_OP_MOVER_DIA', movimento: { workOrderId: id, date: dia, expectedRevision: it.revision, semRoteiro: !it.routeId } });
  }, true);

  // V55.53 — Encerrar OS pela ficha (gestor e supervisor), sem precisar de OT. A gravação passa pela página principal.
  let encerrarPendente = false;
  const dtCurta = d => d ? d.split('-').reverse().join('/') : '';
  function otAbertaDa(osId) {
    for (const [id, o] of Object.entries(sdiRecords || {})) {
      const it = itens.get(id);
      if (it && !['concluida', 'cancelada'].includes(it.state) && (o.rows || []).includes(osId)) return o;
    }
    return null;
  }
  function blocoEncerrar(r) {
    const e = encerradas.get(r.id), ot = otAbertaDa(r.id), pode = Boolean(papelRotulo);   // V55.88: todos os perfis encerram; o banco registra quem foi
    let html = '<div class="sgm-encerrar" data-sgme-os="' + h(r.id) + '"><h3>Encerrar esta OS</h3>';
    if (e) {
      html += `<p class="sgm-encerrar-ok">Encerrada em ${h(dtCurta(e.dia))} por ${h(e.por || '')} (${e.tipo === 'executada' ? 'feita fora da programação' : 'sem execução'}): ${h(e.motivo || '')}</p>`;
      if (ehGestor()) html += '<label>Motivo da reabertura <input type="text" maxlength="500" data-sgme-motivo placeholder="Ex.: encerrada por engano"></label><button type="button" class="secondary" data-sgme-reabrir>Reabrir OS</button>';
    } else if (estados.get(r.id)?.os_state === 'concluida') {
      html += '<p>Esta OS já foi concluída pela OT.</p>';
    } else if (typeof tab !== 'undefined' && tab !== 25) {
      // V55.86: encerrar só em Execução → Finalizar OS, para não haver dois caminhos.
      html += '<p>Para encerrar esta OS, use <b>Finalização → Finalizar OS</b>.</p>';
    } else if (ot && !pode) {
      html += `<p>Esta OS está numa OT aberta (${h(ot.building || ot.title || '')}). Conclua pela página <b>Finalização → Finalizar OT</b> ou dentro da OT.</p>`;
    } else if (pode) {
      // V55.84: OS em OT aberta também pode ser encerrada aqui; ela sai da OT (OT vazia é cancelada).
      if (ot) html += `<p class="sgm-encerrar-ot">Esta OS está na OT <b>${h(ot.building || ot.title || '')}</b>. Ao encerrar, ela <b>sai da OT</b>; se a OT ficar sem nenhuma OS, a OT é cancelada.</p>`;
      html += '<p>Use para OS que não será feita (dados confusos, duplicada, já resolvida, fora do escopo) ou que já foi feita fora da programação. Fica registrado com o seu nome; o gestor pode reabrir.</p>' +
        '<label>Situação <select data-sgme-tipo><option value="sem_execucao">Não será feita</option><option value="executada">Já foi feita</option></select></label>' +
        `<label>Data <input type="date" data-sgme-dia value="${hoje()}" max="${hoje()}"></label>` +
        '<label class="sgm-encerrar-motivo">Motivo (obrigatório) <input type="text" maxlength="500" data-sgme-motivo placeholder="Ex.: OS duplicada da 1035/2026"></label>' +
        '<button type="button" class="action" data-sgme-encerrar>Encerrar OS</button>';
    } else {
      html += '<p>Seu perfil não tem acesso ativo para encerrar OS.</p>';
    }
    return html + '<p class="sgm-encerrar-msg" role="status"></p></div>';
  }
  try {
    const showDetailOriginal = showDetail;
    showDetail = function (r) {
      const out = showDetailOriginal.apply(this, arguments);
      try { const box = document.getElementById('detailbox'); if (r && box && !box.querySelector('.sgm-encerrar')) box.insertAdjacentHTML('beforeend', blocoEncerrar(r)); } catch (e) { console.error(e); }
      return out;
    };
  } catch {}
  document.addEventListener('click', async ev => {
    const b = ev.target.closest?.('[data-sgme-encerrar],[data-sgme-reabrir]');
    if (!b) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const caixa = b.closest('[data-sgme-os]'), msg = caixa?.querySelector('.sgm-encerrar-msg');
    if (!caixa || encerrarPendente) return;
    const osId = caixa.dataset.sgmeOs, row = D.rows.find(x => x.id === osId);
    const motivo = (caixa.querySelector('[data-sgme-motivo]')?.value || '').trim();
    if (motivo.length < 5) { if (msg) msg.textContent = 'Escreva o motivo (pelo menos 5 letras).'; return; }
    if ('sgmeEncerrar' in b.dataset) {
      const tipo = caixa.querySelector('[data-sgme-tipo]')?.value || 'sem_execucao', dia = caixa.querySelector('[data-sgme-dia]')?.value || hoje();
      if (dia > hoje()) { if (msg) msg.textContent = 'A data não pode ser futura.'; return; }
      const naOt = otAbertaDa(osId);
      if (!await uiConfirm(`Encerrar a OS ${row?.req || osId}? Ela sai do passivo e da programação` + (naOt ? ` e da OT ${naOt.building || naOt.title || ''}.` : '.'))) return;
      encerrarPendente = true; b.disabled = true; if (msg) msg.textContent = 'Gravando no banco…';
      enviar({ type: 'SGM_OP_ENCERRAR_OS', osId, tipo, motivo, dia });
    } else {
      encerrarPendente = true; b.disabled = true; if (msg) msg.textContent = 'Gravando no banco…';
      enviar({ type: 'SGM_OP_REABRIR_OS', osId, motivo });
    }
  }, true);
  function receberEncerrar(m) {
    encerrarPendente = false;
    const msg = document.querySelector('#detailbox .sgm-encerrar-msg');
    document.querySelectorAll('[data-sgme-encerrar],[data-sgme-reabrir]').forEach(x => { x.disabled = false; });
    if (!m.ok) { if (msg) msg.textContent = String(m.mensagem || 'Não foi possível gravar.'); return; }
    document.getElementById('detail')?.classList.add('hidden');
    if (typeof v53Toast === 'function') v53Toast(String(m.mensagem || 'Gravado.'), { type: 'success' });
  }

  // V55.56 — a interface antiga, em modo leitura, esconde "Salvar ordem" e trava as caixas das OS.
  // Para o gestor, devolve o botão e libera as OS que não estão em outra ordem (o banco confere ao salvar).
  function liberarPrepararOrdem() {
    if (!ehGestor() || tab !== 15) return;
    const b = document.getElementById('sdiSave');
    if (!b) return;
    b.hidden = false; b.style.display = '';
    document.querySelectorAll('#content .sdi-os-row:not(.sdi-used) .sdi-checkbox').forEach(x => { x.disabled = false; });
    document.querySelectorAll('#content button').forEach(x => { if (/^Selecionar disponíveis/.test(x.textContent.trim())) x.hidden = false; });
  }
  try {
    const renderAntesOrdem = render;
    render = function (...args) { const r = renderAntesOrdem.apply(this, args); try { liberarPrepararOrdem(); } catch (e) { console.error(e); } return r; };
  } catch {}
  // A tela antiga reaplica o "modo leitura" num observador depois de cada render; liberamos logo depois dele.
  try {
    let pendOrdem = false;
    new MutationObserver(() => {
      if (pendOrdem) return; pendOrdem = true;
      setTimeout(() => { pendOrdem = false; try { liberarPrepararOrdem(); } catch (e) { console.error(e); } }, 0);
    }).observe(document.getElementById('content') || document.body, { childList: true, subtree: true });
  } catch (e) { console.error(e); }

  // V55.58 — Resultados: planejado × executado por dia, e lista das OS concluídas no dia escolhido.
  const sgmd = { dia: '', modo: 'dia', equipe: '', oficina: '' };
  const hx = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dBR = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
  const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const diaSem = d => semana[new Date(d + 'T12:00:00Z').getUTCDay()];
  function sgmdDados() {
    // Respeitar todos os filtros principais da página Resultados.
    // O filtro local de equipe/oficina continua sendo um refinamento adicional.
    const linhas = new Map(filtered.filter(isPlanningRow).map(r => [r.id, r]));
    const passa = r => r && (!sgmd.equipe || r.team === sgmd.equipe) && (!sgmd.oficina || r.office === sgmd.oficina);
    const feitas = [], planejadas = [];
    if (typeof execution === 'object') for (const [id, e] of Object.entries(execution)) {
      if (e?.status !== 'Concluída' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) continue;
      const r = linhas.get(id); if (passa(r)) feitas.push({ r, dia: e.date, e });
    }
    for (const [id, dia] of planoPorOS) { const r = linhas.get(id); if (passa(r) && dia) planejadas.push({ r, dia }); }
    return { feitas, planejadas };
  }
  function sgmdPainel() {
    const { feitas, planejadas } = sgmdDados(), hj = hoje();
    const porDia = (lista, d) => lista.filter(x => x.dia === d);
    const limiteFim = (() => { const d = new Date(hj + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); })();
    const limiteIni = (() => { const d = new Date(hj + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 45); return d.toISOString().slice(0, 10); })();
    const marcados = [...feitas, ...planejadas].map(x => x.dia).filter(d => d >= limiteIni && d <= limiteFim).sort();
    if (!marcados.length) return '<section class="panel" id="sgmDiaPanel"><h2>Planejado × executado por dia</h2><div class="empty">Ainda não há OS programadas nem concluídas para mostrar.</div></section>';
    const dias = [];
    for (let d = new Date(marcados[0] + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= marcados.at(-1); d.setUTCDate(d.getUTCDate() + 1)) {
      const k = d.toISOString().slice(0, 10), fds = [0, 6].includes(d.getUTCDay());
      if (!fds || marcados.includes(k)) dias.push(k);
    }
    let accP = 0, accE = 0;
    const serie = dias.map(d => { const p = porDia(planejadas, d).length, e = porDia(feitas, d).length; accP += p; accE += e; return { d, p, e, ap: accP, ae: accE }; });
    const comConclusao = serie.filter(z => z.e > 0).map(z => z.d);
    if (!sgmd.dia || !dias.includes(sgmd.dia)) sgmd.dia = comConclusao.at(-1) || dias.filter(d => d <= hj).at(-1) || dias[0];
    const acum = sgmd.modo === 'acum', vP = z => acum ? z.ap : z.p, vE = z => acum ? z.ae : z.e;
    const W = Math.max(700, dias.length * 46 + 90), H = 260, max = Math.max(1, ...serie.map(z => Math.max(vP(z), vE(z))));
    const x = i => 56 + (W - 86) * (dias.length === 1 ? .5 : i / (dias.length - 1)), y = n => H - 46 - (H - 76) * n / max;
    const grade = [0, .25, .5, .75, 1].map(f => `<line x1="48" y1="${y(max * f)}" x2="${W - 20}" y2="${y(max * f)}" stroke="#dbe4e9"/><text x="42" y="${y(max * f) + 4}" text-anchor="end" fill="#667b89" font-size="11">${Math.round(max * f)}</text>`).join('');
    const linha = (fn, cor, tracej, ate) => { const pts = serie.map((z, i) => ({ z, i })).filter(({ z }) => z.d <= ate);
      return `<polyline fill="none" stroke="${cor}" stroke-width="3" ${tracej ? 'stroke-dasharray="7 5"' : ''} points="${pts.map(({ z, i }) => x(i) + ',' + y(fn(z))).join(' ')}"/>` +
        pts.map(({ z, i }) => `<circle cx="${x(i)}" cy="${y(fn(z))}" r="4.5" fill="${cor}"><title>${dBR(z.d)}: ${fn(z)} OS</title></circle>`).join(''); };
    const sel = dias.indexOf(sgmd.dia);
    const alvos = serie.map((z, i) => `<rect data-sgmd-dia="${z.d}" x="${x(i) - 20}" y="20" width="40" height="${H - 40}" fill="${z.d === sgmd.dia ? '#0067ac' : 'transparent'}" fill-opacity="${z.d === sgmd.dia ? .08 : 0}" style="cursor:pointer"><title>${dBR(z.d)} · planejadas ${vP(z)} · concluídas ${vE(z)}</title></rect>`).join('');
    const rot = serie.map((z, i) => `<text x="${x(i)}" y="${H - 22}" font-size="10" text-anchor="middle" fill="${z.d === sgmd.dia ? '#0b3d63' : '#667b89'}" font-weight="${z.d === sgmd.dia ? 700 : 400}">${dBR(z.d)}</text><text x="${x(i)}" y="${H - 9}" font-size="9" text-anchor="middle" fill="#8a9aa6">${diaSem(z.d)}</text>`).join('');
    const hojeX = dias.includes(hj) ? `<line x1="${x(dias.indexOf(hj))}" y1="20" x2="${x(dias.indexOf(hj))}" y2="${H - 40}" stroke="#c98a00" stroke-dasharray="3 3"/><text x="${x(dias.indexOf(hj)) + 4}" y="30" font-size="10" fill="#c98a00">hoje</text>` : '';
    const svg = `<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" width="100%" style="min-width:${Math.min(W, 900)}px;max-height:300px" role="img" aria-label="Planejado e executado por dia">${grade}${alvos}${hojeX}${linha(vP, '#0067ac', true, dias.at(-1))}${linha(vE, '#008c83', false, hj)}${rot}</svg></div>`;
    const equipes = [...new Set(D.rows.map(r => r.team).filter(Boolean))].sort(), oficinas = [...new Set(D.rows.map(r => r.office).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const opt = (lista, v) => '<option value="">Todas</option>' + lista.map(o => `<option ${o === v ? 'selected' : ''}>${hx(o)}</option>`).join('');
    const z = serie[sel] || { p: 0, e: 0 };
    const feitasDia = porDia(feitas, sgmd.dia).sort((a, b) => (a.r.team + a.r.office + a.r.building).localeCompare(b.r.team + b.r.office + b.r.building, 'pt-BR'));
    const abertasDia = porDia(planejadas, sgmd.dia).filter(x => !feitas.some(f => f.r.id === x.r.id));
    const noPlano = feitasDia.filter(f => planoPorOS.get(f.r.id) === sgmd.dia).length;
    const como = f => encerradas.has(f.r.id) ? 'Encerrada pela ficha' : 'Baixa na OT';
    const tab = (lista, cols, fn) => lista.length ? `<div class="v42-tablewrap" style="max-height:420px;overflow:auto"><table class="v42-table"><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${lista.map(fn).join('')}</tbody></table></div>` : '<div class="sub">Nenhuma OS.</div>';
    const linkOS = r => `<button type="button" class="link" data-sgmd-os="${hx(r.id)}">${hx(r.req)}</button>`;
    const chips = comConclusao.slice(-10).reverse().map(d => `<button type="button" class="${d === sgmd.dia ? 'action' : 'secondary'}" data-sgmd-dia="${d}" style="padding:4px 10px">${dBR(d)} · ${porDia(feitas, d).length}</button>`).join(' ');
    return `<section class="panel" id="sgmDiaPanel"><h2>Planejado × executado por dia</h2>
      <div class="row space" style="gap:12px;align-items:flex-end;flex-wrap:wrap">
        <div class="field"><label for="sgmdEquipe">Equipe</label><select id="sgmdEquipe">${opt(equipes, sgmd.equipe)}</select></div>
        <div class="field"><label for="sgmdOficina">Oficina</label><select id="sgmdOficina">${opt(oficinas, sgmd.oficina)}</select></div>
        <div class="field"><label for="sgmdDia">Dia</label><input type="date" id="sgmdDia" value="${sgmd.dia}"></div>
        <div class="row" style="gap:6px"><button type="button" data-sgmd-modo="dia" class="${acum ? 'secondary' : 'action'}">Por dia</button><button type="button" data-sgmd-modo="acum" class="${acum ? 'action' : 'secondary'}">Acumulado</button></div>
      </div>
      <div class="perf-legend"><span><i style="background:#0067ac"></i> Planejado — OS programadas para o dia (tracejado)</span><span><i style="background:#008c83"></i> Executado — OS concluídas no dia</span></div>
      ${svg}<small>Clique num dia do gráfico para ver as OS. Planejado = OS em OT programada para o dia; conta a programação atual.</small>
      ${chips ? `<div style="margin:10px 0 4px"><strong style="font-size:12px">Dias com OS concluídas:</strong> ${chips}</div>` : ''}
      <h3 style="margin-top:14px">${dBR(sgmd.dia)} (${diaSem(sgmd.dia)}) — ${feitasDia.length} concluída(s) · ${z.p} planejada(s)${feitasDia.length ? ` · ${noPlano} estavam programadas para o dia` : ''}</h3>
      ${tab(feitasDia, ['OS', 'Edifício', 'Equipe · oficina', 'Como foi fechada', 'Programada para', 'Responsável / observação'], f => `<tr><td>${linkOS(f.r)}</td><td>${hx(f.r.building)}</td><td>${hx(f.r.team)} · ${hx(f.r.office)}</td><td>${como(f)}</td><td>${planoPorOS.get(f.r.id) ? dBR(planoPorOS.get(f.r.id)) : 'Fora da programação'}</td><td><small>${hx(f.e.responsible || '')}${f.e.notes ? ' — ' + hx(String(f.e.notes).slice(0, 140)) : ''}</small></td></tr>`)}
      <details class="perf-details" ${abertasDia.length && sgmd.dia <= hj ? '' : ''}><summary>Planejadas para ${dBR(sgmd.dia)} e ainda não concluídas (${abertasDia.length})</summary>
      ${tab(abertasDia, ['OS', 'Edifício', 'Equipe · oficina', 'Situação'], f => `<tr><td>${linkOS(f.r)}</td><td>${hx(f.r.building)}</td><td>${hx(f.r.team)} · ${hx(f.r.office)}</td><td>${hx(execution?.[f.r.id]?.status || 'Programada')}</td></tr>`)}</details>
    </section>`;
  }
  // V55.61 — Dashboard gerencial de Resultados: somente apresentação.
  // Reutiliza os indicadores oficiais do módulo e o comparativo diário,
  // sem modificar o cálculo, registros, filtros institucionais ou permissões.

  // V55.61: três visuais resumidos extraídos do MESMO recorte do painel oficial.
  // Os denominadores preservam performanceView(filtered), evitando misturar
  // o balanço de referência (100) com OS encerradas fora do recorte (118).
  function sgmrRenderVisuals() {
    if (tab !== 11) return null;
    const registros = filtered.filter(isPlanningRow);
    const asof = performanceAsOf || localToday();
    const total = registros.length;
    const concluidas = registros.filter(r => perfClosed(r, asof));
    const emExecucao = registros.filter(r => !perfClosed(r, asof) && executionStatus(r) === 'Em execução');
    const impedidas = registros.filter(r => !perfClosed(r, asof) &&
      !['Programada', 'Em execução', 'Concluída'].includes(executionStatus(r)));
    const pendentes = Math.max(0, total - concluidas.length - emExecucao.length - impedidas.length);
    const proporcao = n => total ? (100 * n / total) : 0;
    const fmtN = n => Number(n).toLocaleString('pt-BR');
    const fmtPct = (n, d) => d ? (100 * n / d).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
    const classes = [
      { label: 'Concluídas', n: concluidas.length, cor: '#13978b' },
      { label: 'Em execução', n: emExecucao.length, cor: '#2d83ba' },
      { label: 'Impedidas', n: impedidas.length, cor: '#e4a34f' },
      { label: 'Demais pendentes', n: pendentes, cor: '#e1e9ef' }
    ];
    let inicio = 0;
    const trechos = classes.map(c => {
      const fim = inicio + proporcao(c.n);
      const trecho = c.cor + ' ' + inicio + '% ' + fim + '%';
      inicio = fim;
      return trecho;
    }).join(', ');
    const dadosEquipe = ['Equipe 1','Equipe 2'].map(nome => {
      const rs = registros.filter(r => r.team === nome);
      return { nome, total: rs.length, concluidas: rs.filter(r => perfClosed(r, asof)).length };
    });
    const oficinas = [...new Set(registros.map(r => r.office).filter(Boolean))].map(nome => {
      const rs = registros.filter(r => r.office === nome);
      return { nome, total: rs.length, concluidas: rs.filter(r => perfClosed(r, asof)).length };
    }).sort((a,b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'));
    const e = v => hx(v);
    const segmento = classes.map(c =>
      "<div class='sgmr-legend-item'><span class='sgmr-legend-label'><i class='sgmr-legend-swatch' style='background:"+
      c.cor + "'></i>" + e(c.label) + "</span><strong>" + fmtN(c.n) + "</strong></div>"
    ).join('');
    const equipeHTML = dadosEquipe.map(t =>
      "<div class='sgmr-team-block'><div class='sgmr-team-top'><span>" + e(t.nome) +
      "</span><span>" + fmtPct(t.concluidas,t.total) + "</span></div><div class='sgmr-track'><span class='sgmr-fill' style='width:" +
      (t.total ? 100*t.concluidas/t.total : 0) + "%'></span></div><div class='sgmr-team-meta'>" +
      fmtN(t.concluidas) + " concluídas de " + fmtN(t.total) + " OS no recorte</div></div>"
    ).join('');
    const oficinaHTML = oficinas.map(o =>
      "<div class='sgmr-office'><div class='sgmr-office-top'><span title='" + e(o.nome) + "'>" + e(o.nome) +
      "</span><b>" + fmtN(o.concluidas) + " / " + fmtN(o.total) +
      "</b></div><div class='sgmr-track'><span class='sgmr-fill' style='width:" +
      (o.total ? 100*o.concluidas/o.total : 0) + "%'></span></div></div>"
    ).join('');
    const section = document.createElement('div');
    section.id = 'sgmrVisuals';
    section.className = 'sgmr-viz-grid';
    section.innerHTML =
      "<section class='sgmr-viz-card'><h3>Situação das ordens de serviço</h3><p class='sgmr-viz-sub'>Distribuição das OS no recorte selecionado · até a data de corte</p>" +
      "<div class='sgmr-donut-wrap'><div class='sgmr-donut' role='img' aria-label='Concluídas: " + fmtN(concluidas.length) +
      "; em execução: " + fmtN(emExecucao.length) + "; impedidas: " + fmtN(impedidas.length) +
      "; demais pendentes: " + fmtN(pendentes) +
      "'><div class='sgmr-donut-center'><strong>" + fmtPct(concluidas.length,total) +
      "</strong><span>concluídas</span></div></div><div class='sgmr-legend'>" + segmento +
      "</div></div></section>" +
      "<section class='sgmr-viz-card'><h3>Desempenho por equipe</h3><p class='sgmr-viz-sub'>Percentual de conclusão dentro do recorte de resultados</p>" +
      equipeHTML +
      "<div class='sgmr-team-foot'>A comparação considera OS vinculadas às respectivas equipes, não quantidade de funcionários ou horas trabalhadas.</div></section>" +
      "<section class='sgmr-viz-card sgmr-offices'><h3>Execução por oficina</h3><p class='sgmr-viz-sub'>OS concluídas / total de OS por especialidade. Barras representam o percentual concluído.</p><div class='sgmr-office-grid'>" +
      (oficinaHTML || "<p class='sgmr-viz-sub'>Sem OS no recorte atual.</p>") +
      "</div></section>";
    section.querySelector('.sgmr-donut').style.background = total
      ? 'conic-gradient(' + trechos + ')' : '#e7edf1';
    return section;
  }
  function sgmdDashboard() {
    if (tab !== 11) return;
    const content = document.getElementById('content');
    if (!content) return;
    if (!document.getElementById('sgmResultStyle')) {
      const style = document.createElement('style');
      style.id = 'sgmResultStyle';
      style.textContent = `
        #content.sgm-results-ui{--sgmr-blue:#175b89;--sgmr-navy:#143a55;--sgmr-green:#147968;--sgmr-line:#e2e9f0}
        #content.sgm-results-ui .sgmr-hero{margin:10px 0 20px;padding:25px 28px;border-radius:17px;background:linear-gradient(115deg,#123653 0%,#174e73 64%,#206d81 100%);color:#fff;box-shadow:0 12px 26px rgba(20,58,85,.13);position:relative;overflow:hidden}
        #content.sgm-results-ui .sgmr-hero:after{content:'';position:absolute;right:-75px;top:-120px;width:310px;height:310px;border-radius:50%;border:55px solid rgba(255,255,255,.045);pointer-events:none}
        #content.sgm-results-ui .sgmr-eyebrow{font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:750;color:#b7e4ea;margin-bottom:10px}
        #content.sgm-results-ui .sgmr-headrow{display:flex;justify-content:space-between;align-items:flex-end;gap:18px;flex-wrap:wrap}
        #content.sgm-results-ui .sgmr-hero h2{font-size:clamp(23px,3vw,34px);line-height:1.17;margin:0 0 8px;font-weight:760;letter-spacing:-.8px;color:#fff}
        #content.sgm-results-ui .sgmr-hero p{font-size:13px;color:#dbe8f0;line-height:1.55;max-width:690px;margin:0}
        #content.sgm-results-ui .sgmr-cut{border:1px solid rgba(255,255,255,.25);border-radius:12px;background:rgba(255,255,255,.08);padding:10px 14px;min-width:135px;position:relative;z-index:1}
        #content.sgm-results-ui .sgmr-cut small{display:block;color:#b7d5e1;margin-bottom:4px;font-size:11px}
        #content.sgm-results-ui .sgmr-cut strong{display:block;font-size:17px;font-variant-numeric:tabular-nums;color:white}
        #content.sgm-results-ui>.kpis{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px!important;margin:0 0 20px}
        #content.sgm-results-ui>.kpis .kpi{min-width:0;padding:18px 19px;background:#fff;border:1px solid var(--sgmr-line);border-radius:13px;box-shadow:0 3px 13px rgba(20,58,85,.035);position:relative;overflow:hidden}
        #content.sgm-results-ui>.kpis .kpi:before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:#92abbc}
        #content.sgm-results-ui>.kpis .kpi:nth-child(1):before{background:#188877}
        #content.sgm-results-ui>.kpis .kpi:nth-child(2):before{background:#d48b36}
        #content.sgm-results-ui>.kpis .kpi:nth-child(3):before{background:#2f7fa7}
        #content.sgm-results-ui>.kpis .kpi .label{font-size:12px;letter-spacing:.1px;color:#657786;font-weight:650;margin-bottom:10px}
        #content.sgm-results-ui>.kpis .kpi strong{display:block;color:#183e58;font-weight:790;font-size:clamp(24px,2.4vw,33px);letter-spacing:-.6px;line-height:1.15;font-variant-numeric:tabular-nums}
        #content.sgm-results-ui>.kpis .kpi small{display:block;font-size:11px;color:#708291;line-height:1.5;margin-top:8px}
        #content.sgm-results-ui>section.panel{border:1px solid var(--sgmr-line);border-radius:15px;background:#fff;box-shadow:0 4px 16px rgba(20,58,85,.035);padding:22px 23px;margin:0 0 18px}
        #content.sgm-results-ui>section.panel>h2{color:#173c57;font-size:19px;letter-spacing:-.3px;margin:0 0 15px}
        #content.sgm-results-ui #sgmDiaPanel{border-top:4px solid #237e91}
        #content.sgm-results-ui #sgmDiaPanel .row.space{background:#f6f9fb;border:1px solid #e4ebef;padding:14px 16px;border-radius:11px}
        #content.sgm-results-ui #sgmDiaPanel svg{background:#fff;border-radius:8px}
        #content.sgm-results-ui #sgmDiaPanel .perf-legend{margin:14px 0}
        #content.sgm-results-ui .perf-card{border:1px solid #e1e9ee;border-radius:12px;background:#fbfdff;padding:17px}
        #content.sgm-results-ui .perf-card>strong{color:#214a66;font-size:14px}
        #content.sgm-results-ui .perf-grid{gap:14px}
        #content.sgm-results-ui .v42-tablewrap{border-radius:10px;border:1px solid #e5ecf0}
        #content.sgm-results-ui .sgmr-reference{border:1px solid #d7e5ec;border-radius:14px;background:#f8fafc;padding:0 20px;margin:9px 0 18px}
        #content.sgm-results-ui .sgmr-reference>summary{padding:17px 4px;cursor:pointer;color:#1c4c6a;font-size:14px;font-weight:750;list-style-position:inside}
        #content.sgm-results-ui .sgmr-reference[open]>summary{border-bottom:1px solid #e2ebf0}
        #content.sgm-results-ui .sgmr-reference>section.panel{padding:20px 0;border:0;box-shadow:none;margin:0;background:transparent}
        #content.sgm-results-ui .sgmr-reference>section.panel h2{display:none}
        #content.sgm-results-ui .sgmr-balance-fold>#v549-balance{margin:6px 0 20px}
        #content.sgm-results-ui .sgmr-balance-fold .v549-overview{border:0;box-shadow:none}
        #content.sgm-results-ui .sgmr-viz-grid+.sgmr-viz-grid{display:none}
        #content.sgm-results-ui .sgmr-notice{font-size:12px;color:#667d8d;margin:-8px 2px 17px;line-height:1.5}

        #content.sgm-results-ui .sgmr-viz-grid{display:grid;grid-template-columns:minmax(320px,1fr) minmax(320px,1.15fr);gap:16px;margin:0 0 19px}
        #content.sgm-results-ui .sgmr-viz-card{background:#fff;border:1px solid #dfE7ef;border-radius:17px;box-shadow:0 7px 24px rgba(15,43,68,.055);padding:22px 23px;min-width:0}
        #content.sgm-results-ui .sgmr-viz-card h3{font-size:18px;letter-spacing:-.35px;color:#173c57;margin:0 0 5px;font-weight:760}
        #content.sgm-results-ui .sgmr-viz-sub{color:#718596;font-size:11.5px;line-height:1.5;margin:0 0 19px}
        #content.sgm-results-ui .sgmr-donut-wrap{display:flex;align-items:center;justify-content:center;gap:30px;flex-wrap:wrap}
        #content.sgm-results-ui .sgmr-donut{width:190px;height:190px;border-radius:50%;position:relative;flex-shrink:0;background:#e8eef2;box-shadow:inset 0 0 0 1px rgba(0,0,0,.035)}
        #content.sgm-results-ui .sgmr-donut:before{content:'';position:absolute;inset:26px;border-radius:50%;background:#fff}
        #content.sgm-results-ui .sgmr-donut-center{position:absolute;inset:30px;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:1;gap:4px}
        #content.sgm-results-ui .sgmr-donut-center strong{font-size:31px;letter-spacing:-1px;color:#133c58;line-height:1;font-variant-numeric:tabular-nums}
        #content.sgm-results-ui .sgmr-donut-center span{font-size:11px;color:#7b8c9a;font-weight:650}
        #content.sgm-results-ui .sgmr-legend{min-width:170px;flex:1;max-width:290px;display:flex;flex-direction:column;gap:12px}
        #content.sgm-results-ui .sgmr-legend-item{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;color:#5a6e7f}
        #content.sgm-results-ui .sgmr-legend-label{display:flex;align-items:center;gap:9px;min-width:0}
        #content.sgm-results-ui .sgmr-legend-swatch{width:10px;height:10px;display:inline-block;border-radius:3px;flex-shrink:0}
        #content.sgm-results-ui .sgmr-legend-item strong{font-size:13px;color:#1c425d;font-variant-numeric:tabular-nums}
        #content.sgm-results-ui .sgmr-team-block{margin:18px 0 21px}
        #content.sgm-results-ui .sgmr-team-top{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;color:#2b5068;font-weight:750;margin-bottom:9px}
        #content.sgm-results-ui .sgmr-team-top span:last-child{color:#157a72;font-variant-numeric:tabular-nums}
        #content.sgm-results-ui .sgmr-track{height:12px;border-radius:8px;overflow:hidden;background:#e7eef3}
        #content.sgm-results-ui .sgmr-fill{height:100%;display:block;border-radius:8px;background:linear-gradient(90deg,#148e89,#4fb6aa);min-width:0;max-width:100%}
        #content.sgm-results-ui .sgmr-team-meta{font-size:11px;color:#778b9a;margin-top:8px}
        #content.sgm-results-ui .sgmr-team-foot{padding-top:13px;border-top:1px solid #edf0f4;color:#718596;font-size:11px;line-height:1.45}
        #content.sgm-results-ui .sgmr-offices{grid-column:1/-1}
        #content.sgm-results-ui .sgmr-office-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px 24px}
        #content.sgm-results-ui .sgmr-office-top{display:flex;justify-content:space-between;gap:12px;font-size:12px;margin-bottom:8px}
        #content.sgm-results-ui .sgmr-office-top span{font-weight:650;color:#30516a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        #content.sgm-results-ui .sgmr-office-top b{color:#1c6376;white-space:nowrap;font-variant-numeric:tabular-nums}
        #content.sgm-results-ui .sgmr-offices .sgmr-track{height:9px}
        #content.sgm-results-ui .sgmr-offices .sgmr-fill{background:linear-gradient(90deg,#2c78a0,#35a9b1)}
        #content.sgm-results-ui .sgmr-offices .sgmr-viz-sub{margin-bottom:15px}


        /* V55.62 — Modo Apresentação com 5 seções de conteúdo real. */
        body.sgmr-presenting{overflow:hidden!important}
        body.sgmr-presenting #content.sgm-results-ui{position:fixed!important;inset:0!important;z-index:2147483600!important;
          width:100%!important;max-width:none!important;height:100dvh!important;overflow:auto!important;margin:0!important;
          padding:88px clamp(16px,3vw,58px) 30px!important;border-radius:0!important;background:#eff5f9!important}
        body.sgmr-presenting #content.sgm-results-ui>.sgmr-presentation-toolbar{position:fixed;top:0;left:0;right:0;z-index:2147483601;
          min-height:70px;padding:12px clamp(16px,3vw,58px);display:flex;gap:12px;align-items:center;flex-wrap:wrap;
          background:#0b304b;color:#fff;box-shadow:0 3px 15px rgba(6,33,50,.2)}
        body.sgmr-presenting .sgmr-slide-brand{font-size:12px;font-weight:800;letter-spacing:1.1px;color:#a8d9e5}
        body.sgmr-presenting .sgmr-slide-name{font-size:16px;font-weight:800;flex:1;min-width:220px}
        body.sgmr-presenting .sgmr-slide-index{font-size:12px;color:#c6dce5;min-width:40px}
        body.sgmr-presenting .sgmr-presentation-toolbar button{border:1px solid #7399ac;background:#194d68;color:white;border-radius:9px;
          padding:10px 13px;font-weight:750;cursor:pointer}
        body.sgmr-presenting .sgmr-presentation-toolbar button:hover:not(:disabled){background:#27748d}
        body.sgmr-presenting .sgmr-presentation-toolbar button:disabled{opacity:.35;cursor:default}
        body.sgmr-presenting #content.sgm-results-ui > :not([data-sgmr-slide]):not(.sgmr-presentation-toolbar){display:none!important}
        body.sgmr-presenting #content.sgm-results-ui > [data-sgmr-slide]:not(.sgmr-slide-active){display:none!important}
        body.sgmr-presenting #content.sgm-results-ui > .sgmr-slide-active{display:block!important;width:100%!important;
          max-width:1600px!important;margin:0 auto 20px!important}
        body.sgmr-presenting #content.sgm-results-ui > .sgmr-top-kpis.sgmr-slide-active{display:grid!important}
        body.sgmr-presenting #content.sgm-results-ui > .sgmr-viz-grid.sgmr-slide-active{display:grid!important}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-viz-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-viz-card h3{font-size:clamp(19px,2vw,27px)}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-kpi-card strong{font-size:clamp(34px,4vw,62px)}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-donut{width:245px;height:245px}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-donut:before{inset:34px}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-donut-center{inset:38px}
        body.sgmr-presenting #content.sgm-results-ui #sgmDiaPanel svg{max-height:56vh}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-feature-panel{padding:24px!important}
        @media(max-width:920px){
          body.sgmr-presenting #content.sgm-results-ui{padding-top:125px!important}
          body.sgmr-presenting #content.sgm-results-ui .sgmr-viz-grid{grid-template-columns:1fr}
        }
        @media(max-width:630px){
          body.sgmr-presenting #content.sgm-results-ui{padding-top:165px!important}
          body.sgmr-presenting .sgmr-slide-name{min-width:100%;order:2}
          body.sgmr-presenting #content.sgm-results-ui .sgmr-donut{width:175px;height:175px}
          body.sgmr-presenting #content.sgm-results-ui .sgmr-donut:before{inset:24px}
          body.sgmr-presenting #content.sgm-results-ui .sgmr-donut-center{inset:29px}
        }
        /* V55.61b — linguagem visual para apresentação executiva */
        #content.sgm-results-ui{background:linear-gradient(180deg,#eef4f8 0%,#f7fafc 260px,#f6f9fc 100%);padding:8px 12px 28px;border-radius:18px}
        #content.sgm-results-ui .sgmr-hero{margin:0 0 14px;min-height:158px;padding:28px 32px;background:linear-gradient(114deg,#082940 0%,#0c4165 47%,#11697a 100%);border:1px solid rgba(255,255,255,.08);box-shadow:0 16px 36px rgba(9,45,70,.17)}
        #content.sgm-results-ui .sgmr-hero h2{font-size:clamp(28px,3.5vw,42px);max-width:750px;font-weight:800;letter-spacing:-1.2px}
        #content.sgm-results-ui .sgmr-hero .sgmr-eyebrow{letter-spacing:2.2px;color:#a2d7d6}
        #content.sgm-results-ui .sgmr-present-btn{border:1px solid #b3d9e1;border-radius:10px;padding:11px 17px;background:rgba(255,255,255,.13);color:white;font-weight:700;cursor:pointer;position:relative;z-index:2}
        #content.sgm-results-ui .sgmr-present-btn:hover{background:rgba(255,255,255,.23)}
        #content.sgm-results-ui>.sgmr-top-kpis{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:12px!important;margin:0 0 18px!important}
        #content.sgm-results-ui .sgmr-kpi-card{background:white;text-align:left;position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:3px;border:1px solid #dfE7ee;border-radius:14px;padding:20px 21px 16px;min-height:157px;cursor:pointer;box-shadow:0 6px 17px rgba(10,50,72,.055);transition:transform .16s,box-shadow .16s}
        #content.sgm-results-ui .sgmr-kpi-card:hover{transform:translateY(-3px);box-shadow:0 13px 24px rgba(10,50,72,.12)}
        #content.sgm-results-ui .sgmr-kpi-label{text-transform:uppercase;font-size:11px;letter-spacing:1px;color:#647d90;font-weight:800;max-width:85%}
        #content.sgm-results-ui .sgmr-kpi-card strong{font-size:clamp(27px,3.4vw,44px);font-weight:830;letter-spacing:-1.2px;line-height:1.15;color:#123b59;margin:9px 0 1px}
        #content.sgm-results-ui .sgmr-kpi-card small{font-size:11px;color:#708899;line-height:1.45}
        #content.sgm-results-ui .sgmr-kpi-action{font-size:11px;font-weight:750;color:#146c89;margin-top:auto;padding-top:9px}
        #content.sgm-results-ui .sgmr-kpi-icon{position:absolute;right:16px;top:16px;display:grid;place-items:center;width:33px;height:33px;border-radius:9px;background:#e8f3f5;color:#167c85;font-size:17px;font-weight:900}
        #content.sgm-results-ui .sgmr-kpi-0{background:linear-gradient(135deg,#0b3655,#145b83);border-color:#1d5e7e}
        #content.sgm-results-ui .sgmr-kpi-0 strong,#content.sgm-results-ui .sgmr-kpi-0 .sgmr-kpi-label,#content.sgm-results-ui .sgmr-kpi-0 small,#content.sgm-results-ui .sgmr-kpi-0 .sgmr-kpi-action{color:#fff}
        #content.sgm-results-ui .sgmr-kpi-0 .sgmr-kpi-icon{background:rgba(255,255,255,.14);color:#fff}
        #content.sgm-results-ui .sgmr-kpi-2{background:#eff9f6;border-color:#c7e8df}
        #content.sgm-results-ui .sgmr-kpi-2 strong{color:#086b59}
        #content.sgm-results-ui .sgmr-kpi-3{background:#fffaf3;border-color:#f0e2ca}
        #content.sgm-results-ui .sgmr-kpi-3 strong{color:#9c6224}
        #content.sgm-results-ui .sgmr-viz-grid{gap:14px}
        #content.sgm-results-ui .sgmr-viz-card{border-radius:16px;box-shadow:0 6px 24px rgba(20,58,85,.055)}
        #content.sgm-results-ui .sgmr-viz-card h3{font-size:19px;font-weight:790}
        #content.sgm-results-ui #sgmDiaPanel{border-top:0;border-left:5px solid #0d8992}
        #content.sgm-results-ui .sgmr-feature-panel>h2{font-size:21px!important;font-weight:800!important;padding-bottom:11px;border-bottom:1px solid #e7edf1}
        #content.sgm-results-ui .sgmr-show-buildings,#content.sgm-results-ui .sgmr-show-team-office{display:block;margin:16px auto 4px;padding:10px 20px;border-radius:9px;font-weight:750;cursor:pointer}
        #content.sgm-results-ui .sgmr-buildings-panel:not(.sgmr-all-buildings) .sgmr-row-extra{display:none}
        #content.sgm-results-ui .sgmr-team-office-panel:not(.sgmr-all-team-office) .sgmr-card-extra{display:none}
        #content.sgm-results-ui .sgmr-building-table{max-height:none!important;overflow:visible!important}
        #content.sgm-results-ui .sgmr-team-office-panel .perf-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
        #content.sgm-results-ui .sgmr-team-office-panel .perf-card{padding:13px 15px;background:#f9fcfd;border-radius:11px}
        #content.sgm-results-ui .sgmr-team-office-panel .perf-card>strong{font-size:12px}
        #content.sgm-results-ui .sgmr-team-office-panel .perf-mini{font-size:10px}
        body.sgmr-presenting #content.sgm-results-ui{font-size:105%}
        body.sgmr-presenting #content.sgm-results-ui .sgmr-hero{min-height:185px}
        body.sgmr-presenting .nav{display:none!important}
        body.sgmr-presenting header{display:none!important}
        @media(max-width:1050px){#content.sgm-results-ui>.sgmr-top-kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important}#content.sgm-results-ui .sgmr-team-office-panel .perf-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:620px){#content.sgm-results-ui>.sgmr-top-kpis{grid-template-columns:1fr!important}#content.sgm-results-ui .sgmr-team-office-panel .perf-grid{grid-template-columns:1fr}#content.sgm-results-ui{padding:5px}#content.sgm-results-ui .sgmr-present-btn{width:100%}}
        @media(prefers-reduced-motion:reduce){#content.sgm-results-ui .sgmr-kpi-card{transition:none}#content.sgm-results-ui .sgmr-kpi-card:hover{transform:none}}
        @media(max-width:980px){#content.sgm-results-ui .sgmr-viz-grid{grid-template-columns:1fr}}
        @media(max-width:650px){#content.sgm-results-ui .sgmr-viz-card{padding:18px 16px}#content.sgm-results-ui .sgmr-office-grid{grid-template-columns:1fr}#content.sgm-results-ui .sgmr-donut{width:158px;height:158px}#content.sgm-results-ui .sgmr-donut:before{inset:23px}#content.sgm-results-ui .sgmr-donut-center{inset:28px}}
        @media(max-width:920px){#content.sgm-results-ui>.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:620px){#content.sgm-results-ui .sgmr-hero{padding:20px 18px}#content.sgm-results-ui>.kpis{grid-template-columns:1fr}#content.sgm-results-ui>section.panel{padding:17px 14px}#content.sgm-results-ui .sgmr-headrow{align-items:flex-start}}
        @media print{#content.sgm-results-ui .sgmr-hero{background:#123653!important;color:#fff!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}#content.sgm-results-ui .sgmr-reference{display:none}}
      `;
      document.head.appendChild(style);
    }
    content.classList.add('sgm-results-ui');
    const panels = [...content.querySelectorAll(':scope > section.panel')];
    const nome = el => el?.querySelector('h2')?.textContent?.trim();
    // V55.61d: limpeza robusta dos três blocos que não farão parte da tela
    // executiva. Abrange painéis diretos, wrappers e detalhes recolhidos.
    const removerBlocosSecundarios = () => {
      content.querySelectorAll('summary,h2,h3').forEach(titulo => {
        const texto = (titulo.textContent || '').replace(/\\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
        const alvo = texto.includes('evolução da retomada') ||
          texto.includes('referência de acompanhamento') ||
          texto.includes('balanço detalhado do saldo') ||
          texto.includes('balanço histórico detalhado');
        if (!alvo) return;
        const bloco = titulo.closest('details') || titulo.closest('section.panel') || titulo.parentElement;
        if (bloco && bloco !== content) bloco.remove();
      });
      content.querySelectorAll('.sgmr-reference,.sgmr-balance-fold,#v549-balance').forEach(el => el.remove());
    };
    removerBlocosSecundarios();
    // Mantém a função disponível para a segunda passagem, após a composição visual.
    if (content.querySelector('.sgmr-hero')) return;
    const kpis = content.querySelector(':scope > .kpis');
    const diario = content.querySelector('#sgmDiaPanel');
    const equipe = panels.find(el => nome(el) === 'Desempenho por equipe e oficina');
    const edificios = panels.find(el => (nome(el) || '').startsWith('Avanço por edifício'));
    const hero = document.createElement('div');
    hero.className = 'sgmr-hero';
    hero.innerHTML = '<div class="sgmr-eyebrow">SGM · SEINFRA / UFG</div><div class="sgmr-headrow"><div><h2>Resultados da manutenção</h2><p>Visão gerencial de execução, produtividade e pendências por equipe, oficina e edifício. Indicadores referentes ao recorte exibido nesta página.</p></div><div class="sgmr-cut"><small>Data de corte</small><strong></strong></div></div>';
    const diaCorte = document.querySelector('#perfAsOf')?.value || hoje();
    const corte = hero.querySelector('.sgmr-cut strong');
    if (corte) corte.textContent = /^\d{4}-\d{2}-\d{2}$/.test(diaCorte)
      ? diaCorte.slice(8, 10) + '/' + diaCorte.slice(5, 7) + '/' + diaCorte.slice(0, 4) : '—';
    const primeiro = kpis || diario || equipe || edificios;
    if (primeiro) primeiro.before(hero); else content.appendChild(hero);
    if (kpis) content.appendChild(kpis);
    const visual = sgmrRenderVisuals();
    if (visual) content.appendChild(visual);
    if (diario) content.appendChild(diario);
    if (equipe) content.appendChild(equipe);
    if (edificios) content.appendChild(edificios);
    // A página executiva não exibe linha de base nem balanço histórico detalhado.
    const aviso = document.createElement('p');
    aviso.className = 'sgmr-notice';
    aviso.textContent = 'Os indicadores seguem o recorte operacional exibido. Totais de conclusão por OT e por ficha podem abranger universos diferentes; não devem ser somados sem conciliação.';
    if (kpis) kpis.after(aviso);
  }

  // V55.61b — composição executiva para reuniões. Usa exclusivamente indicadores
  // já calculados pelo SGM, mantém filtros, sem gravar nem reclassificar OS.

  // V55.62 — Apresentação por seções, sem slides estáticos nem cópia de dados.
  // Os dados permanecem no DOM autenticado e seguem as mesmas permissões.
  let sgmrPaginaAtual = 0;
  const sgmrTitulos = [
    'Panorama da manutenção',
    'Situação das OS e produtividade',
    'Planejado × realizado',
    'Equipes e especialidades',
    'Avanço por edifício'
  ];
  function sgmrAtualizarApresentacao() {
    const content = document.getElementById('content');
    if (!content || tab !== 11 || !document.body.classList.contains('sgmr-presenting')) return;
    const grupos = [
      [content.querySelector('.sgmr-hero'), content.querySelector(':scope > .sgmr-top-kpis')],
      [content.querySelector('#sgmrVisuals')],
      [content.querySelector('#sgmDiaPanel')],
      [content.querySelector('.sgmr-team-office-panel')],
      [content.querySelector('.sgmr-buildings-panel')]
    ];
    grupos.forEach((itens, indice) => itens.filter(Boolean).forEach(el => {
      el.dataset.sgmrSlide = String(indice);
      el.classList.toggle('sgmr-slide-active', indice === sgmrPaginaAtual);
    }));
    const bar = content.querySelector('.sgmr-presentation-toolbar');
    if (!bar) return;
    const label = bar.querySelector('.sgmr-slide-name');
    if (label) label.textContent = sgmrTitulos[sgmrPaginaAtual];
    const index = bar.querySelector('.sgmr-slide-index');
    if (index) index.textContent = (sgmrPaginaAtual + 1) + ' / ' + sgmrTitulos.length;
    bar.querySelectorAll('[data-sgmr-nav]').forEach(btn => {
      const direcao = Number(btn.dataset.sgmrNav);
      btn.disabled = (direcao < 0 && sgmrPaginaAtual === 0) ||
        (direcao > 0 && sgmrPaginaAtual === sgmrTitulos.length - 1);
    });
    // O início da seção fica visível sem rolar manualmente na projeção.
    content.scrollTop = 0;
  }
  function sgmrIrParaPagina(indice) {
    if (!document.body.classList.contains('sgmr-presenting')) return;
    sgmrPaginaAtual = Math.max(0, Math.min(sgmrTitulos.length - 1, indice));
    sgmrAtualizarApresentacao();
  }
  function sgmrSairApresentacao() {
    document.body.classList.remove('sgmr-presenting');
    enviar({ type: 'SGM_OP_APRESENTACAO', ativo: false });
    document.getElementById('content')?.querySelector('.sgmr-presentation-toolbar')?.remove();
    document.getElementById('content')?.querySelectorAll('[data-sgmr-slide]').forEach(el => {
      el.classList.remove('sgmr-slide-active');
      delete el.dataset.sgmrSlide;
    });
    if (document.fullscreenElement) {
      try { void document.exitFullscreen().catch(() => {}); } catch (_) {}
    }
    const btn = document.querySelector('.sgmr-present-btn');
    if (btn) { btn.textContent = '▣ Apresentar resultados'; btn.setAttribute('aria-pressed', 'false'); }
    sgmrPaginaAtual = 0;
  }
  function sgmrAlternarApresentacao() {
    if (document.body.classList.contains('sgmr-presenting')) {
      sgmrSairApresentacao();
      return;
    }
    const content = document.getElementById('content');
    if (!content || tab !== 11) return;
    sgmrPaginaAtual = 0;
    document.body.classList.add('sgmr-presenting');
    enviar({ type: 'SGM_OP_APRESENTACAO', ativo: true });
    let bar = content.querySelector('.sgmr-presentation-toolbar');
    if (!bar) {
      bar = document.createElement('nav');
      bar.className = 'sgmr-presentation-toolbar';
      bar.setAttribute('aria-label', 'Navegação da apresentação dos resultados');
      bar.innerHTML = '<span class="sgmr-slide-brand">SGM · SEINFRA/UFG</span>' +
        '<span class="sgmr-slide-name" aria-live="polite"></span>' +
        '<span class="sgmr-slide-index" aria-label="Página atual"></span>' +
        '<button type="button" data-sgmr-nav="-1" aria-label="Seção anterior">← Anterior</button>' +
        '<button type="button" data-sgmr-nav="1" aria-label="Próxima seção">Próxima →</button>' +
        '<button type="button" data-sgmr-close aria-label="Sair da apresentação">✕ Sair</button>';
      content.prepend(bar);
      bar.querySelectorAll('[data-sgmr-nav]').forEach(btn => {
        btn.onclick = () => sgmrIrParaPagina(sgmrPaginaAtual + Number(btn.dataset.sgmrNav));
      });
      bar.querySelector('[data-sgmr-close]').onclick = sgmrSairApresentacao;
    }
    sgmrAtualizarApresentacao();
    const btn = document.querySelector('.sgmr-present-btn');
    if (btn) { btn.textContent = '↩ Sair da apresentação'; btn.setAttribute('aria-pressed','true'); }
    // API de tela cheia pode ser bloqueada pelo sandbox do iframe; o modo
    // imersivo CSS já está ativo e sempre funciona como alternativa.
    // O iframe é sandboxed: o host recebe a solicitação por um canal validado.
    // Evitar solicitar fullscreen do iframe, que não possui permissão específica.
  }
  document.addEventListener('keydown', e => {
    if (!document.body.classList.contains('sgmr-presenting')) return;
    if (e.key === 'Escape') { sgmrSairApresentacao(); return; }
    if (['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault(); sgmrIrParaPagina(sgmrPaginaAtual + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault(); sgmrIrParaPagina(sgmrPaginaAtual - 1);
    }
  });
  document.addEventListener('fullscreenchange', () => {
    // Não sair automaticamente quando o usuário negar fullscreen; a interface
    // pode operar em tela imersiva sem a permissão do navegador.
  });
  function sgmrExecutivePolish() {
    if (tab !== 11) return;
    const content = document.getElementById('content');
    if (!content || !content.querySelector('.sgmr-hero')) return;

    // Não repetir indicadores técnicos e tabelas que já aparecem nos módulos
    // de planejamento/consulta. A página Resultados exibe apenas os 7 painéis
    // selecionados: 4 KPIs, situação/equipes, oficinas, comparativo, edifícios
    // e detalhamento por equipe/oficina.
    content.querySelectorAll('.sgmr-reference,.sgmr-balance-fold,#v549-balance,.manual-shortcut').forEach(el => el.remove());
    content.querySelectorAll('summary,h2,h3').forEach(titulo => {
      const texto = (titulo.textContent || '').replace(/\\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
      if (!['evolução da retomada','referência de acompanhamento','balanço detalhado do saldo','balanço histórico detalhado'].some(rotulo => texto.includes(rotulo))) return;
      const bloco = titulo.closest('details') || titulo.closest('section.panel') || titulo.parentElement;
      if (bloco && bloco !== content) bloco.remove();
    });

    const hero = content.querySelector('.sgmr-hero');
    hero.querySelector('.sgmr-present-btn')?.remove();
    const presentationBtn = document.createElement('button');
    presentationBtn.className = 'sgmr-present-btn';
    presentationBtn.type = 'button';
    presentationBtn.textContent = '▣ Apresentar resultados';
    presentationBtn.setAttribute('aria-pressed', String(document.body.classList.contains('sgmr-presenting')));
    presentationBtn.onclick = e => { e.preventDefault(); sgmrAlternarApresentacao(); };
    hero.querySelector('.sgmr-headrow')?.appendChild(presentationBtn);

    // Mesmas contagens do cabeçalho oficial, sem introduzir cálculos paralelos.
    // As posições dos índices correspondem ao array de updateHeader().
    const metricas = window.__v33metrics;
    const indices = [2, 3, 4, 5];
    const kpis = content.querySelector(':scope > .kpis');
    const fmtN = n => typeof n === 'number' ? n.toLocaleString('pt-BR') : String(n ?? '—');
    // Filtrar os cartões no mesmo universo dos gráficos; os dados globais do
    // cabeçalho permanecem inalterados em outras páginas do SGM.
    const recorte = filtered.filter(isPlanningRow);
    const asofRecorte = performanceAsOf || localToday();
    const concluidasRecorte = recorte.filter(r => perfClosed(r, asofRecorte));
    const pendentesRecorte = recorte.filter(r => !perfClosed(r, asofRecorte));
    const valoresRecorte = [
      pendentesRecorte.length,
      pendentesRecorte.filter(canSchedule).length,
      concluidasRecorte.length,
      pendentesRecorte.filter(hasTrip).length
    ];
    if (kpis && Array.isArray(metricas) && metricas.length >= 6) {
      kpis.classList.add('sgmr-top-kpis');
      const descricoes = [
        'Em aberto · todas as oficinas',
        'Disponíveis para programação',
        'Concluídas no balanço operacional',
        'Demandas fora de Goiânia'
      ];
      kpis.innerHTML = indices.map((idx, ordem) => {
        const m = metricas[idx];
        const valor = valoresRecorte[ordem];
        const icon = ['◫', '▦', '✓', '↗'][ordem];
        return "<button type='button' class='sgmr-kpi-card sgmr-kpi-" + ordem +
          "' data-v39-kpi='" + idx + "' aria-label='" + hx(m[0] + ': ' + fmtN(valor) + '. Consultar OS') +
          "'><span class='sgmr-kpi-label'>" + hx(m[0]) + "</span><span class='sgmr-kpi-icon' aria-hidden='true'>" +
          icon + "</span><strong>" + fmtN(valor) + "</strong><small>" +
          hx(descricoes[ordem]) + "</small><span class='sgmr-kpi-action'>Ver ordens →</span></button>";
      }).join('');
    }
    content.querySelector('.sgmr-notice')?.remove();

    const visuais = content.querySelector('#sgmrVisuals');
    const diario = content.querySelector('#sgmDiaPanel');
    const titulos = [...content.querySelectorAll(':scope > section.panel')];
    const nome = el => el.querySelector('h2')?.textContent?.trim();
    // V55.62a: após o primeiro render os títulos recebem numeração nova.
    // Identificar também pelos marcadores persistentes, senão slides 4/5
    // desaparecem quando filtros ou o gráfico diário causam novo render.
    const equipes = titulos.find(el => el.classList.contains('sgmr-team-office-panel') ||
      ['Desempenho por equipe e oficina', '05 · Detalhamento por equipe e especialidade'].includes(nome(el)));
    const edificios = titulos.find(el => el.classList.contains('sgmr-buildings-panel') ||
      ['Avanço por edifício', '06 · Evolução por edifício'].some(titulo => (nome(el) || '').startsWith(titulo)));

    if (visuais) {
      // Headings consistentes e apelo visual de BI, mantendo os mesmos dados.
      const cards = [...visuais.querySelectorAll('.sgmr-viz-card')];
      cards.forEach((card, i) => {
        const heading = card.querySelector('h3');
        if (heading) heading.textContent = heading.textContent.replace(/^\d{2} · /, '');
        if (heading) heading.textContent = String(i + 1).padStart(2, '0') + ' · ' + heading.textContent;
      });
    }
    if (diario) {
      diario.classList.add('sgmr-feature-panel');
      const h = diario.querySelector('h2');
      if (h) h.textContent = '04 · Ritmo de execução — planejado × realizado';
    }
    if (edificios) {
      edificios.classList.add('sgmr-feature-panel','sgmr-buildings-panel');
      const h = edificios.querySelector('h2');
      if (h) h.textContent = '06 · Evolução por edifício';
      const wrap = edificios.querySelector('.v42-tablewrap') || edificios.querySelector('table')?.parentElement;
      if (wrap) wrap.classList.add('sgmr-building-table');
      const table = edificios.querySelector('table');
      if (table) {
        const rows = [...table.querySelectorAll('tbody tr')];
        rows.forEach((tr,i) => tr.classList.toggle('sgmr-row-extra',i>=8));
        if (rows.length > 8 && !edificios.querySelector('.sgmr-show-buildings')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'sgmr-show-buildings secondary';
          btn.textContent = 'Ver todos os ' + rows.length + ' edifícios';
          btn.onclick = () => {
            const full = edificios.classList.toggle('sgmr-all-buildings');
            btn.textContent = full ? 'Mostrar apenas os 8 principais' : 'Ver todos os ' + rows.length + ' edifícios';
          };
          (wrap || table).after(btn);
        }
      }
    }
    if (equipes) {
      equipes.classList.add('sgmr-feature-panel','sgmr-team-office-panel');
      const h = equipes.querySelector('h2');
      if (h) h.textContent = '05 · Detalhamento por equipe e especialidade';
      const grade = equipes.querySelector('.perf-grid');
      if (grade) {
        const cards = [...grade.querySelectorAll('.perf-card')];
        cards.forEach((card, i) => card.classList.toggle('sgmr-card-extra', i >= 8));
        if (cards.length > 8 && !equipes.querySelector('.sgmr-show-team-office')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'sgmr-show-team-office secondary';
          btn.textContent = 'Explorar todas as ' + cards.length + ' combinações de equipe e oficina';
          btn.onclick = () => {
            const full = equipes.classList.toggle('sgmr-all-team-office');
            btn.textContent = full ? 'Mostrar visão resumida' : 'Recolher detalhamento';
          };
          grade.after(btn);
        }
      }
      // O comparativo tabular completo é redundante no dashboard executivo.
      equipes.querySelectorAll('.perf-details').forEach(el => el.remove());
    }

    // V55.61f: a visão executiva abre a página, mesmo que o HTML de origem
    // contenha outros painéis antes dela. O detalhamento por edifício fica
    // efetivamente no rodapé, depois dos resultados e demais elementos.
    [hero, kpis, visuais, diario, equipes].filter(Boolean).reverse()
      .forEach(el => content.prepend(el));
    if (edificios) content.appendChild(edificios);
    if (document.body.classList.contains('sgmr-presenting')) {
      // Re-render após atualização dos filtros: restabelece a seção atual.
      const oldBar = content.querySelector('.sgmr-presentation-toolbar');
      if (!oldBar) {
        const bar = document.createElement('nav');
        bar.className = 'sgmr-presentation-toolbar';
        bar.setAttribute('aria-label', 'Navegação da apresentação dos resultados');
        bar.innerHTML = '<span class="sgmr-slide-brand">SGM · SEINFRA/UFG</span>' +
          '<span class="sgmr-slide-name" aria-live="polite"></span>' +
          '<span class="sgmr-slide-index"></span>' +
          '<button type="button" data-sgmr-nav="-1">← Anterior</button>' +
          '<button type="button" data-sgmr-nav="1">Próxima →</button>' +
          '<button type="button" data-sgmr-close>✕ Sair</button>';
        content.prepend(bar);
        bar.querySelectorAll('[data-sgmr-nav]').forEach(b =>
          b.onclick = () => sgmrIrParaPagina(sgmrPaginaAtual + Number(b.dataset.sgmrNav)));
        bar.querySelector('[data-sgmr-close]').onclick = sgmrSairApresentacao;
      }
      sgmrAtualizarApresentacao();
    }
  }
  function sgmdInserir() {
    if (!instalado || tab !== 11) return;
    const content = document.getElementById('content');
    if (!content) return;
    // V55.60: localizar o painel de Resultados pelo conteúdo, sem depender de
    // uma única estrutura de cabeçalho. A seção pode ser recriada por render().
    const titulo = [...content.querySelectorAll('section.panel h2, section.panel h3')]
      .find(h => h.textContent.trim() === 'Evolução da retomada');
    const alvo = titulo?.closest('section.panel');
    const ancora = alvo || content.querySelector('#sgmDiaPanel') || content.querySelector('#v549-balance')?.nextElementSibling;
    if (!ancora || !content.contains(ancora)) {
      console.warn('SGM V55.60: painel Resultados ainda não está disponível para inserir o comparativo.');
      return;
    }
    const velho = content.querySelector('#sgmDiaPanel');
    const novo = document.createElement('div');
    novo.innerHTML = sgmdPainel();
    const sec = novo.firstElementChild;
    if (!sec) return;
    // Sem duplicação e sem depender de MutationObserver para o primeiro render.
    if (velho) velho.replaceWith(sec);
    else ancora.before(sec);
    const ligar = (id, k) => {
      const el = sec.querySelector('#' + id);
      if (el) el.onchange = () => { sgmd[k] = el.value; sgmdInserir(); };
    };
    ligar('sgmdEquipe', 'equipe'); ligar('sgmdOficina', 'oficina'); ligar('sgmdDia', 'dia');
    sgmdDashboard();
    sgmrExecutivePolish();
  }
  document.addEventListener('click', ev => {
    const d = ev.target.closest?.('[data-sgmd-dia]'), o = ev.target.closest?.('[data-sgmd-os]'), m = ev.target.closest?.('[data-sgmd-modo]');
    if (d) { sgmd.dia = d.getAttribute('data-sgmd-dia'); sgmdInserir(); }
    else if (m) { sgmd.modo = m.dataset.sgmdModo; sgmdInserir(); }
    else if (o) { const r = D.rows.find(x => x.id === o.dataset.sgmdOs); if (r) { try { showDetail(r); } catch (e) { console.error(e); } } }
  }, true);
  // V55.60: inserir imediatamente após a renderização oficial de Resultados.
  // O MutationObserver continua como proteção para atualizações de terceiros.
  try {
    const renderAnteriorDia = render;
    render = function (...args) {
      const resultado = renderAnteriorDia.apply(this, args);
      if (tab === 11) sgmdInserir();
      else document.getElementById('content')?.classList.remove('sgm-results-ui');
      return resultado;
    };
    if (tab === 11) sgmdInserir();
  } catch (e) { console.error('SGM V55.60: falha ao instalar o painel de Resultados', e); }
  try {
    let pendDia = false;
    new MutationObserver(() => {
      if (tab !== 11 || pendDia || document.getElementById('sgmDiaPanel')) return;
      pendDia = true;
      queueMicrotask(() => {
        pendDia = false;
        try { sgmdInserir(); } catch (e) { console.error('SGM V55.60', e); }
      });
    }).observe(document.getElementById('content') || document.body, { childList: true });
  } catch (e) { console.error(e); }

  // Banco de OS é o único ponto de criação de OTs nesta homologação.
  // Preparar ordem permanece acessível para consulta, sem gravação duplicada.
  document.addEventListener('click', ev => {
    const b = ev.target.closest?.('#sdiSave');
    if (!b) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    informar('Para gerar nova OT, acesse Planejamento → Banco de OS.');
  }, true);

  // Banco de OS — central de demandas abertas. A geração ocorre somente aqui;
  // o Kanban permanece responsável pela programação por arrastar e soltar.
  const bancoOptions = (valores, atual, rotulo) => `<option value="">Todas as ${rotulo}</option>` +
    [...new Set(valores.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(v=>`<option value="${h(v)}" ${v===atual?'selected':''}>${h(v)}</option>`).join('');
  // OS atrasada: ainda aberta, com atendimento programado antes de hoje.
  // OS antiga sem data de atendimento não possui prazo automaticamente inferido.
  const bancoDataProgramada = item => item.planned_for || planoPorOS.get(item.os_id) || '';
  // Pendência de reprogramação: OS ainda aberta, vinculada a OT cujo
  // atendimento previsto ficou em semana já encerrada. Não usar a data
  // de abertura da OS, pois ela confundia passivo histórico com atraso.
  const bancoInicioSemanaOperacional = () => {
    const base=inicioDaSemana(hoje());
    // Durante o fim de semana, a semana de segunda a sexta já terminou.
    return [deslocarDia(base,5),deslocarDia(base,6)].includes(hoje())
      ? deslocarDia(base,7) : base;
  };
  const bancoPendenteAnterior = ({item}) => {
    const data=bancoDataProgramada(item);
    return Boolean(item.work_order_id && data && data < bancoInicioSemanaOperacional());
  };
  const bancoEmAtraso = item => Boolean(bancoDataProgramada(item) && bancoDataProgramada(item) < hoje());
  const bancoDiasAtraso = item => {
    if (Number.isInteger(item.days_late) && item.days_late>=0) return item.days_late;
    const data=bancoDataProgramada(item);
    if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return 0;
    const vencimento=Date.parse(data+'T12:00:00Z');
    const agora=Date.parse(hoje()+'T12:00:00Z');
    return Number.isFinite(vencimento)&&Number.isFinite(agora)
      ? Math.max(0,Math.round((agora-vencimento)/86400000)) : 0;
  };
  const bancoFilaOperacional = item => !item.work_order_id || bancoEmAtraso(item);
  const bancoSituacao = item => bancoEmAtraso(item) ? 'atrasadas' :
    !item.work_order_id ? 'sem_ot' : bancoDataProgramada(item) ? 'programadas' : 'sem_data';
  function bancoFiltradas() {
    const indice = new Map((D.rows || []).map(r => [r.id, r]));
    const busca = canonical(bancoFiltros.q);
    return bancoOS.map(item => ({ item, row: indice.get(item.os_id) })).filter(x => x.row)
      .filter(({item,row}) =>
        (!bancoFiltros.site || row.site === bancoFiltros.site) &&
        (!bancoFiltros.building || (row.building || row.unit || row.local) === bancoFiltros.building) &&
        (!bancoFiltros.team || row.team === bancoFiltros.team) &&
        (!bancoFiltros.office || row.office === bancoFiltros.office) &&
        (!bancoFiltros.novas || (row.sgmNova === true && !item.work_order_id)) &&
        (!bancoFiltros.situacao || (bancoFiltros.situacao==='obs_nao' ? (!item.work_order_id && item.observacao_origem==='nao_consegui') : bancoFiltros.situacao==='obs_nova' ? (!item.work_order_id && item.observacao_origem==='os_nova') : bancoFiltros.situacao==='fila' ? bancoFilaOperacional(item) : bancoFiltros.situacao==='anteriores' ? bancoPendenteAnterior({item,row}) : bancoSituacao(item) === bancoFiltros.situacao)) &&
        (!busca || canonical([row.id,row.req,row.service,row.desc,row.building,row.unit,row.local,row.site,row.office,row.team,item.work_order_title,item.observacao].join(' ')).includes(busca))
      );
  }
  function bancoGrupo(row) {
    return [canonical(row?.site), canonical(row?.building || row?.unit || row?.local), canonical(row?.office), canonical(row?.team)].join('|');
  }
  function bancoSelecionarFiltradas() {
    const disponiveis = bancoFiltradas().filter(({item}) => !item.work_order_id);
    if (!disponiveis.length) {
      bancoSelecao.clear();
      renderBancoOS();
      return;
    }
    const grupos = new Set(disponiveis.map(({row}) => bancoGrupo(row)));
    if (grupos.size !== 1) {
      informar('Para marcar todas, filtre um único prédio e uma única oficina/equipe.');
      return;
    }
    if (disponiveis.length > 100) {
      informar('O limite é de 100 OS por OT. Refine os filtros para selecionar até 100 OS.');
      return;
    }
    // Substituir a seleção anterior evita agrupar demandas ocultas de outro prédio.
    bancoSelecao.clear();
    for (const {item} of disponiveis) bancoSelecao.add(item.os_id);
    renderBancoOS();
  }
  function bancoView() {
    const indice = new Map((D.rows || []).map(r => [r.id, r]));
    const registros = bancoOS.map(item => ({ item, row: indice.get(item.os_id) })).filter(x => x.row);
    const sites = registros.map(x => x.row.site);
    const buildings = registros.map(x => x.row.building || x.row.unit || x.row.local);
    const offices = registros.map(x => x.row.office);
    const teams = registros.map(x => x.row.team);
    const filtrados = bancoFiltradas();
    const disponiveis = filtrados.filter(x => !x.item.work_order_id);
    const vinculadas = filtrados.filter(x => !!x.item.work_order_id);
    const novasAguardando = registros.filter(x => x.row.sgmNova === true && !x.item.work_order_id);
    const atrasadas = registros.filter(x => bancoEmAtraso(x.item));
    const anteriores = registros.filter(bancoPendenteAnterior);
    const pageSize = 40, pages = Math.max(1,Math.ceil(filtrados.length/pageSize));
    bancoFiltros.page = Math.min(bancoFiltros.page,pages-1);
    const pagina = filtrados.slice(bancoFiltros.page*pageSize,(bancoFiltros.page+1)*pageSize);
    const selecionadas = [...bancoSelecao].map(id=>indice.get(id)).filter(Boolean);
    const grupo = selecionadas.length ? selecionadas[0] : null;
    const grupoCompativel = selecionadas.every(r =>
      canonical(r.building || r.unit || r.local) === canonical(grupo?.building || grupo?.unit || grupo?.local) &&
      canonical(r.office) === canonical(grupo?.office) && r.team === grupo?.team);
    const podeGerar = podeGerarOT() && selecionadas.length > 0 && selecionadas.length <= 100 &&
      grupoCompativel && ['Equipe 1','Equipe 2'].includes(grupo?.team);
    // OT compatível: mesma equipe/oficina/prédio, não executada e com capacidade.
    const destinos = grupoCompativel && grupo ? Object.values(sdiRecords).filter(ot => {
      const item = itens.get(ot.id);
      return item && ['rascunho','programada'].includes(item.state) &&
        !ot.validatedAt && !item.checkedAt && !item.finalizedAt &&
        canonical(ot.team)===canonical(grupo.team) &&
        canonical(ot.office)===canonical(grupo.office) &&
        canonical(ot.building || ot.site)===canonical(grupo.building || grupo.unit || grupo.local) &&
        (ot.rows||[]).length+selecionadas.length<=100;
    }) : [];
    const otMesmoGrupo = grupoCompativel && grupo ? Object.values(sdiRecords).filter(ot =>
      canonical(ot.team)===canonical(grupo.team) &&
      canonical(ot.office)===canonical(grupo.office) &&
      canonical(ot.building||ot.site)===canonical(grupo.building||grupo.unit||grupo.local)) : [];
    if (!destinos.some(x=>x.id===bancoOTDestino)) bancoOTDestino='';
    const todasMarcadas = disponiveis.length > 0 && disponiveis.every(({item}) => bancoSelecao.has(item.os_id));
    const parcialmenteMarcadas = !todasMarcadas && disponiveis.some(({item}) => bancoSelecao.has(item.os_id));
    const linha = ({item,row}) => {
      const linked = !!item.work_order_id;
      const local = row.building || row.unit || row.local || 'Local não identificado';
      const dataProgramada = bancoDataProgramada(item);
      const etiquetaPrazo = bancoEmAtraso(item)
        ? `<span class="sgmb-selo atrasada">Não executada em ${h(dt(dataProgramada))} · ${bancoDiasAtraso(item)} dia(s) de atraso</span>`
        : dataProgramada ? `<small>Programada para ${h(dt(dataProgramada))}</small>`
        : '<small>Sem data de execução definida</small>';
      const status = linked
        ? `<span class="sgmb-selo vinculado">Vinculada · ${h(curto('OT',item.work_order_id))}</span><small>${h(item.work_order_title || 'OT existente')} · ${h(item.work_order_state || '')}</small>`
        : `<span class="sgmb-selo livre">Disponível para nova OT</span>`;
      const historico = item.schedule_history;
      const agendaAnterior = historico ? `<details><summary>Histórico da programação · ${h(historico.reschedule_count)} reprogramação(ões)${historico.incomplete?' confirmada(s)':''}</summary>
        <small>Primeira data: ${historico.original_planned_for?h(dt(historico.original_planned_for)):'indisponível'} · Atual: ${item.planned_for?h(dt(item.planned_for)):'sem data'}</small>
        ${historico.incomplete?'<small>Parte do histórico anterior não pôde ser recuperada.</small>':''}
        ${historico.changes.map(m=>`<small>${m.from?h(dt(m.from)):'Data anterior indisponível'} → ${m.to?h(dt(m.to)):'data de destino indisponível'} · alteração em ${h(new Date(m.recorded_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}))}${m.days_late_at_change==null?'':` · ${h(m.days_late_at_change)} dia(s) após a data anterior`}</small>`).join('')}</details>` : '';
      return `<tr>
        <td><input type="checkbox" data-sgmb-select="${h(item.os_id)}" ${linked?'disabled':''} ${bancoSelecao.has(item.os_id)?'checked':''} aria-label="Selecionar OS ${h(row.req || item.os_id)}"></td>
        <td><b>${h(row.req || item.os_id)}</b>${row.sgmNova === true && !linked ? '<span class="sgmb-selo nova">NOVA</span>' : ''}<small>${h(item.os_id)}</small></td>
        <td>${h(local)}<small>${h(row.site || '')} · ${h(row.team || 'Equipe a definir')}</small></td>
        <td><b>${h(row.service || 'Serviço não classificado')}</b><small>${h(row.office || 'Oficina não identificada')}</small>${!linked && item.observacao ? `<span class="sgmb-obs sgmb-obs--${item.observacao_origem === 'nao_consegui' ? 'nao' : 'nova'}" title="${h(item.observacao)}">${h(item.observacao)}</span>` : ''}</td>
        <td>${bancoEmAtraso(item)?`<span class="sgmb-selo atrasada">${bancoDiasAtraso(item)} dias de atraso</span>`:(dataProgramada?`<span class="sgmb-selo livre">${h(dt(dataProgramada))}</span>`:'<small>Sem data</small>')}
          ${dataProgramada?`<small>Programada: ${h(dt(dataProgramada))}</small>`:''}
          ${agendaAnterior}
        </td>
        <td>${linked?`<span class="sgmb-selo vinculado">${h(curto('OT',item.work_order_id))}</span>`:'<small>Aguardando OT</small>'}</td>
      </tr>`;
    };
    return `<style>
      #content .sgmb-obs{display:block;margin-top:5px;padding:4px 8px;border-radius:6px;font-size:12px;line-height:1.35;max-width:360px}
      #content .sgmb-obs--nao{background:#fdf0dd;color:#7a4306;border:1px solid #f1d4a8}
      #content .sgmb-obs--nova{background:#e3f0fa;color:#0b4f80;border:1px solid #bcd9ef}
      #content .sgmb-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin:0 0 14px}
      #content .sgmb-head h2{margin:2px 0 4px;font-size:25px;color:#163b56}
      #content .sgmb-head p{margin:0;color:#60788c;font-size:13px;max-width:820px}
      #content .sgmb-kpis{display:grid;grid-template-columns:repeat(3,minmax(170px,1fr));gap:10px;margin:12px 0}
      #content .sgmb-kpi{background:#fff;border:1px solid #d9e5ee;border-radius:10px;padding:12px 14px}
      #content .sgmb-kpi b{display:block;font-size:25px;color:#075f95}
      #content .sgmb-kpi span{font-size:11px;color:#60788c}
      #content .sgmb-summary{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:4px 0 14px}
      #content .sgmb-overdue{display:flex;align-items:center;gap:12px;text-align:left;border:1px solid #e9bda9;background:#fff6f1;color:#91401f;border-radius:12px;padding:11px 16px;cursor:pointer;min-width:290px}
      #content .sgmb-overdue b{font-size:34px;line-height:1;font-weight:800}
      #content .sgmb-overdue span{font-size:13px;letter-spacing:.035em;font-weight:800}
      #content .sgmb-overdue small{font-size:11px;color:#96583e;margin-left:auto}
      #content .sgmb-overdue.ativo{outline:2px solid #b54c23;outline-offset:-2px}
      #content .sgmb-summary-caption{font-size:12px;color:#647a8a}
      #content .sgmb-filtros{display:flex;gap:9px;align-items:end;flex-wrap:wrap;background:#fff;border:1px solid #d9e5ee;border-radius:10px;padding:12px;margin:12px 0}
      #content .sgmb-filtros label{display:grid;gap:4px;font-size:11px;font-weight:700;color:#526c80;flex:1 1 180px}
      #content .sgmb-filtros input,#content .sgmb-filtros select{width:100%;min-width:0;height:36px}
      #content .sgmb-table-wrap{overflow:auto;max-height:62vh;background:#fff;border:1px solid #d9e5ee;border-radius:10px}
      #content .sgmb-table{width:100%;border-collapse:collapse;min-width:820px;font-size:12.5px}
      #content .sgmb-table th{position:sticky;top:0;background:#edf3f8;color:#26465d;text-align:left;padding:10px;z-index:1}
      #content .sgmb-table td{padding:10px 10px;border-top:1px solid #e7edf2;vertical-align:middle;line-height:1.4}#content .sgmb-table tr:hover td{background:#f7fbfe}
      #content .sgmb-table td small{display:block;color:#718596;margin-top:2px;max-width:280px;white-space:normal}
      #content .sgmb-table input{width:16px;height:16px;cursor:pointer}
      #content .sgmb-table input:disabled{cursor:not-allowed}
      #content .sgmb-selo{display:inline-block;padding:3px 7px;border-radius:20px;font-size:10px;font-weight:750;white-space:nowrap}
      #content .sgmb-selo.livre{background:#e7f5ed;color:#176b43}
      #content .sgmb-selo.vinculado{background:#fff2dc;color:#87550b}
      #content .sgmb-selo.nova{background:#d5f7e4;color:#0b6838;margin-left:7px;border:1px solid #9bdcb8}
      #content .sgmb-selo.atrasada{display:block;width:max-content;margin-top:5px;background:#fff0e9;color:#a33613}
      #content .sgmb-kpi.sgmb-atrasadas{background:#fff5f0;border-color:#eab7a2;cursor:pointer;text-align:left}
      #content .sgmb-kpi.sgmb-atrasadas.ativo{box-shadow:0 0 0 2px #c45027 inset}
      #content .sgmb-kpi.sgmb-atrasadas b{color:#b53e20}
      #content .sgmb-kpi.sgmb-anteriores{background:#fffaf0;border-color:#efd49c;cursor:pointer;text-align:left}
      #content .sgmb-kpi.sgmb-anteriores.ativo{box-shadow:0 0 0 2px #a57111 inset}
      #content .sgmb-kpi.sgmb-anteriores b{color:#94650d}
      #content .sgmb-kpi.sgmb-novas{border:1px solid #a4dbc0;background:#effaf4;cursor:pointer;text-align:left}
      #content .sgmb-kpi.sgmb-novas:focus-visible{outline:3px solid #0f8b55;outline-offset:2px}
      #content .sgmb-kpi.sgmb-novas.ativo{box-shadow:0 0 0 2px #0f8b55 inset}
      #content .sgmb-menu-badge{display:inline-block;background:#d5f7e4;color:#075d32;border-radius:99px;margin-left:7px;padding:2px 7px;font-size:11px;font-weight:800}
      #content .sgmb-footer{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin:10px 0}
      #content .sgmb-gerar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#eef7fc;border:1px solid #c9dfed;border-radius:10px;padding:12px;margin:12px 0}
      #content .sgmb-gerar button{min-height:38px}
      #content .sgmb-muted{font-size:12px;color:#60788c}
      @media(max-width:1150px){#content .sgmb-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
      @media(max-width:700px){#content .sgmb-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}#content .sgmb-head h2{font-size:21px}}
    </style>
    <!-- V55.83: título "PLANEJAMENTO · OS pendentes" retirado; o nome da página já está na faixa escura. -->
    <div class="sgmb-summary">
      <button type="button" class="sgmb-overdue ${bancoFiltros.situacao==='atrasadas'?'ativo':''}" data-sgmb-only-overdue aria-pressed="${bancoFiltros.situacao==='atrasadas'?'true':'false'}" title="Mostrar somente OS pendentes cuja data programada já venceu">
        <b>${atrasadas.length}</b><span>OS ATRASADAS</span><small>${bancoFiltros.situacao==='atrasadas'?'Mostrando somente atrasadas · clique para voltar':'Clique para ver e reprogramar'}</small>
      </button>
      <span class="sgmb-summary-caption">Somente ordens de serviço ainda não concluídas.</span>
    </div>
    <div class="sgmb-filtros">
      <label>Localidade<select data-sgmb-filter="site">${bancoOptions(sites,bancoFiltros.site,'localidades')}</select></label>
      <label>Prédio / edificação<select data-sgmb-filter="building">${bancoOptions(buildings,bancoFiltros.building,'prédios')}</select></label>
      <label>Equipe<select data-sgmb-filter="team">${bancoOptions(teams,bancoFiltros.team,'equipes')}</select></label>
      <label>Oficina<select data-sgmb-filter="office">${bancoOptions(offices,bancoFiltros.office,'oficinas')}</select></label>
      <label>Situação<select data-sgmb-filter="situacao"><option value="fila" ${bancoFiltros.situacao==='fila'?'selected':''}>Fila operacional (sem OT + atrasadas)</option><option value="" ${!bancoFiltros.situacao?'selected':''}>Todas as situações</option><option value="atrasadas" ${bancoFiltros.situacao==='atrasadas'?'selected':''}>Atendimento vencido</option><option value="anteriores" ${bancoFiltros.situacao==='anteriores'?'selected':''}>Programadas em semanas anteriores, não concluídas</option><option value="sem_ot" ${bancoFiltros.situacao==='sem_ot'?'selected':''}>Sem OT vinculada</option><option value="programadas" ${bancoFiltros.situacao==='programadas'?'selected':''}>Programadas, ainda abertas</option><option value="sem_data" ${bancoFiltros.situacao==='sem_data'?'selected':''}>OT sem data de execução</option><option value="obs_nao" ${bancoFiltros.situacao==='obs_nao'?'selected':''}>Voltaram do campo (Não consegui)</option><option value="obs_nova" ${bancoFiltros.situacao==='obs_nova'?'selected':''}>OS novas aguardando OT</option></select></label>
      <label>Pesquisar OS / serviço<input type="search" data-sgmb-filter="q" value="${h(bancoFiltros.q)}" placeholder="Número da OS, serviço ou descrição"></label>
      <button class="secondary" type="button" data-sgmb-clear>Limpar filtros${bancoFiltros.novas?' (NOVAS ativo)':''}</button>
    </div>
    ${bancoFiltros.novas ? '<div role="status" style="padding:10px 12px;border:1px solid #7ebd99;background:#eaf7ef;border-radius:7px;color:#175637;font-weight:700">Filtro NOVAS ativo: somente OS recém-cadastradas sem OT. Para ver as demais, clique em Limpar filtros.</div>' : ''}
    <div class="sgmb-gerar">
      <button class="action" type="button" data-sgmb-gerar ${podeGerar?'':'disabled'}>＋ Gerar nova OT (${bancoSelecao.size})</button>
      <span class="sgmb-muted">${selecionadas.length ? (grupoCompativel ? `${selecionadas.length} OS · ${h(grupo?.office)} · ${h(grupo?.building || grupo?.unit || grupo?.local)}` : 'Selecione OS do mesmo prédio, oficina e equipe.') : 'Selecione OS sem OT para gerar ou vincular.'}</span>
      <div class="sgmb-vinculo" style="width:100%;padding:10px;background:#fff;border:1px solid #cbdfea;border-radius:8px">
        <b style="display:block;color:#17415b;margin-bottom:6px">Adicionar OS a uma OT já existente</b>
        ${!selecionadas.length?'<small>Marque uma ou mais OS disponíveis na tabela. Aparecerão apenas OT do mesmo prédio, equipe e oficina.</small>':
        !grupoCompativel?'<small>Selecione OS de um único prédio, equipe e oficina.</small>':
        !destinos.length?`<div style="background:#fff6e8;border:1px solid #eacb91;border-radius:6px;padding:9px;color:#81500d">Nenhuma OT aberta e compatível para ${h(grupo.building||grupo.unit||grupo.local)} · ${h(grupo.team)} · ${h(grupo.office)}. ${otMesmoGrupo.length?otMesmoGrupo.length+' OT deste grupo estão encerradas, canceladas ou em execução. ':''}Use <b>Gerar nova OT (${selecionadas.length})</b> acima, sem criar vínculo duplicado.</div>`:
        `<label style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>OT de destino:</b><select data-sgmb-existing-ot style="flex:1;min-width:250px;max-width:530px;min-height:36px"><option value="">Escolha a OT a complementar</option>${destinos.map(ot=>`<option value="${h(ot.id)}" ${bancoOTDestino===ot.id?'selected':''}>${h(curto('OT',ot.id))} · ${h(ot.title||ot.building)} · ${ot.rows?.length||0} OS · ${h(itens.get(ot.id)?.state||'')}</option>`).join('')}</select><button class="action" type="button" data-sgmb-vincular ${podeGerar && bancoOTDestino?'':'disabled'}>Adicionar ${selecionadas.length} OS à OT</button></label>`}
      </div>
      <span class="sgmb-muted">Mesmo prédio, equipe e oficina. O banco impede vínculos duplicados.</span>
      ${!podeGerarOT()?'<span class="sgmb-muted">Somente Gestor, Supervisor ou Encarregado podem gerar novas OTs.</span>':''}
      ${selecionadas.length && !['Equipe 1','Equipe 2'].includes(grupo?.team)?'<span class="sgmb-muted">A equipe do prédio precisa estar definida antes de gerar a OT.</span>':''}
    </div>
    <div class="sgmb-footer"><span class="sgmb-muted">${filtrados.length} OS pendentes neste filtro</span><span class="sgmb-muted">Página ${bancoFiltros.page+1} de ${pages}</span></div>
    <div class="sgmb-table-wrap"><table class="sgmb-table"><thead><tr><th><input type="checkbox" data-sgmb-select-filtered ${todasMarcadas?'checked':''} ${disponiveis.length?'':'disabled'} title="Selecionar ou desmarcar todas as OS disponíveis nos filtros" aria-label="Selecionar ou desmarcar todas as OS disponíveis nos filtros" data-indeterminate="${parcialmenteMarcadas?'true':'false'}"></th><th>OS</th><th>Local / equipe</th><th>Serviço / oficina</th><th>Prazo</th><th>OT</th></tr></thead>
      <tbody>${pagina.map(linha).join('') || '<tr><td colspan="6">Nenhuma OS pendente encontrada com os filtros selecionados.</td></tr>'}</tbody></table></div>
    <div class="sgmb-footer"><button class="secondary" type="button" data-sgmb-page="-1" ${bancoFiltros.page===0?'disabled':''}>← Anterior</button>
      <span class="sgmb-muted">Apenas OS sem OT podem ser selecionadas.</span>
      <button class="secondary" type="button" data-sgmb-page="1" ${bancoFiltros.page>=pages-1?'disabled':''}>Próxima →</button></div>`;
  }
  function renderBancoOS() {
    const content = document.getElementById('content');
    if (!content || tab !== 24) return;
    const active = document.activeElement;
    const searchActive = active?.matches?.('[data-sgmb-filter="q"]');
    const selectionStart = searchActive ? active.selectionStart : null;
    const selectionEnd = searchActive ? active.selectionEnd : null;
    content.innerHTML = bancoView();
    const marcaTudo = content.querySelector('[data-sgmb-select-filtered]');
    if (marcaTudo) marcaTudo.indeterminate = marcaTudo.dataset.indeterminate === 'true';
    if (searchActive) {
      const next = content.querySelector('[data-sgmb-filter="q"]');
      next?.focus({ preventScroll: true });
      if (next && selectionStart != null && selectionEnd != null) {
        try { next.setSelectionRange(selectionStart, selectionEnd); } catch {}
      }
    }
    const scope = document.getElementById('scope');
    if (scope) scope.textContent = `${bancoOS.length} OS não concluídas · Banco de OS · Dados sincronizados com PostgreSQL`;
  }
  // Calendário: os dados oficiais do PostgreSQL são exibidos primeiro.
  // A projeção legada é mantida, mas claramente identificada como estimativa,
  // pois ela não representa as OT realmente criadas/arrastadas no Kanban.
  function decorarCalendarioOficial() {
    if (tab !== 12) return;
    const content = document.getElementById('content');
    if (!content) return;
    const layout = content.querySelector('.monthDetailLayout');
    if (!layout || content.querySelector('#sgm-calendario-oficial')) return;
    const dia = typeof monthlySelected === 'string' ? monthlySelected : hoje();
    const roteiros = rotasOficiais.filter(r => r.dia === dia);
    const ots = roteiros.flatMap(r => (r.ot || []).filter(o => o.state !== 'cancelada').map(o => ({ ...o, equipe: r.equipe, oficina: r.oficina })));
    const osIds = new Set(ots.flatMap(o => Array.isArray(o.os_ids) ? o.os_ids : []));
    const totalOs = ots.reduce((n,o) => n + (Number.isInteger(o.os_count) ? o.os_count : (o.os_ids?.length || 0)),0);
    const painel = document.createElement('section');
    painel.id = 'sgm-calendario-oficial';
    painel.className = 'panel';
    painel.setAttribute('aria-label', 'Programação oficial do PostgreSQL');
    painel.innerHTML = `<style>
      #sgm-calendario-oficial{border:1px solid #b9d8e9;border-left:5px solid #087bb9;background:#f4f9fd;margin:18px 0;padding:clamp(14px,2vw,24px);border-radius:12px;min-width:0}
      #sgm-calendario-oficial .sgm-cal-top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
      #sgm-calendario-oficial h3{margin:3px 0;color:#124663;font-size:18px}
      #sgm-calendario-oficial .sgm-cal-stats{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0 18px;font-weight:800}
      #sgm-calendario-oficial .sgm-cal-stats span{background:#fff;border:1px solid #c7dfea;border-radius:7px;padding:6px 12px}
      #sgm-calendario-oficial .sgm-cal-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:12px;align-items:stretch}
      #sgm-calendario-oficial .sgm-cal-item{background:#fff;border:1px solid #d8e4ec;border-radius:9px;padding:14px;min-width:0;overflow-wrap:anywhere;box-shadow:0 2px 5px #1236530b}
      #sgm-calendario-oficial .sgm-cal-item b{display:block;font-size:13px;line-height:1.4;margin-bottom:7px;color:#173e58}
      #sgm-calendario-oficial .sgm-cal-item small{display:block;color:#60788c;margin-top:5px;font-size:11px;line-height:1.5}
      #content .sgm-cal-official-badge{background:#e4f3fc;color:#065983;border-radius:6px;padding:2px 5px;font-size:10px;font-weight:850;white-space:nowrap}
      #content .monthDetailLayout{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}
      #content .monthDetailLayout>.panel{min-width:0;overflow-wrap:anywhere}
      #content .monthDetails>.row.space{gap:12px;align-items:center;flex-wrap:wrap}
      #content .sgm-cal-office-summary{margin:14px 0 18px;padding:14px;background:#eef7fc;border:1px solid #b9d8e9;border-radius:10px;min-width:0}
      #content .sgm-cal-office-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:10px;margin-top:12px}
      #content .sgm-cal-office-card{border:1px solid #d6e7ef;background:#fff;border-radius:8px;padding:12px;min-width:0;overflow-wrap:anywhere}
      #content .sgm-cal-office-card b{display:block;color:#173e58;font-size:12px}
      #content .sgm-cal-office-card .sgm-cal-office-ot{font-size:11px;padding-top:7px;border-top:1px solid #e7eff4;margin-top:7px;line-height:1.45}
      #content .monthDetailLayout .monthDetails .monthDetailBadges{display:flex;flex-wrap:wrap;gap:6px}
      @media(max-width:1050px){#content .monthDetailLayout{grid-template-columns:minmax(0,1fr)}}
      @media(max-width:600px){#sgm-calendario-oficial .sgm-cal-top{align-items:stretch}#sgm-calendario-oficial .sgm-cal-top button{width:100%}}
    </style>
    <div class="sgm-cal-top"><div><small style="font-weight:800;color:#087bb9;letter-spacing:.07em">FONTE OFICIAL · POSTGRESQL</small>
      <h3>Ordens de Trabalho programadas · ${h(dt(dia))}</h3></div>
      <button type="button" class="action" data-tab="22">Abrir Kanban →</button>
    </div>
    <div class="sgm-cal-stats"><span>${ots.length} OT programadas</span><span>${totalOs} OS vinculadas</span><span>${roteiros.length} roteiros</span></div>
    ${ots.length ? `<div class="sgm-cal-list">${ots.map(o => `<article class="sgm-cal-item">
      <b>${h(curto('OT',o.work_order_id))} · ${h(o.location_label || o.title || 'Edificação não informada')}</b>
      <small>${h(o.equipe)} · ${h(o.oficina)} · ${Number.isInteger(o.os_count) ? o.os_count : (o.os_ids?.length || 0)} OS</small>
      <small>${h(o.title || '')}</small></article>`).join('')}</div>`
      : '<p class="sub">Nenhuma OT formalizada para este dia. As OS previstas na simulação abaixo ainda precisam ser agrupadas e programadas pelo Banco de OS e pelo Kanban.</p>'}
    <p class="sub" style="margin:12px 0 0">A simulação de frentes e conclusões apresentada abaixo é uma estimativa de capacidade e <b>não substitui a programação oficial</b>. Não há etapa de aprovação de roteiros nesta campanha.</p>`;
    layout.before(painel);
    // Identificar a posição oficial de cada OT na grade mensal, além da projeção.
    const porDia = new Map();
    for (const rota of rotasOficiais) {
      const list = (rota.ot || []).filter(o => o.state !== 'cancelada');
      const x = porDia.get(rota.dia) || { ots:0, os:0 };
      x.ots += list.length; x.os += list.reduce((n,o)=>n+(Number(o.os_count)||o.os_ids?.length||0),0);
      porDia.set(rota.dia,x);
    }
    for (const cell of content.querySelectorAll('[data-month-day]')) {
      const x = porDia.get(cell.dataset.monthDay);
      if (!x || !x.ots) continue;
      const badge = document.createElement('span');
      badge.className = 'sgm-cal-official-badge';
      badge.textContent = x.ots + ' OT · ' + x.os + ' OS oficiais';
      const top = cell.querySelector('.monthTop');
      if (top) top.append(badge);
      cell.title = cell.title + ' · ' + badge.textContent;
    }
    // A seção de capacidade é uma estimativa. Exibir nela também um resumo
    // OFICIAL por oficina, para que toda OT programada esteja visível no mesmo
    // painel, sem transformar estimativas de profissionais em alocações reais.
    const capacidade = layout.querySelector('.monthDetails');
    if (capacidade && !capacidade.querySelector('[data-sgm-ots-por-oficina]')) {
      const grupos = new Map();
      for (const ot of ots) {
        const chave = [ot.equipe || 'Equipe não informada', ot.oficina || 'Oficina não informada'].join(' | ');
        const grupo = grupos.get(chave) || { equipe: ot.equipe, oficina: ot.oficina, ots: [], os: 0 };
        grupo.ots.push(ot);
        grupo.os += Number(ot.os_count) || ot.os_ids?.length || 0;
        grupos.set(chave, grupo);
      }
      const resumo = document.createElement('div');
      resumo.dataset.sgmOtsPorOficina = '1';
      resumo.className = 'sgm-cal-office-summary';
      resumo.innerHTML = `<div style="font-weight:800;color:#075f95;margin-bottom:8px">Programação oficial por equipe e oficina · ${h(dt(dia))}</div>
        <div style="font-size:12px;color:#47677c;margin-bottom:9px">Dados das OT gravadas no PostgreSQL, diferentes da simulação de profissionais e frentes abaixo.</div>
        ${grupos.size ? `<div class="sgm-cal-office-grid">
          ${[...grupos.values()].sort((a,b)=>(a.equipe||'').localeCompare(b.equipe||'')||(a.oficina||'').localeCompare(b.oficina||'')).map(g=>`
          <div class="sgm-cal-office-card">
            <b style="display:block;color:#173e58">${h(g.equipe)} · ${h(g.oficina)}</b>
            <div style="font-size:12px;margin:5px 0"><strong>${g.ots.length} OT</strong> · <strong>${g.os} OS</strong> programadas</div>
            ${g.ots.map(o=>`<div class="sgm-cal-office-ot"><b>${h(curto('OT',o.work_order_id))}</b> · ${h(o.location_label || o.title || 'Local não identificado')}</div>`).join('')}
          </div>`).join('')}</div>`
          : '<div style="font-size:12px;color:#60788c">Nenhuma OT oficialmente programada neste dia.</div>'}`;
      // A inserção dentro do cabeçalho flexível comprimia os dois painéis.
      const cabecalho = capacidade.querySelector('.row.space');
      if (cabecalho) cabecalho.after(resumo); else capacidade.prepend(resumo);
    }
    const legacy = layout.querySelector('h3');
    if (legacy && /^Atuação em/.test(legacy.textContent)) legacy.textContent = 'Simulação de capacidade · ' + dt(dia);
    const avisoLegado = content.querySelector('.monthLegend small');
    if (avisoLegado) avisoLegado.innerHTML = 'Os números originais de previsão indicam OS estimadas. Os selos azuis indicam OT/OS efetivamente programadas no PostgreSQL.';
  }

  function instalarMenuBancoOS() {
    // A navegação é definida no modelo V55.74: apenas Planejamento contém Banco de OS.
    // Não inserir botões dinâmicos na aba atualmente aberta.
    const menu = document.querySelector('.nav-secondary');
    if (!menu) return;
    const banco = menu.querySelector('[data-tab="24"]');
    if (!banco) return;
    const osIndice = new Map((D.rows || []).map(row => [row.id,row]));
    const novasPendentes = bancoOS.filter(os => !os.work_order_id && osIndice.get(os.os_id)?.sgmNova === true).length;
    let badge = banco.querySelector('.sgmb-menu-badge');
    if (novasPendentes > 0) {
      if (!badge) { badge=document.createElement('span');badge.className='sgmb-menu-badge';banco.append(badge); }
      badge.textContent=String(novasPendentes);
      badge.setAttribute('aria-label', novasPendentes+' novas OS sem OT');
    } else badge?.remove();
    if (tab === 24) {
      menu.querySelectorAll('.active').forEach(el => { if(el !== banco) el.classList.remove('active'); });
      banco.classList.add('active');
      banco.setAttribute('aria-current','page');
    } else {
      banco.classList.remove('active');
      banco.removeAttribute('aria-current');
    }
  }
  const canTabBancoAnterior = v42CanTab;
  v42CanTab = t => t === 24 || canTabBancoAnterior(t);
  const renderBancoAnterior = render;
  render = function(...args) {
    if (tab === 24) {
      const selecionada = tab; tab = 22;
      const resultado = renderBancoAnterior.apply(this,args);
      tab = selecionada;
      instalarMenuBancoOS();
      renderBancoOS();
      return resultado;
    }
    const resultado = renderBancoAnterior.apply(this,args);
    instalarMenuBancoOS();
    if (tab === 12) decorarCalendarioOficial();
    return resultado;
  };
  document.addEventListener('click', async ev => {
    const menu = ev.target.closest?.('[data-sgm-banco-menu]');
    if (menu) { ev.preventDefault(); ev.stopImmediatePropagation(); tab = 24; bancoFiltros.page = 0; render(); window.scrollTo(0,0); return; }
    // Checkboxes (inclusive cabeçalho): o evento change processa a seleção.
    const checkbox = ev.target.closest?.('[data-sgmb-select],[data-sgmb-select-filtered]');
    if (checkbox) { ev.stopImmediatePropagation(); return; }
    const somenteAnteriores = ev.target.closest?.('[data-sgmb-only-older]');
    if (somenteAnteriores) {
      ev.preventDefault();ev.stopImmediatePropagation();
      bancoFiltros.situacao=bancoFiltros.situacao==='anteriores'?'':'anteriores';
      bancoFiltros.novas=false;
      bancoFiltros.page=0;bancoSelecao.clear();renderBancoOS();return;
    }
    const somenteAtrasadas = ev.target.closest?.('[data-sgmb-only-overdue]');
    if (somenteAtrasadas) {
      ev.preventDefault();ev.stopImmediatePropagation();
      bancoFiltros.situacao=bancoFiltros.situacao==='atrasadas'?'':'atrasadas';
      bancoFiltros.novas=false;
      bancoFiltros.page=0;bancoSelecao.clear();renderBancoOS();return;
    }
    const somenteNovas = ev.target.closest?.('[data-sgmb-only-new]');
    if (somenteNovas) {
      ev.preventDefault();ev.stopImmediatePropagation();
      bancoFiltros.novas=!bancoFiltros.novas;
      if(bancoFiltros.novas) bancoFiltros.situacao='';
      bancoFiltros.page=0;
      bancoSelecao.clear();
      renderBancoOS();
      return;
    }
    const vincular = ev.target.closest?.('[data-sgmb-vincular]');
    if (vincular) {
      ev.preventDefault();ev.stopImmediatePropagation();
      const indice = new Map((D.rows||[]).map(row=>[row.id,row]));
      const selecionadas=[...bancoSelecao].map(id=>indice.get(id)).filter(Boolean);
      const ot=sdiRecords[bancoOTDestino];
      const info=ot && itens.get(ot.id);
      const grupo=selecionadas[0];
      const compativeis=selecionadas.length>0 && selecionadas.length<=100 &&
        grupo && selecionadas.every(row=>bancoGrupo(row)===bancoGrupo(grupo));
      if(!podeGerarOT() || !compativeis || !ot || !info ||
         !['rascunho','programada'].includes(info.state) ||
         !Number.isSafeInteger(info.revision) || info.revision<1 ||
         canonical(ot.team)!==canonical(grupo.team) ||
         canonical(ot.office)!==canonical(grupo.office) ||
         canonical(ot.building||ot.site)!==canonical(grupo.building||grupo.unit||grupo.local) ||
         (ot.rows||[]).length+selecionadas.length>100) {
        informar('OT incompatível ou alterada. Atualize a página e selecione uma OT do mesmo prédio, equipe e oficina.',{erro:true});
        return;
      }
      const osIds=selecionadas.map(row=>row.id);
      const pergunta='Vincular '+osIds.length+' OS à OT existente '+curto('OT',ot.id)+'?'+
        '\\n\\nEquipe: '+ot.team+' · Oficina: '+ot.office+' · Local: '+ot.building+
        '\\nNão será criada outra OT. A operação atualiza o vínculo no PostgreSQL.';
      const ok=typeof uiConfirm==='function'?await uiConfirm(pergunta):confirm(pergunta);
      if(!ok||pendente||tab!==24)return;
      pendente=true;informar('Vinculando OS à OT existente…',{processando:true});
      enviar({type:'SGM_OP_VINCULAR_OT',workOrderId:ot.id,osIds,expectedRevision:info.revision});
      return;
    }
    const gerar = ev.target.closest?.('[data-sgmb-gerar]');
    if (gerar) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      const indice = new Map((D.rows || []).map(r => [r.id,r]));
      const selecionadas = [...bancoSelecao].map(id => indice.get(id)).filter(Boolean);
      if (!podeGerarOT() || !selecionadas.length || selecionadas.length > 100) return;
      const primeiro = selecionadas[0];
      const mesmoGrupo = selecionadas.every(r =>
        canonical(r.building || r.unit || r.local) === canonical(primeiro.building || primeiro.unit || primeiro.local) &&
        canonical(r.office) === canonical(primeiro.office) && r.team === primeiro.team);
      if (!mesmoGrupo || !['Equipe 1','Equipe 2'].includes(primeiro.team)) {
        if (typeof v53Toast === 'function') v53Toast('Selecione OS de um mesmo prédio, oficina e equipe definida.');
        return;
      }
      const ids = selecionadas.map(r=>r.id);
      const local = String(primeiro.building || primeiro.unit || primeiro.local || 'Local sem especificação').trim().slice(0,240);
      const pergunta = `Gerar nova OT com ${ids.length} OS de ${primeiro.office} · ${local}?\\n\\nA OT ficará na coluna A programar e será registrada no banco institucional.`;
      const ok = typeof uiConfirm === 'function' ? await uiConfirm(pergunta) : confirm(pergunta);
      if (!ok || pendente || tab !== 24) return;
      pendente = true;
      informar('Criando OT no banco…', { processando: true });
      enviar({ type: 'SGM_OP_GERAR_OT', propostas: [{
        team: primeiro.team, office: primeiro.office, location_label: local,
        title: `${primeiro.office} · ${local}`.slice(0,240), os_ids: ids
      }] });
      return;
    }
    // SELECT: nunca redesenhar no clique/abertura, somente no evento change.
    const limpar = ev.target.closest?.('[data-sgmb-clear]');
    if (limpar) { ev.preventDefault(); ev.stopImmediatePropagation(); Object.assign(bancoFiltros,{site:'',building:'',office:'',q:'',page:0,novas:false,situacao:'fila'}); renderBancoOS(); return; }
    const pagina = ev.target.closest?.('[data-sgmb-page]');
    if (pagina) { ev.preventDefault(); ev.stopImmediatePropagation(); bancoFiltros.page = Math.max(0,bancoFiltros.page + Number(pagina.dataset.sgmbPage)); renderBancoOS(); }
  }, true);
  document.addEventListener('input', ev => {
    const filtro = ev.target.closest?.('[data-sgmb-filter="q"]');
    if (!filtro) return;
    bancoFiltros.q = filtro.value;
    bancoFiltros.page = 0;
    renderBancoOS();
  });
  document.addEventListener('change', ev => {
    const destino = ev.target.closest?.('[data-sgmb-existing-ot]');
    if (destino) { ev.stopImmediatePropagation(); bancoOTDestino=destino.value;renderBancoOS();return; }
    const filtro = ev.target.closest?.('[data-sgmb-filter]');
    if (filtro) {
      ev.stopImmediatePropagation();
      bancoFiltros[filtro.dataset.sgmbFilter] = filtro.value;
      bancoFiltros.page = 0;
      renderBancoOS();
      return;
    }
    const marcarTudo = ev.target.closest?.('[data-sgmb-select-filtered]');
    if (marcarTudo) {
      ev.stopImmediatePropagation();
      if (marcarTudo.checked) bancoSelecionarFiltradas();
      else { bancoSelecao.clear(); renderBancoOS(); }
      return;
    }
    const checkbox = ev.target.closest?.('[data-sgmb-select]');
    if (checkbox) {
      ev.stopImmediatePropagation();
      const id = checkbox.dataset.sgmbSelect;
      if (checkbox.checked) {
        const row = (D.rows || []).find(r => r.id === id);
        const selecionadas = [...bancoSelecao].map(os => (D.rows || []).find(r => r.id === os)).filter(Boolean);
        if (!row || selecionadas.length >= 100 || selecionadas.some(r => bancoGrupo(r) !== bancoGrupo(row))) {
          informar('Selecione até 100 OS do mesmo prédio, oficina e equipe. Para trocar de prédio, desmarque a seleção.');
        } else bancoSelecao.add(id);
      } else bancoSelecao.delete(id);
      renderBancoOS();
    }
  });


  // V55.79 — Execução: consulta objetiva das OS por situação.
  // Operações de encerramento continuam usando a ficha e as RPC já auditadas.
  const exOs = { q:'', status:'aberta', office:'', team:'', site:'', page:0, finalPage:0, finalQ:'', finalTipo:'todos', finalStatus:'', finalTeam:'', finalOffice:'', finalSite:'', finalDe:'', finalAte:'', reabrir:null, motivo:'', ocupado:false, msg:'' };
  let exAbertasCache = { lista:null, ids:new Set() };
  const exEstadoOS = row => {
    if (exAbertasCache.lista !== bancoOS) exAbertasCache = {
      lista:bancoOS, ids:new Set(bancoOS.map(x=>x.os_id))
    };
    const e=encerradas.get(row.id);
    const st=estados.get(row.id)?.os_state;
    if (e?.tipo==='sem_execucao' || st==='cancelada' || st==='nao_executada') return 'cancelada';
    if (e?.tipo==='executada' || st==='concluida') return 'concluida';
    // Banco de OS é a fonte oficial de demandas ainda abertas.
    return exAbertasCache.ids.has(row.id) ? 'aberta' : 'concluida';
  };
  const exRows = () => D.rows || [];
  const exPaginacao = (items, p, size=80) => {
    const paginas=Math.max(1,Math.ceil(items.length/size));
    return { items:items.slice(Math.min(p,paginas-1)*size,(Math.min(p,paginas-1)+1)*size), paginas };
  };
  function exFinalizarOSView() {
    const rows=exRows(), q=canonical(exOs.q);
    const all=rows.filter(row=>(!exOs.status||exEstadoOS(row)===exOs.status) &&
      (!exOs.office||row.office===exOs.office) && (!exOs.team||row.team===exOs.team) &&
      (!exOs.site||row.site===exOs.site) &&
      (!q||canonical([row.req,row.id,row.service,row.building,row.site,row.desc].join(' ')).includes(q)));
    const page=exPaginacao(all,exOs.page);
    const opts=(arr,v,label)=>'<option value="">'+label+'</option>'+
      [...new Set(arr.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(x=>'<option value="'+h(x)+'" '+(x===v?'selected':'')+'>'+h(x)+'</option>').join('');
    return `<style id="sgm-ex-os-style">
      #sgmExecOs{padding:0!important;border:none!important;box-shadow:none!important;background:transparent!important}
      #sgmExecOs .sgmex-filters{display:grid;grid-template-columns:repeat(5,minmax(150px,1fr));gap:10px;background:#fff;border:1px solid #dae6ef;border-radius:12px;padding:14px;margin:12px 0}
      #sgmExecOs .sgmex-filters label{display:grid;gap:5px;font-size:12px;font-weight:700;color:#35566e}
      #sgmExecOs .sgmex-filters select,#sgmExecOs .sgmex-filters input{width:100%;min-width:0;min-height:39px}
      #sgmExecOs .sgmex-table-wrap{overflow-x:auto;background:#fff;border:1px solid #dce6ed;border-radius:10px;margin:10px 0}
      #sgmExecOs .sgma-tabela{border-collapse:collapse;min-width:800px}
      #sgmExecOs .sgma-tabela th{background:#eaf2f7;position:sticky;top:0;text-align:left;padding:11px;color:#294961}
      #sgmExecOs .sgma-tabela td{vertical-align:middle;padding:11px;border-top:1px solid #e7edf2}
      #sgmExecOs .sgma-tabela th:last-child,#sgmExecOs .sgma-tabela td:last-child{width:120px;text-align:center}
      #sgmExecOs .sgmex-open{font-size:12px;white-space:nowrap;padding:8px 12px}
      #sgmExecOs .sgmex-pager{display:flex;gap:9px;align-items:center;justify-content:space-between;margin-top:12px;flex-wrap:wrap}
      #sgmExecOs .sgmex-pager-buttons{display:flex;align-items:center;gap:10px}
      @media(max-width:1100px){#sgmExecOs .sgmex-filters{grid-template-columns:repeat(3,minmax(0,1fr))}}
      @media(max-width:720px){#sgmExecOs .sgmex-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:480px){#sgmExecOs .sgmex-filters{grid-template-columns:1fr}}
    </style><section id="sgmExecOs" class="panel">
      <p class="sub">Localize a OS, abra a ficha e encerre por lá. OS que está numa OT aberta também pode ser encerrada: ela sai da OT.</p>
      <div class="sgmex-filters">
        <label>Pesquisa <input data-sgex-filter="q" type="search" value="${h(exOs.q)}" placeholder="Nº da OS, serviço ou prédio"></label>
        <label>Situação <select data-sgex-filter="status">
          ${[['','Todas'],['aberta','Abertas'],['concluida','Concluídas'],['cancelada','Canceladas']].map(([v,t])=>`<option value="${v}" ${exOs.status===v?'selected':''}>${t}</option>`).join('')}
        </select></label>
        <label>Campus / localidade <select data-sgex-filter="site">${opts(rows.map(x=>x.site),exOs.site,'Todos os campi')}</select></label>
        <label>Equipe <select data-sgex-filter="team">${opts(rows.map(x=>x.team),exOs.team,'Todas')}</select></label>
        <label>Oficina <select data-sgex-filter="office">${opts(rows.map(x=>x.office),exOs.office,'Todas')}</select></label>
      </div>
      <div class="sgmex-pager"><b>${all.length} OS encontradas</b>
      <small>Página ${Math.min(exOs.page,page.paginas-1)+1} de ${page.paginas}</small></div>
      <div class="sgmex-table-wrap"><table class="sgma-tabela" style="width:100%"><thead><tr><th>OS</th><th>Edificação / campus</th><th>Equipe / oficina</th><th>Situação</th><th>Ação</th></tr></thead>
      <tbody>${page.items.map(row=>`<tr><td><button type="button" class="sgmc-link" data-sgex-open="${h(row.id)}" title="Ver a ficha da OS">${h(row.req||row.id)}</button>${(()=>{const d=String(row.desc||row.service||'').trim();return d?`<small class="sgm-os-desc">${h(d.length>110?d.slice(0,107)+'…':d)}</small>`:''})()}</td>
        <td>${h(row.building||row.local||row.unit||'Sem localização')}<small>${h(row.site||'Campus a confirmar')}</small></td>
        <td>${h(row.team||'—')} · ${h(row.office||'—')}</td><td>${h(exEstadoOS(row))}</td>
        <td><button class="secondary sgmex-open" type="button" data-sgex-open="${h(row.id)}">Abrir ficha →</button></td></tr>`).join('')||'<tr><td colspan="5">Nenhuma OS encontrada.</td></tr>'}</tbody></table></div>
      <div class="sgmex-pager"><span>Página ${Math.min(exOs.page,page.paginas-1)+1} de ${page.paginas}</span><div class="sgmex-pager-buttons">
      <button type="button" class="secondary" data-sgex-page="-1" ${exOs.page<=0?'disabled':''}>← Anterior</button>
      <button type="button" class="secondary" data-sgex-page="1" ${exOs.page>=page.paginas-1?'disabled':''}>Próxima →</button></div></div>
      </section>`;
  }
  function exFinalizadasView() {
    const q=canonical(exOs.finalQ);
    // V55.86: mais filtros (situação, campus, equipe, oficina e período do encerramento).
    const diaOS=id=>String(encerradas.get(id)?.dia||estados.get(id)?.last_work_day||(typeof execution==='object'?execution[id]?.date:'')||'').slice(0,10);
    const oss=exRows().filter(row=>exEstadoOS(row)!=='aberta').map(row=>({
      tipo:'OS',id:row.id,num:row.req||row.id,local:row.building||row.local||'—',situacao:exEstadoOS(row),otId:Object.values(sdiRecords).find(o=>(o.rows||[]).includes(row.id))?.id||'',
      team:row.team||'',office:row.office||'',site:row.site||'',dia:diaOS(row.id)
    }));
    const ots=Object.values(sdiRecords).filter(o=>['concluida','cancelada'].includes(itens.get(o.id)?.state)).map(o=>({
      tipo:'OT',id:o.id,num:curto('OT',o.id),local:o.building||'—',situacao:itens.get(o.id)?.state||'—',otId:o.id,temOs:Boolean((o.rows||[]).length),
      team:o.team||'',office:o.office||'',site:o.site||'',dia:String(o.finalizedAt||o.validatedAt||o.date||'').slice(0,10)
    }));
    const base=[...oss,...ots];
    const all=base.filter(x=>(exOs.finalTipo==='todos'||exOs.finalTipo===x.tipo) &&
      (!exOs.finalStatus||x.situacao===exOs.finalStatus) && (!exOs.finalTeam||x.team===exOs.finalTeam) &&
      (!exOs.finalOffice||x.office===exOs.finalOffice) && (!exOs.finalSite||x.site===exOs.finalSite) &&
      (!exOs.finalDe||(x.dia&&x.dia>=exOs.finalDe)) && (!exOs.finalAte||(x.dia&&x.dia<=exOs.finalAte)) &&
      (!q||canonical([x.num,x.local,x.situacao,x.team,x.office,x.site].join(' ')).includes(q)));
    const optsF=(arr,v,label)=>'<option value="">'+label+'</option>'+
      [...new Set(arr.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(x=>'<option value="'+h(x)+'" '+(x===v?'selected':'')+'>'+h(x)+'</option>').join('');
    const dataBR=d=>d?d.split('-').reverse().join('/'):'—';
    const page=exPaginacao(all,exOs.finalPage);
    return `<style id="sgm-finalizadas-style">
      #sgmFinalizadas{padding:0!important;border:none!important;box-shadow:none!important;background:transparent!important}
      #sgmFinalizadas .sgmf-intro{font-size:13px;color:#5c7385;margin:0 0 12px}
      #sgmFinalizadas .sgmf-filtros{display:flex;flex-wrap:wrap;gap:12px;background:#fff;border:1px solid #d9e6ef;border-radius:12px;padding:14px;margin:0 0 12px}
      #sgmFinalizadas .sgmf-filtros label{flex:1 1 170px;display:grid;gap:5px;font-size:12px;font-weight:700;color:#35566e}
      #sgmFinalizadas .sgmf-filtros input,#sgmFinalizadas .sgmf-filtros select{width:100%;min-height:38px}
      #sgmFinalizadas .sgmf-resumo{font-weight:750;color:#1a4765;margin:10px 0}
      #sgmFinalizadas .sgmf-tablewrap{overflow:auto;background:#fff;border:1px solid #dce6ef;border-radius:11px}
      #sgmFinalizadas .sgmf-tablewrap .sgma-tabela{border-collapse:collapse;min-width:760px}
      #sgmFinalizadas .sgmf-tablewrap th{background:#eaf2f8;color:#244760;padding:11px;text-align:left;position:sticky;top:0}
      #sgmFinalizadas .sgmf-tablewrap td{border-top:1px solid #e9eff3;padding:11px;vertical-align:middle}
      #sgmFinalizadas .sgmf-tablewrap th:last-child,#sgmFinalizadas .sgmf-tablewrap td:last-child{width:175px}
      #sgmFinalizadas .sgmf-tablewrap td:last-child button{font-size:12px;margin:2px}
      #sgmFinalizadas .sgmf-paginacao{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
      #sgmFinalizadas .sgmf-paginacao>div{display:flex;gap:8px;align-items:center}
    </style><section id="sgmFinalizadas" class="panel">
      <p class="sgmf-intro">Consulte os encerramentos e, quando autorizado, solicite reabertura com justificativa. O histórico permanece auditado.</p>
      <div class="sgmf-filtros">
        <label>Pesquisar OS, OT ou local <input type="search" data-sgex-final="q" value="${h(exOs.finalQ)}" placeholder="Número ou local"></label>
        <label>Tipo <select data-sgex-final="tipo"><option value="todos">OS e OT</option><option value="OS" ${exOs.finalTipo==='OS'?'selected':''}>OS</option><option value="OT" ${exOs.finalTipo==='OT'?'selected':''}>OT</option></select></label>
        <label>Situação <select data-sgex-final="finalStatus">${[['','Todas'],['concluida','Concluídas'],['cancelada','Canceladas']].map(([v,t])=>`<option value="${v}" ${exOs.finalStatus===v?'selected':''}>${t}</option>`).join('')}</select></label>
        <label>Campus / localidade <select data-sgex-final="finalSite">${optsF(base.map(x=>x.site),exOs.finalSite,'Todos os campi')}</select></label>
        <label>Equipe <select data-sgex-final="finalTeam">${optsF(base.map(x=>x.team),exOs.finalTeam,'Todas')}</select></label>
        <label>Oficina <select data-sgex-final="finalOffice">${optsF(base.map(x=>x.office),exOs.finalOffice,'Todas')}</select></label>
        <label>Encerrada de <input type="date" data-sgex-final="finalDe" value="${h(exOs.finalDe)}"></label>
        <label>até <input type="date" data-sgex-final="finalAte" value="${h(exOs.finalAte)}"></label>
        <label style="flex:0 0 auto;align-self:end"><button type="button" class="secondary" data-sgex-final-limpar>Limpar filtros</button></label>
      </div><div class="sgmf-resumo">${all.length} registros encontrados</div>
      <p class="sgma-msg" role="status">${h(exOs.msg)}</p>
      ${exOs.reabrir ? `<div style="padding:12px;border:1px solid #c4d9e5;background:#f1f8fb;border-radius:8px;margin:8px 0">
        <b>Reabrir ${h(exOs.reabrir.tipo)} ${h(exOs.reabrir.num)}</b>
        <p style="font-size:12px">Justifique a reabertura. A OT e as OS vinculadas serão atualizadas conforme as regras do banco, sem apagar histórico.</p>
        <label>Motivo obrigatório <input data-sgex-motivo type="text" maxlength="500" value="${h(exOs.motivo)}" placeholder="Informe a justificativa"></label>
        <button type="button" class="action" data-sgex-confirmar ${exOs.ocupado?'disabled':''}>Confirmar reabertura</button>
        <button type="button" class="secondary" data-sgex-cancelar>Cancelar</button>
      </div>` : ''}
      <div class="sgmf-tablewrap"><table class="sgma-tabela" style="width:100%"><thead><tr><th>Tipo</th><th>Identificação</th><th>Local</th><th>Equipe / oficina</th><th>Data</th><th>Situação</th><th>Ação</th></tr></thead><tbody>
        ${page.items.map(x=>`<tr><td>${h(x.tipo)}</td><td>${x.tipo==='OS'?`<button type="button" class="sgmc-link" data-sgex-open="${h(x.id)}" title="Ver a ficha da OS">${h(x.num)}</button>`:`<button type="button" class="sgmc-link" data-sgmc-ver="${h(x.id)}" title="Ver as OS desta OT">${h(x.num)}</button>`}</td><td>${h(x.local)}<small style="display:block;color:#6a7f8e">${h(x.site||'')}</small></td><td>${h(x.team||'—')} · ${h(x.office||'—')}</td><td>${h(dataBR(x.dia))}</td><td>${h(x.situacao)}</td>
          <td>${x.tipo==='OS'?'<button type="button" class="secondary" data-sgex-open="'+h(x.id)+'">Abrir ficha</button>':''}
          ${ehGestor() && (x.tipo==='OT'?x.temOs:(x.otId&&x.situacao==='concluida'))?'<button type="button" class="secondary" data-sgex-reabrir="'+h(x.tipo+'|'+x.id)+'">Reabrir</button>':x.tipo==='OT'?'<small>'+(x.temOs?'Consulta':'OT sem OS vinculada')+'</small>':''}</td></tr>`).join('')||'<tr><td colspan="7">Nenhum registro encontrado.</td></tr>'}
      </tbody></table></div>
      <div class="sgmf-paginacao"><span>Página ${Math.min(exOs.finalPage,page.paginas-1)+1} de ${page.paginas}</span><div><button class="secondary" data-sgex-final-page="-1" ${exOs.finalPage<=0?'disabled':''}>Anterior</button><button class="secondary" data-sgex-final-page="1" ${exOs.finalPage>=page.paginas-1?'disabled':''}>Próxima</button></div></div>${typeof viewOsDaOt==='function'?viewOsDaOt(otsParaConcluir()):''}</section>`;
  }
  // Reabertura auditada: envio ao host, com confirmação, token único e revisão da OT.
  document.addEventListener('input',ev=>{
    const inp=ev.target.closest?.('[data-sgex-motivo]');
    if(inp)exOs.motivo=inp.value;
  },true);
  document.addEventListener('click',ev=>{
    const btn=ev.target.closest?.('[data-sgex-reabrir],[data-sgex-cancelar],[data-sgex-confirmar]');
    if(!btn)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(!ehGestor())return;
    if(btn.hasAttribute('data-sgex-cancelar')){exOs.reabrir=null;exOs.motivo='';exOs.msg='';render();return}
    if(btn.hasAttribute('data-sgex-reabrir')){
      const [tipo,id]=btn.dataset.sgexReabrir.split('|');
      const otId=tipo==='OT'?id:Object.values(sdiRecords).find(x=>(x.rows||[]).includes(id))?.id;
      const ot=itens.get(otId);
      if(!ot||!Number.isSafeInteger(ot.revision)||ot.revision<1){
        exOs.msg='OT vinculada ou revisão não disponível. Atualize a página.';render();return;
      }
      exOs.reabrir={tipo,id,num:tipo==='OT'?curto('OT',id):((D.rows||[]).find(x=>x.id===id)?.req||id),otId,revision:ot.revision};
      exOs.motivo='';exOs.msg='';render();return;
    }
    if(btn.hasAttribute('data-sgex-confirmar')){
      if(exOs.ocupado||!exOs.reabrir)return;
      const motivo=exOs.motivo.trim();
      if(motivo.length<5||motivo.length>500){exOs.msg='Informe um motivo entre 5 e 500 caracteres.';render();return;}
      exOs.ocupado=true;exOs.msg='Registrando a reabertura no banco…';render();
      enviar({type:'SGM_OP_REABRIR_FINALIZADA',entity:exOs.reabrir.tipo,
        id:exOs.reabrir.id,motivo,revision:exOs.reabrir.revision,
        requestId:crypto.randomUUID()});
    }
  },true);
  const canExecutionTab = v42CanTab;
  v42CanTab = n => n===25||n===26 ? ['Gestor','Supervisor','Encarregado','Secretaria de OS'].includes(papelRotulo) : canExecutionTab(n);
  const exRenderAnterior=render;
  render=function(...args) {
    if(tab!==25&&tab!==26) return exRenderAnterior.apply(this,args);
    const selecionada=tab;
    cot.pagina=false;
    tab=15;
    const resultado=exRenderAnterior.apply(this,args);
    tab=selecionada;
    // Subabas de Execução usam a renderização interna da OT, mas precisam
    // do cabeçalho da aba real em vez do título herdado da OT.
    const faixa=document.querySelector('.executive-strip');
    if(faixa){
      faixa.classList.add('sgm-vg-title');
      const topo=faixa.querySelector('.executive-strip-heading h2');
      if(topo)topo.textContent=selecionada===25?'Finalizar OS':'Finalizadas OS/OT';
      const eyebrow=faixa.querySelector('.eyebrow-dark');
      if(eyebrow)eyebrow.textContent='SEINFRA · FINALIZAÇÃO DA MANUTENÇÃO';
    }
    const content=document.getElementById('content');
    if(content) content.innerHTML=selecionada===25?exFinalizarOSView():exFinalizadasView();
    const nav=document.querySelector('.nav-secondary');
    if(nav) {
      nav.querySelectorAll('.active').forEach(x=>{x.classList.remove('active');x.removeAttribute('aria-current')});
      const btn=nav.querySelector('[data-tab="'+selecionada+'"]');
      if(btn){btn.classList.add('active');btn.setAttribute('aria-current','page')}
    }
    return resultado;
  };
  document.addEventListener('input',ev=>{
    const t=ev.target;
    if(t.matches?.('[data-sgex-filter="q"]')) {
      const start=t.selectionStart,end=t.selectionEnd;
      exOs.q=t.value;exOs.page=0;render();
      const next=document.querySelector('[data-sgex-filter="q"]');next?.focus({preventScroll:true});
      try{next?.setSelectionRange(start,end)}catch{}
    }
    if(t.matches?.('[data-sgex-final="q"]')) {
      const start=t.selectionStart,end=t.selectionEnd;
      exOs.finalQ=t.value;exOs.finalPage=0;render();
      const next=document.querySelector('[data-sgex-final="q"]');next?.focus({preventScroll:true});
      try{next?.setSelectionRange(start,end)}catch{}
    }
  },true);
  document.addEventListener('change',ev=>{
    const t=ev.target;
    if(t.matches?.('[data-sgex-filter]')&&t.dataset.sgexFilter!=='q'){
      ev.stopImmediatePropagation();exOs[t.dataset.sgexFilter]=t.value;exOs.page=0;render();return;
    }
    if(t.matches?.('[data-sgex-final="tipo"]')){
      ev.stopImmediatePropagation();exOs.finalTipo=t.value;exOs.finalPage=0;render();return;
    }
    // V55.86: demais filtros de Finalizadas OS/OT.
    const kF=t.dataset?.sgexFinal;
    if(kF&&kF.startsWith('final')&&kF in exOs){ev.stopImmediatePropagation();exOs[kF]=t.value;exOs.finalPage=0;render();}
  },true);
  document.addEventListener('click',ev=>{
    const t=ev.target.closest?.('[data-sgex-open],[data-sgex-page],[data-sgex-final-page],[data-sgex-final-limpar]');
    if(!t)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(t.hasAttribute('data-sgex-final-limpar')){Object.assign(exOs,{finalQ:'',finalTipo:'todos',finalStatus:'',finalTeam:'',finalOffice:'',finalSite:'',finalDe:'',finalAte:'',finalPage:0});render();return;}
    if(t.dataset.sgexOpen) {
      const row=exRows().find(x=>x.id===t.dataset.sgexOpen);
      if(row) showDetail(row);
      return;
    }
    if(t.dataset.sgexPage){exOs.page=Math.max(0,exOs.page+Number(t.dataset.sgexPage));render()}
    if(t.dataset.sgexFinalPage){exOs.finalPage=Math.max(0,exOs.finalPage+Number(t.dataset.sgexFinalPage));render()}
  },true);


  // V55.80 — Consultas: indicadores globais, rankings rastreáveis e localidades.
  // Não há comandos de gravação nesta seção; as estatísticas são do pacote oficial.
  const cs={q:'',tipo:'OS',base:'operacional',status:'todas',pagina:0,oficina:'',equipe:'',campus:'',edificio:'',de:'',ate:'',ranking:'equipe',localTipo:'OS',localQ:''};
  const csEstadosOT = new Map([['rascunho','aberta'],['programada','aberta'],
    ['em_execucao','aberta'],['concluida','concluida'],['cancelada','cancelada']]);
  const csStatusOT = o => csEstadosOT.get(itens.get(o.id)?.state) || 'aberta';
  const csTable = (heads,body,empty='Nenhum resultado encontrado.') =>
    '<div style="overflow:auto;margin-top:12px"><table class="sgma-tabela" style="width:100%"><thead><tr>'+
    heads.map(x=>'<th>'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+
    (body||'<tr><td colspan="'+heads.length+'">'+h(empty)+'</td></tr>')+'</tbody></table></div>';
  const csPaginar = (rows,page,size=80) => {
    const pages=Math.max(1,Math.ceil(rows.length/size));
    const p=Math.min(Math.max(0,page),pages-1);
    return {rows:rows.slice(p*size,(p+1)*size),pages,page:p};
  };
  let csUltimas=[];
  // V55.94: PDF da lista filtrada (todas as páginas), pela impressão do navegador.
  function csImprimir() {
    const rows=csUltimas; if(!rows.length)return;
    const dt=d=>d?d.split('-').reverse().join('/'):'—';
    const filtros=[['Status',{todas:'',aberta:'Abertas',concluida:'Concluídas',cancelada:'Canceladas'}[cs.status]],['Oficina',cs.oficina],['Equipe',cs.equipe],
      ['Campus',cs.campus],['Edifício',cs.edificio],['Abertura de',dt(cs.de).replace('—','')],['até',dt(cs.ate).replace('—','')],['Pesquisa',cs.q]]
      .filter(([,v])=>v).map(([k,v])=>k+': '+v).join(' · ')||'Sem filtros';
    const ehOS=cs.tipo==='OS';
    const linhas=rows.map(x=>'<tr><td><b>'+h(x.identificacao)+'</b></td>'+(ehOS?'<td>'+h(dt(x.data))+'</td>':'')+'<td>'+h(x.local)+(x.campus&&x.campus!=='—'&&x.campus!==x.local?'<br><small>'+h(x.campus)+'</small>':'')+
      '</td><td>'+h(x.equipe)+'<br><small>'+h(x.oficina)+'</small></td>'+(ehOS?'<td>'+h(x.servico.length>220?x.servico.slice(0,217)+'…':x.servico)+'</td>':'')+'<td>'+h(x.estado.charAt(0).toUpperCase()+x.estado.slice(1))+'</td></tr>').join('');
    const agora=new Date();
    const div=document.createElement('div');div.id='sgcsImpressao';
    div.innerHTML=`<style>#sgcsImpressao{display:none}@media print{@page{size:A4 landscape;margin:12mm}html,body{background:#fff!important}body>*:not(#sgcsImpressao){display:none!important}
      #sgcsImpressao{display:block!important;font:10.5px/1.4 Inter,Arial,sans-serif;color:#10283c}
      #sgcsImpressao h1{font-size:17px;margin:0 0 2px;color:#0b2f4c}#sgcsImpressao .sub{margin:0 0 10px;color:#45627a}
      #sgcsImpressao table{width:100%;border-collapse:collapse}#sgcsImpressao th{background:#eaf2f8;text-align:left;padding:5px 6px;border-bottom:1px solid #b9cddd}
      #sgcsImpressao td{padding:5px 6px;border-bottom:1px solid #e1e9ef;vertical-align:top}#sgcsImpressao tr{break-inside:avoid}#sgcsImpressao small{color:#5d7587}}</style>
      <h1>SEINFRA/UFG · Status de ${ehOS?'OS':'OT'} — ${rows.length} registro${rows.length===1?'':'s'}</h1>
      <p class="sub">${h(filtros)} · ${cs.base==='operacional'?'Base operacional':'Histórico completo'} · Gerado em ${h(agora.toLocaleDateString('pt-BR'))} às ${h(agora.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}))} · SGM</p>
      <table><thead><tr><th>${ehOS?'OS':'OT'}</th>${ehOS?'<th>Abertura</th>':''}<th>Local</th><th>Equipe / oficina</th>${ehOS?'<th>Serviço</th>':''}<th>Status</th></tr></thead><tbody>${linhas}</tbody></table>`;
    document.getElementById('sgcsImpressao')?.remove();
    document.body.append(div);
    const tituloAntes=document.title;
    document.title='SGM - Status de '+(ehOS?'OS':'OT')+(cs.edificio?' - '+cs.edificio:'');
    const fim=()=>{div.remove();document.title=tituloAntes;window.removeEventListener('afterprint',fim)};
    window.addEventListener('afterprint',fim);
    setTimeout(()=>window.print(),50);
  }
  function csStatusView() {
    const filtro=canonical(cs.q);
    // V55.87: mesma regra dos cartões de cima. "Base operacional" = as mesmas OS dos cartões
    // (corte temporal escolhido no cabeçalho); "Histórico completo" = todas as OS importadas.
    let operacionais=null, periodo='';
    try {
      operacionais=new Set(D.rows.filter(r=>r.div==='Predial'&&r.date>=cut()).filter(isOperational).concat(refrigRows()).map(r=>r.id));
      periodo=F.period==='all'?'todo o histórico':'últimos '+F.period+' meses';
    } catch { operacionais=null; }
    const usarOper=cs.base==='operacional'&&operacionais;
    const estadoCartao=row=>{
      let fechada=false; try{fechada=isClosed(row)}catch{fechada=exEstadoOS(row)!=='aberta'}
      if(!fechada)return 'aberta';
      return encerradas.get(row.id)?.tipo==='sem_execucao'?'cancelada':'concluida';
    };
    const oss=(D.rows||[]).filter(row=>!usarOper||operacionais.has(row.id)).map(row=>({
      tipo:'OS',id:row.id,identificacao:row.req||row.id,
      local:row.building||row.unit||row.local||row.site||'Sem local',
      oficina:row.office||'—', equipe:row.team||'—', campus:row.site||'—',
      data:String(row.date||''), servico:String(row.desc||row.service||''),
      estado:estadoCartao(row)
    }));
    const ots=Object.values(sdiRecords).map(o=>({
      tipo:'OT',id:o.id,identificacao:curto('OT',o.id),
      local:o.building||o.site||'Sem local',oficina:o.office||'—',
      equipe:o.team||'—',campus:o.site||'—',data:'',servico:'',estado:csStatusOT(o)
    }));
    const base=cs.tipo==='OT'?ots:oss;
    // V55.94: filtros por oficina, equipe, campus, edifício e data de abertura.
    const opcoes=(lista,campo)=>[...new Set(lista.map(x=>x[campo]).filter(v=>v&&v!=='—'))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const okCampus=x=>!cs.campus||x.campus===cs.campus;
    const rows=base.filter(x=>(cs.status==='todas'||x.estado===cs.status)&&
      (!cs.oficina||x.oficina===cs.oficina)&&(!cs.equipe||x.equipe===cs.equipe)&&okCampus(x)&&
      (!cs.edificio||x.local===cs.edificio)&&
      (!cs.de||(x.data&&x.data>=cs.de))&&(!cs.ate||(x.data&&x.data<=cs.ate))&&
      (!filtro||canonical([x.identificacao,x.local,x.equipe,x.oficina,x.campus,x.servico,x.id].join(' ')).includes(filtro)));
    csUltimas=rows;
    const sel=(campo,rot,lista)=>'<label>'+rot+' <select data-sgcs-filter="'+campo+'"><option value="">Todos</option>'+
      lista.map(v=>'<option value="'+h(v)+'" '+(cs[campo]===v?'selected':'')+'>'+h(v)+'</option>').join('')+'</select></label>';
    const ativos=['oficina','equipe','campus','edificio','de','ate','q'].some(k=>cs[k])||cs.status!=='todas';
    const p=csPaginar(rows,cs.pagina);
    const body=p.rows.map(x=>'<tr><td>'+(x.tipo==='OS'?'<button type="button" class="sgmc-link" data-sgcs-open="'+h(x.id)+'" title="Ver a ficha da OS">'+h(x.identificacao)+'</button>'+(x.servico?'<small class="sgm-os-desc">'+h(x.servico.length>110?x.servico.slice(0,107)+'…':x.servico)+'</small>':''):'<b>'+h(x.identificacao)+'</b>')+'</td>'+(cs.tipo==='OS'?'<td>'+h(x.data?x.data.split('-').reverse().join('/'):'—')+'</td>':'')+'<td>'+h(x.local)+
      (x.campus&&x.campus!=='—'&&x.campus!==x.local?'<br><small>'+h(x.campus)+'</small>':'')+
      '</td><td>'+h(x.equipe)+' · '+h(x.oficina)+'</td><td>'+h(x.estado)+'</td><td>'+
      (x.tipo==='OS'?'<button type="button" class="secondary" data-sgcs-open="'+h(x.id)+'">Abrir ficha</button>':
        '<button type="button" class="secondary" data-sgcs-ot>Consultar OT</button>')+'</td></tr>').join('');
    const nA=base.filter(x=>x.estado==='aberta').length,nC=base.filter(x=>x.estado==='concluida').length,nX=base.filter(x=>x.estado==='cancelada').length;
    return `<section id="sgmConsultas" class="panel" style="padding:18px">
      <h2>Status de OS/OT</h2>
      ${cs.tipo==='OS'?`<div style="background:#f3f8fb;border:1px solid #d6e4ee;border-radius:10px;padding:10px 14px;margin:6px 0 12px;font-size:13px;color:#2b4a60;line-height:1.55">
        ${usarOper
          ? `<b>Base operacional · ${h(periodo)}: ${oss.length.toLocaleString('pt-BR')} OS</b> — a mesma base dos cartões de cima.<br>O cartão <b>OS concluídas</b> soma concluídas e canceladas: <b>${nC.toLocaleString('pt-BR')} + ${nX.toLocaleString('pt-BR')} = ${(nC+nX).toLocaleString('pt-BR')}</b>.`
          : `<b>Histórico completo: ${oss.length.toLocaleString('pt-BR')} OS</b>, inclusive as anteriores ao corte temporal. Por isso os números são maiores que os dos cartões de cima.`}
      </div>`:''}
      <div class="sgma-kpis"><div class="sgma-kpi"><span>ABERTAS</span><b>${nA}</b></div>
        <div class="sgma-kpi"><span>CONCLUÍDAS</span><b>${nC}</b></div><div class="sgma-kpi"><span>CANCELADAS</span><b>${nX}</b></div></div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;margin:12px 0">
        <label>Base <select data-sgcs-filter="base"><option value="operacional" ${cs.base==='operacional'?'selected':''}>Base operacional (igual aos cartões)</option><option value="historico" ${cs.base==='historico'?'selected':''}>Histórico completo</option></select></label>
        <label>Tipo <select data-sgcs-filter="tipo"><option value="OS" ${cs.tipo==='OS'?'selected':''}>OS</option><option value="OT" ${cs.tipo==='OT'?'selected':''}>OT</option></select></label>
        <label>Status <select data-sgcs-filter="status">${[['todas','Todos'],['aberta','Abertas'],['concluida','Concluídas'],['cancelada','Canceladas']].map(([v,t])=>'<option value="'+v+'" '+(v===cs.status?'selected':'')+'>'+t+'</option>').join('')}</select></label>
        ${sel('oficina','Oficina',opcoes(base,'oficina'))}
        ${sel('equipe','Equipe',opcoes(base,'equipe'))}
        ${sel('campus','Campus / unidade',opcoes(base,'campus'))}
        ${sel('edificio','Edifício',opcoes(base.filter(okCampus),'local'))}
        ${cs.tipo==='OS'?`<label>Abertura de <input type="date" data-sgcs-filter="de" value="${h(cs.de)}"></label>
        <label>até <input type="date" data-sgcs-filter="ate" value="${h(cs.ate)}"></label>`:''}
        <label>Pesquisa <input type="search" data-sgcs-search value="${h(cs.q)}" placeholder="Número, prédio ou serviço"></label>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 4px">
        <b>${rows.length} registros</b>
        ${ativos?'<button type="button" class="secondary" data-sgcs-limpar>Limpar filtros</button>':''}
        <button type="button" data-sgcs-pdf ${rows.length?'':'disabled'}>Gerar PDF desta lista</button>
      </div>${csTable(cs.tipo==='OS'?['Identificação','Abertura','Local','Equipe / oficina','Status','Ação']:['Identificação','Local','Equipe / oficina','Status','Ação'],body)}
      <div style="display:flex;gap:9px;align-items:center;margin-top:12px">
        <button type="button" class="secondary" data-sgcs-page="-1" ${p.page===0?'disabled':''}>Anterior</button>
        Página ${p.page+1} de ${p.pages}
        <button type="button" class="secondary" data-sgcs-page="1" ${p.page===p.pages-1?'disabled':''}>Próxima</button>
      </div></section>`;
  }
  function csRankingDados() {
    // A auditoria no PostgreSQL é a fonte da verdade. Não inferir o usuário
    // pelos dados temporários do Calendário, nem misturar históricos reabertos.
    return (rankingOficial.registros||[]).map(e=>({
      id:e.os_id, team:e.equipe||'Sem equipe', office:e.oficina||'Sem oficina',
      usuario:e.usuario||'Não identificado', tipo:e.resultado
    }));
  }
  function csRankingView() {
    const eventos=csRankingDados();
    const coluna={equipe:'team',oficina:'office',usuario:'usuario'}[cs.ranking]||'team';
    const grupos=new Map();
    for(const e of eventos){
      const k=String(e[coluna]||'Não identificado');
      const a=grupos.get(k)||{chave:k,feitas:0,nao:0};
      if(e.tipo==='sem_execucao')a.nao++;
      else a.feitas++;
      grupos.set(k,a);
    }
    const ordered=[...grupos.values()].sort((a,b)=>b.feitas-a.feitas||b.nao-a.nao||a.chave.localeCompare(b.chave,'pt-BR'));
    const body=ordered.map((g,i)=>'<tr><td>'+(i+1)+'</td><td><b>'+h(g.chave)+'</b></td><td>'+g.feitas+'</td><td>'+g.nao+'</td><td>'+(g.feitas+g.nao)+'</td></tr>').join('');
    const total=eventos.filter(x=>x.tipo!=='sem_execucao').length;
    return `<section id="sgmConsultas" class="panel" style="padding:18px">
      <h2>Ranking de encerramento</h2>
      <p class="sub">Dados da auditoria oficial no PostgreSQL. Cada OS encerrada conta uma vez; reaberturas não entram no ranking atual.</p>
      ${rankingOficial.erro?'<p role="alert" style="color:#a63636">'+h(rankingOficial.erro)+'</p>':''}
      <div class="sgma-kpis"><div class="sgma-kpi"><span>OS CONCLUÍDAS</span><b>${total}</b></div>
        <div class="sgma-kpi"><span>SEM EXECUÇÃO</span><b>${eventos.length-total}</b></div>
        <div class="sgma-kpi"><span>GRUPOS</span><b>${ordered.length}</b></div></div>
      <label>Ranking por <select data-sgcs-rank>${[['equipe','Equipe'],['oficina','Oficina'],['usuario','Usuário responsável']].map(([v,t])=>`<option value="${v}" ${cs.ranking===v?'selected':''}>${t}</option>`).join('')}</select></label>
      ${csTable(['Posição',cs.ranking==='usuario'?'Responsável':cs.ranking==='oficina'?'Oficina':'Equipe','Concluídas','Sem execução','Total'],body)}
      <small>Fonte: eventos de encerramento auditados, com identidade do responsável pela gravação. OS encerradas sem execução contabilizadas separadamente.</small>
      </section>`;
  }
  function csLocaisView() {
    const mapa=new Map();
    const nomeLocal=x=>String(x?.building||x?.unit||x?.local||x?.site||'Sem localização').trim();
    const somar=(key,kind,state)=>{
      const o=mapa.get(key)||{local:key,os:0,osAbertas:0,ot:0,otAbertas:0};
      if(kind==='OS'){o.os++;if(state==='aberta')o.osAbertas++}
      else{o.ot++;if(state==='aberta')o.otAbertas++}
      mapa.set(key,o);
    };
    for(const row of D.rows||[])somar(nomeLocal(row),'OS',exEstadoOS(row));
    for(const ot of Object.values(sdiRecords))somar(nomeLocal(ot),'OT',csStatusOT(ot));
    const q=canonical(cs.localQ);
    const ordered=[...mapa.values()].filter(x=>!q||canonical(x.local).includes(q)).sort((a,b)=>
      cs.localTipo==='OT'?b.ot-a.ot||b.otAbertas-a.otAbertas||a.local.localeCompare(b.local,'pt-BR'):
      b.os-a.os||b.osAbertas-a.osAbertas||a.local.localeCompare(b.local,'pt-BR'));
    const body=ordered.map((x,i)=>'<tr><td>'+(i+1)+'</td><td><b>'+h(x.local)+'</b></td><td>'+x.os+'</td><td>'+x.osAbertas+'</td><td>'+x.ot+'</td><td>'+x.otAbertas+'</td></tr>').join('');
    return `<section id="sgmConsultas" class="panel" style="padding:18px"><h2>Localidades OS/OT</h2>
      <p class="sub">Quantidade de registros por edificação no recorte oficial carregado; OS e OT são contadas separadamente.</p>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0">
        <label>Ordenar por <select data-sgcs-local-tipo><option value="OS" ${cs.localTipo==='OS'?'selected':''}>Quantidade de OS</option>
        <option value="OT" ${cs.localTipo==='OT'?'selected':''}>Quantidade de OT</option></select></label>
        <label>Edificação <input type="search" data-sgcs-local-search value="${h(cs.localQ)}" placeholder="Pesquisar local"></label></div>
      <b>${ordered.length} localidades</b>
      ${csTable(['Posição','Edificação','OS totais','OS abertas','OT totais','OT abertas'],body)}</section>`;
  }
  const csCanTab = v42CanTab;
  v42CanTab = n => [27,28,29].includes(n) ? true : csCanTab(n);
  // Consultas: somente identidade e organização visual; consultas e filtros intactos.
  const csVisualCss = `<style id="sgm-consultas-identidade-css">
    #sgmConsultas{padding:0!important;border:0!important;box-shadow:none!important;background:transparent!important}
    #sgmConsultas>h2{display:none!important}
    #sgmConsultas>.sub{margin:0 0 14px;color:#5d7587;font-size:13px;line-height:1.5}
    #sgmConsultas .sgma-kpis{margin:12px 0 16px}
    #sgmConsultas .sgma-tabela{border-collapse:collapse;background:white;min-width:670px}
    #sgmConsultas .sgma-tabela th{background:#eaf2f8;text-align:left;color:#244a64;padding:11px}
    #sgmConsultas .sgma-tabela td{padding:11px;border-top:1px solid #e4edf3;vertical-align:middle}
    #sgmConsultas .sgma-tabela tbody tr:hover td{background:#f7fbfe}
    #sgmConsultas label{color:#35576d;font-size:12px;font-weight:700}
    #sgmConsultas label select,#sgmConsultas label input{min-height:38px}
    #sgmConsultas .sgma-tabela button{white-space:nowrap}
    @media(max-width:700px){#sgmConsultas .sgma-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
  </style>`;
  const csRenderAnterior=render;
  render=function(...args){
    if(![27,28,29].includes(tab))return csRenderAnterior.apply(this,args);
    const t=tab;tab=3;
    const resultado=csRenderAnterior.apply(this,args);
    tab=t;
    const faixa=document.querySelector('.executive-strip');
    if(faixa){
      faixa.classList.add('sgm-vg-title');
      const titulo=faixa.querySelector('.executive-strip-heading h2');
      if(titulo)titulo.textContent=t===27?'Status de OS/OT':t===28?'Ranking de encerramento':'Localidades OS/OT';
      const eyebrow=faixa.querySelector('.eyebrow-dark');
      if(eyebrow)eyebrow.textContent='SEINFRA · CONSULTAS DA MANUTENÇÃO';
    }
    const content=document.getElementById('content');
    if(content)content.innerHTML=csVisualCss+(t===27?csStatusView():t===28?csRankingView():csLocaisView());
    const menu=document.querySelector('.nav-secondary');
    if(menu){
      menu.querySelectorAll('.active').forEach(x=>{x.classList.remove('active');x.removeAttribute('aria-current')});
      const nav=menu.querySelector('[data-tab="'+t+'"]');
      if(nav){nav.classList.add('active');nav.setAttribute('aria-current','page')}
    }
    return resultado;
  };
  document.addEventListener('change',ev=>{
    const t=ev.target;
    if(t.matches?.('[data-sgcs-filter]')){
      ev.stopImmediatePropagation();
      cs[t.dataset.sgcsFilter]=t.value;cs.pagina=0;
      if(t.dataset.sgcsFilter==='campus')cs.edificio='';
      if(t.dataset.sgcsFilter==='tipo'){cs.de='';cs.ate='';cs.edificio='';}
      render();return;
    }
    if(t.matches?.('[data-sgcs-rank]')){
      ev.stopImmediatePropagation();cs.ranking=t.value;render();return;
    }
    if(t.matches?.('[data-sgcs-local-tipo]')){
      ev.stopImmediatePropagation();cs.localTipo=t.value;render();
    }
  },true);
  const csSearchChange=(t,field)=>{
    const selection=t.selectionStart,end=t.selectionEnd;
    cs[field]=t.value;if(field==='q')cs.pagina=0;
    render();
    const next=document.querySelector(field==='q'?'[data-sgcs-search]':'[data-sgcs-local-search]');
    next?.focus({preventScroll:true});
    try{next?.setSelectionRange(selection,end)}catch{}
  };
  document.addEventListener('input',ev=>{
    const t=ev.target;
    if(t.matches?.('[data-sgcs-search]'))csSearchChange(t,'q');
    if(t.matches?.('[data-sgcs-local-search]'))csSearchChange(t,'localQ');
  },true);
  document.addEventListener('click',ev=>{
    const t=ev.target.closest?.('[data-sgcs-open],[data-sgcs-ot],[data-sgcs-page],[data-sgcs-limpar],[data-sgcs-pdf]');
    if(!t)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(t.hasAttribute('data-sgcs-limpar')){Object.assign(cs,{q:'',status:'todas',oficina:'',equipe:'',campus:'',edificio:'',de:'',ate:'',pagina:0});render();return;}
    if(t.hasAttribute('data-sgcs-pdf')){csImprimir();return;}
    if(t.hasAttribute('data-sgcs-open')){
      const row=(D.rows||[]).find(x=>x.id===t.dataset.sgcsOpen);
      if(row)showDetail(row);return;
    }
    if(t.hasAttribute('data-sgcs-ot')){tab=15;render();return}
    if(t.hasAttribute('data-sgcs-page')){cs.pagina=Math.max(0,cs.pagina+Number(t.dataset.sgcsPage));render()}
  },true);


  // V55.81 — Localidades e Acessos ligados às RPC administrativas já existentes;
  // Fluxos rápidos exibidos sem habilitar operações que ainda não existem.
  const mnuCanTab=v42CanTab;
  v42CanTab = n => n===31 ? ehGestor() : n===30 ? true : mnuCanTab(n);
  function mnuFluxosView() {
    const botao=(id,titulo)=>'<button type="button" class="secondary" data-sgml-go="'+id+
      '" style="padding:8px 12px;white-space:normal;text-align:left">'+h(titulo)+' →</button>';
    const bloco=(titulo,passos,acoes)=>`<article style="border:1px solid #d6e4eb;background:#fff;border-radius:9px;padding:14px">
      <h3 style="margin:0 0 9px;color:#183d54">${h(titulo)}</h3>
      <p style="margin:0 0 12px;line-height:1.5">${h(passos)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${acoes.map(x=>botao(x[0],x[1])).join('')}</div></article>`;
    return `<section id="sgmManuais" class="panel" style="padding:18px">
      <h2>Fluxos rápidos</h2><p class="sub">Escolha a operação e abra a página. Tudo é gravado no banco, com o nome de quem fez.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px;margin:14px 0">
        ${bloco('1. Aprovar acessos','A pessoa pede acesso pelo link da página inicial (equipe) ou pelo link do Painel de Resultados (acompanhamento). O Gestor aprova em Acessos e define perfil, equipe e oficina.',[[19,'Acessos']])}
        ${bloco('2. Formar e programar OT','No Banco de OS, filtre e selecione as demandas; gere uma OT ou vincule a uma OT compatível. No Kanban, arraste a OT para o dia: a OT muda de dia, não é duplicada.',[[24,'Banco de OS'],[22,'Kanban']])}
        ${bloco('3. Alterar data de atendimento','Pesquise a OS ou a OT, escolha o dia útil e salve. A OS vinculada acompanha a data da sua OT.',[[32,'Alterar data'],[12,'Calendário'],[22,'Kanban']])}
        ${bloco('4. Programação e PDF','Confira a programação da semana e gere o PDF Semanal OT ou o Relatório da semana para enviar às equipes.',[[9,'Semanal OT · PDF']])}
        ${bloco('5. Execução em campo','O colaborador abre o aplicativo de campo (/campo/), vê as OS do dia e da semana da sua equipe e oficina e marca Executei ou Não consegui (com motivo). Executei já conclui a OS.',[])}
        ${bloco('6. Finalizar OT','Marque OT inteiras ou clique no número da OT para ver as OS e escolher as que foram feitas. As não marcadas podem voltar para o Banco de OS. Vale para qualquer OT aberta, com data de hoje até 60 dias atrás.',[['finalizarOT','Finalizar OT']])}
        ${bloco('7. Finalizar OS','Pesquise a OS, clique no número e use Encerrar na ficha (feita fora da programação ou sem execução, com motivo). Se ela estiver numa OT aberta, sai da OT.',[[25,'Finalizar OS']])}
        ${bloco('8. Consultar e gerar PDF','Em Status de OS/OT, filtre por situação, oficina, equipe, campus, edifício e data de abertura e gere o PDF da lista (ex.: OS abertas de um prédio).',[[27,'Status de OS/OT'],[26,'Finalizadas OS/OT']])}
        ${bloco('9. Resultados','Resultados mostra o planejado × executado por dia; o Painel de Resultados (/painel/) resume os números no celular para o acompanhamento da gestão.',[[11,'Resultados'],[1,'Diagnóstico']])}
        ${bloco('10. Localização','Consulte OS sem localização e corrija o prédio. Se faltar informação indispensável, encerre a OS pela ficha com o motivo.',[[6,'Sem localização'],[31,'Localidades · edifícios']])}
      </div>
      <div style="padding:10px;border-left:3px solid #1f7a91;background:#eff7fa;font-size:13px;line-height:1.55">
        <b>Instalar no celular:</b> abra o SGM no navegador e escolha "Adicionar à tela inicial" ou "Instalar aplicativo".
        <br><b>Reabrir:</b> o Gestor reabre OS e OT finalizadas em Finalizadas OS/OT, sempre com motivo; nada do histórico é apagado.
        <br><b>Ver como:</b> o Gestor vê o SGM como um perfil ou como uma pessoa, só para consulta (nada é gravado).
        <br><b>Manual completo:</b> veja Manuais → Manual geral do sistema.
      </div></section>`;
  }
  // V55.101 — Manual geral do sistema atualizado (versão na nuvem, perfis e fluxos atuais).
  function mnuManualView() {
    // V55.102: prints das telas novas (imagens ilustrativas, OS de exemplo) guardados no HTML de referência.
    let P={};try{P=JSON.parse(document.getElementById('sgm-manual-prints')?.textContent||'{}')}catch{P={}}
    const fig=(k,legenda,cel)=>P[k]&&/^data:image\/jpeg;base64,/.test(P[k])?`<figure class="sgmm-fig${cel?' sgmm-fig--cel':''}"><button type="button" data-sgmm-zoom="${h(k)}" data-sgmm-legenda="${h(legenda)}" aria-label="Ampliar: ${h(legenda)}"><img src="${P[k]}" alt="${h(legenda)}" loading="lazy"></button><figcaption>${h(legenda)} · imagem ilustrativa, clique para ampliar</figcaption></figure>`:'';
    const cap=(n,titulo,resumo,itens,img='')=>`<details class="sgmm-cap" ${n===1?'open':''}><summary><span>${n}</span><div><b>${h(titulo)}</b><small>${h(resumo)}</small></div></summary><div class="sgmm-corpo${img?' sgmm-corpo--img':''}"><ol>${itens.map(t=>'<li>'+t+'</li>').join('')}</ol>${img}</div></details>`;
    const perfis=[['Gestor','Tudo: planejamento, execução, consultas, acessos, reabertura e Ver como.'],
      ['Supervisor','Planejamento, execução, consultas e correção de local das OS.'],
      ['Encarregado','Programação e execução da sua equipe; finaliza OS e OT.'],
      ['Secretaria de OS','Acompanha a programação e finaliza OS e OT (baixa administrativa).'],
      ['Colaborador','Aplicativo de campo: OS do dia e da semana, Executei / Não consegui e total de concluídas.'],
      ['Técnico de manutenção','Rondas de manutenção nas edificações da sua área.'],
      ['Acompanhamento','Só consulta o Painel de Resultados no celular.']];
    return `<section id="sgmManual" class="panel" style="padding:18px;margin-top:18px"><style>
      .sgmm-aviso{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 14px;padding:10px 14px;border-left:3px solid #0067ac;background:#eaf4fb;border-radius:0 8px 8px 0;font-size:14px;color:#14324d}
      #sgmManual .sgmm-intro{margin:0 0 14px;color:#52677a;line-height:1.55;max-width:900px}
      #sgmManual .sgmm-fluxo{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 16px}
      #sgmManual .sgmm-fluxo span{background:#eaf2f8;color:#14324d;border-radius:999px;padding:6px 12px;font-weight:700;font-size:13px}
      #sgmManual .sgmm-fluxo i{color:#7a90a3;font-style:normal}
      #sgmManual .sgmm-cap{border:1px solid #d6e1ea;border-radius:10px;background:#fff;margin:0 0 10px}
      #sgmManual .sgmm-cap summary{display:flex;gap:12px;align-items:center;padding:12px 14px;cursor:pointer;list-style:none}
      #sgmManual .sgmm-cap summary::-webkit-details-marker{display:none}
      #sgmManual .sgmm-cap summary>span{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#0067ac;color:#fff;font-weight:800;flex:none}
      #sgmManual .sgmm-cap summary b{display:block;color:#0f2638;font-size:15.5px}#sgmManual .sgmm-cap summary small{color:#52677a;font-size:13px}
      #sgmManual .sgmm-cap ol{margin:0;padding:0 18px 14px 58px;line-height:1.6;color:#1c3042}#sgmManual .sgmm-cap li{margin:0 0 6px}
      #sgmManual .sgmm-corpo--img{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:16px;align-items:start;padding-right:16px}
      #sgmManual .sgmm-fig{margin:0 0 14px}#sgmManual .sgmm-fig--cel{max-width:280px;justify-self:center}
      #sgmManual .sgmm-fig button{display:block;width:100%;padding:0;border:1px solid #d6e1ea;border-radius:10px;overflow:hidden;background:#fff;cursor:zoom-in}
      #sgmManual .sgmm-fig img{display:block;width:100%;height:auto}
      #sgmManual .sgmm-fig figcaption{font-size:12px;color:#52677a;margin-top:5px;text-align:center}
      @media(max-width:900px){#sgmManual .sgmm-corpo--img{grid-template-columns:1fr;padding:0 14px}#sgmManual .sgmm-cap ol{padding-left:44px}}
      #sgmManual .sgmm-perfis{width:100%;border-collapse:collapse;margin:4px 0 16px;background:#fff;border:1px solid #d6e1ea;border-radius:10px;overflow:hidden}
      #sgmManual .sgmm-perfis th,#sgmManual .sgmm-perfis td{padding:9px 12px;text-align:left;border-top:1px solid #e4edf3;vertical-align:top;font-size:14px}
      #sgmManual .sgmm-perfis th{background:#eaf2f8;color:#244a64;border-top:0}
      #sgmManual h3{margin:18px 0 8px;color:#14324d;font-size:16px}
      #sgmManual .sgmm-termos{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:8px}
      #sgmManual .sgmm-termos div{background:#fff;border:1px solid #d6e1ea;border-radius:8px;padding:9px 12px;font-size:13.5px;line-height:1.45}
    </style>
      <span class="sectionlabel">ATUALIZAÇÃO · V55.80 A ${h(typeof SGM_VERSAO!=='undefined'?SGM_VERSAO:'')}</span><h2 style="display:block;margin:4px 0 8px">Como o SGM funciona hoje</h2>
      <p class="sgmm-intro">O SGM organiza a manutenção da UFG do pedido à conclusão. Tudo fica gravado no banco, com o nome de quem fez e quando. Este manual vale para a versão ${h(typeof SGM_VERSAO!=='undefined'?SGM_VERSAO:'atual')}.</p>
      <div class="sgmm-fluxo" aria-label="Fluxo da manutenção"><span>Banco de OS</span><i>›</i><span>Ordem de Trabalho (OT)</span><i>›</i><span>Kanban · dia</span><i>›</i><span>PDF da semana</span><i>›</i><span>Campo: Executei</span><i>›</i><span>Finalizar OS / OT</span><i>›</i><span>Resultados</span></div>
      <h3>Quem faz o quê</h3>
      <table class="sgmm-perfis"><thead><tr><th>Perfil</th><th>O que faz no SGM</th></tr></thead><tbody>${perfis.map(([a,b])=>'<tr><td><b>'+h(a)+'</b></td><td>'+h(b)+'</td></tr>').join('')}</tbody></table>
      <h3>Passo a passo</h3>
      ${cap(1,'Acesso e endereços','Como entrar e pedir acesso',[
        '<b>Operação (computador):</b> sgm-seinfra-ufg.vercel.app/operacao/ — gestão, planejamento, execução e consultas.',
        '<b>Campo (celular):</b> /campo/ — colaboradores e técnicos de manutenção.',
        '<b>Painel de Resultados (celular):</b> /painel/ — números das OS para o acompanhamento da gestão.',
        'Quem não tem conta clica em <b>Solicitar acesso</b>, informa nome, e-mail e senha e escolhe o perfil. O pedido do painel usa o link <b>Pedir acesso ao painel</b> e já vem com o perfil Acompanhamento.',
        'O Gestor aprova em <b>Cadastramento → Acessos</b>, definindo perfil, equipe e oficina. Senha esquecida: o Gestor redefine e a pessoa cria uma nova no primeiro acesso.'],fig('painel','Painel de Resultados no celular',true))}
      ${cap(2,'Planejar e programar','Banco de OS, OT, Kanban e datas',[
        'Em <b>Planejamento → Banco de OS</b>, filtre por oficina, equipe, campus e prioridade (Centros de Aulas e Casas do Estudante primeiro, depois emergenciais, depois GUT).',
        'Selecione as OS do mesmo atendimento e <b>gere a OT</b> ou vincule a uma OT compatível.',
        'No <b>Kanban</b>, arraste a OT para o dia. A OT muda de dia; ela não é duplicada. O Calendário mostra a mesma programação.',
        'Para trocar o dia de uma OS ou OT específica, use <b>Alterar data OS/OT</b>.',
        'Gere o <b>Semanal OT · PDF</b> ou o <b>Relatório da semana</b> (botão no topo) para enviar às equipes.'])}
      ${cap(3,'Execução em campo','Aplicativo do colaborador',[
        'O colaborador entra em /campo/ e vê as OS da sua equipe e oficina, por dia ou pela semana.',
        '<b>Executei</b> conclui a OS na hora, no nome dele. <b>Não consegui</b> pede o motivo e a OS volta para ser programada.',
        'No topo aparece o total de OS concluídas pela manutenção, as da semana e as da sua equipe e oficina, para acompanhar o avanço.'],fig('campo','Aplicativo de campo com o total de concluídas',true))}
      ${cap(4,'Finalizar OT','Finalização → Finalizar OT',[
        'Qualquer OT aberta pode ser concluída, mesmo antes do dia programado. A data da conclusão vai de hoje até 60 dias atrás.',
        '<b>OT inteira:</b> marque a caixinha da OT e clique em Concluir selecionadas → Confirmar. Todas as OS abertas dela ficam concluídas.',
        '<b>Só algumas OS:</b> clique no <b>número da OT</b>. No pop-up, clique no número de uma OS para ver os dados, marque as que foram feitas e conclua.',
        'Com a opção <b>"As OS não marcadas voltam para o Banco de OS"</b> ligada, as OS não feitas saem da OT e voltam a ser programadas. Desligada, elas continuam na OT.',
        'Quando todas as OS que ficaram na OT estão concluídas, a OT se conclui sozinha.'],fig('ot','Pop-up da OT: marcar as OS feitas e ver os dados de uma OS'))}
      ${cap(5,'Finalizar OS','Finalização → Finalizar OS',[
        'Pesquise pelo número, serviço ou prédio e clique no <b>número da OS</b> para abrir a ficha.',
        'Em <b>Encerrar</b>, escolha <b>feita fora da programação</b> ou <b>sem execução</b>, escreva o motivo e a data.',
        'Se a OS estiver numa OT aberta, ela sai da OT; uma OT que fica vazia e sem execução é cancelada.',
        'Todos os perfis podem encerrar (menos Acompanhamento). O encerramento só aparece quando a ficha é aberta por Finalizar OS.'])}
      ${cap(6,'Consultar e gerar PDF','Finalizadas, Status de OS/OT, Resultados',[
        '<b>Finalizadas OS/OT:</b> o que já foi concluído, com filtros por situação, campus, equipe, oficina e período. O número da OT abre as OS dela. O Gestor pode <b>Reabrir</b> com motivo.',
        '<b>Status de OS/OT:</b> filtre por situação, oficina, equipe, campus, edifício e data de abertura. <b>Gerar PDF desta lista</b> imprime todas as OS filtradas (escolha "Salvar como PDF").',
        'Exemplo: Base operacional → Status Abertas → Edifício Faculdade de Letras → Oficina Refrigeração → Gerar PDF.',
        '<b>Resultados:</b> planejado × executado por dia; clique no dia para ver as OS concluídas. <b>Corte temporal</b> (3 a 24 meses ou todo) no cabeçalho vale para todas as páginas.'],fig('status','Status de OS/OT com filtros e Gerar PDF desta lista')+fig('finalizadas','Finalizadas OS/OT: as OS de uma OT concluída'))}
      ${cap(7,'Ferramentas do Gestor','Acessos, Ver como e rastreabilidade',[
        '<b>Acessos:</b> aprovar, recusar, mudar perfil e escopo, desativar e redefinir senha.',
        '<b>Ver como:</b> escolha um perfil (Supervisor, Encarregado, Secretaria, Colaborador, Acompanhamento) ou uma pessoa e veja a tela dela. É só leitura; volte com <b>Voltar para Gestor</b>.',
        'Encerramentos, conclusões, devoluções ao Banco de OS, reaberturas e aberturas do painel ficam registrados com autor e horário.'])}
      ${cap(8,'Dicas e problemas comuns','Para o dia a dia',[
        'Use o botão <b>↻</b> no topo para atualizar os dados. Depois de uma atualização do SGM, a página recarrega sozinha.',
        '<b>Base operacional</b> (24 meses) é a base dos cartões; <b>Histórico completo</b> inclui as OS antigas. Por isso os números podem ser diferentes.',
        'Algo estranho ou uma ideia? Use <b>Sugestões e críticas</b> no cabeçalho.'])}
      <h3>Termos</h3>
      <div class="sgmm-termos">
        <div><b>OS</b> — Ordem de Serviço original do sistema da UFG.</div>
        <div><b>OT</b> — Ordem de Trabalho: agrupa OS do mesmo atendimento (equipe, oficina, local).</div>
        <div><b>Oficina</b> — Elétrica, Hidráulica, Refrigeração, Serralheria etc.</div>
        <div><b>Banco de OS</b> — OS abertas ainda sem OT, prontas para programar.</div>
        <div><b>Concluída</b> — serviço feito e registrado no SGM (não é a baixa no sistema da UFG).</div>
        <div><b>Sem execução</b> — OS encerrada sem serviço (duplicada, não procede etc.), com motivo.</div>
        <div><b>Prioridade</b> — edificações estratégicas, emergenciais e matriz GUT (gravidade, urgência, tendência).</div>
        <div><b>Corte temporal</b> — período de OS considerado nos números das páginas.</div>
      </div></section>`;
  }
  const mnuRenderAnterior=render;
  render=function(...args) {
    if(tab!==30 && tab!==31 && tab!==19 && tab!==16)return mnuRenderAnterior.apply(this,args);
    const original=tab;
    if(original===19 || original===31) adm.secao=original===31?'areas':'acessos';
    if(original===30)tab=16;
    if(original===31)tab=19;
    const resultado=mnuRenderAnterior.apply(this,args);
    tab=original;
    if(original===30){
      const content=document.getElementById('content');
      if(content) content.innerHTML=mnuFluxosView();
    }
    // V55.102: o manual original (com os prints das telas) continua; a atualização entra no final.
    if(original===16){
      const content=document.getElementById('content');
      if(content&&!content.querySelector('#sgmManual')){
        const nota=content.querySelector('.manual-footer-note');
        if(nota)nota.textContent='Os capítulos acima mostram as telas do SGM; onde houver diferença, vale a atualização abaixo. Hoje o SGM funciona na internet, com login próprio, permissões por perfil e tudo gravado no banco.';
        content.insertAdjacentHTML('afterbegin','<div class="sgmm-aviso"><b>Novidades da versão '+h(typeof SGM_VERSAO!=='undefined'?SGM_VERSAO:'atual')+':</b> Finalizar OT com escolha das OS, Status de OS/OT com PDF, Painel de Resultados e mais. <button type="button" class="secondary" data-sgmm-ir>Ver a atualização ↓</button></div>');
        content.insertAdjacentHTML('beforeend',mnuManualView());
      }
    }
    const menu=document.querySelector('.nav-secondary');
    if(menu){
      menu.querySelectorAll('.active').forEach(x=>{x.classList.remove('active');x.removeAttribute('aria-current')});
      const ativo=menu.querySelector('[data-tab="'+original+'"]');
      if(ativo){ativo.classList.add('active');ativo.setAttribute('aria-current','page');}
    }
    return resultado;
  };
  document.addEventListener('click',ev=>{
    const ir=ev.target.closest?.('[data-sgmm-ir]');
    if(ir){ev.preventDefault();ev.stopImmediatePropagation();document.getElementById('sgmManual')?.scrollIntoView({behavior:'smooth',block:'start'});return;}
    // V55.102: o bloqueio de botões sem gravação também segurava o zoom e os atalhos do manual antigo.
    const fecharZoom=ev.target.closest?.('#manualZoomClose')||ev.target.id==='manualZoom';
    if(fecharZoom){ev.preventDefault();ev.stopImmediatePropagation();const o=document.getElementById('manualZoom');if(o)o.hidden=true;document.body.classList.remove('manual-zoom-active');return;}
    const zoomAntigo=ev.target.closest?.('[data-manual-zoom]');
    if(zoomAntigo&&typeof manualIllustrations!=='undefined'){
      ev.preventDefault();ev.stopImmediatePropagation();
      const id=zoomAntigo.dataset.manualZoom,overlay=document.getElementById('manualZoom'),image=document.getElementById('manualZoomImage'),card=document.getElementById('manual-'+id);
      if(!overlay||!image||!manualIllustrations[id])return;
      const nome=card?.querySelector('.manual-card-name strong')?.textContent||'Tela do sistema';
      image.src=manualIllustrations[id];image.alt='Tela ampliada: '+nome;
      const t=document.getElementById('manualZoomTitle');if(t)t.textContent=nome;
      overlay.hidden=false;document.body.classList.add('manual-zoom-active');return;
    }
    const irPagina=ev.target.closest?.('[data-manual-go]');
    if(irPagina){
      ev.preventDefault();ev.stopImmediatePropagation();
      const destino=Number(irPagina.dataset.manualGo);
      if(!Number.isInteger(destino)||!v42CanTab(destino)){if(typeof v53Toast==='function')v53Toast('Esta página não está disponível para o seu perfil.');return;}
      tab=destino;cot.pagina=false;render();window.scrollTo(0,0);return;
    }
    const zoom=ev.target.closest?.('[data-sgmm-zoom]');
    if(zoom){
      ev.preventDefault();ev.stopImmediatePropagation();
      const overlay=document.getElementById('manualZoom'),image=document.getElementById('manualZoomImage'),img=zoom.querySelector('img');
      if(!overlay||!image||!img)return;
      image.src=img.src;image.alt='Tela ampliada: '+zoom.dataset.sgmmLegenda;
      const t=document.getElementById('manualZoomTitle');if(t)t.textContent=zoom.dataset.sgmmLegenda||'Tela do sistema';
      overlay.hidden=false;document.body.classList.add('manual-zoom-active');document.getElementById('manualZoomClose')?.focus();
      return;
    }
    const botao=ev.target.closest?.('[data-sgml-go]');
    if(!botao)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(botao.dataset.sgmlGo==='finalizarOT'){
      if(!podeConcluirOT()){if(typeof v53Toast==='function')v53Toast('Perfil sem permissão para finalizar OT.');return;}
      tab=15;cot.pagina=true;render();window.scrollTo(0,0);return;
    }
    const destino=Number(botao.dataset.sgmlGo);
    if(!Number.isInteger(destino)||!v42CanTab(destino)){
      if(typeof v53Toast==='function')v53Toast('Seu perfil não tem acesso a esta página.');
      return;
    }
    tab=destino;cot.pagina=false;render();window.scrollTo(0,0);
  },true);


  // V55.84 — submenu Calendário: alterar dia de atendimento de uma OT.
  // Quando uma OS pertence à OT, sua data é a data coletiva da OT, evitando
  // agendas conflitantes para OS dentro da mesma ordem de trabalho.
  const reag={q:'',tipo:'todas',equipe:'',localidade:'',oficina:'',page:0,msg:''};
  const REAG_POR_PAGINA=40;
  const reagCanTab=v42CanTab;
  v42CanTab=n=>n===32?podeMover():reagCanTab(n);
  const reagRows=new Map((D.rows||[]).map(r=>[r.id,r]));
  const reagOptions=(valores,atual,titulo)=>{
    const itens=[...new Set(valores.filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'pt-BR'));
    return '<option value="">'+h(titulo)+'</option>'+itens.map(x=>'<option value="'+h(x)+'" '+(x===atual?'selected':'')+'>'+h(x)+'</option>').join('');
  };
  function reagView(){
    const q=canonical(reag.q);
    // Exibir também OT concluídas/canceladas para consulta, nunca para editar.
    // A fonte é exclusivamente a coleção de OT retornada pelo PostgreSQL.
    const all=Object.values(sdiRecords);
    const situacao=o=>itens.get(o.id)?.state||'indefinida';
    const localidade=o=>o.site||reagRows.get((o.rows||[])[0])?.site||'';
    const ots=all.filter(o=>{
      const it=itens.get(o.id);
      if(!it)return false;
      if(reag.equipe && o.team!==reag.equipe)return false;
      if(reag.localidade && localidade(o)!==reag.localidade)return false;
      if(reag.oficina && o.office!==reag.oficina)return false;
      if(reag.tipo==='sem_data'&&o.date)return false;
      if(reag.tipo==='com_data'&&!o.date)return false;
      if(reag.tipo==='abertas'&&['concluida','cancelada'].includes(it.state))return false;
      if(reag.tipo==='concluidas'&&it.state!=='concluida')return false;
      if(reag.tipo==='canceladas'&&it.state!=='cancelada')return false;
      return !q||canonical([curto('OT',o.id),o.id,o.title,o.building,localidade(o),o.team,o.office,
        ...(o.rows||[]).flatMap(id=>{const r=reagRows.get(id);return [r?.req||id,r?.service,r?.desc]})].join(' ')).includes(q);
    }).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||
      (a.building||'').localeCompare(b.building||'','pt-BR'));
    const paginas=Math.max(1,Math.ceil(ots.length/REAG_POR_PAGINA));
    reag.page=Math.max(0,Math.min(reag.page,paginas-1));
    const fatia=ots.slice(reag.page*REAG_POR_PAGINA,(reag.page+1)*REAG_POR_PAGINA);
    return `<style id="sgmrg-css">
      #sgmReagendar{border:0;box-shadow:none;background:transparent;padding:0!important}
      #sgmReagendar .sgmrg-intro{font-size:13px;color:#5c7183;margin:0 0 14px}
      #sgmReagendar .sgmrg-filters{display:grid;grid-template-columns:repeat(4,minmax(140px,1fr));gap:12px;padding:14px;border:1px solid #dbe6ee;border-radius:12px;background:#fff;margin-bottom:12px}
      #sgmReagendar .sgmrg-filters label{display:grid;gap:5px;font-size:12px;font-weight:750;color:#38576b}
      #sgmReagendar .sgmrg-filters input,#sgmReagendar .sgmrg-filters select{width:100%;min-width:0;min-height:38px;border-radius:7px}
      #sgmReagendar .sgmrg-toolbar{display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap;margin:10px 0}
      #sgmReagendar .sgmrg-count{font-size:14px;font-weight:800;color:#163d59}
      #sgmReagendar .sgmrg-table-wrap{overflow:auto;background:white;border:1px solid #dbe6ee;border-radius:11px;max-height:70vh}
      #sgmReagendar .sgma-tabela{border-collapse:collapse;min-width:900px}
      #sgmReagendar .sgma-tabela th{position:sticky;top:0;background:#edf4f8;z-index:1;color:#26475d;padding:12px;text-align:left}
      #sgmReagendar .sgma-tabela td{padding:11px 12px;border-top:1px solid #e9eff3;vertical-align:middle}
      #sgmReagendar .sgma-tabela tbody tr:hover td{background:#f7fbfe}
      #sgmReagendar .sgmrg-ot{background:none;border:0;padding:0;color:#0a5d94;text-decoration:underline;cursor:pointer;font-weight:800;font-size:13px}
      #sgmReagendar .sgmrg-details{margin-top:7px;max-width:420px}
      #sgmReagendar .sgmrg-details summary{cursor:pointer;font-size:12px;color:#42697f}
      #sgmReagendar .sgmrg-details ul{margin:7px 0 0;padding-left:20px;max-height:170px;overflow:auto;font-size:12px}
      #sgmReagendar .sgmrg-details li{padding:3px 0}
      #sgmReagendar .sgmrg-date{min-width:150px}
      #sgmReagendar .sgmrg-pagination{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:12px}
      @media(max-width:950px){#sgmReagendar .sgmrg-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:560px){#sgmReagendar .sgmrg-filters{grid-template-columns:1fr}}
    </style>
    <section id="sgmReagendar" class="panel">
      <p class="sgmrg-intro">Consulte as OS vinculadas a cada OT antes de alterar a programação. A alteração da OT atualiza a programação das OS vinculadas.</p>
      <div class="sgmrg-filters">
        <label>Pesquisar OS, OT ou prédio<input data-sgmrg-search type="search" value="${h(reag.q)}" placeholder="Número, prédio ou serviço"></label>
        <label>Equipe<select data-sgmrg-filter="equipe">${reagOptions(all.map(o=>o.team),reag.equipe,'Todas as equipes')}</select></label>
        <label>Localidade<select data-sgmrg-filter="localidade">${reagOptions(all.map(localidade),reag.localidade,'Todas as localidades')}</select></label>
        <label>Oficina<select data-sgmrg-filter="oficina">${reagOptions(all.map(o=>o.office),reag.oficina,'Todas as oficinas')}</select></label>
        <label>Situação<select data-sgmrg-tipo>
          <option value="todas" ${reag.tipo==='todas'?'selected':''}>Todas as OT cadastradas</option>
          <option value="abertas" ${reag.tipo==='abertas'?'selected':''}>Abertas</option>
          <option value="com_data" ${reag.tipo==='com_data'?'selected':''}>Programadas com data</option>
          <option value="sem_data" ${reag.tipo==='sem_data'?'selected':''}>A programar (sem data)</option>
          <option value="concluidas" ${reag.tipo==='concluidas'?'selected':''}>Concluídas (consulta)</option>
          <option value="canceladas" ${reag.tipo==='canceladas'?'selected':''}>Canceladas (consulta)</option>
        </select></label>
        <div style="display:flex;align-items:end;gap:8px;flex-wrap:wrap">
          <button type="button" class="secondary" data-sgmrg-clear>Limpar</button>
          <button type="button" class="secondary" data-sgmrg-ir="24">Banco de OS</button>
          <button type="button" class="secondary" data-sgmrg-ir="22">Kanban</button>
        </div>
      </div>
      <p role="status" class="sgma-msg">${h(reag.msg)}</p>
      <div class="sgmrg-toolbar"><b class="sgmrg-count">${ots.length} OT encontradas</b><small>Consulta completa dos registros carregados do PostgreSQL · ${all.length} OT no total</small></div>
      <div class="sgmrg-table-wrap"><table class="sgma-tabela" style="width:100%">
        <thead><tr><th>OT e OS vinculadas</th><th>Equipe / oficina / local</th><th>Data atual</th><th>Nova data</th><th>Ação</th></tr></thead><tbody>
        ${fatia.map(o=>{
          const it=itens.get(o.id);
          const encerrada=['concluida','cancelada'].includes(it?.state);
          const aprovado=!semAprov&&it?.review==='aprovado';
          const bloqueada=encerrada||aprovado;
          const os=(o.rows||[]).map(id=>({id,row:reagRows.get(id)}));
          const listagem=os.map(x=>'<li><b>OS '+h(x.row?.req||x.id)+'</b> · '+h(x.row?.service||x.row?.desc||'Serviço não informado')+'</li>').join('');
          return `<tr><td>
            <button type="button" class="sgmrg-ot" data-sgmrg-details="${h(o.id)}" aria-label="Exibir OS vinculadas à ${h(curto('OT',o.id))}">${h(curto('OT',o.id))}</button>
            <details class="sgmrg-details" data-sgmrg-detail="${h(o.id)}"><summary>${os.length} OS vinculada(s) · ver relação</summary><ul>${listagem||'<li>Nenhuma OS informada.</li>'}</ul></details>
            </td>
            <td><b>${h(o.team||'—')}</b> · ${h(o.office||'—')}<small>${h(o.building||'—')} · ${h(localidade(o))}</small></td>
            <td>${o.date?h(dt(o.date)):'A programar'}${encerrada?'<small> · '+h(situacao(o))+'</small>':''}</td>
            <td>${bloqueada?'—':`<input class="sgmrg-date" type="date" data-sgmrg-dia="${h(o.id)}" min="${h(hoje())}"
              value="${h(o.date&&o.date>=hoje()?o.date:'')}">`}</td>
            <td>${encerrada?'<small>Somente consulta</small>':
              aprovado?'<small>Roteiro aprovado: reabra no Kanban</small>':
              '<button type="button" class="action" data-sgmrg-salvar="'+h(o.id)+'" '+(pendente?'disabled':'')+'>Salvar data</button>'}</td>
          </tr>`;
        }).join('')||'<tr><td colspan="5">Nenhuma OT corresponde aos filtros.</td></tr>'}
        </tbody></table></div>
      <div class="sgmrg-pagination">
        <button type="button" class="secondary" data-sgmrg-page="-1" ${reag.page===0?'disabled':''}>← Anterior</button>
        <small>Página ${reag.page+1} de ${paginas}</small>
        <button type="button" class="secondary" data-sgmrg-page="1" ${reag.page>=paginas-1?'disabled':''}>Próxima →</button>
      </div>
    </section>`;
  }
  const reagRenderAnterior=render;
  render=function(...args){
    if(tab!==32)return reagRenderAnterior.apply(this,args);
    const selected=tab;tab=12;
    const result=reagRenderAnterior.apply(this,args);
    tab=selected;
    // A renderização interna usa o Calendário como base, mas deve restaurar
    // a identidade visual da aba real "Alterar data OS/OT".
    const faixa=document.querySelector('.executive-strip');
    if(faixa){
      faixa.classList.add('sgm-vg-title','sgm-planning-title');
      const titulo=faixa.querySelector('.executive-strip-heading h2');
      if(titulo)titulo.textContent='Alterar data OS/OT';
      const subtitulo=faixa.querySelector('.eyebrow-dark');
      if(subtitulo)subtitulo.textContent='SEINFRA · PLANEJAMENTO DA MANUTENÇÃO';
    }
    const c=document.getElementById('content');
    if(c)c.innerHTML=reagView();
    const menu=document.querySelector('.nav-secondary');
    if(menu){menu.querySelectorAll('.active').forEach(x=>{x.classList.remove('active');x.removeAttribute('aria-current')});
      const b=menu.querySelector('[data-tab="32"]');if(b){b.classList.add('active');b.setAttribute('aria-current','page')}}
    return result;
  };
  document.addEventListener('change',ev=>{
    if(ev.target.matches?.('[data-sgmrg-tipo]')){
      ev.stopImmediatePropagation();reag.tipo=ev.target.value;reag.page=0;render();return;
    }
    const filtro=ev.target.closest?.('[data-sgmrg-filter]');
    if(filtro){ev.stopImmediatePropagation();reag[filtro.dataset.sgmrgFilter]=filtro.value;reag.page=0;render();}

  },true);
  document.addEventListener('input',ev=>{
    const t=ev.target;if(!t.matches?.('[data-sgmrg-search]'))return;
    const start=t.selectionStart,end=t.selectionEnd;
    reag.q=t.value;reag.page=0;render();
    const inp=document.querySelector('[data-sgmrg-search]');inp?.focus({preventScroll:true});
    try{inp?.setSelectionRange(start,end)}catch{}
  },true);
  document.addEventListener('click',ev=>{
    const b=ev.target.closest?.('[data-sgmrg-salvar],[data-sgmrg-ir],[data-sgmrg-details],[data-sgmrg-page],[data-sgmrg-clear]');
    if(!b)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(b.hasAttribute('data-sgmrg-details')){
      const detalhe=document.querySelector('[data-sgmrg-detail="'+CSS.escape(b.dataset.sgmrgDetails)+'"]');
      if(detalhe)detalhe.open=!detalhe.open;
      return;
    }
    if(b.hasAttribute('data-sgmrg-page')){
      reag.page=Math.max(0,reag.page+Number(b.dataset.sgmrgPage));render();return;
    }
    if(b.hasAttribute('data-sgmrg-clear')){
      Object.assign(reag,{q:'',tipo:'todas',equipe:'',localidade:'',oficina:'',page:0,msg:''});render();return;
    }
    if(b.hasAttribute('data-sgmrg-ir')){
      const n=Number(b.dataset.sgmrgIr);if(v42CanTab(n)){tab=n;render();window.scrollTo(0,0)}
      return;
    }
    if(!podeMover()||pendente)return;
    const id=b.dataset.sgmrgSalvar,it=itens.get(id),o=sdiRecords[id];
    const dia=document.querySelector('[data-sgmrg-dia="'+CSS.escape(id)+'"]')?.value||'';
    if(!it||!o||['concluida','cancelada'].includes(it.state))return;
    if(!dia||dia===o.date){reag.msg='Informe uma nova data diferente da atual.';render();return}
    if(!diaUtil(dia)||dia<hoje()||(settings.start&&dia<settings.start)){
      reag.msg='Escolha um dia útil atual ou futuro, respeitando o início do serviço.';render();return;
    }
    if(!semAprov&&it.review==='aprovado'){
      reag.msg='Roteiro aprovado. Reabra para ajuste no Kanban antes de alterar.';render();return;
    }
    pendente=true;reag.msg='Gravando nova data no PostgreSQL…';render();
    enviar({type:'SGM_OP_MOVER_DIA',movimento:{
      workOrderId:id,date:dia,expectedRevision:it.revision,semRoteiro:!it.routeId
    }});
  },true);

  // TELA "SEM LOCALIZAÇÃO" — fila de saneamento operacional, não o antigo
  // demonstrativo estático de OS arquivadas/duplicadas.
  const tri={q:'',problema:'todas',page:0,os:null,acao:'',mensagem:''};
  // V55.105: o local mostrado na linha (prédio, unidade ou local informado) é a sugestão aceita em lote.
  const PLACEHOLDER_LOCAL=/confirmar|indefinid|não informad|nao informad|sem local|a definir/i;
  const triTextoLocal = row => String(row.building||row.unit||row.local||'').trim();
  const triMissing = row => {
    const site=String(row.site||'').trim();
    const building=triTextoLocal(row);
    const team=String(row.team||'').trim();
    const office=String(row.office||'').trim();
    return {
      site:!site||/confirmar|indefinid|não informad|nao informad|a definir/i.test(site),
      building:row.territoryReview===true||!building||PLACEHOLDER_LOCAL.test(building),
      team:!team||/sem equipe|a definir|confirmar/i.test(team),
      office:!office||/a definir|não identificad|nao identificad/i.test(office),
    };
  };
  function triView(){
    const rows=new Map((D.rows||[]).map(row=>[row.id,row]));
    const abertas=new Map(bancoOS.map(item=>[item.os_id,item]));
    const criticas=[...abertas.keys()].map(id=>rows.get(id)).filter(Boolean)
      .map(row=>({row,missing:triMissing(row)}))
      .filter(x=>Object.values(x.missing).some(Boolean) && !encerradas.has(x.row.id));
    // Sugestão aceitável: campus identificado e um nome de local na linha, só faltando conferir.
    const sugeridas=criticas.filter(({row,missing})=>!missing.site&&row.territoryReview===true&&
      triTextoLocal(row)&&!PLACEHOLDER_LOCAL.test(triTextoLocal(row))&&triTextoLocal(row).length<=220);
    tri.sugeridas=sugeridas.map(({row})=>({os_id:row.id,texto:triTextoLocal(row)}));
    const numeros={all:criticas.length,site:criticas.filter(x=>x.missing.site).length,
      building:criticas.filter(x=>x.missing.building).length,
      team:criticas.filter(x=>x.missing.team).length,
      office:criticas.filter(x=>x.missing.office).length};
    const q=canonical(tri.q);
    const filtradas=criticas.filter(({row,missing})=>
      (tri.problema==='todas'||missing[tri.problema]) &&
      (!q||canonical([row.req,row.id,row.site,row.building,row.unit,row.local,
        row.office,row.team,row.service,row.desc].join(' ')).includes(q)));
    const n=35,pages=Math.max(1,Math.ceil(filtradas.length/n));
    tri.page=Math.max(0,Math.min(tri.page,pages-1));
    const pagina=filtradas.slice(tri.page*n,(tri.page+1)*n);
    const rotulo={site:'Campus não identificado',building:'Prédio não identificado',
      team:'Equipe a definir',office:'Oficina a definir'};
    const marcadores=m=>Object.keys(rotulo).filter(k=>m[k])
      .map(k=>'<span class="sgmt-tag">'+rotulo[k]+'</span>').join('');
    return `<style id="sgm-tri-css">
      #sgm-tri{padding:0!important;border:0!important;box-shadow:none!important;background:transparent!important}
      #sgm-tri .sgmt-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
      #sgm-tri .sgmt-head h2{font-size:20px;margin:0;color:#183d57}
      #sgm-tri .sgmt-lead{font-size:13px;color:#536e82;margin:6px 0 14px}
      #sgm-tri .sgmt-counter{border:1px solid #dbbca4;background:#fff7ed;border-radius:12px;
        display:inline-flex;gap:14px;align-items:center;padding:12px 18px;margin:0 0 12px}
      #sgm-tri .sgmt-sugestao{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap;
        margin:0 0 12px;padding:12px 16px;border:1px solid #b9d9c8;background:#eef8f2;border-radius:12px;color:#1f4d36}
      #sgm-tri .sgmt-sugestao span{display:block;font-size:12.5px;color:#41654f;margin-top:3px}
      #sgm-tri .sgmt-counter strong{font-size:32px;line-height:1;color:#ac531d}
      #sgm-tri .sgmt-counter span{font-weight:700;color:#674d3a}
      #sgm-tri .sgmt-filters{display:flex;gap:10px;align-items:end;flex-wrap:wrap;
        background:#fff;border:1px solid #d7e4ed;border-radius:10px;padding:13px;margin:0 0 14px}
      #sgm-tri .sgmt-filters label{display:grid;gap:5px;font-size:12px;font-weight:700;flex:1 1 230px}
      #sgm-tri .sgmt-filters input,#sgm-tri .sgmt-filters select{width:100%;min-height:38px}
      #sgm-tri .sgmt-table-wrap{overflow:auto;max-height:70vh;background:#fff;border:1px solid #dce7ef;border-radius:11px}
      #sgm-tri table{border-collapse:collapse;width:100%;min-width:850px;font-size:12.5px}
      #sgm-tri th{position:sticky;top:0;background:#eaf2f8;color:#244760;padding:11px;text-align:left}
      #sgm-tri td{border-top:1px solid #e7edf2;vertical-align:top;padding:12px}
      #sgm-tri td small{display:block;color:#647d90;margin-top:4px}
      #sgm-tri .sgmt-tag{display:inline-block;padding:4px 7px;margin:2px;
        border-radius:99px;background:#fff1dc;color:#97510e;font-weight:700;font-size:10px}
      #sgm-tri .sgmt-actions{display:flex;flex-wrap:wrap;gap:6px}
      #sgm-tri .sgmt-actions button{white-space:nowrap;font-size:12px}
      #sgm-tri .sgmt-pager{display:flex;align-items:center;justify-content:space-between;margin-top:12px;gap:12px}
      #sgm-tri .sgmt-modal{margin:16px 0;padding:18px;border:1px solid #accddd;
        border-radius:12px;background:#eff8fc}
      #sgm-tri .sgmt-modal textarea{width:100%;min-height:75px;margin:7px 0 10px}
      #sgm-tri .sgmt-modal select,#sgm-tri .sgmt-modal input{min-height:38px;margin:6px}
    </style>
    <section id="sgm-tri" class="panel">
      <div class="sgmt-head"><h2>Regularizar OS pendentes</h2></div>
      <p class="sgmt-lead">Somente OS abertas com campus, prédio, equipe ou oficina sem definição. Corrija os dados para liberar o planejamento e a geração de OT.</p>
      <div class="sgmt-counter"><strong>${numeros.all}</strong><span>OS aguardando regularização</span></div>
      ${sugeridas.length&&['Gestor','Supervisor'].includes(papelRotulo)?`<div class="sgmt-sugestao"><div><b>${sugeridas.length} OS já têm campus e local sugeridos.</b>
        <span>Aceitar grava o local mostrado em cada linha (fica registrado e pode ser corrigido depois). Ficam na lista só as OS sem localidade.</span></div>
        <button type="button" class="action" data-sgmt-aceitar ${pendente?'disabled':''}>Aceitar locais sugeridos · ${sugeridas.length} OS</button></div>`:''}
      <div class="sgmt-filters">
        <label>Pesquisar OS / local / serviço<input type="search" data-sgmt-search
          placeholder="Nº OS, prédio, descrição..." value="${h(tri.q)}"></label>
        <label>Informação pendente<select data-sgmt-filter>
          ${[['todas','Todas as pendências'],['site','Campus / localidade'],
          ['building','Prédio / edifício'],['team','Equipe'],['office','Oficina']]
          .map(([k,label])=>'<option value="'+k+'" '+(tri.problema===k?'selected':'')+'>'+
          h(label)+' · '+(k==='todas'?numeros.all:numeros[k])+'</option>').join('')}
        </select></label>
      </div>
      <p class="sgmt-lead">${filtradas.length} OS encontradas · Página ${tri.page+1} de ${pages}.</p>
      ${tri.mensagem?'<p role="status">'+h(tri.mensagem)+'</p>':''}
      <div class="sgmt-table-wrap"><table><thead><tr>
        <th>OS</th><th>Localidade / prédio</th><th>Equipe / oficina</th>
        <th>Serviço e pendências</th><th>Ações</th>
      </tr></thead><tbody>
      ${pagina.map(({row,missing})=>`<tr>
        <td><b>${h(row.req||row.id)}</b><small>${h(row.id)}</small></td>
        <td>${h(row.site||'Campus não informado')}<small>${h(row.building||row.unit||row.local||'Prédio não informado')}</small></td>
        <td>${h(row.team||'Equipe a definir')}<small>${h(row.office||'Oficina a definir')}</small></td>
        <td><b>${h(row.service||'Serviço não informado')}</b>
          <small>${h(String(row.desc||'').slice(0,220))}</small>
          ${marcadores(missing)}</td>
        <td><div class="sgmt-actions">
          <button class="action" type="button" data-v40-link="${h(row.id)}">Corrigir local</button>
          <button class="secondary" type="button" data-sgmt-close="${h(row.id)}" ${['Gestor','Supervisor'].includes(papelRotulo)?'':'disabled title="Apenas gestor ou supervisor podem encerrar OS"'}>Concluir / cancelar</button>
        </div></td>
      </tr>`).join('')||'<tr><td colspan="5">Nenhuma OS aberta com essa pendência.</td></tr>'}
      </tbody></table></div>
      <div class="sgmt-pager">
        <button class="secondary" type="button" data-sgmt-page="-1" ${tri.page===0?'disabled':''}>Anterior</button>
        <span>Página ${tri.page+1} de ${pages}</span>
        <button class="secondary" type="button" data-sgmt-page="1" ${tri.page>=pages-1?'disabled':''}>Próxima</button>
      </div>
      ${tri.os ? `<div class="sgmt-modal" aria-label="Encerramento administrativo da OS">
        <h3>OS ${h(rows.get(tri.os)?.req||tri.os)} — conclusão ou encerramento</h3>
        <p>Esta ação grava a baixa no PostgreSQL. OS pertencentes a OT aberta devem ser concluídas pela própria OT.</p>
        <label>Tipo de encerramento<select data-sgmt-tipo>
          <option value="executada" ${tri.acao==='executada'?'selected':''}>Concluída — serviço realizado</option>
          <option value="sem_execucao" ${tri.acao==='sem_execucao'?'selected':''}>Sem execução — cancelamento justificado</option>
        </select></label>
        <label>Data<input type="date" data-sgmt-dia max="${hoje()}" value="${hoje()}"></label>
        <label>Justificativa obrigatória<textarea data-sgmt-motivo maxlength="500" placeholder="Registre o motivo (5 a 500 caracteres)."></textarea></label>
        <div class="sgmt-actions">
          <button class="action" type="button" data-sgmt-confirm ${pendente?'disabled':''}>Confirmar encerramento</button>
          <button class="secondary" type="button" data-sgmt-cancel>Voltar</button>
        </div>
      </div>` : ''}
    </section>`;
  }
  const triRenderAnterior=render;
  render=function(...args){
    const resultado=triRenderAnterior.apply(this,args);
    if(tab!==6)return resultado;
    const conteudo=document.getElementById('content');
    if(conteudo)conteudo.innerHTML=triView();
    return resultado;
  };
  document.addEventListener('input',ev=>{
    const input=ev.target.closest?.('[data-sgmt-search]');
    if(!input||tab!==6)return;
    const inicio=input.selectionStart,fim=input.selectionEnd;
    tri.q=input.value;tri.page=0;render();
    const outro=document.querySelector('[data-sgmt-search]');
    outro?.focus({preventScroll:true});
    try{outro?.setSelectionRange(inicio,fim)}catch{}
  },true);
  document.addEventListener('change',ev=>{
    if(tab!==6||!ev.target.matches?.('[data-sgmt-filter],[data-sgmt-tipo]'))return;
    ev.stopImmediatePropagation();
    if(ev.target.hasAttribute('data-sgmt-filter')){tri.problema=ev.target.value;tri.page=0;render();}
    else tri.acao=ev.target.value;
  },true);
  document.addEventListener('click',async ev=>{
    if(tab!==6)return;
    const b=ev.target.closest?.('[data-sgmt-page],[data-sgmt-close],[data-sgmt-cancel],[data-sgmt-confirm],[data-sgmt-aceitar]');
    if(!b)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(b.hasAttribute('data-sgmt-aceitar')){
      if(pendente||!['Gestor','Supervisor'].includes(papelRotulo))return;
      const itens=(tri.sugeridas||[]).slice(0,3000);
      if(!itens.length)return;
      const ok=await uiConfirm('Aceitar o local sugerido de '+itens.length+' OS?\n\nCada OS fica com o campus já identificado e o local mostrado na linha. '+
        'Se o nome bater com um prédio do catálogo, ele fica como edifício identificado. Tudo fica registrado na auditoria e pode ser corrigido depois em "Corrigir local".');
      if(!ok)return;
      pendente=true;tri.mensagem='Gravando os locais no PostgreSQL…';render();
      enviar({type:'SGM_OP_ACEITAR_LOCAIS',itens});
      return;
    }
    if(b.hasAttribute('data-sgmt-page')){tri.page=Math.max(0,tri.page+Number(b.dataset.sgmtPage));render();return;}
    if(b.hasAttribute('data-sgmt-cancel')){tri.os=null;render();return;}
    if(b.hasAttribute('data-sgmt-close')){
      tri.os=b.dataset.sgmtClose;tri.acao='executada';render();
      document.querySelector('.sgmt-modal')?.scrollIntoView({block:'nearest'});return;
    }
    if(pendente||!['Gestor','Supervisor'].includes(papelRotulo))return;
    const motivo=document.querySelector('[data-sgmt-motivo]')?.value.trim()||'';
    const dia=document.querySelector('[data-sgmt-dia]')?.value||'';
    const tipo=document.querySelector('[data-sgmt-tipo]')?.value||'executada';
    if(motivo.length<5||motivo.length>500||!dia||dia>hoje()){
      tri.mensagem='Informe justificativa de 5 a 500 caracteres e data válida.';render();return;
    }
    const row=(D.rows||[]).find(r=>r.id===tri.os);
    if(!await uiConfirm('Encerrar a OS '+(row?.req||tri.os)+' como '+(tipo==='executada'?'concluída':'sem execução')+'?'))return;
    pendente=true;tri.mensagem='Gravando no PostgreSQL…';
    enviar({type:'SGM_OP_ENCERRAR_OS',osId:tri.os,tipo,motivo,dia});
    tri.os=null;render();
  },true);

  // ---- Bloqueio dos comandos legados (gravariam só no navegador) ----
  const permitido = el => (
    !!el.closest('#nav') || !!el.closest('[data-tab]') ||
    !!el.closest('[data-sgm-semanal-pdf],[data-sgm-aprovar-semana],[data-sgm-prever-ot],[data-sgm-prever-nova],[data-sgm-gerar-semana],[data-sgm-dividir-ot]') ||
    !!el.closest('[data-month-day],#monthPrev,#monthNext,#monthToday,#monthStart,#agendaPrev,#agendaNext') ||
    !!el.closest('[data-v42-goto],[data-v545-week],[data-v545-search],[data-v545-more],[data-v545-open-daily]') ||
    !!el.closest('[data-sdi-open],[data-sdi-pick],[data-week-ot],[data-v42-openot],.v33-modal [data-v]') ||
    !!el.closest('[data-v40-link]') ||
    !!el.closest('#sdiCheckAll,#sdiCheckNone,#sdiNew') ||
    !!el.closest('[data-sgmd-dia],[data-sgmd-os],[data-sgmd-modo]') ||   // V55.58: planejado × executado (só tela)   // V55.56: marcar/desmarcar OS da ordem (só tela)   // V55.51: abre a janela de correção; a gravação vai ao banco
    !!el.closest('#v35BulkApply,#v35SelPend,[data-v42-print],[data-v42-pdf],[data-v42-share],[data-v42-day],[data-v42-docmenu],.v510-doc,.v510-doc-menu') ||
    !!el.closest('#sgmInicio,[data-sgm-inicio-abrir],[data-sgm-inicio-fechar],[data-sgm-inicio-aplicar],#sgmInicioPop') ||
    !!el.closest('.v53-toast,[data-ui-ok],[data-ui-cancel],.ui-modal,.v52-user,[data-v59-orient],.nav-secondary,.sgm-motivos,#sgmMotivos,#sgmMapa,details,summary') ||
    // V55.31 — consultas somente leitura (listas de OS, fichas, paginação, painéis):
    !!el.closest('[data-firstline-os],[data-open-front-os],#closeDetail,[data-v39-os],[data-v39-kpi],[data-v39-page],[data-v39-back],[data-v39-close],[data-v39-reset],[data-v40-back]') ||
    !!el.closest('[data-v546-list],[data-v546-page],[data-v546-clear],[data-v542-collapse],[data-v542-pane],[data-v542-section]') ||
    !!el.closest('[data-v55-section],[data-v55-search],[data-v55-page],[data-v55-openlocation],[data-v55-print],[data-v55-csv]') ||
    // V55.103 — listas de OS dos gargalos e da mobilização: abrir ficha, paginar e Fechar (só consulta).
    !!el.closest('#sgmFecharLista,[data-sgm-os],[data-sgm-pag],#sgmMpFechar,[data-sgm-mp-os],[data-sgm-mp-pag],#closeTrip,#v55CloseInspect,[data-v544-close]') ||
    // V55.33 — relatório semanal: impressão e troca de semana (somente leitura):
    !!el.closest('#printWeekly,#printPrev,#printNext') ||
    // V55.37 — ajuda, manuais, filtros, exportar, paginação, links de consulta, Fluxos e Sugestões
    // (só mostram informação; nada disso grava):
    !!el.closest('.help-trigger,#v52Help,[data-manual-context],[data-guide-open],#v52FilterToggle,#reset,#export,#v33Exec') ||
    !!el.closest('#toggleRank,[data-group],[data-d],[data-id],#prev,#next,#execPrev,#execNext,#reviewBtn,#sdiSearchButton') ||
    // V55.62: controles exclusivamente visuais do dashboard. O bloqueador de
    // gravações legadas executa na captura e, sem esta exceção, intercepta o
    // evento ANTES do onclick do botão Apresentar Resultados.
    !!el.closest('.sgmr-present-btn,.sgmr-presentation-toolbar,[data-sgmr-nav],[data-sgmr-close],.sgmr-show-buildings,.sgmr-show-team-office') ||
    !!el.closest('#v548-open-balance,[data-v549-open],[data-perf-building],[data-map-team],.sgm-frentes-mais,[data-sgm-semanal],[data-v42-pending]') ||
    !!el.closest('[data-sf-role],[data-sf-step],[data-sf-go],[data-sf-prev],[data-sf-next],#seinfraFeedbackOpen,#seinfraFeedbackModal')
  );
  document.addEventListener('click', ev => {
    const c = ev.target.closest?.('button,a,input[type="submit"]');
    if (!c || permitido(c)) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    // V55.52: avisa em vez de ficar parado sem resposta.
    const agora = Date.now();
    if (agora - (window.__sgmAvisoBloq || 0) > 2500) {
      window.__sgmAvisoBloq = agora;
      const t = 'Este botão ainda não grava no banco nesta versão. Para mudar o dia de uma OT, use "Mudar dia" ao lado de "Abrir OT" ou arraste o cartão no Kanban. Se precisar desta função, avise o gestor.';
      if (typeof v53Toast === 'function') v53Toast(t); else uiAlert(t);
    }
  }, true);

  // V55.104 — Kanban: cartão mais limpo. Fica nome do prédio, número da OT, equipe/oficina,
  // quantidade de OS e frente; as ações vão para o menu "⋯" do cartão. Nada muda no arraste.
  const kCss = document.createElement('style');
  kCss.id = 'sgm-kanban-cartao-v55104';
  const kCss105 = document.createElement('style');
  kCss105.textContent = '#content .sgm-kc-horas{margin:2px 0 4px;padding:3px 8px;border-radius:6px;background:#fdf0dd;border:1px solid #f1d4a8;color:#7a4306;font-size:11.5px;font-weight:700;line-height:1.35}';
  document.head.appendChild(kCss105);
  kCss.textContent = `
    #content .v545-card.sgm-kc{gap:4px!important;padding:10px 10px 10px 12px!important;border-radius:10px!important;box-shadow:0 1px 2px rgb(18 54 79 / .08)!important}
    #content .v545-card.sgm-kc:hover{box-shadow:0 6px 16px -8px rgb(18 54 79 / .35)!important}
    #content .sgm-kc .v545-card-top{display:flex;align-items:center;gap:6px;font-size:12px;color:#52677a}
    #content .sgm-kc .v545-card-top>span:not(.sgm-kc-os){font-weight:700;letter-spacing:.2px}
    #content .sgm-kc .sgm-kc-os{margin-left:auto;background:#eaf2f8;color:#14324d;border-radius:999px;padding:1px 8px;font-weight:800;font-size:11.5px;white-space:nowrap}
    #content .sgm-kc>strong{font-size:14px;line-height:1.25;color:#0f2638;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    #content .sgm-kc .v545-card-sub{font-size:12px!important;color:#52677a!important}
    #content .sgm-kc .v545-card-time{font-size:11.5px!important;font-weight:700;color:#0067ac;background:#e3f0fa;border-radius:6px;padding:1px 7px;align-self:flex-start}
    #content .sgm-kc .v545-card-time:empty{display:none}
    #content .sgm-kc .v545-card-status,#content .sgm-kc .v545-card-actions{display:none!important}
    #content .sgm-kc .sgm-kmenu{position:relative;margin-left:2px}
    #content .sgm-kc .sgm-kmenu>summary{list-style:none;cursor:pointer;width:26px;height:22px;border-radius:6px;display:grid;place-items:center;color:#52677a;font-weight:900;line-height:1}
    #content .sgm-kc .sgm-kmenu>summary::-webkit-details-marker{display:none}
    #content .sgm-kc .sgm-kmenu>summary:hover,#content .sgm-kc .sgm-kmenu[open]>summary{background:#eaf2f8;color:#0f2638}
    #content .sgm-kc .v545-card-top{flex-wrap:wrap}
    #content .sgm-kc .sgm-kmenu[open]{flex:0 0 100%;width:100%;max-width:100%;min-width:0;order:9;margin:4px 0 0;box-sizing:border-box}
    #content .sgm-kc .sgm-kmenu[open] *{min-width:0!important;max-width:100%!important;box-sizing:border-box}
    #content .sgm-kc .sgm-kmenu[open]>summary{width:auto;height:auto;padding:2px 6px;margin:0 0 4px auto;font-size:0;justify-content:end;display:flex}
    #content .sgm-kc .sgm-kmenu[open]>summary::after{content:'Fechar ✕';font-size:12px;font-weight:700}
    #content .v545-card.sgm-kc{position:relative}
    #content .sgm-kc .sgm-kmenu-itens{background:#f6fafc;border:1px solid #d6e1ea;border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:6px}
    #content .sgm-kc .sgm-kmenu-itens>*{box-sizing:border-box;max-width:100%;min-width:0}
    #content .sgm-kc .sgm-kmenu-itens button{width:100%;box-sizing:border-box;justify-content:flex-start;text-align:left;padding:6px 10px!important;font-size:13px!important}
    #content .sgm-kc .sgm-kmenu-itens .sgm-mudar-dia{display:flex;margin:0;gap:6px}
    #content .sgm-kc .sgm-kmenu-itens .sgm-mudar-dia input{flex:1;min-width:0}
    #content .sgm-kc .sgm-kmenu-itens .sgm-mudar-dia button{width:auto;flex:none}
    #content .sgm-kc .sgm-kmenu-itens .sgm-mudar-dia input{font-size:12px;padding:4px}
  `;
  document.head.append(kCss);
  function simplificarCartoesKanban() {
    if (tab !== 22) return;
    for (const card of document.querySelectorAll('#content .v545-card[data-v545-card]')) {
      const barra = card.querySelector('.v545-card-actions');
      const topo = card.querySelector('.v545-card-top');
      if (!topo) continue;
      card.classList.add('sgm-kc');
      // Equipe · oficina · N OS pendentes → "Equipe · oficina" e o número de OS no topo.
      const sub = card.querySelector('.v545-card-sub');
      if (sub && !card.querySelector('.sgm-kc-os')) {
        const m = sub.textContent.match(/·\s*(\d+)\s*OS[^·]*$/);
        if (m) { sub.textContent = sub.textContent.replace(/\s*·\s*\d+\s*OS[^·]*$/, ''); const os = document.createElement('span'); os.className = 'sgm-kc-os'; os.textContent = m[1] + ' OS'; topo.append(os); }
      }
      const tempo = card.querySelector('.v545-card-time');
      if (tempo && !tempo.dataset.sgmKc) {
        const f = tempo.textContent.match(/Frente\s*\d+/i);
        const h = tempo.textContent.match(/\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2}/);
        tempo.textContent = [h && h[0], f && f[0]].filter(Boolean).join(' · ');
        tempo.dataset.sgmKc = '1';
      }
      if (!barra) continue;
      let menu = topo.querySelector('.sgm-kmenu');
      if (!menu) {
        menu = document.createElement('details'); menu.className = 'sgm-kmenu';
        const sm = document.createElement('summary'); sm.textContent = '⋯'; sm.setAttribute('aria-label', 'Ações da OT'); sm.title = 'Ações da OT';
        const caixa = document.createElement('div'); caixa.className = 'sgm-kmenu-itens';
        menu.append(sm, caixa); topo.append(menu);
      }
      const caixa = menu.querySelector('.sgm-kmenu-itens');
      marcarRefrigAcima(card, topo, caixa);
      for (const el of [...barra.children]) {
        if (el.matches('button[disabled],[data-v545-edit]')) continue;
        if (el.matches('[data-v42-openot]')) { el.textContent = 'Abrir OT'; el.className = 'secondary'; caixa.prepend(el); continue; }
        caixa.append(el);
      }
    }
  }
  // V55.105 — Refrigeração: OT acima de 8 h (uma frente/dia) ganha aviso e a opção de dividir.
  const HORAS_FRENTE = 8;
  const refrigHorasRow = row => (typeof window.sgmHorasRefrig === 'function' ? window.sgmHorasRefrig(row) : null) || 4;
  function dadosRefrigOT(otId) {
    const ot = sdiRecords[otId], info = itens.get(otId);
    if (!ot || !info || canonical(info.office) !== canonical('Refrigeração')) return null;
    if (!['rascunho', 'programada'].includes(info.state)) return null;
    const idx = new Map((D.rows || []).map(row => [row.id, row]));
    const abertas = (ot.rows || []).filter(id => estados.get(id)?.os_state !== 'concluida' && !encerradas.has(id));
    const horas = abertas.reduce((t, id) => t + refrigHorasRow(idx.get(id)), 0);
    // Só OS sem atendimento mudam de OT; as demais ficam na original.
    const moveis = abertas.filter(id => !estados.get(id)?.os_state || estados.get(id)?.os_state === 'pendente');
    return { ot, info, idx, abertas, horas, moveis };
  }
  function lotesDivisao(d) {
    const tier = row => { try { return v543Tier(row); } catch { return 3; } };
    const ordem = [...d.moveis].sort((a, b) => { const x = d.idx.get(a) || {}, y = d.idx.get(b) || {};
      return tier(x) - tier(y) || (Number(y.gut) || 0) - (Number(x.gut) || 0); });
    const fixas = d.abertas.filter(id => !d.moveis.includes(id));
    let horasOriginal = fixas.reduce((t, id) => t + refrigHorasRow(d.idx.get(id)), 0);
    const lotes = []; let lote = [], horas = 0;
    for (const id of ordem) {
      const hh = refrigHorasRow(d.idx.get(id));
      // Primeiro completa a OT original até 8 h (ao menos uma OS fica nela).
      if (!lotes.length && !lote.length && (horasOriginal + hh <= HORAS_FRENTE || horasOriginal === 0)) { horasOriginal += hh; continue; }
      if (lote.length && horas + hh > HORAS_FRENTE) { lotes.push(lote); lote = []; horas = 0; }
      lote.push(id); horas += hh;
    }
    if (lote.length) lotes.push(lote);
    return lotes;
  }
  function marcarRefrigAcima(card, topo, caixa) {
    const otId = card.dataset.v545Card;
    const d = dadosRefrigOT(otId);
    card.querySelector('.sgm-kc-horas')?.remove();
    caixa.querySelector('[data-sgm-dividir-ot]')?.remove();
    if (!d || d.horas <= HORAS_FRENTE) return;
    const aviso = document.createElement('div'); aviso.className = 'sgm-kc-horas';
    aviso.textContent = '⚠ ' + d.horas + ' h de serviço · uma frente faz 8 h por dia';
    topo.after(aviso);
    const lotes = lotesDivisao(d);
    if (!lotes.length || !(ehGestor() || papelRotulo === 'Supervisor')) return;
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'secondary';
    bt.dataset.sgmDividirOt = otId; bt.textContent = 'Dividir em OT de 8 h (' + (lotes.length + 1) + ' OT)';
    caixa.append(bt);
  }
  document.addEventListener('click', async ev => {
    const bt = ev.target.closest?.('[data-sgm-dividir-ot]');
    if (!bt) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (pendente) return;
    const otId = bt.dataset.sgmDividirOt, d = dadosRefrigOT(otId);
    if (!d) return;
    const lotes = lotesDivisao(d);
    if (!lotes.length) return;
    const ficam = d.abertas.length - lotes.reduce((n, l) => n + l.length, 0);
    const msg = 'Dividir ' + curto('OT', otId) + ' (' + d.horas + ' h de serviço) em ' + (lotes.length + 1) + ' OT de até 8 h?\n\n' +
      'A OT atual fica com ' + ficam + ' OS, no mesmo dia. As outras ' + lotes.length + ' OT novas vão para "A programar", ' +
      'com o mesmo prédio e oficina; depois use "Gerar programação da semana" ou arraste para os dias.';
    const ok = typeof uiConfirm === 'function' ? await uiConfirm(msg) : confirm(msg);
    if (!ok) return;
    enviar({ type: 'SGM_OP_DIVIDIR_OT', workOrderId: otId, expectedRevision: d.info.revision, lotes });
  }, true);
  try {
    const renderAntesKanbanSimples = render;
    render = function (...args) { const r = renderAntesKanbanSimples.apply(this, args); try { simplificarCartoesKanban(); } catch (e) { console.error(e); } return r; };
  } catch {}
  document.addEventListener('dragstart', ev => { if (ev.target.closest?.('.sgm-kmenu')) { ev.preventDefault(); ev.stopImmediatePropagation(); } }, true);

  // V55.104 — total dos filtros em destaque: "123 registros encontrados" vira um selo com o número grande.
  // Vale para todas as telas (legado e novas): procura o texto do total e só embrulha o número e o rótulo.
  const tCss = document.createElement('style');
  tCss.id = 'sgm-total-filtro-v55104';
  tCss.textContent = `
    .sgm-total{display:inline-flex;align-items:baseline;gap:6px;padding:5px 12px 5px 10px;margin:2px 8px 2px 0;border-radius:999px;
      background:#e6f0f9;border:1px solid #c2d8ec;color:#0b3a63;font-size:13px;font-weight:600;line-height:1.2;vertical-align:middle;white-space:nowrap}
    .sgm-total b{font-size:20px;font-weight:800;color:#0b5394;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
    .sgm-total-resto{color:var(--muted,#5b6b7c);font-size:12.5px}
    @media print{.sgm-total{background:none;border-color:#999}}`;
  document.head.appendChild(tCss);
  const RX_TOTAL = /^(\s*)(\d[\d.]*)(\s+(?:de\s+[\d.]+\s+)?(?:registros?|OS|OT|ordens(?: de serviço)?|locais|edifícios|edificações|prédios|resultados?|itens|roteiros)\s+encontrad[oa]s?)([\s\S]*)$/i;
  function destacarTotais(raiz = document.getElementById('content') || document.body) {
    const alvos = raiz.querySelectorAll('p,span,div,small,td,li,h3,h4,strong,em');
    for (const n of alvos) {
      if (n.dataset.sgmTotal || n.closest('.sgm-total,button,label,select,option,textarea,script,style')) continue;
      const primeiro = n.firstChild;
      const soTexto = primeiro?.nodeType === 3 && RX_TOTAL.test(primeiro.data);
      if (!soTexto && [...n.children].some(c => !/^(B|STRONG|EM|SMALL)$/.test(c.tagName))) continue;
      const t = soTexto ? primeiro.data : n.textContent; if (t.length > 220) continue;
      const m = RX_TOTAL.exec(t); if (!m) continue;
      n.dataset.sgmTotal = '1';
      const selo = document.createElement('span'); selo.className = 'sgm-total';
      const num = document.createElement('b'); num.textContent = m[2];
      selo.append(num, document.createTextNode(' ' + m[3].trim()));
      const resto = m[4].trim().replace(/^[·\-–—,]\s*/, '');
      const partes = [selo];
      if (resto) { const r = document.createElement('span'); r.className = 'sgm-total-resto'; r.textContent = resto + (soTexto && n.childNodes.length > 1 ? ' ' : ''); partes.push(r); }
      if (soTexto) primeiro.replaceWith(...partes); else n.replaceChildren(...partes);
    }
  }
  try {
    let tTotal = 0;
    new MutationObserver(() => { cancelAnimationFrame(tTotal); tTotal = requestAnimationFrame(() => { try { destacarTotais(); } catch (e) { console.error(e); } }); })
      .observe(document.body, { childList: true, subtree: true });
  } catch {}

  window.addEventListener('message', ev => {
    if (ev.source !== window.parent || ev.origin !== origemConfiavel || ev.data?.canal !== canalEsperado) return;
    const m = ev.data;
    if (m.type === 'SGM_OP_ADMIN_DADOS') { receberAdmin(m); return; }
    if (m.type === 'SGM_OP_RONDA_DADOS') { receberRonda(m); return; }
    if (m.type === 'SGM_OP_IR_ADMIN' && ehGestor() && (m.secao === 'acessos' || m.secao === 'areas')) {
      adm.secao = m.secao; adm.msg = ''; adm.senha = null; if (!adm[m.secao]) adm.pedido[m.secao] = false;
      tab = m.secao === 'areas' ? 31 : 19; render(); window.scrollTo(0, 0); return;
    }
    if (m.type === 'SGM_OP_RESULTADO' && m.alvo === 'concluir') { receberConcluir(m); return; }
    if (m.type === 'SGM_OP_RESULTADO' && m.alvo === 'encerrar') { receberEncerrar(m); return; }
    if (m.type === 'SGM_OP_RESULTADO' && m.alvo === 'reabrir-finalizada') {
      exOs.ocupado=false;
      exOs.msg=String(m.mensagem||'Operação processada.');
      if(m.ok){exOs.reabrir=null;exOs.motivo='';}
      if(tab===26)render();
      if(typeof v53Toast==='function')v53Toast(exOs.msg,m.ok?{type:'success'}:{});
      return;
    }
    if (m.type === 'SGM_OP_LOCAL_RESULTADO') { receberLocal(m); return; }
    if (m.type === 'SGM_OP_LOCAIS_RESULTADO') {
      pendente = false;
      const porId = new Map((D.rows || []).map(r => [r.id, r]));
      for (const it of Array.isArray(m.itens) ? m.itens : []) { const row = porId.get(it?.osId); if (row && it.proj && typeof it.proj === 'object') Object.assign(row, it.proj); }
      tri.mensagem = String(m.mensagem || ''); tri.page = 0;
      try { render(); } catch {}
      if (typeof v53Toast === 'function') v53Toast(tri.mensagem, m.ok ? { type: 'success' } : {});
      return;
    }
    if (m.type === 'SGM_OP_RESULTADO' && m.alvo === 'lote') {
      lotePendente = null;
      if (m.ok || m.conflito) ultimoLote = null;
      const erro = document.getElementById('v35BulkErr'); if (erro) erro.textContent = m.ok ? '' : String(m.mensagem || '');
      if (typeof v35BulkCount === 'function') v35BulkCount();
      if (typeof v53Toast === 'function') v53Toast(String(m.mensagem || ''), m.ok ? { type: 'success' } : {});
      return;
    }
    if (m.type === 'SGM_OP_RESULTADO' && m.alvo === 'transicao') {
      transicaoPendente = null;
      if (m.ok || m.conflito) ultimaTransicao = null;
      document.querySelectorAll('[data-ot-validate],[data-ot-remove-validation],[data-v557-final],[data-v557-undo]').forEach(x => { x.disabled = false; });
      if (typeof v53Toast === 'function') v53Toast(String(m.mensagem || ''), m.ok ? { type: 'success' } : {});
      else uiAlert(String(m.mensagem || ''));
      return;
    }
    if (m.type === 'SGM_OP_RESULTADO') {
      pendente = false;
      if (m.ok) bancoSelecao.clear();
      informar(String(m.mensagem || 'Operação concluída.'), { erro: !m.ok });
      if (!document.getElementById('sgm-op-status') && typeof v53Toast === 'function') v53Toast(String(m.mensagem || ''), m.ok ? { type: 'success' } : {});
      document.querySelectorAll('[data-sgmm-mover],#sdiSave').forEach(x => { x.disabled = false; });
      document.querySelector('#content .sgm-op-gerar')?.remove();
      decorarKanban();
      if (tab === 24) renderBancoOS();
      return;
    }
    if (m.type === 'SGM_OP_PROGRAMACAO' || m.type === 'SGM_OP_PROGRAMACAO_ATUALIZADA') {
      try { instalar(m.pacote, m.type === 'SGM_OP_PROGRAMACAO_ATUALIZADA'); }
      catch (e) { enviar({ type: 'SGM_OP_ERRO', mensagem: e.message }); }
    }
  });
  enviar({ type: 'SGM_OP_FRAME_PRONTO' });
}
