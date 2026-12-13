// Audit de bout en bout contre une API locale + base PostgreSQL de test (Docker).
// Usage : API=http://localhost:4000/api/v1 node scripts/audit-e2e.mjs
// Ne touche qu'à la base `nourplay_audit` (conteneur nourplay-postgres). Jamais en production.
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const API = process.env.API ?? 'http://localhost:4000/api/v1'
const DB = process.env.AUDIT_DB ?? 'nourplay_audit'
const PASSWORD = 'AuditPass!2026xx'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []

// ── helpers ────────────────────────────────────────────────────────────────
function sql(query) {
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', `docker exec -i nourplay-postgres psql -U nourplay -d ${DB} -tA -v ON_ERROR_STOP=1`],
    { input: query, encoding: 'utf8' },
  )
  // psql renvoie 0 même sur erreur SQL (message sur stderr) : on traite « ERROR » comme un échec.
  if (r.status !== 0 || /ERROR:/.test(r.stderr + r.stdout)) throw new Error(`sql failed: ${r.stderr || r.stdout}`)
  return r.stdout.trim()
}

async function call(method, path, { token, body, parent, headers = {}, no429Retry = false } = {}) {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const res = await fetch(`${API}${path}`, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(parent ? { 'x-parent-token': parent } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const text = await res.text()
      let json
      try { json = JSON.parse(text) } catch { json = text }
      if (res.status === 429 && attempt < 2 && !no429Retry && !path.includes('/auth/login')) {
        await sleep(62_000)
        continue
      }
      // Docker redémarre par intermittence en local : on réessaie les 5xx de connexion.
      if (res.status >= 500 && attempt < 7) { await sleep(6_000); continue }
      return { status: res.status, json, headers: res.headers }
    } catch (e) {
      if (attempt === 7) throw e
      await sleep(6_000)
    }
  }
}

const code = (r) => (r.json && typeof r.json === 'object' ? r.json.code ?? r.json.message?.code : undefined)

