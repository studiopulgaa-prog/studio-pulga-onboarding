// api/senha.js — login do formulário (senha fixa do nicho OU senha temporária do Studio OS).
// Todas as senhas são conferidas aqui, no servidor, pela RPC onboarding_validar_senha (o site não guarda senha nenhuma).
// A sessão do formulário é identificada pelo NICHO + um token assinado (HMAC) — nunca pela senha fixa.
//   POST { acao: 'validar', senha }  → { ok, nicho, temporaria, token } | { ok:false, motivo:'expirada' } | { ok:false }
//   POST { acao: 'sessao', token }   → { ok, nicho, temporaria }   (confere a sessão salva no aparelho)
//   POST { acao: 'usar', token }     → marca a senha temporária como usada (onboarding_marcar_uso), depois do envio
// Variáveis do Vercel: SUPABASE_URL, SUPABASE_ANON_KEY e o segredo do token (ONBOARDING_TOKEN_SECRET; se não existir,
// uma chave derivada de SP_SYNC_SECRET). A senha temporária vai dentro do token CIFRADA (só o servidor lê); a fixa nunca.
const crypto = require('crypto');
const SENHA_OK = /^[A-Za-z0-9]{4,60}$/;
const VALIDADE_MS = 14 * 86400000;   // igual à sessão salva no aparelho

function chave(uso) {
  const base = process.env.ONBOARDING_TOKEN_SECRET && process.env.ONBOARDING_TOKEN_SECRET.length >= 32 ? process.env.ONBOARDING_TOKEN_SECRET : process.env.SP_SYNC_SECRET;
  if (!base) throw new Error('SEM_SEGREDO');
  return crypto.createHmac('sha256', base).update('onboarding-sessao-v1:' + uso).digest();
}
const b64 = (buf) => Buffer.from(buf).toString('base64url');
function cifrar(txt) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', chave('cifra'), iv);
  const enc = Buffer.concat([c.update(txt, 'utf8'), c.final()]);
  return b64(Buffer.concat([iv, c.getAuthTag(), enc]));
}
function decifrar(s) {
  const raw = Buffer.from(String(s), 'base64url'); if (raw.length < 29) return null;
  const d = crypto.createDecipheriv('aes-256-gcm', chave('cifra'), raw.subarray(0, 12)); d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
function assinar(dados) {
  const corpo = b64(JSON.stringify(dados));
  return corpo + '.' + b64(crypto.createHmac('sha256', chave('assinatura')).update(corpo).digest());
}
function conferir(token) {
  const [corpo, sig] = String(token || '').split('.');
  if (!corpo || !sig || corpo.length > 2000) return null;
  const certo = crypto.createHmac('sha256', chave('assinatura')).update(corpo).digest(), veio = Buffer.from(sig, 'base64url');
  if (veio.length !== certo.length || !crypto.timingSafeEqual(veio, certo)) return null;
  let d; try { d = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!d || typeof d.n !== 'string' || !(d.e > Date.now())) return null;
  return d;
}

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
    if (b.acao === 'usar') {
      const d = conferir(b.token);
      if (!d) return res.status(200).json({ ok: false });
      if (!d.s) return res.status(200).json({ ok: true });   // senha fixa: nada a marcar
      const senha = decifrar(d.s); if (!senha || !SENHA_OK.test(senha)) return res.status(200).json({ ok: false });
      const j = await rpc('onboarding_marcar_uso', senha);
      return res.status(200).json({ ok: !!(j && j.ok) });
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
