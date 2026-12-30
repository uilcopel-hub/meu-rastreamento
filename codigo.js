// ==============================================
// SISTEMA RASTREAMENTO — Versão: 75.1 ✅
// COLUNAS: A=tipo | B=usuario | C=senha | D=placa | E=imei | F=nome | G=cor | H=lat | I=lon | J=velocidade | K=kmHoje | L=km7dias | M=km30dias | N=horario | O=cerca_ativa | P=cerca_lat_lon | Q=cerca_raio | R=data | S=status_bloqueio
// ==============================================
const VERSAO_SISTEMA = "✅ SISTEMA RASTREAMENTO — UIL TELLES: 75.1";
const URL_SCRIPT = "https://script.google.com/macros/s/AKfycbzyQyLHIISlIbnH2T_Gdq6s2hYLU9rSifp8DEU2pwUhvORyBN50wrDL6QPUbFTw9Y0M/exec";
const USUARIO_ADM = "adm";
const SENHA_ADM = "hrum0212";
const CORES_PADRAO = ['#28a745', '#007bff', '#fd7e14', '#9c27b0', '#e91e63', '#00bcd4'];

// Parâmetros de detecção de paradas na rota
const RAIO_PARADA_METROS = 30;
const TEMPO_MIN_PARADA_MS = 120 * 1000; // 2 minutos mínimo

console.log(VERSAO_SISTEMA);

let mapa = null;
let modoAtual = 'ruas';
let mapaRuas = null;
let mapaSatellite = null;
let veiculosDoUsuario = [];
let todosVeiculos = [];
let todosUsuarios = [];
let usuarioAtual = null;
let ehAdm = false;
let veiculoDetalheAberto = null;
let marcadores = {};
let veiculosSeguidos = {}; 
let timerAtualizacao = null;
let historicoRotas = {}; 
let linhasRotas = {};    
let cercasVirtuais = {}; 

let camadaRotaHistorico = null;
let marcadoresParadasHistorico = [];
let dadosHistoricoCarregados = [];

// 🚗 Variáveis para a Simulação de Rota (Play / Animação Fluida)
let reproduzindoRota = false;
let marcadorSimulacao = null;
let indicePontoAtual = 0;
let marcadoresExtremos = []; // Guarda os marcadores Ponto A e Ponto B

// 🔒 Controle de envio de bloqueio/desbloqueio
let enviandoComandoBloqueio = false;

// ✅ Variáveis de controlo para saber se estamos a editar
let usuarioEditandoOriginal = null;
let placaEditandoOriginal = null;

// 📐 Controle de layout / espaço na tela
let listaRecolhida = false;
let cartaoMinimizado = false;
let historicoExpandido = false;

// 🔍 Controle de zoom livre pelo usuário
let zoomUsuarioDefinido = false;


function mostrarVersaoLogin() {
  const el = document.getElementById('versao-sistema');
  if (el) el.textContent = VERSAO_SISTEMA;
}

function inicializarMapa() {
  if (mapa) return;
  const centro = [-24.7, -50.6];
  mapa = L.map('mapa').setView(centro, 10);
  mapaRuas = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
    maxZoom: 20, subdomains: ['mt0','mt1','mt2','mt3'], attribution: '© Google'
  });
  mapaSatellite = L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
    maxZoom: 20, subdomains: ['mt0','mt1','mt2','mt3'], attribution: '© Google'
  });
  mapaRuas.addTo(mapa);
  modoAtual = 'ruas';

  mapa.on('zoomend', () => {
    zoomUsuarioDefinido = true;
  });

  tornarArrastavel('cartao-detalhes', 'cabecalho-cartao-detalhes'); 
  tornarArrastavel('painel-principal', 'cabecalho-lista-veiculos'); 
}


// ======================================================
// 🔒 ISOLAMENTO, PLANILHA E PERSISTÊNCIA DE BLOQUEIO
// ======================================================
function normalizarStatusBloqueio(valor) {
  const limpo = String(valor || '').trim().toLowerCase();
  if (limpo === 'bloqueado' || limpo === 'bloqueio' || limpo === '1' || limpo === 'true' || limpo === 'relay,1#') {
    return 'bloqueado';
  }
  if (limpo === 'desbloqueado' || limpo === 'desbloqueio' || limpo === '0' || limpo === 'false' || limpo === 'relay,0#') {
    return 'desbloqueado';
  }
  return '';
}

function obterStatusBloqueioEfetivo(veiculo) {
  if (!veiculo) return null;

  const salvoLocal = lerEstadoBloqueioVeiculo(veiculo);
  const statusPlanilha = normalizarStatusBloqueio(veiculo.statusBloqueio);

  if (statusPlanilha) {
    const payloadPlanilha = statusPlanilha === 'bloqueado' ? 'RELAY,1#' : 'RELAY,0#';
    const horaPlanilha = veiculo.horario || veiculo.dataUltima || 'Planilha';

    if (!salvoLocal || salvoLocal.estado !== statusPlanilha) {
      salvarEstadoBloqueioVeiculo(veiculo, statusPlanilha, payloadPlanilha, horaPlanilha);
    }

    return {
      estado: statusPlanilha,
      payload: payloadPlanilha,
      horario: (salvoLocal && salvoLocal.estado === statusPlanilha && salvoLocal.horario)
        ? salvoLocal.horario
        : horaPlanilha,
      origem: 'planilha'
    };
  }

  if (salvoLocal && salvoLocal.estado) {
    return {
      estado: salvoLocal.estado,
      payload: salvoLocal.payload || (salvoLocal.estado === 'bloqueado' ? 'RELAY,1#' : 'RELAY,0#'),
      horario: salvoLocal.horario || veiculo.horario || '--:--:--',
      origem: 'local'
    };
  }

  return null;
}

function obterChaveVeiculoIsolada(veiculo) {
  if (!veiculo) return '';
  const imeiLimpo = String(veiculo.imei || '').trim().toUpperCase();
  const placaLimpa = String(veiculo.placa || '').trim().toUpperCase();
  return imeiLimpo || placaLimpa;
}

function obterChaveStorageBloqueio(veiculo) {
  const chaveVeic = obterChaveVeiculoIsolada(veiculo);
  if (!chaveVeic) return null;
  return `veic_bloqueio_${chaveVeic}`;
}

function lerEstadoBloqueioVeiculo(veiculo) {
  const chave = obterChaveStorageBloqueio(veiculo);
  if (!chave) return null;
  try {
    const raw = localStorage.getItem(chave);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.error("Erro ao ler estado de bloqueio do veículo:", e);
    return null;
  }
}

function salvarEstadoBloqueioVeiculo(veiculo, estado, payload, horario) {
  const chave = obterChaveStorageBloqueio(veiculo);
  if (!chave) return;
  try {
    localStorage.setItem(chave, JSON.stringify({
      estado: estado,
      payload: payload,
      horario: horario || new Date().toLocaleTimeString('pt-BR')
    }));
  } catch (e) {
    console.error("Erro ao salvar estado de bloqueio do veículo:", e);
  }
}

function definirTextoStatusBloqueio(texto, cor = '#555') {
  const el = document.getElementById('status-bloqueio-veiculo');
  if (!el) return;
  el.textContent = texto;
  el.style.color = cor;
}

function travarBotoesBloqueio(travar) {
  const btnBloq = document.getElementById('btn-bloquear-veiculo');
  const btnDesbloq = document.getElementById('btn-desbloquear-veiculo');
  if (btnBloq) btnBloq.disabled = travar;
  if (btnDesbloq) btnDesbloq.disabled = travar;
}

function sincronizarEstadoBloqueioNoCartao(veiculo) {
  const btnBloq = document.getElementById('btn-bloquear-veiculo');
  const btnDesbloq = document.getElementById('btn-desbloquear-veiculo');
  if (!btnBloq || !btnDesbloq) return;

  btnBloq.style.boxShadow = 'none';
  btnBloq.style.opacity = '1';
  btnDesbloq.style.boxShadow = 'none';
  btnDesbloq.style.opacity = '1';

  if (!veiculo) {
    definirTextoStatusBloqueio('', '#555');
    return;
  }

  const infoStatus = obterStatusBloqueioEfetivo(veiculo);
  if (!infoStatus || !infoStatus.estado) {
    definirTextoStatusBloqueio("Estado salvo: sem registro anterior.", "#6c757d");
    return;
  }

  const sufixoOrigem = infoStatus.origem === 'planilha' ? ' [Planilha]' : '';

  if (infoStatus.estado === 'bloqueado') {
    btnBloq.style.boxShadow = '0 0 0 2px #1e3c72, 0 0 0 4px #dc3545';
    btnDesbloq.style.opacity = '0.8';
    definirTextoStatusBloqueio(
      `🔒 BLOQUEADO (${infoStatus.payload})${sufixoOrigem} • ${infoStatus.horario}`,
      "#721c24"
    );
  } else if (infoStatus.estado === 'desbloqueado') {
    btnDesbloq.style.boxShadow = '0 0 0 2px #1e3c72, 0 0 0 4px #28a745';
    btnBloq.style.opacity = '0.8';
    definirTextoStatusBloqueio(
      `🔓 DESBLOQUEADO (${infoStatus.payload})${sufixoOrigem} • ${infoStatus.horario}`,
      "#155724"
    );
  }
}

