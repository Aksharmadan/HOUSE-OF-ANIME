import { cookies } from 'next/headers'
import { z } from 'zod'
import { tx, digest, identify, Problem } from '../../../lib/db'
import { authenticate, limit, session, challenge, reset, claim } from '../../../lib/auth'
import { quote, purchase, transition, requestReturn } from '../../../lib/orders'
import { edit } from '../../../lib/admin'
import { body, failure } from '../../../lib/http'
import { gateway, prepare, confirm, resume } from '../../../lib/razorpay'
import { serviceCheck, shippingMode, track } from '../../../lib/shiprocket'
import { saveExhibit } from '../../../lib/exhibits'
import { updateCollection } from '../../../lib/collection'
import { waitlist, saveDrop, setInvite, contacts } from '../../../lib/drops'
import { countView, insights } from '../../../lib/insights'
import { health } from '../../../lib/worker'
export async function POST(req: Request) {
  try {
    if (
      !req.headers.get('origin') ||
      req.headers.get('origin') !== process.env.STORE_ORIGIN ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json'
    )
      throw new Problem('Invalid request origin', 403)
    const jar = await cookies(),
      raw = jar.get('hoa')?.value || ''
    const input = JSON.parse(await body(req, 2850000))
    const { action } = z.object({ action: z.string() }).parse(input)
    const auth = ['login', 'register', 'owner'].includes(action)
    if (auth || ['challenge', 'claim', 'reset'].includes(action)) {
      await limit('auth', 100)
      await limit(
        'auth:' +
          String(action === 'claim' ? digest(raw) : input.email)
            .trim()
            .toLowerCase(),
        10,
      )
    }
    const respond = (result: unknown) =>
      Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
    if (action === 'challenge') {
      await limit('send:' + String(input.email).trim().toLowerCase(), 4)
      await challenge(input)
      return respond({})
    }
    if (['purchase', 'quote', 'confirm', 'resume'].includes(action)) await limit('cart', 300)
    if (action === 'figure-view') await limit('figure-views', 3000)
    if (action === 'confirm') return respond(await confirm(raw, input))
    if (action === 'resume') return respond(await resume(raw, z.uuid().parse(input.id)))
    if (action === 'track' || action === 'health') {
      const { user } = await tx((db) => identify(db, raw))
      if (!user?.owner) throw new Problem('Owner access required.', 403)
      return respond(action === 'track' ? await track(input.awb) : await health())
    }
    if (action === 'purchase' && gateway() === 'razorpay_test')
      return respond(await prepare(raw, input))
    if (action === 'quote' && shippingMode() === 'shiprocket_readonly' && !input.address?.pin)
      return respond({ needsPin: true, mode: gateway() })
    const carrier = ['quote', 'purchase'].includes(action) ? await serviceCheck(input) : undefined
    let token: string | undefined
    const result = await tx(async (db) => {
      const { actor, user } = await identify(db, raw)
      if (action === 'figure-view') return countView(db, input)
      if (action === 'insights' && user?.owner) return insights(db, input.days)
      if (action === 'logout') {
        await db.query('select end_session($1)', [digest(raw)])
        token = ''
        return {}
      }
      if (action === 'reset') {
        await reset(db, input)
        return {}
      }
      if (auth) {
        token = await authenticate(db, raw, input, action === 'register', action === 'owner')
        return {}
      }
      if (action === 'quote') {
        if (!actor) token = await session(db, raw)
        return {
          ...(await quote(db, input, false, carrier)),
          mode: gateway(),
          carrierName: carrier?.courier,
          days: carrier?.days,
        }
      }
      if (!actor) throw new Problem('Session expired. Reload this page.', 401)
      if (action === 'purchase') return purchase(db, actor, input, carrier)
      if (action === 'transition') return transition(db, actor, !!user?.owner, input)
      if (action === 'return') return requestReturn(db, actor, input.id)
      if (action === 'claim' && user) return claim(db, actor, user.email, input)
      if (action === 'save' && user) {
        const { id, remove } = z
          .object({ id: z.string().max(64), remove: z.boolean() })
          .parse(input)
        if (remove) await db.query('delete from shelf where actor=$1 and product=$2', [actor, id])
        else
          await db.query(
            'insert into shelf select $1,id from products where id=$2 and published on conflict do nothing',
            [actor, id],
          )
        return {}
      }
      if (action === 'collection' && user) return updateCollection(db, actor, input)
      if (action === 'waitlist' && user) return waitlist(db, actor, input)
      if (action === 'sculpt' && user?.owner) {
        const { product, id, change } = z
          .object({
            product: z.string().max(64),
            id: z.uuid(),
            change: z.enum(['read', 'publish', 'hide', 'retry']),
          })
          .parse(input)
        if (change !== 'read') {
          const [from, to] = {
            publish: ['review', 'published'],
            hide: ['published', 'review'],
            retry: ['failed', 'queued'],
          }[change]
          const result = await db.query(
            'update reconstructions set state=$1,attempts=0,due=now() where product=$2 and id=$3 and state=$4',
            [to, product, id, from],
          )
          if (!result.rowCount)
            throw new Problem('The photo or 3D status changed. Refresh to review.', 409)
          await db.query('insert into audit(actor,action,reference) values($1,$2,$3)', [
            actor,
            '3D ' + change,
            product,
          ])
        }
        const result = await db.query(
          'select state from reconstructions where product=$1 and id=$2',
          [product, id],
        )
        if (!result.rowCount) throw new Problem('Refresh to see the latest photo.', 409)
        return result.rows[0]
      }
      if (action === 'exhibit-read' && user?.owner)
        return (
          (
            await db.query(
              'select draft,revision,live is not null as published from exhibits where product=$1',
              [z.string().max(64).parse(input.product)],
            )
          ).rows[0] ?? null
        )
      if (action === 'exhibit-save' && user?.owner) return saveExhibit(db, input)
      if (action === 'drop-save' && user?.owner) return saveDrop(db, input)
      if (action === 'drop-contacts' && user?.owner) return contacts(db, input)
      if (action === 'drop-invite' && user?.owner) return setInvite(db, input)
      if (action === 'edit' && user?.owner) return edit(db, actor, input)
      throw new Problem('Permission denied', 403)
    })
    if (token !== undefined)
      jar.set('hoa', token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: token ? (action === 'owner' ? 7200 : 43200) : 0,
        secure: process.env.STORE_ORIGIN.startsWith('https:'),
      })
    return respond(result)
  } catch (e) {
    return failure(e)
  }
}
