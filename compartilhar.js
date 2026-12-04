const URL_SCRIPT_SHARE = "https://script.google.com/macros/s/AKfycbzyQyLHIISlIbnH2T_Gdq6s2hYLU9rSifp8DEU2pwUhvORyBN50wrDL6QPUbFTw9Y0M/exec";

let mapaShare = null;
let camadaRuasShare = null;
let camadaSatShare = null;
let camadaAtivaShare = 'ruas';
let marcadorShare = null;
let linhaRotaShare = null;
let pontosRotaShare = [];
let seguindoShare = true;
let zoomInicialDefinido = false;
let tokenAtualShare = "";
let expiraEmMsShare = 0;
let timerAtualizacaoShare = null;
let timerContagemShare = null;

function obterTokenDaUrl() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('token') || '').trim();
}

function inicializarMapaShare() {
  if (mapaShare) return;
  mapaShare = L.map('mapa-share').setView([-24.7, -50.6], 11);
  camadaRuasShare = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
    maxZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3'], attribution: '© Google'
  });
  camadaSatShare = L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
    maxZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3'], attribution: '© Google'
  });
  camadaRuasShare.addTo(mapaShare);
}

function alternarCamada(tipo) {
  if (!mapaShare || tipo === camadaAtivaShare) return;
  if (tipo === 'sat') {
    mapaShare.removeLayer(camadaRuasShare);
    camadaSatShare.addTo(mapaShare);
    camadaAtivaShare = 'sat';
    document.getElementById('btn-sat').classList.add('ativo');
    document.getElementById('btn-ruas').classList.remove('ativo');
  } else {
    mapaShare.removeLayer(camadaSatShare);
    camadaRuasShare.addTo(mapaShare);
    camadaAtivaShare = 'ruas';
    document.getElementById('btn-ruas').classList.add('ativo');
    document.getElementById('btn-sat').classList.remove('ativo');
  }
}

function alternarSeguirShare() {
  seguindoShare = !seguindoShare;
  const btn = document.getElementById('btn-seguir-share');
  if (!btn) return;
  if (seguindoShare) {
    btn.classList.remove('pausado');
    btn.textContent = "📍 Seguindo";
    if (marcadorShare && mapaShare) {
      mapaShare.panTo(marcadorShare.getLatLng(), { animate: true });
    }
  } else {
    btn.classList.add('pausado');
    btn.textContent = "⏸️ Livre";
  }
}

function traduzirCorShare(corStr) {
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
  return mapaCores[cor] || corStr;
}

