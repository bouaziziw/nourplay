const { execSync } = require('child_process')
const path = require('path')

const rootDir = path.resolve(__dirname, '../../..')

function run(cmd, env) {
  return execSync(cmd, {
    cwd: rootDir,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

if (process.env.VERCEL === '1') {
  const migrateUrl =
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL

  if (migrateUrl) {
    const env = { ...process.env, DATABASE_URL: migrateUrl }
    console.log('[api] Applying pending Prisma migrations on Vercel...')
    try {
      const out = run('pnpm --filter @nourplay/db migrate:deploy', env)
      if (out) process.stdout.write(out)
    } catch (err) {
      const stdout = err.stdout ? String(err.stdout) : ''
      const stderr = err.stderr ? String(err.stderr) : ''
      const combined = `${stdout}\n${stderr}`
      if (stdout) process.stdout.write(stdout)
      if (stderr) process.stderr.write(stderr)

      // Recover once if the pre-existing column migration was previously applied via db push
      const blockedByViewingCol =
        combined.includes('20261126120000_add_child_is_viewing_blocked') &&
        (combined.includes('P3009') || combined.includes('already exists'))

      if (blockedByViewingCol) {
        console.log('[api] Resolving already-applied migration 20261126120000_add_child_is_viewing_blocked...')
        const resOut = run(
          'pnpm --filter @nourplay/db exec prisma migrate resolve --applied 20261126120000_add_child_is_viewing_blocked',
          env,
        )
        if (resOut) process.stdout.write(resOut)

        const retryOut = run('pnpm --filter @nourplay/db migrate:deploy', env)
        if (retryOut) process.stdout.write(retryOut)
      } else {
        throw err
      }
    }
  } else {
    console.log('[api] Skipping Prisma migrations (no DATABASE_URL configured).')
  }
}