function confirmarComandoBloqueio(tipo) {
  if (enviandoComandoBloqueio) return;

  if (!veiculoDetalheAberto) {
    alert("Selecione um veículo primeiro!");
    return;
  }

  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(item => item.placa === veiculoDetalheAberto);
  if (!v) {
    alert("Veículo não encontrado.");
    return;
  }

  const ehBloquear = tipo === 'bloquear';
  const payload = ehBloquear ? 'RELAY,1#' : 'RELAY,0#';
  const acaoTexto = ehBloquear ? 'BLOQUEAR' : 'DESBLOQUEAR';
  const nomeVeic = v.nome || v.placa;
  const velAtual = Number(v.velocidade || 0);

  if (ehBloquear && velAtual > 0) {
    const confirmaVelocidade = confirm(
      `⚠️ ATENÇÃO: "${nomeVeic}" (${v.placa}) está com velocidade de ${velAtual} km/h.\n\n` +
      `Bloquear o veículo em movimento oferece risco. Deseja prosseguir para a confirmação final?`
    );
    if (!confirmaVelocidade) return;
  }

  const confirmou = confirm(
    `Confirmar ${acaoTexto} apenas este veículo?\n\n` +
    `Veículo: ${nomeVeic}\n` +
    `Placa: ${v.placa}\n` +
    `IMEI: ${v.imei || 'Não informado'}\n` +
    `Comando: ${payload}`
  );

  if (!confirmou) {
    sincronizarEstadoBloqueioNoCartao(v);
    definirTextoStatusBloqueio("Ação cancelada.", "#6c757d");
    return;
  }

  enviarComandoBloqueioVeiculo(v, tipo, payload);
}

async function enviarComandoBloqueioVeiculo(veiculo, tipo, payload) {
  enviandoComandoBloqueio = true;
  travarBotoesBloqueio(true);
  definirTextoStatusBloqueio(`⏳ Enviando ${payload} para ${veiculo.placa}...`, "#007bff");

  try {
    const novoEstado = tipo === 'bloquear' ? 'bloqueado' : 'desbloqueado';
    const resp = await fetch(URL_SCRIPT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        acao: 'enviarComandoFlespi',
        tipoComando: tipo,
        statusBloqueio: novoEstado,
        placa: veiculo.placa,
        imei: veiculo.imei || '',
        payload: payload,
        usuario: usuarioAtual || ''
      })
    });

    const res = await resp.json();

    if (res && res.ok) {
      const horaAtual = new Date().toLocaleTimeString('pt-BR');
      veiculo.statusBloqueio = novoEstado;
      salvarEstadoBloqueioVeiculo(veiculo, novoEstado, payload, horaAtual);
      sincronizarEstadoBloqueioNoCartao(veiculo);
      renderizarListaVeiculos();
      alert(`✅ Comando ${payload} enviado para ${veiculo.nome || veiculo.placa}!`);
    } else {
      const msgErro = (res && res.erro) || "Não foi possível enviar o comando.";
      definirTextoStatusBloqueio(`❌ ${msgErro}`, "#dc3545");
      alert(`❌ ${msgErro}`);
    }
  } catch (err) {
    console.error("Erro ao enviar comando:", err);
    definirTextoStatusBloqueio("❌ Erro de comunicação com o servidor.", "#dc3545");
    alert("❌ Erro de comunicação ao enviar comando.");
  } finally {
    enviandoComandoBloqueio = false;
    travarBotoesBloqueio(false);
  }
}


// ======================================================
// 📐 DOCK NA BARRA DO TOPO + RESTAURAR POSIÇÃO ORGANIZADA
// ======================================================
function resetarPosicaoManual(el) {
  if (!el) return;
  el.style.top = '';
  el.style.left = '';
  el.style.bottom = '';
  el.style.right = '';
}

function atualizarDockMinimizados() {
  const dock = document.getElementById('dock-minimizados');
  const painel = document.getElementById('painel-principal');
  const cartao = document.getElementById('cartao-detalhes');

  if (!dock) return;
  dock.innerHTML = '';

  if (veiculoDetalheAberto && cartaoMinimizado) {
    const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
    const v = listaDados.find(x => x.placa === veiculoDetalheAberto);
    const nomeCurto = v ? (v.nome || v.placa) : veiculoDetalheAberto;

    const pilulaCartao = document.createElement('div');
    pilulaCartao.className = 'pilula-minimizada';
    pilulaCartao.innerHTML = `
      <span>${nomeCurto}</span>
      <button type="button" title="Maximizar cartão" onclick="alternarMinimizarCartao()">＋</button>
      <button type="button" class="btn-pilula-fechar" title="Fechar cartão" onclick="fecharCartao()">×</button>
    `;
    dock.appendChild(pilulaCartao);
  }

  if (listaRecolhida) {
    const pilulaLista = document.createElement('div');
    pilulaLista.className = 'pilula-minimizada';
    pilulaLista.innerHTML = `
      <span>Meus Veículos</span>
      <button type="button" title="Maximizar lista de veículos" onclick="alternarListaVeiculos()">＋</button>
    `;
    dock.appendChild(pilulaLista);
  }

  if (painel) {
    painel.classList.toggle('escondida', listaRecolhida);
  }

  if (cartao) {
    cartao.classList.toggle('lista-fechada', listaRecolhida);
    if (veiculoDetalheAberto && !cartaoMinimizado) {
      cartao.classList.add('aberto');
    } else {
      cartao.classList.remove('aberto');
    }
  }
}

function alternarListaVeiculos() {
  listaRecolhida = !listaRecolhida;
  const painel = document.getElementById('painel-principal');
  if (!listaRecolhida && painel) {
    resetarPosicaoManual(painel);
  }
  atualizarDockMinimizados();
}

function alternarMinimizarCartao() {
  if (!veiculoDetalheAberto) return;
  cartaoMinimizado = !cartaoMinimizado;
  const cartao = document.getElementById('cartao-detalhes');
  if (!cartaoMinimizado && cartao) {
    resetarPosicaoManual(cartao);
  }
  atualizarDockMinimizados();
}

function alternarHistoricoCartao() {
  historicoExpandido = !historicoExpandido;
  const secao = document.getElementById('secao-historico-conteudo');
  const btn = document.getElementById('btn-toggle-historico');

  if (secao) secao.classList.toggle('escondida', !historicoExpandido);
  if (btn) {
    btn.textContent = historicoExpandido
      ? '📊 Histórico de Rota e Paradas ▴'
      : '📊 Histórico de Rota e Paradas ▾';
  }
}


// ======================================================
// 🔗 COMPARTILHAMENTO COM TOKEN, VALIDADE E REVOGAÇÃO
// ======================================================
function montarUrlCompartilhar(token) {
  const baseUrl = window.location.href.split('?')[0].replace(/index\.html$/i, '');
  return `${baseUrl}compartilhar.html?token=${encodeURIComponent(token)}`;
}

function formatarDataHoraSimples(ms) {
  if (!ms || Number(ms) <= 0) return 'Sem expiração';
  const dt = new Date(Number(ms));
  if (isNaN(dt.getTime())) return '--';
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function abrirModalCompartilhar() {
  if (!veiculoDetalheAberto) {
    alert("Selecione um veículo primeiro!");
    return;
  }

  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(x => x.placa === veiculoDetalheAberto);
  const nomeVeic = v ? `${v.nome || v.placa} (${v.placa})` : veiculoDetalheAberto;

  const titulo = document.getElementById('titulo-modal-compartilhar');
  if (titulo) titulo.textContent = `🔗 Compartilhar — ${nomeVeic}`;

  const caixaLink = document.getElementById('caixa-link-gerado');
  if (caixaLink) caixaLink.classList.add('escondida');

  const modal = document.getElementById('modal-compartilhar');
  if (modal) modal.classList.remove('escondida');

  carregarLinksDoVeiculo(veiculoDetalheAberto);
}

function fecharModalCompartilhar() {
  const modal = document.getElementById('modal-compartilhar');
  if (modal) modal.classList.add('escondida');
}

async function gerarLinkCompartilhado() {
  if (!veiculoDetalheAberto || !usuarioAtual) return;

  const selectDur = document.getElementById('select-duracao-link');
  const btnGerar = document.getElementById('btn-gerar-link');
  const duracaoHoras = selectDur ? selectDur.value : '2';

  if (btnGerar) {
    btnGerar.disabled = true;
    btnGerar.textContent = "⏳ Gerando...";
  }

  try {
    const resp = await fetch(URL_SCRIPT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        acao: 'gerarLinkCompartilhado',
        placa: veiculoDetalheAberto,
        usuario: usuarioAtual,
        duracaoHoras: duracaoHoras
      })
    });

    const res = await resp.json();
    if (!res.ok || !res.token) {
      alert("❌ " + (res.erro || "Não foi possível gerar o link."));
      return;
    }

    const urlFinal = montarUrlCompartilhar(res.token);
    const caixa = document.getElementById('caixa-link-gerado');
    const inputLink = document.getElementById('input-link-gerado');
    const infoMeta = document.getElementById('info-link-gerado');

    if (inputLink) inputLink.value = urlFinal;
    if (infoMeta) {
      infoMeta.textContent = `Validade: ${res.duracaoLabel} • Expira em: ${formatarDataHoraSimples(res.expiraEmMs)}`;
    }
    if (caixa) caixa.classList.remove('escondida');

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(urlFinal).catch(() => {});
    }

    await carregarLinksDoVeiculo(veiculoDetalheAberto);
    if (ehAdm) await carregarLinksAdm();
  } catch (erro) {
    console.error(erro);
    alert("❌ Erro de comunicação ao gerar o link.");
  } finally {
    if (btnGerar) {
      btnGerar.disabled = false;
      btnGerar.textContent = "⚡ Gerar Link";
    }
  }
}

function copiarLinkGerado() {
  const input = document.getElementById('input-link-gerado');
  if (!input || !input.value) return;
  input.select();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(input.value).then(() => {
      alert("✅ Link copiado!");
    }).catch(() => {
      document.execCommand('copy');
      alert("✅ Link copiado!");
    });
  } else {
    document.execCommand('copy');
    alert("✅ Link copiado!");
  }
}

function abrirLinkGerado() {
  const input = document.getElementById('input-link-gerado');
  if (input && input.value) {
    window.open(input.value, '_blank');
  }
}

function copiarUrlToken(token) {
  const url = montarUrlCompartilhar(token);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      alert("✅ Link copiado!");
    }).catch(() => {});
  } else {
    prompt("Link de compartilhamento:", url);
  }
}

