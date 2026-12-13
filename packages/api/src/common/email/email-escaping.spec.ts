import { describe, it, expect, vi } from 'vitest'
import { EmailService, esc } from './email.service'

const PAYLOAD = '<img src=x onerror=alert(1)><a href="https://evil.example">clic</a>'

function make() {
  const service = new EmailService({ get: () => undefined } as never)
  const send = vi.spyOn(service as never, 'send').mockResolvedValue(undefined as never)
  return { service, send }
}
const htmlOf = (send: ReturnType<typeof make>['send']) => (send.mock.calls[0][0] as { html: string }).html

describe('échappement HTML des e-mails (valeurs non fiables)', () => {
  it('esc neutralise balises, guillemets et esperluettes', () => {
    expect(esc(PAYLOAD)).not.toContain('<')
    expect(esc('"\'&')).toBe('&quot;&#39;&amp;')
  })

  it('alerte d\'activité parent : le motif fourni par le client reste du texte', async () => {
    const { service, send } = make()
    await service.sendParentEventEmail('p@example.com', 'Titre', `Motif ${PAYLOAD}`)
    expect(htmlOf(send)).not.toContain('<img src=x')
    expect(htmlOf(send)).toContain('&lt;img src=x')
  })

  it('support (admins) : objet, profil, catégorie et message échappés', async () => {
    const { service, send } = make()
    await service.sendSupportMessageToAdmins(['a@example.com'], {
      parentEmail: 'p@example.com', parentName: PAYLOAD, category: PAYLOAD, subject: PAYLOAD, message: PAYLOAD, childProfileName: PAYLOAD,
    })
    expect(htmlOf(send)).not.toContain('<img src=x')
    expect(htmlOf(send)).not.toContain('href="https://evil.example"')
  })

  it('support (confirmation parent) : objet et catégorie échappés', async () => {
    const { service, send } = make()
    await service.sendSupportConfirmationToParent('p@example.com', { category: PAYLOAD, subject: PAYLOAD, message: PAYLOAD, parentName: PAYLOAD })
    expect(htmlOf(send)).not.toContain('<img src=x')
  })

  it('résumé de notifications et titre de mise en page échappés', async () => {
    const { service, send } = make()
    await service.sendNotificationDigestEmail('p@example.com', 'DAILY', [{ title: PAYLOAD, body: PAYLOAD, createdAt: new Date() }])
    expect(htmlOf(send)).not.toContain('<img src=x')
  })
})
