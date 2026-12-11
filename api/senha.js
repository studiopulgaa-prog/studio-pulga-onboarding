// api/senha.js — login do formulário (senha fixa do nicho OU senha temporária do Studio OS).
// Todas as senhas são conferidas aqui, no servidor, pela RPC onboarding_validar_senha (o site não guarda senha nenhuma).
// A sessão do formulário é identificada pelo NICHO + um token assinado (HMAC) — nunca pela senha fixa.
//   POST { acao: 'validar', senha }  → { ok, nicho, temporaria, token } | { ok:false, motivo:'expirada' } | { ok:false }
//   POST { acao: 'sessao', token }   → { ok, nicho, temporaria }   (confere a sessão salva no aparelho)
//   (o envio e a marcação da senha temporária como usada ficam em api/envio.js)
// Variáveis do Vercel: SUPABASE_URL, SUPABASE_ANON_KEY e o segredo do token (ONBOARDING_TOKEN_SECRET; se não existir,
// uma chave derivada de SP_SYNC_SECRET). A senha temporária vai dentro do token CIFRADA (só o servidor lê); a fixa nunca.
const { VALIDADE_MS, cifrar, assinar, conferir } = require('../lib/sessao');
const SENHA_OK = /^[A-Za-z0-9]{4,60}$/;

async function rpc(nome, senha) {
  const url = process.env.SUPABASE_URL, k = process.env.SUPABASE_ANON_KEY;
  if (!url || !k) throw new Error('SEM_CONFIG');
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url.replace(/\/+$/, '') + '/rest/v1/rpc/' + nome, {
      method: 'POST', signal: ctrl.signal,
      headers: { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_senha: senha }),
    });
    if (!r.ok) throw new Error('HTTP_' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const b = req.body || {};
  try {
    if (b.acao === 'sessao') {
      const d = conferir(b.token);
      return res.status(200).json(d ? { ok: true, nicho: d.n, temporaria: !!d.s } : { ok: false });
    }
    const senha = String(b.senha || '').trim();
    if (!SENHA_OK.test(senha)) return res.status(200).json({ ok: false });
    const j = await rpc('onboarding_validar_senha', senha);
    if (j && j.ok && typeof j.nicho === 'string' && j.nicho) {
      const temporaria = j.temporaria === true;
      const token = assinar({ n: j.nicho, e: Date.now() + VALIDADE_MS, ...(temporaria ? { s: cifrar(senha) } : {}) });
      return res.status(200).json({ ok: true, nicho: j.nicho, temporaria, token });
    }
    return res.status(200).json({ ok: false, motivo: j && j.motivo === 'expirada' ? 'expirada' : null });
  } catch (e) {
    console.error('senha', e && e.message);   // nunca registra senha nem token
    return res.status(200).json({ ok: false, indisponivel: true });
  }
};
