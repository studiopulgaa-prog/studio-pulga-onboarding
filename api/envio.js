// api/envio.js — envio do formulário pelo servidor (o navegador não grava mais direto no banco).
//   POST { acao: 'preparar', token, arquivos: [{ nome }] } → { ok, id, paths }   libera até 4 caminhos de imagem por 1 hora
//   (o navegador sobe cada imagem no Storage, só nesses caminhos)
//   POST { acao: 'enviar', token, id, empresa, nicho, respostas, doc_html, imagens } → { ok }
//     grava pelo sp_envio_criar (confere token, nicho e imagens) e, se a senha for temporária, marca como usada.
// Usa o segredo SP_SYNC_SECRET (igual ao painel) e o token assinado da sessão (lib/sessao.js).
const crypto = require('crypto');
const { rpc } = require('../lib/drive');
const { conferir, decifrar, nichoConfere } = require('../lib/sessao');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const slug = (n) => String(n || 'arquivo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+/, '').slice(0, 100) || 'arquivo';

async function marcarUso(d) {
  if (!d.s) return;   // senha fixa: nada a marcar
  try {
    const senha = decifrar(d.s);
    if (!senha || !/^[A-Za-z0-9]{4,60}$/.test(senha)) return;
    const url = process.env.SUPABASE_URL, k = process.env.SUPABASE_ANON_KEY; if (!url || !k) return;
    await fetch(url.replace(/\/+$/, '') + '/rest/v1/rpc/onboarding_marcar_uso', { method: 'POST', headers: { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_senha: senha }) });
  } catch (e) { console.error('marcar uso', e && e.message); }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const b = req.body || {};
  let d = null; try { d = conferir(b.token); } catch (e) { d = null; }
  if (!d) return res.status(401).json({ ok: false, erro: 'sessao' });   // o site pede a senha de novo
  try {
    if (b.acao === 'preparar') {
      const arqs = Array.isArray(b.arquivos) ? b.arquivos.slice(0, 4) : [];
      const id = crypto.randomUUID();
      const paths = arqs.map((a, i) => id + '/' + (i + 1) + '-' + slug(a && a.nome));
      if (paths.length) await rpc('sp_envio_tickets', { p_id: id, p_paths: paths });
      return res.status(200).json({ ok: true, id, paths });
    }
    if (b.acao === 'enviar') {
      if (!UUID.test(String(b.id || ''))) return res.status(400).json({ ok: false, erro: 'id' });
      const nicho = String(b.nicho || '').slice(0, 100);
      if (!nichoConfere(d.n, nicho)) return res.status(400).json({ ok: false, erro: 'nicho' });
      const imagens = (Array.isArray(b.imagens) ? b.imagens : []).slice(0, 4).map((x) => ({
        path: String(x && x.path || ''), nome: String(x && x.nome || '').slice(0, 200), tipo: String(x && x.tipo || '').slice(0, 100), tamanho: Number(x && x.tamanho) || 0,
      }));
      if (imagens.some((x) => !x.path.startsWith(b.id + '/'))) return res.status(400).json({ ok: false, erro: 'imagem' });
      await rpc('sp_envio_criar', {
        p_id: b.id, p_empresa: String(b.empresa || 'Cliente').slice(0, 200), p_nicho: nicho,
        p_respostas: b.respostas && typeof b.respostas === 'object' && !Array.isArray(b.respostas) ? b.respostas : {},
        p_doc_html: typeof b.doc_html === 'string' ? b.doc_html : '', p_imagens: imagens,
      });
      await marcarUso(d);
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ ok: false });
  } catch (e) {
    console.error('envio', e && e.message);   // sem dados do cliente no log
    return res.status(500).json({ ok: false, erro: 'falha' });
  }
};