async function carregarLinksDoVeiculo(placa) {
  const container = document.getElementById('lista-links-veiculo');
  if (!container || !usuarioAtual) return;
  container.innerHTML = '<p class="share-vazio">Carregando...</p>';

  try {
    const url = `${URL_SCRIPT}?acao=listarLinksCompartilhados&placa=${encodeURIComponent(placa)}&usuario=${encodeURIComponent(usuarioAtual)}&ehAdm=${ehAdm}&t=${Date.now()}`;
    const resp = await fetch(url);
    const res = await resp.json();

    if (!res.ok || !Array.isArray(res.links) || res.links.length === 0) {
      container.innerHTML = '<p class="share-vazio">Nenhum link criado para este veículo.</p>';
      return;
    }

    container.innerHTML = '';
    res.links.forEach(item => {
      const div = document.createElement('div');
      div.className = 'share-item';

      let statusBadge = '🟢 Ativo';
      if (item.status === 'desligado') statusBadge = '🛑 Desligado';
      else if (item.status === 'expirado') statusBadge = '⏰ Expirado';

      const podeDesligar = item.status === 'ativo';

      div.innerHTML = `
        <div class="share-item-info">
          <strong>${statusBadge}</strong> • ${item.duracaoLabel}<br>
          <small>Token: <b>${item.token}</b> • Expira: ${formatarDataHoraSimples(item.expiraEmMs)}</small>
        </div>
        <div class="share-item-acoes">
          ${podeDesligar ? `<button type="button" class="btn-copiar-mini" onclick="copiarUrlToken('${item.token}')">📋</button>` : ''}
          ${podeDesligar ? `<button type="button" class="btn-desligar-link" onclick="desativarLinkCompartilhado('${item.token}')">Desligar</button>` : ''}
        </div>
      `;
      container.appendChild(div);
    });
  } catch (erro) {
    console.error(erro);
    container.innerHTML = '<p class="share-vazio">Erro ao carregar links.</p>';
  }
}

async function carregarLinksAdm() {
  const container = document.getElementById('lista-links-adm');
  if (!container || !ehAdm) return;

  try {
    const url = `${URL_SCRIPT}?acao=listarLinksCompartilhados&usuario=${encodeURIComponent(usuarioAtual)}&ehAdm=true&t=${Date.now()}`;
    const resp = await fetch(url);
    const res = await resp.json();

    if (!res.ok || !Array.isArray(res.links) || res.links.length === 0) {
      container.innerHTML = '<p class="share-vazio">Nenhum link registrado.</p>';
      return;
    }

    container.innerHTML = '';
    res.links.forEach(item => {
      const div = document.createElement('div');
      div.className = 'share-item';

      let statusBadge = '🟢 Ativo';
      if (item.status === 'desligado') statusBadge = '🛑 Desligado';
      else if (item.status === 'expirado') statusBadge = '⏰ Expirado';

      div.innerHTML = `
        <div class="share-item-info">
          <strong>${item.placa}</strong> — ${statusBadge} (${item.duracaoLabel})<br>
          <small>Por: ${item.criadoPor || 'N/A'} • Expira: ${formatarDataHoraSimples(item.expiraEmMs)}</small>
        </div>
        <div class="share-item-acoes">
          ${item.status === 'ativo' ? `<button type="button" class="btn-desligar-link" onclick="desativarLinkCompartilhado('${item.token}')">Desligar</button>` : ''}
        </div>
      `;
      container.appendChild(div);
    });
  } catch (erro) {
    console.error(erro);
    container.innerHTML = '<p class="share-vazio">Erro ao carregar links do ADM.</p>';
  }
}

async function desativarLinkCompartilhado(token) {
  if (!confirm("Deseja desligar este link agora? Quem estiver acompanhando perderá o acesso imediatamente.")) {
    return;
  }

  try {
    const resp = await fetch(URL_SCRIPT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        acao: 'desativarLinkCompartilhado',
        token: token
      })
    });
    const res = await resp.json();
    if (res.ok) {
      alert("✅ Link desligado com sucesso!");
      if (veiculoDetalheAberto) {
        await carregarLinksDoVeiculo(veiculoDetalheAberto);
      }
      if (ehAdm) {
        await carregarLinksAdm();
      }
    } else {
      alert("❌ " + (res.erro || "Erro ao desligar o link."));
    }
  } catch (erro) {
    console.error(erro);
    alert("❌ Erro de comunicação ao desligar o link.");
  }
}


// ======================================================
// ⏱️ CALCULAR TEMPO SEM SINAL DO RASTREADOR (ROBUSTO)
// ======================================================
function calcularTempoSemSinal(v) {
  if (!v.horario || v.horario === '--:--' || !v.dataUltima) {
    return null;
  }

  try {
    const partesData = String(v.dataUltima).split(/[-/]/);
    const partesHora = String(v.horario).split(':');

    if (partesData.length < 3 || partesHora.length < 2) return null;

    let ano = parseInt(partesData[0], 10);
    let mes = parseInt(partesData[1], 10) - 1; 
    let dia = parseInt(partesData[2], 10);
    
    if (ano < 1000) {
      dia = parseInt(partesData[0], 10);
      mes = parseInt(partesData[1], 10) - 1;
      ano = parseInt(partesData[2], 10);
    }

    const hora = parseInt(partesHora[0], 10) || 0;
    const minuto = parseInt(partesHora[1], 10) || 0;
    const segundo = parseInt(partesHora[2], 10) || 0;

    const dataUltima = new Date(ano, mes, dia, hora, minuto, segundo);
    const agora = new Date();

    const diferencaMs = agora - dataUltima;
    if (diferencaMs < 0) return null;

    const totalMinutos = Math.floor(diferencaMs / 60000);

    if (totalMinutos <= 30) return null;

    const dias = Math.floor(totalMinutos / 1440);
    const horas = Math.floor((totalMinutos % 1440) / 60);
    const minutos = totalMinutos % 60;

    if (dias > 0) return `⚠️ Inativo (${dias}d ${horas}h)`;
    if (horas > 0) return `⚠️ Inativo (${horas}h ${minutos}m)`;
    return `⚠️ Inativo (${minutos} min)`;
  } catch (e) {
    return null;
  }
}


function traduzirCor(corStr) {
  if (!corStr) return '#007bff';
  const cor = String(corStr).trim().toLowerCase();
  
  const mapaCores = {
    'azul': '#007bff',
    'vermelho': '#dc3545',
    'verde': '#28a745',
    'amarelo': '#ffc107',
    'laranja': '#fd7e14',
    'roxo': '#6f42c1',
    'rosa': '#e83e8c',
    'cinza': '#6c757d',
    'preto': '#343a40',
    'branco': '#ffffff'
  };

  if (mapaCores[cor]) return mapaCores[cor];
  return corStr; 
}

