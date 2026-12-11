// lib/sessao.js — token da sessão do formulário (nicho + validade, assinado com HMAC) e cifra da senha temporária.
// Segredo: ONBOARDING_TOKEN_SECRET (≥32 caracteres) ou, sem ela, chave derivada de SP_SYNC_SECRET (variáveis do Vercel).
const crypto = require('crypto');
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

const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// o nicho do formulário (label) é o começo do nome do nicho no banco (ex.: "Materiais para Construção" × "… (H2OBRA)")
const nichoConfere = (doToken, doForm) => { const a = norm(doToken), b = norm(doForm); return !!a && !!b && (a === b || a.indexOf(b) === 0); };
module.exports = { VALIDADE_MS, cifrar, decifrar, assinar, conferir, nichoConfere };
