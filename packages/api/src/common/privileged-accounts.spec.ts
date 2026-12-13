import { describe, it, expect, afterEach } from 'vitest'
import { configuredRoleFor, isConfiguredAdminEmail } from './privileged-accounts'

describe('privileged-accounts', () => {
  afterEach(() => {
    delete process.env.ADMIN_EMAILS
    delete process.env.MODERATOR_EMAILS
  })

  it('n\'attribue aucun rôle sans configuration (aucune adresse en dur)', () => {
    expect(configuredRoleFor('anyone@example.com', true)).toBeNull()
    expect(isConfiguredAdminEmail('anyone@example.com')).toBe(false)
  })

  it('attribue ADMIN / MODERATOR depuis la configuration, insensible à la casse et aux espaces', () => {
    process.env.ADMIN_EMAILS = ' Root@Example.com , other@example.com'
    process.env.MODERATOR_EMAILS = 'mod@example.com'
    expect(configuredRoleFor('root@example.com', true)).toBe('ADMIN')
    expect(configuredRoleFor('OTHER@example.com', true)).toBe('ADMIN')
    expect(configuredRoleFor('mod@example.com', true)).toBe('MODERATOR')
  })

  it('refuse toute promotion tant que l\'e-mail n\'est pas vérifié', () => {
    process.env.ADMIN_EMAILS = 'root@example.com'
    expect(configuredRoleFor('root@example.com', false)).toBeNull()
  })
})