function criarIconeCarroSimples(cor = '#007bff') {
  const corFinal = traduzirCor(cor);
  const htmlIcono = `
    <div style="background-color: ${corFinal}; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 3px 6px rgba(0,0,0,0.4); border: 2px solid white;">
      <span style="font-size: 16px; line-height: 1;">🚗</span>
    </div>
  `;

  return L.divIcon({
    className: '', 
    html: htmlIcono,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

function abrirGoogleMapsVeiculo() {
  if (!veiculoDetalheAberto) {
    alert("Selecione um veículo primeiro!");
    return;
  }
  
  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(x => x.placa === veiculoDetalheAberto);
  
  if (!v || !v.lat || !v.lon) {
    alert("Este veículo não possui coordenadas válidas no momento!");
    return;
  }
  
  const nomeVeiculo = encodeURIComponent(`${v.nome || 'Veículo'} (${v.placa})`);
  const urlMaps = `https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lon}&query_place_id=${nomeVeiculo}`;
  window.open(urlMaps, '_blank');
}

function focarNoVeiculoECentralizar(placa) {
  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(x => x.placa === placa);
  if (v && v.lat && v.lon && mapa) {
    const corVeiculo = v.cor || v.corMarcador || '#007bff';
    const icone = criarIconeCarroSimples(corVeiculo);

    if (!marcadores[placa]) {
      marcadores[placa] = L.marker([v.lat, v.lon], { icon: icone }).addTo(mapa);
    } else {
      marcadores[placa].setLatLng([v.lat, v.lon]);
      marcadores[placa].setIcon(icone);
    }
    mapa.setView([v.lat, v.lon], mapa.getZoom());
  }
}

function atualizarTodosMarcadoresNoMapa() {
  if (!mapa) return;
  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  
  listaDados.forEach(v => {
    if (v.lat && v.lon) {
      const lat = parseFloat(v.lat);
      const lon = parseFloat(v.lon);
      if (isNaN(lat) || isNaN(lon)) return;

      const corVeiculo = v.cor || v.corMarcador || '#007bff';
      const icone = criarIconeCarroSimples(corVeiculo);

      if (!marcadores[v.placa]) {
        marcadores[v.placa] = L.marker([lat, lon], { icon: icone }).addTo(mapa);
        marcadores[v.placa].on('click', () => focarNoVeiculo(v.placa));
      } else {
        marcadores[v.placa].setLatLng([lat, lon]);
        marcadores[v.placa].setIcon(icone);
      }

      const infoBloq = obterStatusBloqueioEfetivo(v);
      const textoBloq = infoBloq?.estado === 'bloqueado' ? ' • 🔒 BLOQUEADO' : '';
      const textoTooltip = `🚗 ${v.nome || v.placa} (Dono: ${v.usuario || 'N/A'}) — ${v.velocidade || 0} km/h${textoBloq}`;
      marcadores[v.placa].bindTooltip(textoTooltip, {direction: 'top'});
    }
  });

  sincronizarCercasNoMapa(listaDados);
}

function sincronizarCercasNoMapa(listaDados) {
  if (!mapa) return;

  listaDados.forEach(v => {
    const placa = v.placa;

    if (v.cercaAtiva && v.cercaLatLon) {
      const partes = v.cercaLatLon.split(',');
      if (partes.length === 2) {
        const latCentro = parseFloat(partes[0]);
        const lonCentro = parseFloat(partes[1]);
        const raio = v.cercaRaio || 100;

        if (!cercasVirtuais[placa] || !cercasVirtuais[placa].ativo) {
          let circulo = L.circle([latCentro, lonCentro], {
            color: '#007bff',
            fillColor: '#007bff',
            fillOpacity: 0.15,
            radius: raio
          }).addTo(mapa);

          cercasVirtuais[placa] = {
            ativo: true,
            latCentro: latCentro,
            lonCentro: lonCentro,
            raio: raio,
            violado: false,
            horarioViolacao: '',
            objetoCirculo: circulo
          };
        }
      }
    } else {
      if (cercasVirtuais[placa] && cercasVirtuais[placa].ativo) {
        if (cercasVirtuais[placa].objetoCirculo) {
          mapa.removeLayer(cercasVirtuais[placa].objetoCirculo);
        }
        delete cercasVirtuais[placa];
      }
    }
  });

  if (veiculoDetalheAberto) {
    atualizarEstadoBotaoCerca(veiculoDetalheAberto);
  }
}

function atualizarEstadoBotaoCerca(placa) {
  const btnCerca = document.getElementById('btn-cerca-cartao');
  const avisoContainer = document.getElementById('aviso-cerca-container');
  const textoAviso = document.getElementById('texto-aviso-cerca');
  
  if (!btnCerca) return;

  if (cercasVirtuais[placa] && cercasVirtuais[placa].ativo) {
    btnCerca.style.background = "#dc3545";
    btnCerca.textContent = "🛡️ Desativar Cerca";
    
    if (cercasVirtuais[placa].violado && avisoContainer) {
      textoAviso.textContent = `Cerca violada às ${cercasVirtuais[placa].horarioViolacao}`;
      avisoContainer.style.display = 'block';
    }
  } else {
    btnCerca.style.background = "#6c757d";
    btnCerca.textContent = "🛡️ Ativar Cerca";
    if (avisoContainer) avisoContainer.style.display = 'none';
  }
}

function atualizarEstadoBotaoSeguir(placa) {
  const btn = document.getElementById('btn-seguir-cartao');
  if (!btn) return;
  
  if (veiculosSeguidos[placa]) {
    btn.classList.add('seguindo');
    btn.style.background = "#dc3545";
    btn.textContent = "🛑 Parar de seguir";
  } else {
    btn.classList.remove('seguindo');
    btn.style.background = "";
    btn.textContent = "📍 Seguir no mapa";
  }
}

function trocarMapa(tipo) {
  if (!mapa) return;
  if (tipo === 'ruas' && modoAtual !== 'ruas') {
    mapa.removeLayer(mapaSatellite);
    mapaRuas.addTo(mapa);
    modoAtual = 'ruas';
    document.getElementById('btnRuas').classList.add('ativo');
    document.getElementById('btnSat').classList.remove('ativo');
  }
  if (tipo === 'satellite' && modoAtual !== 'satellite') {
    mapa.removeLayer(mapaRuas);
    mapaSatellite.addTo(mapa);
    modoAtual = 'satellite';
    document.getElementById('btnSat').classList.add('ativo');
    document.getElementById('btnRuas').classList.remove('ativo');
  }
}

function tornarArrastavel(idElemento, idCabecalho) {
  const el = document.getElementById(idElemento);
  if (!el) return;
  const handle = document.getElementById(idCabecalho) || el;
  
  let posX = 0, posY = 0, mouseX = 0, mouseY = 0;

  handle.onpointerdown = function(e) {
    if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return;
    
    e.preventDefault();
    mouseX = e.clientX;
    mouseY = e.clientY;
    
    document.onpointerup = fecharArrasto;
    document.onpointermove = moverElemento;
  };

  function moverElemento(e) {
    e.preventDefault();
    posX = mouseX - e.clientX;
    posY = mouseY - e.clientY;
    mouseX = e.clientX;
    mouseY = e.clientY;

    el.style.top = (el.offsetTop - posY) + "px";
    el.style.left = (el.offsetLeft - posX) + "px";
    el.style.bottom = "auto";
    el.style.right = "auto";
  }

  function fecharArrasto() {
    document.onpointerup = null;
    document.onpointermove = null;
  }
}

async function buscarDados() {
  try {
    const resposta = await fetch(URL_SCRIPT + '?t=' + Date.now());
    if (!resposta.ok) throw new Error("Erro ao buscar dados");
    return await resposta.json();
  } catch (erro) {
    console.error(erro);
    return { dados: [] };
  }
}

async function fazerLogin() {
  const usuario = document.getElementById('usuario').value.trim();
  const senha = document.getElementById('senha').value;
  const erroEl = document.getElementById('erro-login');
  
  if (!usuario || !senha) {
    erroEl.textContent = "Preencha todos os campos!";
    return;
  }
  
  erroEl.textContent = "";
  const btnEntrar = document.querySelector('#tela-login button'); 
  const textoOriginal = btnEntrar ? btnEntrar.textContent : "Entrar";
  
  if (btnEntrar) {
    btnEntrar.disabled = true;
    btnEntrar.textContent = "⏳ A entrar, aguarde...";
    btnEntrar.style.opacity = "0.7";
  }

  try {
    if (usuario === USUARIO_ADM && senha === SENHA_ADM) {
      usuarioAtual = usuario;
      ehAdm = true;
      await carregarTodosDados();
      entrarTelaPrincipal();
      return;
    }
    
    const dados = await buscarDados();
    const conta = dados.dados?.find(linha => 
      linha[0] === 'conta' && linha[1] === usuario && String(linha[2]) === senha
    );
    
    if (!conta) {
      erroEl.textContent = "Usuário ou senha incorretos!";
      if (btnEntrar) {
        btnEntrar.disabled = false;
        btnEntrar.textContent = textoOriginal;
        btnEntrar.style.opacity = "1";
      }
      return;
    }
    
    usuarioAtual = usuario;
    ehAdm = false;
    await carregarDadosUsuario(dados);
    entrarTelaPrincipal();
    
  } catch (erro) {
    console.error(erro);
    erroEl.textContent = "Erro ao conectar ao servidor.";
    if (btnEntrar) {
      btnEntrar.disabled = false;
      btnEntrar.textContent = textoOriginal;
      btnEntrar.style.opacity = "1";
    }
  }
}

function mapearLinhaVeiculo(linha, idx) {
  return {
    tipo: linha[0],
    usuario: String(linha[1] || '').trim(),
    placa: String(linha[3] || '').trim(),
    imei: String(linha[4] || '').trim(),
    nome: String(linha[5] || linha[3] || '').trim(),
    cor: String(linha[6] || '').trim(),
    lat: linha[7] ? parseFloat(linha[7]) : null,
    lon: linha[8] ? parseFloat(linha[8]) : null,
    velocidade: linha[9] ? parseFloat(linha[9]) : 0,
    kmHoje: linha[10] ? parseFloat(linha[10]) : 0,
    km7dias: linha[11] ? parseFloat(linha[11]) : 0,
    km30dias: linha[12] ? parseFloat(linha[12]) : 0,
    horario: linha[13] || '--:--', 
    cercaAtiva: linha[14] === true || linha[14] === 'true',
    cercaLatLon: String(linha[15] || '').trim(),
    cercaRaio: linha[16] ? parseFloat(linha[16]) : 100,
    dataUltima: String(linha[17] || '').trim(),
    statusBloqueio: normalizarStatusBloqueio(linha[18]),
    corMarcador: CORES_PADRAO[idx % CORES_PADRAO.length]
  };
}

async function carregarDadosUsuario(dados = null) {
  if (!dados) dados = await buscarDados();
  
  veiculosDoUsuario = (dados.dados || [])
    .filter(linha => linha && linha[0] === 'veiculo' && String(linha[1]).trim() === usuarioAtual)
    .map(mapearLinhaVeiculo);
}

async function carregarTodosDados() {
  const dados = await buscarDados();
  todosUsuarios = (dados.dados || []).filter(l => l && l[0] === 'conta');
  todosVeiculos = (dados.dados || [])
    .filter(linha => linha && linha[0] === 'veiculo')
    .map(mapearLinhaVeiculo);
  veiculosDoUsuario = todosVeiculos;
}

async function entrarTelaPrincipal() {
  document.getElementById('tela-login').classList.add('escondida');
  document.getElementById('tela-principal').classList.remove('escondida');
  document.getElementById('nome-usuario-logado').textContent = usuarioAtual + (ehAdm ? ' 👑' : '');
  
  const btnGerenciar = document.getElementById('btn-gerenciar');
  if (ehAdm) {
    btnGerenciar.classList.remove('escondida');
  } else {
    btnGerenciar.classList.add('escondida');
  }

  listaRecolhida = false;
  cartaoMinimizado = false;
  resetarPosicaoManual(document.getElementById('painel-principal'));
  resetarPosicaoManual(document.getElementById('cartao-detalhes'));
  atualizarDockMinimizados();

  inicializarMapa();
  atualizarTodosMarcadoresNoMapa();
  renderizarListaVeiculos();

  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  if (!zoomUsuarioDefinido && listaDados.length > 0 && listaDados[0].lat && listaDados[0].lon) {
    mapa.setView([listaDados[0].lat, listaDados[0].lon], 13);
  }

  if (ehAdm) {
    renderizarPainelAdm();
    carregarLinksAdm();
  }

  if (timerAtualizacao) clearInterval(timerAtualizacao);
  timerAtualizacao = setInterval(atualizarPosicoesEmTempoReal, 10000);
}

async function atualizarPosicoesEmTempoReal() {
  if (!usuarioAtual) return;
  
  if (ehAdm) {
    await carregarTodosDados();
  } else {
    await carregarDadosUsuario();
  }
  
  renderizarListaVeiculos();
  atualizarTodosMarcadoresNoMapa();

  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  listaDados.forEach(v => {
    const semSinal = !v.lat || !v.lon;
    if (semSinal) return;

    verificarCercaVirtual(v);

    if (mapa && veiculosSeguidos[v.placa]) {
      const placa = v.placa;
      if (!historicoRotas[placa]) {
        historicoRotas[placa] = [];
      }
      const ultimoPonto = historicoRotas[placa][historicoRotas[placa].length - 1];
      if (!ultimoPonto || ultimoPonto[0] !== v.lat || ultimoPonto[1] !== v.lon) {
        historicoRotas[placa].push([v.lat, v.lon]);
      }

      mapa.setView([v.lat, v.lon], mapa.getZoom(), { animate: false });

      if (!linhasRotas[placa]) {
        linhasRotas[placa] = L.polyline(historicoRotas[placa], { 
          color: '#007bff', 
          weight: 5, 
          opacity: 0.8 
        }).addTo(mapa);
      } else {
        linhasRotas[placa].setLatLngs(historicoRotas[placa]);
      }
    }
  });

  if (veiculoDetalheAberto) {
    const v = listaDados.find(x => x.placa === veiculoDetalheAberto);
    
    if (v) {
      document.getElementById('cartao-km-hoje').textContent = (Number(v.kmHoje) || 0).toFixed(1) + ' km';
      document.getElementById('cartao-km-7dias').textContent = (Number(v.km7dias) || 0).toFixed(1) + ' km';
      document.getElementById('cartao-km-30dias').textContent = (Number(v.km30dias) || 0).toFixed(1) + ' km';
      
      const semSinal = !v.lat || !v.lon;
      const tempoInativo = calcularTempoSemSinal(v);

      document.getElementById('cartao-status').textContent =
        tempoInativo ? tempoInativo :
        semSinal ? '🔄 Aguardando sinal...' :
        (v.velocidade > 0 ? '✅ Em movimento' : '⏹ Parado');
      
      document.getElementById('cartao-velocidade').textContent = semSinal ? '--' : (v.velocidade || 0) + ' km/h';
      document.getElementById('cartao-horario').textContent = formatarDataHoraAtualizacao(v);
      sincronizarEstadoBloqueioNoCartao(v);
    }
  }
}

function sair() {
  usuarioAtual = null; 
  ehAdm = false;
  veiculosSeguidos = {}; 
  veiculoDetalheAberto = null;
  listaRecolhida = false;
  cartaoMinimizado = false;
  
  if (timerAtualizacao) {
    clearInterval(timerAtualizacao);
    timerAtualizacao = null;
  }
  
  veiculosDoUsuario = []; 
  todosVeiculos = []; 
  todosUsuarios = [];
  
  Object.values(marcadores).forEach(m => mapa?.removeLayer(m));
  marcadores = {};
  sessionStorage.clear();
  
  fecharModalCompartilhar();
  limparHistoricoMapa();
  atualizarDockMinimizados();

  const campoUsuario = document.getElementById('usuario');
  const campoSenha = document.getElementById('senha');
  if (campoUsuario) campoUsuario.value = '';
  if (campoSenha) campoSenha.value = '';

  const btnEntrar = document.querySelector('#tela-login button');
  if (btnEntrar) {
    btnEntrar.disabled = false;
    btnEntrar.textContent = "Entrar";
    btnEntrar.style.opacity = "1";
  }

  const erroEl = document.getElementById('erro-login');
  if (erroEl) erroEl.textContent = "";

  document.getElementById('tela-login').classList.remove('escondida');
  document.getElementById('tela-principal').classList.add('escondida');
}

function focarNoVeiculo(placa) {
  if (veiculoDetalheAberto === placa && !cartaoMinimizado) { fecharCartao(); return; }
  veiculoDetalheAberto = placa;
  cartaoMinimizado = false;
  if (window.innerWidth <= 768) {
    listaRecolhida = true;
  }

  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(x => x.placa === placa);
  if (!v) return;

  resetarPosicaoManual(document.getElementById('cartao-detalhes'));
  
  document.getElementById('cartao-nome').textContent = v.nome || v.placa;
  document.getElementById('cartao-placa').textContent = v.placa;
  document.getElementById('cartao-imei').textContent = v.imei || 'Não informado';
  
  const donoLinha = document.getElementById('cartao-dono-linha');
  if (donoLinha) {
    donoLinha.innerHTML = `👤 <b>Dono/Usuário:</b> ${v.usuario || 'Não informado'}`;
    donoLinha.style.display = 'block';
  }
  
  document.getElementById('cartao-km-hoje').textContent = (Number(v.kmHoje) || 0).toFixed(1) + ' km';
  document.getElementById('cartao-km-7dias').textContent = (Number(v.km7dias) || 0).toFixed(1) + ' km';
  document.getElementById('cartao-km-30dias').textContent = (Number(v.km30dias) || 0).toFixed(1) + ' km';
  
  const semSinal = !v.lat || !v.lon;
  const tempoInativo = calcularTempoSemSinal(v);

  document.getElementById('cartao-status').textContent =
    tempoInativo ? tempoInativo :
    semSinal ? '🔄 Aguardando sinal...' :
    (v.velocidade > 0 ? '✅ Em movimento' : '⏹ Parado');
  
  document.getElementById('cartao-velocidade').textContent = semSinal ? '--' : (v.velocidade || 0) + ' km/h';
  document.getElementById('cartao-horario').textContent = formatarDataHoraAtualizacao(v);
  
  atualizarEstadoBotaoCerca(placa);
  atualizarEstadoBotaoSeguir(placa);
  sincronizarEstadoBloqueioNoCartao(v);

  if (!semSinal && mapa) {
    const corVeiculo = v.cor || v.corMarcador || '#007bff';
    const icone = criarIconeCarroSimples(corVeiculo);

    if (!marcadores[placa]) marcadores[placa] = L.marker([v.lat, v.lon], { icon: icone }).addTo(mapa);
    else {
      marcadores[placa].setLatLng([v.lat, v.lon]);
      marcadores[placa].setIcon(icone);
    }
    mapa.setView([v.lat, v.lon], mapa.getZoom());
  }
  
  atualizarDockMinimizados();
  renderizarListaVeiculos();
}

function fecharCartao() {
  veiculoDetalheAberto = null;
  cartaoMinimizado = false;
  if (window.innerWidth <= 768) {
    listaRecolhida = false;
  }
  sincronizarEstadoBloqueioNoCartao(null);
  resetarPosicaoManual(document.getElementById('cartao-detalhes'));
  atualizarDockMinimizados();
  renderizarListaVeiculos();
}

function alternarSeguirAtual() {
  if (!veiculoDetalheAberto) {
    alert("Selecione um veículo primeiro!");
    return;
  }
  
  const placa = veiculoDetalheAberto;
  veiculosSeguidos[placa] = !veiculosSeguidos[placa];
  
  atualizarEstadoBotaoSeguir(placa);
  
  if (veiculosSeguidos[placa]) {
    focarNoVeiculoECentralizar(placa);
  } else if (linhasRotas[placa] && mapa) {
    mapa.removeLayer(linhasRotas[placa]);
    delete linhasRotas[placa];
  }
}

function renderizarListaVeiculos() {
  const listaEl = document.getElementById('lista-veiculos');
  if (!listaEl) return;
  listaEl.innerHTML = '';
  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  
  if (listaDados.length === 0) {
    listaEl.innerHTML = '<p class="sem-veiculo">Nenhum veículo vinculado.<br>Aguarde o administrador cadastrar.</p>';
    return;
  }
  
  listaDados.forEach(v => {
    const ehSelecionado = veiculoDetalheAberto === v.placa;
    const semSinal = !v.lat || !v.lon;
    
    let statusTexto = semSinal ? 'Sem sinal' : (v.velocidade > 0 ? 'Em movimento' : 'Parado');
    let classeStatus = semSinal ? 'status-cinza' : (v.velocidade > 0 ? 'status-verde' : 'status-amarelo');

    const tempoInativo = calcularTempoSemSinal(v);
    if (tempoInativo) {
      statusTexto = tempoInativo;
      classeStatus = 'status-vermelho';
    }

    const infoBloq = obterStatusBloqueioEfetivo(v);
    const badgeBloq = infoBloq?.estado === 'bloqueado'
      ? '<span style="background:#dc3545;color:#fff;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:bold;margin-left:4px;">🔒 BLOQ</span>'
      : (infoBloq?.estado === 'desbloqueado'
        ? '<span style="background:#28a745;color:#fff;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:bold;margin-left:4px;">🔓 LIB</span>'
        : '');

    const div = document.createElement('div');
    div.className = `veiculo ${semSinal?'veiculo-sem-sinal':''} ${ehSelecionado?'selecionado':''}`;
    div.style.borderLeft = `4px solid ${v.corMarcador || '#007bff'}`;
    div.onclick = () => focarNoVeiculo(v.placa);
    
    const iconeVeiculo = '🚗'; 

    div.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <div>
          <span style="font-size: 16px; margin-right: 6px;">${iconeVeiculo}</span>
          <strong>${v.nome || v.placa}</strong>${badgeBloq}
        </div>
        <small class="badge-status ${classeStatus}">${statusTexto}</small>
      </div>
      <div style="font-size: 11px; color: #666; margin-top: 4px; display: flex; justify-content: space-between;">
        <span>Placa: <b>${v.placa}</b></span>
        <span>Dono: <b>${v.usuario || 'N/A'}</b></span>
      </div>
    `;
    listaEl.appendChild(div);
  });
  
  const ultEl = document.getElementById('ultima-atualizacao');
  if (ultEl) ultEl.innerHTML = `<strong>${VERSAO_SISTEMA}</strong>`;
}

function abrirFecharPainel() {
  const painel = document.getElementById('painel-adm');
  painel.classList.toggle('escondida');
  if (!painel.classList.contains('escondida')) {
    carregarTodosDados();
    renderizarPainelAdm();
    carregarLinksAdm();
  }
}

function renderizarPainelAdm() {
  if (!ehAdm) return;
  const listaUsuarios = document.getElementById('lista-todos-usuarios');
  listaUsuarios.innerHTML = '';
  todosUsuarios.forEach(u => {
    if (u[1] === USUARIO_ADM) return;
    const qtd = todosVeiculos.filter(v => v.usuario === u[1]).length;
    const div = document.createElement('div');
    div.className = 'item-cadastro';
    div.innerHTML = `
      <span><strong>${u[1]}</strong><br><small>Senha: ${u[2]} | Veículos: ${qtd}</small></span>
      <div style="display: flex; gap: 4px;">
        <button type="button" class="btn-editar" style="background: #ffc107; color: #000; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 11px;" onclick="preencherEdicaoUsuario('${u[1]}', '${u[2]}')">✏️ Editar</button>
        <button type="button" class="btn-excluir" onclick="excluirUsuario('${u[1]}')">🗑️ Excluir</button>
      </div>
    `;
    listaUsuarios.appendChild(div);
  });
  
  const listaTodosVeic = document.getElementById('lista-todos-veiculos');
  listaTodosVeic.innerHTML = '';
  todosVeiculos.forEach(v => {
    const div = document.createElement('div');
    div.className = 'item-cadastro';
    div.innerHTML = `
      <div>
        <strong>${v.nome || v.placa}</strong><br>
        <small>Placa: ${v.placa} | IMEI: ${v.imei} | Dono: ${v.usuario}</small>
      </div>
      <div style="display: flex; gap: 4px;">
        <button type="button" class="btn-editar" style="background: #ffc107; color: #000; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 11px;" onclick="preencherEdicaoVeiculo('${v.placa}')">✏️ Editar</button>
        <button type="button" class="btn-excluir" onclick="excluirVeiculo('${v.placa}')">🗑️ Excluir</button>
      </div>
    `;
    listaTodosVeic.appendChild(div);
  });
}

function preencherEdicaoUsuario(usuario, senha) {
  usuarioEditandoOriginal = usuario;
  document.getElementById('novo-usuario').value = usuario;
  document.getElementById('nova-senha').value = senha;
  const confSenha = document.getElementById('confirma-senha');
  if (confSenha) confSenha.value = senha;
  
  const btnCriar = document.querySelector("button[onclick='criarConta()']");
  if (btnCriar) btnCriar.textContent = "💾 Salvar Conta";

  document.getElementById('novo-usuario').focus();
}

function preencherEdicaoVeiculo(placa) {
  const v = todosVeiculos.find(item => item.placa === placa);
  if (!v) return;

  placaEditandoOriginal = placa;

  document.getElementById('campo-nome').value = v.nome || '';
  document.getElementById('campo-placa').value = v.placa || '';
  document.getElementById('campo-imei').value = v.imei || '';
  document.getElementById('campo-cor').value = v.cor || '';
  document.getElementById('campo-usuario-dono').value = v.usuario || '';

  const btnSalvar = document.querySelector("button[onclick='salvarVeiculo()']");
  if (btnSalvar) btnSalvar.textContent = "💾 Salvar Veículo";

  document.getElementById('campo-nome').focus();
}

async function criarConta() {
  if (!ehAdm) { alert("Apenas o administrador!"); return; }
  const usuario = document.getElementById('novo-usuario').value.trim();
  const senha = document.getElementById('nova-senha').value;
  if (!usuario || !senha) { alert("Preencha tudo!"); return; }
  
  if (usuarioEditandoOriginal && usuarioEditandoOriginal !== usuario) {
    await fetch(URL_SCRIPT, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify({acao:'excluirUsuario', usuario: usuarioEditandoOriginal})
    });
  }

  const resposta = await fetch(URL_SCRIPT, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({acao:'criarConta', usuario, senha})
  });
  const res = await resposta.json();
  if (res.ok) {
    alert(usuarioEditandoOriginal ? "✅ Conta atualizada com sucesso!" : "✅ Conta criada com sucesso!");
    
    usuarioEditandoOriginal = null;
    document.getElementById('novo-usuario').value = '';
    document.getElementById('nova-senha').value = '';
    const confSenha = document.getElementById('confirma-senha');
    if (confSenha) confSenha.value = '';
    
    const btnCriar = document.querySelector("button[onclick='criarConta()']");
    if (btnCriar) btnCriar.textContent = "✅ Criar Conta";

    await new Promise(resolve => setTimeout(resolve, 1000));
    await carregarTodosDados();
    renderizarPainelAdm();
    renderizarListaVeiculos();
  } else {
    alert("❌ " + (res.erro || "Erro!"));
  }
}

async function salvarVeiculo() {
  if (!ehAdm) return;
  const usuario = document.getElementById('campo-usuario-dono').value.trim();
  const placa = document.getElementById('campo-placa').value.trim();
  const imei = document.getElementById('campo-imei').value.trim();
  const nome = document.getElementById('campo-nome').value.trim();
  const cor = document.getElementById('campo-cor').value.trim();
  
  if (!usuario || !placa || !imei || !nome) {
    alert("Preencha os campos obrigatórios!");
    return;
  }
  
  if (placaEditandoOriginal) {
    await fetch(URL_SCRIPT, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify({acao:'excluirVeiculo', placa: placaEditandoOriginal})
    });
  }

  const resposta = await fetch(URL_SCRIPT, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({
      acao: 'adicionarVeiculo',
      usuario,
      placa,
      imei,
      nome,
      cor
    })
  });

  const res = await resposta.json();
  if (res.ok) {
    alert(placaEditandoOriginal ? "✅ Veículo atualizado com sucesso!" : "✅ Veículo adicionado com sucesso!");
    
    placaEditandoOriginal = null;
    document.getElementById('campo-placa').value = '';
    document.getElementById('campo-imei').value = '';
    document.getElementById('campo-nome').value = '';
    document.getElementById('campo-cor').value = '';
    document.getElementById('campo-usuario-dono').value = '';
    
    const btnSalvar = document.querySelector("button[onclick='salvarVeiculo()']");
    if (btnSalvar) btnSalvar.textContent = "💾 Salvar Veículo";

    await new Promise(resolve => setTimeout(resolve, 1000));
    await carregarTodosDados();
    renderizarPainelAdm();
    renderizarListaVeiculos();
  } else {
    alert("❌ " + (res.erro || "Erro ao salvar!"));
  }
}

async function excluirUsuario(nomeUsuario) {
  if (!confirm(`Tem certeza que deseja excluir o usuário "${nomeUsuario}" e todos os veículos dele?`)) {
    return;
  }
  
  const resposta = await fetch(URL_SCRIPT, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({
      acao: 'excluirUsuario',
      usuario: nomeUsuario
    })
  });
  
  const res = await resposta.json();
  if (res.ok) {
    alert("✅ Usuário e veículos excluídos!");
    
    await new Promise(resolve => setTimeout(resolve, 1000));
    await carregarTodosDados();
    renderizarPainelAdm();
    renderizarListaVeiculos();
  } else {
    alert("❌ " + (res.erro || "Erro ao excluir!"));
  }
}

async function excluirVeiculo(placa) {
  if (!confirm(`Tem certeza que deseja excluir o veículo com placa "${placa}"?`)) {
    return;
  }
  
  const resposta = await fetch(URL_SCRIPT, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({
      acao: 'excluirVeiculo',
      placa: placa
    })
  });
  
  const res = await resposta.json();
  if (res.ok) {
    alert("✅ Veículo excluído!");
    
    await new Promise(resolve => setTimeout(resolve, 1000));
    await carregarTodosDados();
    renderizarPainelAdm();
    renderizarListaVeiculos();
    
    if (veiculoDetalheAberto === placa) {
      fecharCartao();
    }
  } else {
    alert("❌ " + (res.erro || "Erro ao excluir!"));
  }
}

async function alternarCercaVirtual() {
  if (!veiculoDetalheAberto) {
    alert("Selecione um veículo primeiro!");
    return;
  }
  
  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(x => x.placa === veiculoDetalheAberto);
  if (!v || !v.lat || !v.lon) {
    alert("O veículo precisa de ter uma posição válida no mapa para ativar a cerca!");
    return;
  }
  
  const placa = v.placa;
  const btnCerca = document.getElementById('btn-cerca-cartao');
  
  const ativarNovoEstado = !cercasVirtuais[placa] || !cercasVirtuais[placa].ativo;
  const latLonStr = `${v.lat},${v.lon}`;
  const raioMetros = 100;

  btnCerca.disabled = true;
  btnCerca.textContent = "⏳ A gravar...";

  try {
    const resposta = await fetch(URL_SCRIPT, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify({
        acao: 'salvarCercaVirtual',
        placa: placa,
        ativa: ativarNovoEstado,
        latLon: ativarNovoEstado ? latLonStr : '',
        raio: raioMetros
      })
    });
    
    const res = await resposta.json();
    if (!res.ok) {
      alert("❌ Erro ao salvar cerca no servidor!");
      btnCerca.disabled = false;
      return;
    }

    if (ehAdm) await carregarTodosDados();
    else await carregarDadosUsuario();

    const listaAtualizada = ehAdm ? todosVeiculos : veiculosDoUsuario;
    sincronizarCercasNoMapa(listaAtualizada);

    if (ativarNovoEstado) {
      alert(`✅ Cerca virtual ativada e persistida para o veículo ${v.nome || placa}!`);
    } else {
      alert("🛡️ Cerca virtual desativada.");
    }

  } catch (erro) {
    console.error(erro);
    alert("❌ Erro de comunicação com o servidor.");
  } finally {
    btnCerca.disabled = false;
  }
}

function calcularDistanciaMetros(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

function calcularDistanciaTotalRotaKm(pontos) {
  if (!Array.isArray(pontos) || pontos.length < 2) return 0;

  let totalMetros = 0;
  for (let i = 1; i < pontos.length; i++) {
    const pAnt = pontos[i - 1];
    const pAtu = pontos[i];
    const lat1 = parseFloat(pAnt.lat);
    const lon1 = parseFloat(pAnt.lon);
    const lat2 = parseFloat(pAtu.lat);
    const lon2 = parseFloat(pAtu.lon);

    if ([lat1, lon1, lat2, lon2].some(isNaN)) continue;

    const trecho = calcularDistanciaMetros(lat1, lon1, lat2, lon2);
    if (trecho >= 2) {
      totalMetros += trecho;
    }
  }

  return totalMetros / 1000;
}

function formatarDataBR(dataIso) {
  if (!dataIso) return '--';
  const partes = String(dataIso).split('-');
  if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  return dataIso;
}

function formatarDataHoraAtualizacao(v) {
  const hora = String(v?.horario || '--:--').trim();
  const rawData = v?.dataUltima;

  if (!rawData) return hora;

  let dataFormatada = '';
  if (rawData instanceof Date && !isNaN(rawData.getTime())) {
    dataFormatada = rawData.toLocaleDateString('pt-BR');
  } else {
    const s = String(rawData).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const [ano, mes, dia] = s.slice(0, 10).split('-');
      dataFormatada = `${dia}/${mes}/${ano}`;
    } else {
      dataFormatada = s;
    }
  }

  return dataFormatada ? `${dataFormatada} ${hora}` : hora;
}

function atualizarResumoRotaHistorico(pontos, dataInput, horaIniRaw, horaFimRaw, horaIniNorm, horaFimNorm, kmServidor = null) {
  const box = document.getElementById('resumo-rota-historico');
  const kmEl = document.getElementById('rota-km-total');
  const faixaEl = document.getElementById('rota-faixa-info');
  if (!box || !kmEl || !faixaEl) return;

  const kmTotal = (typeof kmServidor === 'number' && !isNaN(kmServidor))
    ? kmServidor
    : calcularDistanciaTotalRotaKm(pontos);
  kmEl.textContent = `${kmTotal.toFixed(2)} km`;

  const primeiroHora = pontos[0]?.horario || '--:--:--';
  const ultimoHora = pontos[pontos.length - 1]?.horario || '--:--:--';
  const filtroTexto = (horaIniRaw || horaFimRaw)
    ? `Filtro: ${horaIniNorm} – ${horaFimNorm}`
    : `Período: ${primeiroHora} – ${ultimoHora}`;

  faixaEl.textContent = `📅 ${formatarDataBR(dataInput)} • ${filtroTexto} • ${pontos.length} pts`;
  box.classList.remove('escondida');
}

function verificarCercaVirtual(v) {
  const placa = v.placa;
  if (!cercasVirtuais[placa] || !cercasVirtuais[placa].ativo) return;
  
  const cerca = cercasVirtuais[placa];
  const distancia = calcularDistanciaMetros(cerca.latCentro, cerca.lonCentro, v.lat, v.lon);
  
  const avisoContainer = document.getElementById('aviso-cerca-container');
  const textoAviso = document.getElementById('texto-aviso-cerca');
  
  if (distancia > cerca.raio) {
    if (!cerca.violado) {
      cerca.violado = true;
      cerca.horarioViolacao = v.horario || new Date().toLocaleTimeString();
      
      if (cerca.objetoCirculo) {
        cerca.objetoCirculo.setStyle({ color: '#dc3545', fillColor: '#dc3545' });
      }
    }
    
    if (veiculoDetalheAberto === placa && avisoContainer) {
      textoAviso.textContent = `Cerca violada às ${cerca.horarioViolacao} (Distância: ${Math.round(distancia)}m)`;
      avisoContainer.style.display = 'block';
    }
  }
}

function limparAlertaCerca() {
  if (!veiculoDetalheAberto) return;
  const placa = veiculoDetalheAberto;
  if (cercasVirtuais[placa]) {
    cercasVirtuais[placa].violado = false;
    if (cercasVirtuais[placa].objetoCirculo) {
      cercasVirtuais[placa].objetoCirculo.setStyle({ color: '#007bff', fillColor: '#007bff' });
    }
  }
  document.getElementById('aviso-cerca-container').style.display = 'none';
}

function normalizarHoraParaComparacao(horaStr, ehFim = false) {
  const limpo = String(horaStr || '').trim();
  if (!limpo) return ehFim ? '23:59:59' : '00:00:00';
  const partes = limpo.split(':');
  const hh = String(partes[0] || '00').padStart(2, '0');
  const mm = String(partes[1] || '00').padStart(2, '0');
  const ss = String(partes[2] || (ehFim ? '59' : '00')).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function limparFiltroHorasHistorico() {
  const elIni = document.getElementById('hora-inicio-historico');
  const elFim = document.getElementById('hora-fim-historico');
  if (elIni) elIni.value = '';
  if (elFim) elFim.value = '';
}

function converterPontoParaTimestampMs(ponto) {
  const dataStr = String(ponto?.data || '').trim();
  const horaStr = normalizarHoraParaComparacao(ponto?.horario || '00:00:00', false);
  if (!dataStr) return 0;

  let dataIso = dataStr;
  if (dataStr.indexOf('/') !== -1) {
    const p = dataStr.split('/');
    if (p.length === 3) {
      dataIso = `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
    }
  }

  const dt = new Date(`${dataIso}T${horaStr}-03:00`);
  return isNaN(dt.getTime()) ? 0 : dt.getTime();
}

function formatarDuracaoParada(duracaoMs) {
  const totalSeg = Math.max(0, Math.floor(duracaoMs / 1000));
  const horas = Math.floor(totalSeg / 3600);
  const minutos = Math.floor((totalSeg % 3600) / 60);
  const segundos = totalSeg % 60;

  if (horas > 0) {
    return `${horas}h ${String(minutos).padStart(2, '0')}min`;
  }
  if (minutos > 0) {
    return `${minutos}min ${String(segundos).padStart(2, '0')}s`;
  }
  return `${segundos}s`;
}

// 🔍 BUSCAR E DESENHAR HISTÓRICO COM MARCADORES A, B E PARADAS PERMANENTES
async function buscarEdesenharHistorico() {
  if (!veiculoDetalheAberto) {
    alert("Selecione um veículo primeiro!");
    return;
  }
  
  const dataInput = document.getElementById('data-historico').value;
  if (!dataInput) {
    alert("Por favor, selecione uma data para consultar a rota!");
    return;
  }

  const horaIniRaw = document.getElementById('hora-inicio-historico')?.value || '';
  const horaFimRaw = document.getElementById('hora-fim-historico')?.value || '';
  const horaIniNorm = normalizarHoraParaComparacao(horaIniRaw, false);
  const horaFimNorm = normalizarHoraParaComparacao(horaFimRaw, true);

  if (horaIniRaw && horaFimRaw && horaIniNorm > horaFimNorm) {
    alert("⚠️ A hora de início não pode ser maior que a hora de fim.");
    return;
  }
  
  const placa = veiculoDetalheAberto;
  limparHistoricoMapa();

  try {
    let urlBusca = `${URL_SCRIPT}?acao=buscarHistorico&placa=${encodeURIComponent(placa)}&data=${encodeURIComponent(dataInput)}`;
    if (horaIniRaw) urlBusca += `&horaInicio=${encodeURIComponent(horaIniNorm)}`;
    if (horaFimRaw) urlBusca += `&horaFim=${encodeURIComponent(horaFimNorm)}`;

    const resposta = await fetch(urlBusca);
    const res = await resposta.json();

    if (!res.ok || !Array.isArray(res.pontos) || res.pontos.length === 0) {
      alert("⚠️ Nenhum registo de rota encontrado para esta data.");
      return;
    }

    const pontosFiltrados = res.pontos.filter(p => {
      const hPonto = normalizarHoraParaComparacao(p.horario, false);
      if (horaIniRaw && hPonto < horaIniNorm) return false;
      if (horaFimRaw && hPonto > horaFimNorm) return false;
      return true;
    });

    if (pontosFiltrados.length === 0) {
      alert("⚠️ Nenhum ponto encontrado dentro do intervalo de horário informado.");
      return;
    }

    dadosHistoricoCarregados = pontosFiltrados;
    atualizarResumoRotaHistorico(
      pontosFiltrados,
      dataInput,
      horaIniRaw,
      horaFimRaw,
      horaIniNorm,
      horaFimNorm,
      res.kmRota
    );

    const coordenadas = pontosFiltrados.map(p => [parseFloat(p.lat), parseFloat(p.lon)]);

    camadaRotaHistorico = L.polyline(coordenadas, {
      color: '#007bff',
      weight: 5,
      opacity: 0.85
    }).addTo(mapa);

    mapa.fitBounds(camadaRotaHistorico.getBounds(), { padding: [50, 50] });

    const pontoInicial = pontosFiltrados[0];
    const iconePontoA = L.divIcon({
      className: 'marcador-ponto-a',
      html: '<div style="background: #28a745; color: #fff; border: 2px solid white; border-radius: 50%; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 13px; box-shadow: 0 2px 5px rgba(0,0,0,0.4);">A</div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    const markerA = L.marker([pontoInicial.lat, pontoInicial.lon], { icon: iconePontoA }).addTo(mapa);
    markerA.bindPopup(`<b>🏁 Ponto A (Início)</b><br>Horário: ${pontoInicial.horario}`);
    marcadoresExtremos.push(markerA);

    const pontoFinal = pontosFiltrados[pontosFiltrados.length - 1];
    const iconePontoB = L.divIcon({
      className: 'marcador-ponto-b',
      html: '<div style="background: #dc3545; color: #fff; border: 2px solid white; border-radius: 50%; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 13px; box-shadow: 0 2px 5px rgba(0,0,0,0.4);">B</div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    const markerB = L.marker([pontoFinal.lat, pontoFinal.lon], { icon: iconePontoB }).addTo(mapa);
    const kmRota = (typeof res.kmRota === 'number' && !isNaN(res.kmRota)
      ? res.kmRota
      : calcularDistanciaTotalRotaKm(pontosFiltrados)
    ).toFixed(2);
    markerB.bindPopup(`<b>🏁 Ponto B (Final)</b><br>Horário: ${pontoFinal.horario}<br><b>Distância do trecho:</b> ${kmRota} km`);
    marcadoresExtremos.push(markerB);

    analisarEmarcarParadas(pontosFiltrados);

    const btnPlay = document.getElementById('btn-play-simulacao');
    if (btnPlay) btnPlay.style.display = 'inline-block';

    const faixaTexto = (horaIniRaw || horaFimRaw)
      ? ` (${horaIniNorm} até ${horaFimNorm})`
      : '';
    alert(`✅ Rota carregada com sucesso${faixaTexto}! (${pontosFiltrados.length} pontos encontrados).`);

  } catch (erro) {
    console.error(erro);
    alert("❌ Erro ao buscar histórico no servidor.");
  }
}

// ▶️ FUNÇÃO DE SIMULAÇÃO FLUIDA COM INTERPOLAÇÃO (LERP) E REQUESTANIMATIONFRAME
function playRota() {
  if (!dadosHistoricoCarregados || dadosHistoricoCarregados.length === 0) {
    alert("Carregue primeiro uma rota clicando em 'Ver Rota'!");
    return;
  }

  const btnPlay = document.getElementById('btn-play-simulacao');

  if (reproduzindoRota) {
    pausarSimulacao();
    if (btnPlay) btnPlay.textContent = "▶️ Play";
    return;
  }

  reproduzindoRota = true;
  if (btnPlay) btnPlay.textContent = "⏸️ Pausar";

  if (indicePontoAtual >= dadosHistoricoCarregados.length - 1) {
    indicePontoAtual = 0;
  }

  const listaDados = ehAdm ? todosVeiculos : veiculosDoUsuario;
  const v = listaDados.find(x => x.placa === veiculoDetalheAberto);
  const corVeiculo = v ? (v.cor || v.corMarcador || '#007bff') : '#007bff';
  const iconeCarro = criarIconeCarroSimples(corVeiculo);

  if (!marcadorSimulacao) {
    const pInicial = dadosHistoricoCarregados[0];
    marcadorSimulacao = L.marker([pInicial.lat, pInicial.lon], { icon: iconeCarro }).addTo(mapa);
  }

  executarProximoTrechoFluido();
}

function executarProximoTrechoFluido() {
  if (!reproduzindoRota || indicePontoAtual >= dadosHistoricoCarregados.length - 1) {
    reproduzindoRota = false;
    const btnPlay = document.getElementById('btn-play-simulacao');
    if (btnPlay) btnPlay.textContent = "▶️ Replay";
    return;
  }

  const atual = dadosHistoricoCarregados[indicePontoAtual];
  const proximo = dadosHistoricoCarregados[indicePontoAtual + 1];

  const p1 = [parseFloat(atual.lat), parseFloat(atual.lon)];
  const p2 = [parseFloat(proximo.lat), parseFloat(proximo.lon)];

  const duracaoTrecho = 800;
  const inicioTempo = performance.now();

  function animarPasso(tempoAtual) {
    if (!reproduzindoRota) return;

    const progresso = Math.min((tempoAtual - inicioTempo) / duracaoTrecho, 1);

    const latAtual = p1[0] + (p2[0] - p1[0]) * progresso;
    const lonAtual = p1[1] + (p2[1] - p1[1]) * progresso;

    marcadorSimulacao.setLatLng([latAtual, lonAtual]);
    marcadorSimulacao.bindTooltip(`🚗 ${proximo.horario} — ${proximo.velocidade} km/h`, { direction: 'top' });

    if (veiculosSeguidos[veiculoDetalheAberto]) {
      mapa.panTo([latAtual, lonAtual], { animate: false });
    }

    if (progresso < 1) {
      requestAnimationFrame(animarPasso);
    } else {
      indicePontoAtual++;
      executarProximoTrechoFluido();
    }
  }

  requestAnimationFrame(animarPasso);
}

function pausarSimulacao() {
  reproduzindoRota = false;
}

// 🅿️ DETECTA PARADAS NA ROTA E FIXA RÓTULO PERMANENTE DE HORÁRIO E TEMPO PARADO
function analisarEmarcarParadas(pontosRota) {
  if (!mapa || !Array.isArray(pontosRota) || pontosRota.length === 0) return;

  const paradasDetectadas = [];
  let inicioIdx = 0;

  for (let i = 1; i < pontosRota.length; i++) {
    const pInicio = pontosRota[inicioIdx];
    const pAtual = pontosRota[i];
    const distDesdeInicio = calcularDistanciaMetros(
      parseFloat(pInicio.lat),
      parseFloat(pInicio.lon),
      parseFloat(pAtual.lat),
      parseFloat(pAtual.lon)
    );

    if (distDesdeInicio > RAIO_PARADA_METROS) {
      const pFim = pontosRota[i - 1];
      const tsInicio = converterPontoParaTimestampMs(pInicio);
      const tsFim = converterPontoParaTimestampMs(pFim);
      const duracaoMs = Math.max(0, tsFim - tsInicio);

      if (duracaoMs >= TEMPO_MIN_PARADA_MS) {
        paradasDetectadas.push({
          lat: parseFloat(pInicio.lat),
          lon: parseFloat(pInicio.lon),
          inicio: pInicio.horario || '--:--:--',
          fim: pFim.horario || '--:--:--',
          duracaoMs: duracaoMs
        });
      }

      inicioIdx = i;
    }
  }

  const pInicioUlt = pontosRota[inicioIdx];
  const pFimUlt = pontosRota[pontosRota.length - 1];
  const tsInicioUlt = converterPontoParaTimestampMs(pInicioUlt);
  const tsFimUlt = converterPontoParaTimestampMs(pFimUlt);
  const duracaoUltMs = Math.max(0, tsFimUlt - tsInicioUlt);

  if (duracaoUltMs >= TEMPO_MIN_PARADA_MS) {
    paradasDetectadas.push({
      lat: parseFloat(pInicioUlt.lat),
      lon: parseFloat(pInicioUlt.lon),
      inicio: pInicioUlt.horario || '--:--:--',
      fim: pFimUlt.horario || '--:--:--',
      duracaoMs: duracaoUltMs
    });
  }

  paradasDetectadas.forEach((parada, idx) => {
    const duracaoFormatada = formatarDuracaoParada(parada.duracaoMs);
    const faixaHora = `${parada.inicio} – ${parada.fim}`;

    const iconeParadaFixo = L.divIcon({
      className: 'marcador-parada-permanente',
      html: `
        <div style="
          display: inline-flex;
          align-items: center;
          gap: 5px;
          background: rgba(255, 193, 7, 0.96);
          color: #111;
          border: 2px solid #222;
          border-radius: 14px;
          padding: 3px 8px;
          font-size: 11px;
          font-weight: bold;
          white-space: nowrap;
          box-shadow: 0 2px 6px rgba(0,0,0,0.35);
          transform: translate(-50%, -100%);
        ">
          <span>🅿️</span>
          <span>${duracaoFormatada}</span>
          <span style="font-weight: 600; color: #333;">(${faixaHora})</span>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, -6]
    });

    const marcadorP = L.marker([parada.lat, parada.lon], {
      icon: iconeParadaFixo,
      interactive: true
    }).addTo(mapa);

    marcadorP.bindPopup(
      `<b>🅿️ Parada #${idx + 1}</b><br>` +
      `<b>Tempo parado:</b> ${duracaoFormatada}<br>` +
      `<b>Horário:</b> ${parada.inicio} até ${parada.fim}`
    );

    marcadoresParadasHistorico.push(marcadorP);
  });
}

function limparHistoricoMapa() {
  pausarSimulacao();
  indicePontoAtual = 0;

  if (camadaRotaHistorico && mapa) {
    mapa.removeLayer(camadaRotaHistorico);
    camadaRotaHistorico = null;
  }
  
  if (marcadorSimulacao && mapa) {
    mapa.removeLayer(marcadorSimulacao);
    marcadorSimulacao = null;
  }

  marcadoresParadasHistorico.forEach(m => {
    if (mapa) mapa.removeLayer(m);
  });
  marcadoresParadasHistorico = [];

  marcadoresExtremos.forEach(m => {
    if (mapa) mapa.removeLayer(m);
  });
  marcadoresExtremos = [];

  dadosHistoricoCarregados = [];

  const resumoBox = document.getElementById('resumo-rota-historico');
  const kmEl = document.getElementById('rota-km-total');
  const faixaEl = document.getElementById('rota-faixa-info');
  if (resumoBox) resumoBox.classList.add('escondida');
  if (kmEl) kmEl.textContent = '0.0 km';
  if (faixaEl) faixaEl.textContent = '';

  const btnPlay = document.getElementById('btn-play-simulacao');
  if (btnPlay) {
    btnPlay.style.display = 'none';
    btnPlay.textContent = "▶️ Play";
  }
}

function exportarRelatorioCSV() {
  if (!dadosHistoricoCarregados || dadosHistoricoCarregados.length === 0) {
    alert("⚠️ Nenhum dado de histórico carregado para exportar. Clique primeiro em '🔍 Ver Rota'.");
    return;
  }

  let csvContent = "data:text/csv;charset=utf-8,Placa;Data;Horario;Latitude;Longitude;Velocidade(km/h);IMEI\n";

  dadosHistoricoCarregados.forEach(p => {
    csvContent += `${p.placa};${p.data};${p.horario};${p.lat};${p.lon};${p.velocidade};${p.imei}\n`;
  });

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", `relatorio_rota_${veiculoDetalheAberto}_${document.getElementById('data-historico').value}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// 📖 Função para Abrir e Fechar o Modal do Manual de Instruções (Botão de Ajuda)
function abrirFecharManual() {
  const modal = document.getElementById('modal-manual');
  if (modal) {
    modal.classList.toggle('escondida');
  }
}

window.onload = function() {
  mostrarVersaoLogin();
};