function criarIconeShare(cor = '#007bff') {
  const corFinal = traduzirCorShare(cor);
  return L.divIcon({
    className: '',
    html: `<div style="background:${corFinal};width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 3px 6px rgba(0,0,0,0.4);"><span style="font-size:16px;">🚗</span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

function bloquearTelaShare(titulo, mensagem) {
  if (timerAtualizacaoShare) {
    clearInterval(timerAtualizacaoShare);
    timerAtualizacaoShare = null;
  }
  if (timerContagemShare) {
    clearInterval(timerContagemShare);
    timerContagemShare = null;
  }

  const overlay = document.getElementById('bloqueio-overlay');
  const elTitulo = document.getElementById('bloqueio-titulo');
  const elMsg = document.getElementById('bloqueio-mensagem');
  const card = document.getElementById('card-share');

  if (elTitulo) elTitulo.textContent = titulo;
  if (elMsg) elMsg.textContent = mensagem;
  if (card) card.style.display = 'none';
  if (overlay) overlay.classList.add('ativo');
}

function atualizarContagemValidade() {
  const elRestante = document.getElementById('link-restante-label');
  if (!elRestante) return;

  if (!expiraEmMsShare || expiraEmMsShare <= 0) {
    elRestante.textContent = "Sem expiração";
    return;
  }

  const diffMs = expiraEmMsShare - Date.now();
  if (diffMs <= 0) {
    bloquearTelaShare("⏰ Link expirado", "O prazo de validade deste link terminou.");
    return;
  }

  const totalSeg = Math.floor(diffMs / 1000);
  const dias = Math.floor(totalSeg / 86400);
  const horas = Math.floor((totalSeg % 86400) / 3600);
  const minutos = Math.floor((totalSeg % 3600) / 60);

  if (dias > 0) {
    elRestante.textContent = `Restam ${dias}d ${horas}h`;
  } else if (horas > 0) {
    elRestante.textContent = `Restam ${horas}h ${minutos}m`;
  } else {
    elRestante.textContent = `Restam ${Math.max(1, minutos)} min`;
  }
}

async function atualizarPosicaoShare() {
  if (!tokenAtualShare) return;

  try {
    const url = `${URL_SCRIPT_SHARE}?acao=veiculoCompartilhado&token=${encodeURIComponent(tokenAtualShare)}&t=${Date.now()}`;
    const resp = await fetch(url);
    const data = await resp.json();

    if (!data.ok) {
      if (data.motivo === 'desligado') {
        bloquearTelaShare("🛑 Link desativado", "Este link de compartilhamento foi encerrado pelo proprietário ou administrador.");
      } else if (data.motivo === 'expirado') {
        bloquearTelaShare("⏰ Link expirado", "O tempo limite deste link já encerrou.");
      } else {
        bloquearTelaShare("🔒 Link inválido", data.erro || "Não foi possível validar este link.");
      }
      return;
    }

    if (data.compartilhamento) {
      expiraEmMsShare = Number(data.compartilhamento.expiraEmMs || 0);
      const elPrazo = document.getElementById('link-prazo-label');
      if (elPrazo) {
        elPrazo.textContent = `Prazo: ${data.compartilhamento.duracaoLabel || 'Sem limite'}`;
      }
      atualizarContagemValidade();
    }

    const v = data.veiculo;
    if (!v) return;

    document.getElementById('veic-nome').textContent = v.nome || v.placa;
    document.getElementById('veic-placa').textContent = v.placa;
    document.getElementById('veic-vel').textContent = `${Number(v.velocidade || 0).toFixed(0)} km/h`;
    document.getElementById('veic-km').textContent = `${Number(v.kmHoje || 0).toFixed(1)} km`;
    document.getElementById('veic-hora').textContent = `Atualizado: ${v.horario || '--:--:--'}`;
    document.title = `${v.nome || v.placa} — Ao vivo`;

    const badge = document.getElementById('veic-status');
    const semSinal = !v.lat || !v.lon;
    if (semSinal) {
      badge.className = "badge st-cinza";
      badge.textContent = "Sem sinal";
      return;
    }

    if (Number(v.velocidade || 0) > 0) {
      badge.className = "badge st-verde";
      badge.textContent = "🟢 Em movimento";
    } else {
      badge.className = "badge st-amarelo";
      badge.textContent = "🟡 Parado";
    }

    const lat = parseFloat(v.lat);
    const lon = parseFloat(v.lon);
    if (isNaN(lat) || isNaN(lon)) return;

    const icone = criarIconeShare(v.cor);
    if (!marcadorShare) {
      marcadorShare = L.marker([lat, lon], { icon: icone }).addTo(mapaShare);
    } else {
      marcadorShare.setLatLng([lat, lon]);
      marcadorShare.setIcon(icone);
    }

    const ultimo = pontosRotaShare[pontosRotaShare.length - 1];
    if (!ultimo || ultimo[0] !== lat || ultimo[1] !== lon) {
      pontosRotaShare.push([lat, lon]);
    }

    if (!linhaRotaShare && pontosRotaShare.length > 0) {
      linhaRotaShare = L.polyline(pontosRotaShare, {
        color: '#007bff',
        weight: 5,
        opacity: 0.85
      }).addTo(mapaShare);
    } else if (linhaRotaShare) {
      linhaRotaShare.setLatLngs(pontosRotaShare);
    }

    if (!zoomInicialDefinido) {
      mapaShare.setView([lat, lon], 16);
      zoomInicialDefinido = true;
    } else if (seguindoShare) {
      mapaShare.panTo([lat, lon], { animate: true });
    }
  } catch (e) {
    console.error("Erro ao atualizar compartilhamento:", e);
  }
}

window.onload = function() {
  tokenAtualShare = obterTokenDaUrl();
  inicializarMapaShare();

  if (!tokenAtualShare) {
    bloquearTelaShare("🔒 Link inválido", "Nenhum token de compartilhamento foi informado na URL.");
    return;
  }

  atualizarPosicaoShare();
  timerAtualizacaoShare = setInterval(atualizarPosicaoShare, 10000);
  timerContagemShare = setInterval(atualizarContagemValidade, 30000);
};
