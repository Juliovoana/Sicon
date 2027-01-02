/* Planos de contas atrelados ao fornecedor (02/01/2027) — compartilhado por Verba de Operação, Estoque, Financeiro e Obras.
   sugerir(ctx): ao escolher o fornecedor, abre a lista dos planos atrelados a ele e devolve o escolhido (ou null).
   usar(ctx):    depois de gravar um lançamento, pergunta se o plano deve ficar atrelado ao fornecedor.
   ctx = { sb, unidadeId, pessoaId, pessoaNome, planos:[{id, codigo, descricao}], atualId?, planoId? }
   Sem a tabela pessoa_plano_contas (pessoa-plano-contas.sql) nada acontece: o lançamento segue normal. */
(function () {
  const TABELA = 'pessoa_plano_contas';
  const adiados = new Set();      // «Agora não»: não pergunta de novo enquanto a tela estiver aberta
  let fila = Promise.resolve();   // uma pop-up de cada vez

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const nomePlano = (p) => [p.codigo, p.descricao].filter(Boolean).join(' · ') || ('#' + p.id);

  function estilo() {
    if (document.getElementById('pf-estilo')) return;
    const s = document.createElement('style');
    s.id = 'pf-estilo';
    s.textContent = `
      .pf-fundo{position:fixed;inset:0;background:rgba(20,28,40,.55);z-index:100000;display:flex;align-items:flex-start;justify-content:center;padding:12vh 14px 14px;}
      .pf-caixa{background:#fff;color:#1f2933;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.35);width:100%;max-width:430px;max-height:76vh;overflow:auto;padding:18px;font-family:Arial,sans-serif;text-align:left;}
      .pf-caixa h3{margin:0 0 4px;font-size:16px;color:#1f2933;}
      .pf-caixa p{margin:0 0 12px;font-size:13px;color:#5f6b7a;line-height:1.45;}
      .pf-linha{display:flex;gap:6px;margin-bottom:6px;}
      .pf-caixa button{font-family:inherit;font-size:13.5px;border-radius:7px;border:1px solid #cfd6df;background:#f5f7fa;color:#1f2933;padding:10px 12px;cursor:pointer;margin:0;width:auto;}
      .pf-caixa button:focus{outline:2px solid #1565c0;outline-offset:1px;}
      .pf-caixa .pf-op{flex:1;text-align:left;}
      .pf-caixa .pf-x{color:#a33;flex:none;}
      .pf-caixa .pf-pri{background:#1565c0;border-color:#1565c0;color:#fff;font-weight:bold;}
      .pf-botoes{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;justify-content:flex-end;}`;
    document.head.appendChild(s);
  }

  // abre uma pop-up e resolve com o que montar() passar para fechar(); Esc = valorEsc
  function abrir(montar, valorEsc) {
    const vez = () => new Promise((resolve) => {
      estilo();
      const antes = document.activeElement;
      const fundo = document.createElement('div');
      fundo.className = 'pf-fundo';
      fundo.setAttribute('role', 'dialog');
      fundo.innerHTML = '<div class="pf-caixa"></div>';
      const fechar = (valor) => {
        document.removeEventListener('keydown', tecla, true);
        fundo.remove();
        if (antes && antes.isConnected && antes.focus) antes.focus();
        resolve(valor);
      };
      const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(valorEsc); } };
      document.addEventListener('keydown', tecla, true);
      fundo.addEventListener('click', (e) => e.stopPropagation());   // não fecha listas nem modais da tela por trás
      document.body.appendChild(fundo);
      montar(fundo.firstChild, fechar);
      const primeiro = fundo.querySelector('button');
      if (primeiro) primeiro.focus();
    });
    const resultado = fila.then(vez);
    fila = resultado.catch(() => {});
    return resultado;
  }

  async function vinculos(ctx) {
    if (!ctx || !ctx.sb || !ctx.unidadeId || !ctx.pessoaId) return null;
    const { data, error } = await ctx.sb.from(TABELA).select('id,plano_contas_id,vinculado,usos,ultimo_uso')
      .eq('unidade_negocio_id', ctx.unidadeId).eq('pessoa_id', Number(ctx.pessoaId));
    return error ? null : (data || []);
  }

  async function sugerir(ctx) {
    try {
      const linhas = await vinculos(ctx);
      if (!linhas) return null;
      const opcoes = linhas.filter((v) => v.vinculado)
        .sort((a, b) => String(b.ultimo_uso).localeCompare(String(a.ultimo_uso)) || b.usos - a.usos)
        .map((v) => ({ vinculo: v, plano: (ctx.planos || []).find((p) => String(p.id) === String(v.plano_contas_id)) }))
        .filter((o) => o.plano);
      if (!opcoes.length) return null;
      if (opcoes.length === 1 && String(opcoes[0].plano.id) === String(ctx.atualId)) return null;   // já está escolhido

      return await abrir((caixa, fechar) => {
        caixa.innerHTML = `<h3>Plano de contas</h3><p>Já usados com <strong>${esc(ctx.pessoaNome || 'este fornecedor')}</strong>. Escolha um ou feche para digitar outro.</p>
          <div class="pf-lista"></div><div class="pf-botoes"><button type="button" class="pf-fechar">Fechar</button></div>`;
        const lista = caixa.querySelector('.pf-lista');
        opcoes.forEach(({ vinculo, plano }) => {
          const linha = document.createElement('div');
          linha.className = 'pf-linha';
          linha.innerHTML = `<button type="button" class="pf-op">${esc(nomePlano(plano))}</button><button type="button" class="pf-x" title="Desatrelar deste fornecedor">✕</button>`;
          linha.querySelector('.pf-op').addEventListener('click', () => fechar(plano));
          linha.querySelector('.pf-x').addEventListener('click', async () => {
            if (!confirm(`Desatrelar «${nomePlano(plano)}» deste fornecedor?`)) return;
            const { error } = await ctx.sb.from(TABELA).delete().eq('id', vinculo.id);
            if (error) { alert('Não consegui desatrelar: ' + error.message); return; }
            linha.remove();
            if (!lista.children.length) fechar(null);
          });
          lista.appendChild(linha);
        });
        caixa.querySelector('.pf-fechar').addEventListener('click', () => fechar(null));
      }, null);
    } catch (e) { console.warn('Planos do fornecedor:', e && e.message); return null; }
  }

  async function usar(ctx) {
    try {
      if (!ctx || !ctx.planoId) return;
      const linhas = await vinculos(ctx);
      if (!linhas) return;
      const atual = linhas.find((v) => String(v.plano_contas_id) === String(ctx.planoId));
      if (atual) {
        if (atual.vinculado) await ctx.sb.from(TABELA).update({ usos: Number(atual.usos || 0) + 1, ultimo_uso: new Date().toISOString() }).eq('id', atual.id);
        return;
      }
      const plano = (ctx.planos || []).find((p) => String(p.id) === String(ctx.planoId));
      const chave = `${ctx.unidadeId}|${ctx.pessoaId}|${ctx.planoId}`;
      if (!plano || adiados.has(chave)) return;

      const resposta = await abrir((caixa, fechar) => {
        caixa.innerHTML = `<h3>Atrelar plano de contas?</h3>
          <p>Deseja deixar <strong>${esc(nomePlano(plano))}</strong> atrelado a <strong>${esc(ctx.pessoaNome || 'este fornecedor')}</strong> para os próximos lançamentos?</p>
          <div class="pf-botoes"><button type="button" class="pf-pri" data-r="sim">Sim, atrelar</button><button type="button" data-r="depois">Agora não</button><button type="button" data-r="nunca">Não perguntar mais</button></div>`;
        caixa.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => fechar(b.dataset.r)));
      }, 'depois');

      if (resposta === 'depois') { adiados.add(chave); return; }
      const { error } = await ctx.sb.from(TABELA).insert({
        unidade_negocio_id: ctx.unidadeId, pessoa_id: Number(ctx.pessoaId), plano_contas_id: Number(ctx.planoId), vinculado: resposta === 'sim',
      });
      if (error) console.warn('Não atrelou o plano:', error.message);
    } catch (e) { console.warn('Planos do fornecedor:', e && e.message); }
  }

  window.PlanoFornecedor = { sugerir, usar };
})();
