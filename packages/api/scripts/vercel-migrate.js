const { execSync } = require('child_process')
const path = require('path')

if (process.env.VERCEL === '1') {
  const migrateUrl =
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL

  if (migrateUrl) {
    console.log('[api] Applying pending Prisma migrations on Vercel...')
    execSync('pnpm --filter @nourplay/db migrate:deploy', {
      stdio: 'inherit',
      cwd: path.resolve(__dirname, '../../..'),
      env: { ...process.env, DATABASE_URL: migrateUrl },
    })
  } else {
    console.log('[api] Skipping Prisma migrations (no DATABASE_URL configured).')
  }
}
