// api/senha.js — senha TEMPORÁRIA do onboarding (gerada no Studio OS, 7 dias, 1 uso).
// As senhas fixas por nicho continuam no index.html e não passam por aqui.
// POST { acao: 'validar' | 'usar', senha } → chama as RPCs onboarding_validar_senha / onboarding_marcar_uso
// do Supabase do Studio. URL e chave vêm das variáveis do Vercel (SUPABASE_URL, SUPABASE_ANON_KEY).
const SENHA_OK = /^[A-Za-z0-9]{4,60}$/;

async function rpc(nome, senha) {
  const url = process.env.SUPABASE_URL, chave = process.env.SUPABASE_ANON_KEY;
  if (!url || !chave) throw new Error('SEM_CONFIG');
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url.replace(/\/+$/, '') + '/rest/v1/rpc/' + nome, {
      method: 'POST', signal: ctrl.signal,
      headers: { apikey: chave, Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_senha: senha }),
    });
    if (r.status === 404) throw new Error('SEM_SQL');   // RPC ainda não criada no Supabase
    if (!r.ok) throw new Error('HTTP_' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const b = req.body || {};
  const senha = String(b.senha || '').trim();
  if (!SENHA_OK.test(senha)) return res.status(200).json({ ok: false });
  try {
    if (b.acao === 'usar') {
      const j = await rpc('onboarding_marcar_uso', senha);
      return res.status(200).json({ ok: !!(j && j.ok) });
    }
    const j = await rpc('onboarding_validar_senha', senha);
    if (j && j.ok) return res.status(200).json({ ok: true, chave: j.chave || null, nicho: j.nicho || null, temporaria: j.temporaria === true });
    return res.status(200).json({ ok: false, motivo: j && j.motivo === 'expirada' ? 'expirada' : null });
  } catch (e) {
    console.error('senha', e && e.message);   // nunca registra a senha
    return res.status(200).json({ ok: false, indisponivel: true });
  }
};
