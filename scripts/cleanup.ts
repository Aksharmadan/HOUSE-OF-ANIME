import { cleanup } from '../lib/orders'
import { workerTx, pool } from '../lib/db'
workerTx(cleanup)
  .then((count) => console.log({ released: count }))
  .finally(() => pool.end())
