import pg from 'pg'
import { scryptSync, randomBytes } from 'node:crypto'
const { STORE_MODE, DATABASE_URL, DB_ROOT, OWNER_PASSWORD, OWNER_EMAIL } = process.env
const neonDemo = STORE_MODE === 'neon_demo' && process.env.HOSTED_DEMO === '1'
if (
  !neonDemo &&
  (STORE_MODE !== 'local' ||
    !/^postgres:\/\/hoa:\w+@127\.0\.0\.1:55473\/hoa(_test)?$/.test(DATABASE_URL))
)
  throw Error('Expected an isolated demo database')
const db = new pg.Client(
  neonDemo
    ? { connectionString: process.env.NEON_DATABASE_URL }
    : {
        host: '127.0.0.1',
        port: 55473,
        database: new URL(DATABASE_URL).pathname.slice(1),
        user: 'postgres',
        password: DB_ROOT,
      },
)
await db.connect()
await db.query('begin')
if (process.env.HOSTED_DEMO === '1') {
  const hash = process.env.DEMO_OWNER_PASSWORD_HASH
  const secret = process.env.OWNER_TOTP_SECRET
  const passwordOnly = process.env.DEMO_OWNER_PASSWORD_ONLY === '1'
  if (hash || secret || passwordOnly) {
    if (
      !/^s2\.[a-f0-9]{32}\.[a-f0-9]{128}$/.test(hash ?? '') ||
      (!passwordOnly && !/^[A-Z2-7]{32}$/.test(secret ?? ''))
    ) {
      throw Error('Check the hosted owner sign-in configuration.')
    }
    // Never promote an existing customer. Keep the MFA replay counter across restarts.
    const result = await db.query(
      `insert into users(name,email,hash,owner) values('Hardik',$1,$2,true)
       on conflict(email) do update set hash=excluded.hash
       where users.owner and users.hash is distinct from excluded.hash
       returning id`,
      [OWNER_EMAIL, hash],
    )
    if (result.rowCount) {
      await db.query('delete from sessions where member=$1', [result.rows[0].id])
    } else if (
      !(await db.query('select 1 from users where email=$1 and owner', [OWNER_EMAIL])).rowCount
    ) {
      throw Error('Hosted owner email is already assigned to a customer.')
    }
  } else {
    console.warn('Hosted owner sign-in is disabled until both credentials are configured.')
  }
} else {
  const salt = randomBytes(16).toString('hex')
  await db.query(
    'insert into users(name,email,hash,owner) values($1,$2,$3,true) on conflict ' +
      (DATABASE_URL.endsWith('/hoa_test')
        ? '(email) do update set hash=excluded.hash,last_factor=null where users.owner'
        : 'do nothing'),
    [
      'Hardik',
      OWNER_EMAIL,
      's2.' +
        salt +
        '.' +
        scryptSync(OWNER_PASSWORD, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 }).toString(
          'hex',
        ),
    ],
  )
}
const rows = [
  [
    'luffy',
    'Monkey D. Luffy',
    'One Piece',
    3499,
    12,
    28,
    'Gear Five in full flight. Loops of white cloud wind around the figure, carrying the movement from the base to Luffy’s grin.',
  ],
  [
    'naruto',
    'Naruto Uzumaki',
    'Naruto Shippuden',
    2699,
    4,
    22,
    'A bright Rasengan balances the sweep of translucent fox fire around Naruto’s stance.',
  ],
  [
    'gojo',
    'Satoru Gojo',
    'Jujutsu Kaisen',
    3299,
    8,
    29,
    'A raised hand and a quiet smile above a storm of violet cursed energy.',
  ],
  [
    'goku',
    'Son Goku',
    'Dragon Ball Z',
    2999,
    9,
    26,
    'Torn orange fabric and a blazing aura capture the moment Goku powers up.',
  ],
  [
    'itachi',
    'Itachi Uchiha',
    'Naruto Shippuden',
    3999,
    7,
    32,
    'Crows rise from crimson flames as Itachi forms a hand seal. Deep folds in the Akatsuki cloak frame the stillness at the centre of the scene.',
  ],
  [
    'zoro',
    'Roronoa Zoro',
    'One Piece',
    3799,
    5,
    25,
    'Three blades carve a sweeping arc through a wave of emerald energy.',
  ],
  [
    'levi',
    'Levi Ackerman',
    'Attack on Titan',
    2499,
    2,
    21,
    'Twin blades and a windblown Scout Regiment cape frame Levi’s low stance.',
  ],
  [
    'kakashi',
    'Kakashi Hatake',
    'Naruto Shippuden',
    2899,
    10,
    24,
    'A flash of blue lightning traces Kakashi’s forward lunge.',
  ],
]
for (const [id, name, series, price, stock, height, desc] of rows.reverse()) {
  const added = await db.query(
    'insert into products(id,name,series,price,stock,height,description,image,banner) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing',
    [
      id,
      name,
      series,
      price * 100,
      stock,
      height,
      desc,
      '/art/' + id + '.webp',
      ['itachi', 'gojo', 'luffy'].includes(id) ? '/art/' + id + '-wide.webp' : null,
    ],
  )
  if (added.rowCount)
    await db.query("insert into movements(product,amount,reason) values ($1,$2,'Opening stock')", [
      id,
      stock,
    ])
}
await db.query(
  "insert into coupons values ('SHELF10',10,200000,now()+interval '90 days',100) on conflict do nothing",
)
await db.query('commit')
await db.end()