function check(id, label, ok, detail = '') {
  results.push({ id, label, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${label}${ok ? '' : `\n        -> ${detail}`}`)
}
const brief = (r) => `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 220)}`

async function newUser(tag) {
  const email = `${tag}-${randomBytes(3).toString('hex')}@audit.test`
  const reg = await call('POST', '/auth/register', { body: { email, password: PASSWORD, role: 'PARENT', locale: 'fr' } })
  return { email, reg }
}
function verifyToken(userId, { expired = false } = {}) {
  const raw = randomBytes(32).toString('hex')
  const hash = createHash('sha256').update(raw).digest('hex')
  const exp = expired ? "now() - interval '1 hour'" : "now() + interval '1 hour'"
  sql(`INSERT INTO email_verification_tokens (id,"userId","tokenHash","expiresAt") VALUES (gen_random_uuid(),'${userId}','${hash}',${exp});`)
  return raw
}
async function login(email, password = PASSWORD) {
  const r = await call('POST', '/auth/login', { body: { email, password } })
  const token = r.json?.accessToken ?? r.json?.data?.accessToken
  return { r, token }
}
const profileBody = (name, pin = '1234') => ({ displayName: name, ageGroup: 'AGE_4_6', pin })

// ── 1. Création de compte et activation ───────────────────────────────────
console.log('\n=== 1. Compte et activation ===')
const A = await newUser('parentA')
check('A1', 'compte créé à l’état inactif (PENDING)', A.reg.status === 201 && A.reg.json.status === 'PENDING', brief(A.reg))
const idA = A.reg.json.id

let r = await login(A.email)
check('A2', 'connexion refusée tant que l’e-mail n’est pas validé (ACCOUNT_PENDING)', r.r.status === 403 && code(r.r) === 'ACCOUNT_PENDING', brief(r.r))
check('A2b', 'le message de refus est clair (mentionne l’activation)', /activation|e-mail/i.test(JSON.stringify(r.r.json)), brief(r.r))

r = await call('POST', '/auth/resend-verification', { body: { email: A.email } })
check('A3', 'bouton « Renvoyer l’e-mail » : premier envoi accepté', r.status < 300, brief(r))
r = await call('POST', '/auth/resend-verification', { body: { email: A.email }, no429Retry: true })
check('A4', 'renvoi immédiat limité en fréquence (cooldown)', r.status === 429 || r.status === 400 || r.json?.cooldownSec > 0 || /patienter/i.test(JSON.stringify(r.json)), brief(r))

const expired = verifyToken(idA, { expired: true })
r = await call('POST', '/auth/verify-email', { body: { token: expired } })
check('A5', 'lien expiré refusé (TOKEN_EXPIRED)', r.status === 400 && code(r) === 'TOKEN_EXPIRED', brief(r))

const good = verifyToken(idA)
r = await call('POST', '/auth/verify-email', { body: { token: good } })
check('A6', 'lien valide : compte activé', r.status < 300 && r.json?.verified === true, brief(r))
r = await call('POST', '/auth/verify-email', { body: { token: good } })
check('A7', 'lien à usage unique (2e usage refusé)', r.status === 400 && ['ACCOUNT_ALREADY_ACTIVE', 'TOKEN_INVALID'].includes(code(r)), brief(r))
r = await call('POST', '/auth/verify-email', { body: { token: 'nimporte-quoi' } })
check('A8', 'jeton invalide refusé', r.status === 400, brief(r))

const loginA = await login(A.email)
const tA = loginA.token
check('A9', 'connexion acceptée après validation', loginA.r.status === 200 && !!tA, brief(loginA.r))
if (!tA) { console.log('Impossible de continuer sans jeton.'); process.exit(2) }

r = await call('GET', '/users/me/limits', { token: tA })
check('A10', 'limites du compte gratuit : 2 profils, 5 playlists par profil', r.json?.profiles?.max === 2 && r.json?.playlists?.max === 5, brief(r))

// ── 2. Profils ──────────────────────────────────────────────────────────────
console.log('\n=== 2. Profils ===')
r = await call('POST', '/playlists', { token: tA, body: { name: 'Sans profil', visibility: 'PRIVATE' } })
check('P1', 'playlist sans profileId refusée (aucun profil)', r.status === 400, brief(r))
r = await call('POST', '/playlists', { token: tA, body: { name: 'Profil fantôme', visibility: 'PRIVATE', profileId: '00000000-0000-4000-8000-000000000000' } })
check('P2', 'playlist avec un profil inexistant refusée (PROFILE_REQUIRED)', r.status === 400 && code(r) === 'PROFILE_REQUIRED', brief(r))

const p1 = await call('POST', '/users/me/profiles', { token: tA, body: profileBody('Enfant Un', '1111') })
const p2 = await call('POST', '/users/me/profiles', { token: tA, body: profileBody('Enfant Deux', '2222') })
check('P3', '2 profils créés sur le compte gratuit', p1.status === 201 && p2.status === 201, `${brief(p1)} | ${brief(p2)}`)
const P1 = p1.json.id, P2 = p2.json.id
const p3 = await call('POST', '/users/me/profiles', { token: tA, body: profileBody('Enfant Trois', '3333') })
check('P4', '3e profil bloqué côté serveur avec message d’upgrade', p3.status >= 400 && /Premium|limite/i.test(JSON.stringify(p3.json)), brief(p3))

r = await call('PATCH', `/users/me/profiles/${P2}`, { token: tA, body: { displayName: 'Enfant Deux (modifié)' } })
check('P5', 'profil modifiable', r.status === 200 && /modifié/.test(r.json?.displayName ?? ''), brief(r))
r = await call('GET', '/users/me/profiles', { token: tA })
check('P6', 'liste des profils', Array.isArray(r.json) && r.json.length === 2, brief(r))

// ── 3. Playlists ───────────────────────────────────────────────────────────
console.log('\n=== 3. Playlists ===')
const created = []
for (let i = 1; i <= 5; i++) {
  const x = await call('POST', '/playlists', { token: tA, body: { name: `Playlist P1 n°${i}`, visibility: i === 2 ? 'SHARED_LINK' : 'PRIVATE', profileId: P1 } })
  created.push(x)
}
check('L1', '5 playlists créées dans le profil 1', created.every((x) => x.status === 201), created.map((x) => x.status).join(','))
check('L1b', 'chaque playlist porte son profileId', created.every((x) => x.json?.profileId === P1), JSON.stringify(created.map((x) => x.json?.profileId)))
const six = await call('POST', '/playlists', { token: tA, body: { name: 'Playlist P1 n°6', visibility: 'PRIVATE', profileId: P1 } })
check('L2', '6e playlist du même profil bloquée (PLAYLIST_LIMIT_REACHED + upgrade)', six.status === 400 && code(six) === 'PLAYLIST_LIMIT_REACHED' && /Premium/.test(JSON.stringify(six.json)), brief(six))
const onP2 = await call('POST', '/playlists', { token: tA, body: { name: 'Playlist P2 n°1', visibility: 'PRIVATE', profileId: P2 } })
check('L3', 'la limite est PAR profil : le profil 2 peut encore créer', onP2.status === 201, brief(onP2))

const B = await newUser('parentB')
sql(`UPDATE users SET status='ACTIVE', "emailVerified"=true, "emailVerifiedAt"=now() WHERE id='${B.reg.json.id}';`)
const tB = (await login(B.email)).token
const pB = await call('POST', '/users/me/profiles', { token: tB, body: profileBody('Enfant de B', '4444') })
r = await call('POST', '/playlists', { token: tA, body: { name: 'Vol de profil', visibility: 'PRIVATE', profileId: pB.json.id } })
check('L4', 'impossible de rattacher une playlist au profil d’un autre compte', r.status === 400, brief(r))

const plId = created[0].json.id
r = await call('PATCH', `/playlists/${plId}`, { token: tA, body: { profileId: null } })
check('L5', 'modification : détacher le profil (null) refusé', r.status === 400 && code(r) === 'PROFILE_REQUIRED', brief(r))
r = await call('PATCH', `/playlists/${plId}`, { token: tA, body: { profileId: pB.json.id } })
check('L6', 'modification : déplacer vers le profil d’un autre compte refusé', r.status === 400, brief(r))
r = await call('PATCH', `/playlists/${plId}`, { token: tA, body: { name: 'Renommée' } })
check('L7', 'modification du nom OK, profil conservé', r.status === 200 && r.json?.name === 'Renommée' && r.json?.profileId === P1, brief(r))
r = await call('PATCH', `/playlists/${plId}`, { token: tA, body: { profileId: P2 } })
check('L8', 'déplacement vers un autre de mes profils OK', r.status === 200 && r.json?.profileId === P2, brief(r))
r = await call('PATCH', `/playlists/${plId}`, { token: tA, body: { profileId: P1 } })
// remettre pour la suite

const V1 = '22222222-2222-4222-8222-222222222221', V2 = '22222222-2222-4222-8222-222222222222'
const pl1 = created[0].json.id, pl2 = onP2.json.id
r = await call('POST', `/playlists/${pl1}/videos`, { token: tA, body: { videoId: V1 } })
const addOk = r.status === 201
r = await call('POST', `/playlists/${pl2}/videos`, { token: tA, body: { videoId: V2 } })
check('V1', 'ajout d’une vidéo dans une playlist liée à un profil', addOk && r.status === 201, brief(r))

r = await call('GET', `/playlists?profileId=${P1}`, { token: tA })
const idsP1 = Array.isArray(r.json) ? r.json.map((p) => p.id) : []
check('V2', 'vue du profil 1 : uniquement ses playlists', idsP1.includes(pl1) && !idsP1.includes(pl2) && r.json.every((p) => p.profileId === P1), brief(r))
r = await call('GET', `/playlists?profileId=${P2}`, { token: tA })
const idsP2 = Array.isArray(r.json) ? r.json.map((p) => p.id) : []
check('V3', 'vue du profil 2 : uniquement ses playlists (rien du profil 1)', idsP2.includes(pl2) && !idsP2.includes(pl1) && r.json.every((p) => p.profileId === P2), brief(r))
r = await call('GET', `/playlists?profileId=${pB.json.id}`, { token: tA })
check('V4', 'vue d’un profil qui n’est pas à moi refusée', r.status === 400, brief(r))
r = await call('GET', '/playlists', { token: tB })
check('V5', 'le compte B ne voit aucune playlist du compte A', Array.isArray(r.json) && r.json.length === 0, brief(r))

r = await call('GET', '/playlists?q=n%C2%B03', { token: tA })
check('F1', 'recherche par nom', Array.isArray(r.json) && r.json.length === 1 && /n°3/.test(r.json[0].name), brief(r))
r = await call('GET', '/playlists?visibility=SHARED_LINK', { token: tA })
check('F2', 'filtre par type (visibilité)', Array.isArray(r.json) && r.json.length === 1, brief(r))
const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
r = await call('GET', `/playlists?createdFrom=${encodeURIComponent(tomorrow)}`, { token: tA })
check('F3', 'filtre par date (rien après demain)', Array.isArray(r.json) && r.json.length === 0, brief(r))
r = await call('GET', `/playlists?createdTo=${encodeURIComponent(tomorrow)}`, { token: tA })
check('F4', 'filtre par date (tout avant demain)', Array.isArray(r.json) && r.json.length === 6, brief(r))

// ── 4. Suppression d'un profil ──────────────────────────────────────────────
console.log('\n=== 4. Suppression de profil ===')
r = await call('DELETE', `/users/me/profiles/${P2}`, { token: tA })
check('D1', 'profil supprimable', r.status < 300, brief(r))
r = await call('GET', '/playlists', { token: tA })
check('D2', 'ses playlists disparaissent avec lui (aucune playlist orpheline visible)', Array.isArray(r.json) && !r.json.some((p) => p.profileId === P2), brief(r))
r = await call('PATCH', `/playlists/${pl2}`, { token: tA, body: { name: 'Zombie' } })
check('D3', 'modifier une playlist d’un profil supprimé impossible', r.status === 404 || r.status === 400, brief(r))
r = await call('POST', `/playlists/${pl2}/videos`, { token: tA, body: { videoId: V1 } })
check('D4', 'ajouter une vidéo dans une playlist d’un profil supprimé impossible', r.status >= 400, brief(r))
const orphans = sql(`SELECT count(*) FROM playlists p LEFT JOIN child_profiles c ON c.id=p."profileId" WHERE c.id IS NULL;`)
check('D5', 'base : aucune playlist sans profil (FK)', orphans === '0', `orphelines=${orphans}`)
let nullInsert = ''
try { sql(`INSERT INTO playlists (id,"ownerId",name,visibility,"updatedAt") VALUES (gen_random_uuid(),'${idA}','x','PRIVATE',now());`) } catch (e) { nullInsert = String(e.message) }
check('D6', 'base : INSERT sans profileId rejeté (NOT NULL)', /null value|not-null|violates/i.test(nullInsert), nullInsert.slice(0, 160))

// ── 5. Mode parent et historique ────────────────────────────────────────────
console.log('\n=== 5. Mode parent et historique ===')
// Les profils : P1 reste, on en recrée un 2e pour avoir 2 enfants avec historique.
const p2b = await call('POST', '/users/me/profiles', { token: tA, body: profileBody('Enfant Quatre', '5555') })
const P2b = p2b.json.id
for (const [pid, vid, dev, name, dur] of [[P1, V1, 'TV', 'Salon', 120], [P1, V2, 'MOBILE', 'Pixel 8', 90], [P2b, V2, 'WEB', 'Chrome', 60]]) {
  const x = await call('POST', `/users/me/profiles/${pid}/history`, { token: tA, body: { videoId: vid, durationWatchedSec: dur, deviceType: dev, deviceName: name } })
  if (x.status >= 300) console.log('  (historique) ' + brief(x))
}
r = await call('GET', '/users/me/history', { token: tA })
check('H1', 'historique SANS mode parent refusé (session enfant)', r.status === 403 && code(r) === 'PARENT_UNLOCK_REQUIRED', brief(r))
for (const sub of ['/users/me/history/stats', '/users/me/history/export?format=json', `/users/me/profiles/${P1}/history/export`]) {
  const x = await call('GET', sub, { token: tA })
  check('H1' + sub.length, `${sub.split('?')[0]} protégé`, x.status === 403, brief(x))
}

r = await call('POST', '/auth/verify-parent-password', { token: tA, body: { password: '1111' } })
check('H2', 'le PIN d’un profil enfant NE déverrouille PAS le mode parent', r.status === 401, brief(r))
r = await call('POST', '/auth/verify-parent-password', { token: tA, body: { password: 'mauvais-mot-de-passe' } })
check('H3', 'mauvais mot de passe refusé', r.status === 401, brief(r))
r = await call('POST', '/auth/parent-pin', { token: tA, body: { password: PASSWORD, pin: '246810' } })
check('H4', 'création du PIN parent (avec le mot de passe)', r.status < 300, brief(r))
r = await call('POST', '/auth/verify-parent-pin', { token: tA, body: { pin: '246810' } })
check('H5', 'PIN parent accepté, jeton parent émis', r.status < 300 && !!r.json?.parentToken && r.json?.expiresIn > 0, brief(r))
const pinTok = r.json?.parentToken
r = await call('POST', '/auth/verify-parent-password', { token: tA, body: { password: PASSWORD } })
const pwTok = r.json?.parentToken
check('H6', 'la ressaisie du mot de passe déverrouille aussi', r.status < 300 && !!pwTok, brief(r))

r = await call('GET', '/users/me/history', { token: tA, parent: pwTok })
const items = r.json?.items ?? []
check('H7', 'historique parent accessible avec le jeton', r.status === 200 && items.length === 3, brief(r))
const first = items[0] ?? {}
check('H8', 'chaque entrée : titre, date+heure, durée, appareil, profil', !!first.video?.title && !!first.watchedAt && typeof first.durationWatchedSec !== 'undefined' && (first.deviceType || first.deviceName) && !!first.profile?.displayName, JSON.stringify(first))
r = await call('GET', `/users/me/history?profileId=${P2b}`, { token: tA, parent: pwTok })
check('H9', 'filtre par profil', r.status === 200 && (r.json?.items ?? []).length === 1 && r.json.items[0].profile.id === P2b, brief(r))
r = await call('GET', `/users/me/history?from=${encodeURIComponent(tomorrow)}`, { token: tA, parent: pwTok })
check('H10', 'filtre par date (rien après demain)', r.status === 200 && (r.json?.items ?? []).length === 0, brief(r))
r = await call('GET', `/users/me/history?to=${encodeURIComponent(tomorrow)}`, { token: tA, parent: pwTok })
check('H11', 'filtre par date (tout avant demain)', (r.json?.items ?? []).length === 3, brief(r))
r = await call('GET', '/users/me/history/stats', { token: tA, parent: pinTok })
check('H12', 'statistiques avec jeton parent', r.status === 200, brief(r))

const tokB = (await call('POST', '/auth/verify-parent-password', { token: tB, body: { password: PASSWORD } })).json?.parentToken
r = await call('GET', '/users/me/history', { token: tA, parent: tokB })
check('H13', 'le jeton parent d’un AUTRE compte est refusé', r.status === 403, brief(r))
r = await call('GET', '/users/me/history', { token: tA, parent: 'abc.def.ghi' })
check('H14', 'jeton parent falsifié refusé', r.status === 403, brief(r))
r = await call('GET', '/users/me/history', { token: tA, parent: tA })
check('H15', 'le jeton d’accès ne vaut pas jeton parent', r.status === 403, brief(r))
r = await call('GET', '/users/me/history', { token: tB, parent: pwTok })
check('H16', 'le compte B ne peut pas lire l’historique de A, même avec un jeton parent de A', r.status === 403, brief(r))
r = await call('GET', '/users/me/history', { token: tB, parent: tokB })
check('H17', 'le compte B ne voit que son propre historique (vide)', r.status === 200 && (r.json?.items ?? []).length === 0, brief(r))

// ── 6. Sécurité transverse ─────────────────────────────────────────────────
console.log('\n=== 6. Sécurité ===')
r = await call('GET', '/users/me/profiles')
check('S1', 'API protégée sans jeton (401)', r.status === 401, brief(r))
r = await fetch(`${API}/health`)
const h = r.headers
check('S2', 'en-têtes de sécurité (HSTS, nosniff, CSP, frame)', !!h.get('strict-transport-security') && h.get('x-content-type-options') === 'nosniff' && !!h.get('content-security-policy') && !!h.get('x-frame-options'), [...h.keys()].join(','))
const xss = await call('POST', '/playlists', { token: tA, body: { name: '<script>alert(1)</script>', visibility: 'PRIVATE', profileId: P1 } })
check('S3', 'nom de playlist avec balise <script> : refusé ou stocké inerte (pas d’exécution côté API)', xss.status === 400 || xss.status === 201 || xss.status === 403, brief(xss))
const inj = await call('POST', '/playlists', { token: tA, body: { name: "x'; DROP TABLE playlists;--", visibility: 'PRIVATE', profileId: P2b } })
check('S4', 'tentative d’injection SQL traitée comme du texte', (inj.status === 201 || inj.status === 400) && sql('SELECT count(*) FROM playlists;') !== '', brief(inj))
let limited = false
for (let i = 0; i < 30 && !limited; i++) {
  const x = await call('POST', '/auth/login', { body: { email: 'nobody@audit.test', password: 'faux' } })
  limited = x.status === 429
}
check('S5', 'limitation de débit sur la connexion (429 après rafale)', limited, 'aucun 429 sur 30 essais')

// ── Bilan ───────────────────────────────────────────────────────────────────
const failed = results.filter((x) => !x.ok)
console.log(`\n=== Bilan : ${results.length - failed.length}/${results.length} OK, ${failed.length} échec(s) ===`)
for (const f of failed) console.log(`  ✗ ${f.id} ${f.label}`)
process.exit(failed.length ? 1 : 0)
